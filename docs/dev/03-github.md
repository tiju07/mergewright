# 3. GitHub integration (`backend/app/github/`)

| File | Owns |
|---|---|
| `app_auth.py` | `GitHubApp`: app JWT → installation tokens (cached), githubkit clients, the global HTTP transport hook |
| `webhooks.py` | `POST /github/webhook` (fast path) and `handle_event` (worker side): installs, triggers, stop, review follow-ups |
| `permissions.py` | `can_write`, `repo_role`, `is_bot` |
| `comments.py` | every comment the app posts, with untrusted text neutralised |
| `labels.py` | creates the `agent:attempt` label on install |
| `prs.py` | git clone/apply/commit/push outside the sandbox; PR body; Haiku summary; draft PR creation |
| `oauth.py` | dashboard sign-in (`/api/auth/github/login`, `/callback`, `/logout`) |

Related: `app/auth.py` (sessions, CSRF, which repos a user can see).

## Authentication to GitHub

- **App → installation token.** `GitHubApp.installation_token(id)` signs an app JWT (githubkit's
  `AppAuthStrategy`) and exchanges it for an installation token. Tokens are cached per installation
  until 5 minutes before expiry, with a per-installation `asyncio.Lock` so concurrent callers don't
  mint twice. `forget()` drops a token when an installation is deleted.
- **Clients.** githubkit (`GitHub(...)`), with `auto_retry=False` so errors surface immediately.
  githubkit, Anthropic and OpenAI all use **`httpx2`** (not `httpx`).
- **One transport switch.** `set_http_transport()` swaps the HTTP transport for *every* outbound
  GitHub call (REST via `GitHubApp`, OAuth, user repo listing). Tests point it at the in-process fake
  GitHub (`httpx2.ASGITransport`).
- `get_github_app()` raises `GitHubNotConfiguredError` without credentials; the worker catches that at
  startup and runs without GitHub (handlers then fail with a clear error), so the stack boots before
  the App exists.

## Webhook fast path (`receive`)

1. 503 if `GITHUB_WEBHOOK_SECRET` isn't set.
2. HMAC-SHA256 of the **raw body**, `hmac.compare_digest` against `X-Hub-Signature-256` → 401.
3. Dedupe: `SET gh:delivery:<X-GitHub-Delivery> NX EX 7d` in Redis; a repeat returns
   `{"status":"duplicate"}`.
4. Unhandled event types → `{"status":"ignored"}`.
5. Enqueue `process_webhook(event, raw_body)` with `_job_id=wh:<delivery>` (arq dedupes too) → 202.

No database or GitHub calls happen here, so the response is fast and GitHub never times out.

## Event handling (`handle_event`, runs in the worker)

| Event | Behaviour |
|---|---|
| `installation` created / suspend / unsuspend / deleted | upsert or delete the installation and its repos; on create, label each repo |
| `installation_repositories` added / removed | upsert/delete repos; label new ones |
| `issues.labeled` with `TRIGGER_LABEL` (not on a PR) | `_trigger(..., LABEL)`; `agent:hard` label picks the hard model |
| `issue_comment.created` with `/agent attempt [--hard]` | `_trigger(..., COMMENT)` (ignored on PRs) |
| `issue_comment.created` with `/agent stop` | `_stop`: permission check, set the cancel flag, comment |
| `pull_request_review.submitted`, `changes_requested`, branch `mergewright/issue-N-…` | `_trigger(..., REVIEW)` with `head_branch` + `pr_number`: a follow-up run on the same branch |

Before any of that, bot senders (`type == Bot`, `…[bot]`, our own slug) are ignored, as are comments
`performed_via_github_app` by our app id. That prevents the app triggering itself.

### `_trigger` in order

1. Upsert installation/repo from the payload (handles events that arrive before the install event).
2. Installation suspended → ignore. Repo disabled → "disabled" comment.
3. `can_write`: the collaborator permission API's `role_name` must be admin, maintain or write.
   Otherwise comment "only runs for collaborators with write access".
4. Daily cap: `spent_today(installation)` (sum of today's run costs, UTC) ≥
   `INSTALLATION_DAILY_BUDGET_USD` → comment.
5. Model: `LLM_MODEL_HARD` if hard, else `LLM_MODEL_AGENT`; in replay mode, the label
   `recorded replay (no LLM)` (never claim a model that didn't run).
6. `create_run`: inserts a `queued` row. A **partial unique index** on `(repo_id, issue_number)` for
   active statuses makes the second of two simultaneous triggers fail with `IntegrityError` → "already
   working" comment with a link to the existing run.
7. Post the "on it" comment (its id is stored as `status_comment_id`), enqueue `execute_run`, publish
   `status: queued`.

## Comments (`comments.py`)

All app text lives here so the voice is consistent. Anything derived from untrusted input (paths,
failure reasons, logins) goes through `code()`: wrapped in a code span with backticks and newlines
neutralised, so it can't inject Markdown, links or @-mentions.

## Git and pull requests (`prs.py`), all outside the sandbox

- `git()` runs git with a minimal environment. When a token is needed it's passed via
  `GIT_CONFIG_COUNT/KEY_0/VALUE_0` as an `http.extraHeader` (Basic `x-access-token:<token>`) for that
  one command, so it's **never written to `.git/config`** and never visible to the sandbox, which
  receives this clone. Errors are redacted of the token.
- `clone()`: shallow (`--depth 200`) clone of the default branch (or the PR head for follow-ups) from
  `GITHUB_GIT_URL` (tests use `file://` bare repos).
- `commit_and_push()`: `git apply --index` the agent's patch on the host clone (git refuses paths
  outside the work tree or into `.git`; the scanner already blocked binaries and symlinks), commit as
  `mergewright[bot]` with `--no-verify`, push to `refs/heads/<branch>`.
- `llm_narrative()`: Haiku writes "Summary / Root cause / Changes" from the agent's own summary and the
  diff (both marked untrusted). Any failure, refusal or malformed output falls back to the agent's
  text, so a PR is never blocked by the summariser.
- `render_pr_body()`: narrative + files table + test evidence (repro, baseline vs after) + steps, cost,
  time, model, trajectory link + `Fixes #N` + a "draft opened by an automated agent" footer.
- `open_draft_pr()`: `draft: true`, always.

## Dashboard sign-in (`oauth.py` + `app/auth.py`)

GitHub App **user-to-server** OAuth:

1. `/api/auth/github/login?next=/runs`: random `state` stored in Redis for 10 min with a sanitised
   `next` (same-site relative paths only), redirect to `<GITHUB_WEB_PUBLIC_URL>/login/oauth/authorize`.
2. `/callback`: `GETDEL` the state (mismatch → error page), exchange the code, fetch `/user`, upsert
   `users`, create a **server-side session**: the GitHub access + refresh tokens live in Redis under
   `session:<random id>`; the cookie `pp_session` holds only that id, signed with `SESSION_SECRET`
   (`itsdangerous`). Cookie: HttpOnly, SameSite=Lax, Secure under HTTPS.
3. `optional_session` refreshes the GitHub token with the refresh token a minute before expiry.
4. `/logout` is a POST requiring the CSRF header.

OAuth errors redirect to `/signin/error?reason=…`; the frontend explains each reason.

**Who can see what** (`accessible_repo_ids`): the user's token lists `/user/installations` and each
installation's repositories; the id set is cached in Redis for 10 minutes. Every runs/repos query is
filtered by it ([04-runs-api.md](04-runs-api.md)).

**CSRF**: all mutating endpoints depend on `require_csrf_header`, which needs
`X-Requested-With: mergewright`. Browsers only send custom headers cross-origin after a CORS preflight,
which this API never grants. The frontend's API client adds it automatically.
