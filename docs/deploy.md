# Deploying

One x86_64 VM runs everything with Docker Compose: Caddy with automatic HTTPS, the API, the web app,
the worker (and its sandboxes), Postgres, Redis, object storage, the package proxies and tracing.
Tagging a release builds images in CI and rolls them out over SSH.

> Nothing in this repository creates cloud resources. Every step below is run by you.

## 1. Create the VM

- Ubuntu 24.04, **x86_64**, at least 4 vCPU and 16 GB RAM (two concurrent runs at the default
  sandbox limits of 2 CPUs / 4 GB each), 80 GB disk; 150 GB if it will also run SWE-bench.
- A DNS `A` record for your subdomain (e.g. `patchpilot.example.com`) pointing at the VM.
- SSH access with a key. Then, on the VM as root:

```bash
curl -fsSLO https://raw.githubusercontent.com/tiju07/patchpilot/main/deploy/provision.sh
REPO_URL=https://github.com/tiju07/patchpilot.git INSTALL_GVISOR=1 bash provision.sh
```

This installs Docker (and optionally gVisor), opens only 22/80/443, creates the `patchpilot` user,
clones the repo to `/opt/patchpilot` and installs the nightly backup cron job.

## 2. Production GitHub App

Same settings as [github-app-setup.md](github-app-setup.md), except:

| Field | Value |
|---|---|
| Homepage URL | `https://patchpilot.example.com` |
| Callback URL | `https://patchpilot.example.com/api/auth/github/callback` |
| Webhook URL | `https://patchpilot.example.com/github/webhook` |
| Where can it be installed | Any account |

## 3. Configure the VM

As `patchpilot` in `/opt/patchpilot`: create `.env` from `.env.example` (`chmod 600 .env`) and set
at least `SITE_ADDRESS=patchpilot.example.com`, `PUBLIC_BASE_URL=https://patchpilot.example.com`,
the GitHub App values, `SESSION_SECRET`, `ANTHROPIC_API_KEY`, new random `S3_*` credentials,
`PUBLIC_DEMO_REPO`, and `SANDBOX_RUNTIME=runsc` if gVisor is installed. Copy the app's private key to
`secrets/app.pem` (`chmod 600`).

## 4. CI deploy

In the GitHub repository settings:

- **Variables:** `DEPLOY_HOST`, `PUBLIC_BASE_URL`, `INSTALL_URL`
  (`https://github.com/apps/<slug>/installations/new`), optionally `PRODUCT_NAME`.
- **Secrets** (environment `production`): `DEPLOY_SSH_KEY` (a key authorised for `patchpilot` on
  the VM) and `DEPLOY_KNOWN_HOSTS` (`ssh-keyscan <host>` output).
- Make the GHCR packages readable by the VM (public, or `docker login ghcr.io` on the VM).

Then `git tag v1.0.0 && git push --tags`. The `deploy` workflow builds amd64 images, pushes them to
GHCR and runs `deploy/deploy.sh v1.0.0` on the VM. To deploy by hand:
`make deploy VERSION=v1.0.0 DEPLOY_HOST=...`.

## Backups

`deploy/backup.sh` runs nightly at 03:17 UTC: `pg_dump` to `/var/backups/patchpilot`, 14 days
retained, and an off-site copy when `BACKUP_S3_*` is set. Restore:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres \
  pg_restore -U patchpilot -d patchpilot --clean < /var/backups/patchpilot/patchpilot-<stamp>.dump
```

## Tear-down

1. `make destroy DEPLOY_HOST=...` stops everything and deletes the volumes (asks for confirmation).
2. Delete the VM, its disk and any snapshots with your provider's console or CLI, e.g.
   `hcloud server delete <name>`, `gcloud compute instances delete <name>`,
   `aws ec2 terminate-instances --instance-ids <id>` or `doctl compute droplet delete <name>`.
3. Remove the DNS record, delete the GitHub App (or its webhook) and revoke the deploy key.
