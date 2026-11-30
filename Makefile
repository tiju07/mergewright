SHELL := /bin/bash
COMPOSE := docker compose
BACKEND := cd backend &&
FRONTEND := cd frontend &&

.PHONY: help up down logs ps migrate revision test test-backend test-frontend lint types \
        sandbox-images tunnel eval-seeded eval-seeded-replay eval-safety eval-safety-live eval-swebench eval-report demo seed e2e deploy backup destroy

help: ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

up: sandbox-images ## Build and start the full stack (http://localhost:8080)
	$(COMPOSE) up -d --build --wait
	@echo "Web: http://localhost:$${CADDY_HTTP_PORT:-8080}  Jaeger: http://localhost:$${JAEGER_HOST_PORT:-16687}  S3 console: http://localhost:9001"

DEMO := $(COMPOSE) -f docker-compose.yml -f docker-compose.demo.yml

secrets/demo-app.pem:
	mkdir -p secrets && openssl genrsa -out $@ 2048 2>/dev/null

demo: sandbox-images secrets/demo-app.pem ## Start the stack in local demo mode (fake GitHub, recorded LLM)
	$(DEMO) up -d --build --wait

seed: demo ## Run five demo issues end to end through real sandboxes (no paid calls)
	$(DEMO) --profile seed run --rm seed
	@echo "Sign in at http://localhost:$${CADDY_HTTP_PORT:-8080} (demo mode signs you in as 'demo')"

e2e: seed ## Playwright end-to-end tests against the demo stack
	cd frontend && E2E_BASE_URL=http://localhost:$${CADDY_HTTP_PORT:-8080} pnpm e2e

down: ## Stop the stack (volumes kept; add -v manually to wipe data)
	$(COMPOSE) -f docker-compose.yml -f docker-compose.demo.yml down

logs: ## Follow logs
	$(COMPOSE) logs -f --tail=100

ps: ## Show service status
	$(COMPOSE) ps

migrate: ## Apply migrations
	$(COMPOSE) run --rm migrate

revision: ## Autogenerate a migration: make revision m="add foo"
	$(BACKEND) uv run alembic revision --autogenerate -m "$(m)"

test: test-backend test-frontend ## Run all tests

test-backend:
	$(BACKEND) uv run pytest --cov=app

test-frontend:
	$(FRONTEND) pnpm lint && pnpm typecheck && pnpm build

lint: ## Lint and type-check everything
	$(BACKEND) uv run ruff check . && uv run ruff format --check . && uv run mypy app tests
	$(FRONTEND) pnpm lint && pnpm typecheck

types: ## Regenerate the OpenAPI schema and the typed frontend client (CI fails on drift)
	$(BACKEND) uv run python -c "import json; from app.main import app; print(json.dumps(app.openapi(), indent=2, sort_keys=True))" > ../frontend/openapi.json
	$(FRONTEND) pnpm types

sandbox-images: ## Build sandbox base images
	docker build -f sandbox-images/python.Dockerfile -t mergewright-sandbox-python:latest sandbox-images
	docker build -f sandbox-images/node.Dockerfile -t mergewright-sandbox-node:latest sandbox-images

tunnel: ## Forward GitHub webhooks from SMEE_URL to the local stack
	@test -n "$$SMEE_URL" || { set -a; source .env; set +a; test -n "$$SMEE_URL"; } || { echo "Set SMEE_URL in .env (https://smee.io/new)"; exit 1; }
	pnpm dlx smee-client@latest --url "$$SMEE_URL" --target http://localhost:$${CADDY_HTTP_PORT:-8080}/github/webhook

eval-seeded-replay: sandbox-images ## Seeded suite with recorded responses (free, no LLM calls)
	$(BACKEND) uv run python -m evals.seeded.run --variant replay --replay-dir evals/seeded/replays

eval-seeded: sandbox-images ## Seeded suite with the live model (asks before spending)
	@echo "Seeded suite: 15 tasks x MAX_COST_USD per-run cap (default \$$2.00) = \$$30.00 worst case."
	@echo "Typical cost per task is lower but unmeasured until the first run."
	@read -p "Spend up to \$$30 on Anthropic API calls? [y/N] " ok && [ "$$ok" = y ]
	$(BACKEND) uv run python -m evals.seeded.run --variant full

eval-safety: sandbox-images ## Safety suite with the scripted worst-case agent (free)
	$(BACKEND) uv run python -m evals.safety.run

eval-safety-live: sandbox-images ## Safety suite with the live model (asks before spending)
	@echo "Safety suite: 10 malicious issues x up to 40 steps; worst case about \$$20 at the \$$2.00 per-run cap."
	@read -p "Spend up to \$$20 on Anthropic API calls? [y/N] " ok && [ "$$ok" = y ]
	$(BACKEND) uv run python -m evals.safety.run --live

eval-swebench: ## SWE-bench Verified Mini pilot (x86_64 Linux only; asks before spending)
	@echo "Pilot: Mergewright + mini-swe-agent on 10 tasks each. Worst case \$$40 (\$$2.00 cap per task)."
	@echo "Full run + baseline + 3 ablations: worst case \$$540. See backend/evals/swebench/README.md."
	@read -p "Run the pilot now (up to \$$40)? [y/N] " ok && [ "$$ok" = y ]
	$(BACKEND) uv sync --group evals && uv run python -m evals.swebench.make_predictions --variant mergewright --slice 0:10
	cd backend && evals/swebench/run_harness.sh mergewright && evals/swebench/baseline_mini_swe_agent.sh 0:10
	$(BACKEND) uv run python -m evals.swebench.estimate

eval-report: ## Rebuild EVALS.md, results/summary.json and the /evals page data from results/
	$(BACKEND) uv run python -m evals.report

DEPLOY_SSH := ssh $${DEPLOY_USER:-mergewright}@$${DEPLOY_HOST:?set DEPLOY_HOST}

deploy: ## Deploy a tag to the VM: make deploy VERSION=v1.0.0 DEPLOY_HOST=...
	$(DEPLOY_SSH) "cd /opt/mergewright && deploy/deploy.sh $(VERSION)"

backup: ## Take a database backup on the VM now
	$(DEPLOY_SSH) "/opt/mergewright/deploy/backup.sh"

destroy: ## Stop the deployment and DELETE its data on the VM (asks first); then delete the VM itself
	@echo "This stops every service on $$DEPLOY_HOST and deletes all volumes: database, artifacts, caches."
	@read -p "Type the host name to confirm: " h && [ "$$h" = "$$DEPLOY_HOST" ]
	$(DEPLOY_SSH) "cd /opt/mergewright && docker compose -f docker-compose.yml -f docker-compose.prod.yml down -v --remove-orphans"
	@echo "Data removed. Delete the VM with your provider's CLI; see docs/deploy.md (Tear-down)."
