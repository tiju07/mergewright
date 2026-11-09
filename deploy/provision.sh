#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 24.04 x86_64 VM (run as root on the VM).
#   INSTALL_GVISOR=1 REPO_URL=https://github.com/tiju07/patchpilot.git bash provision.sh
set -euo pipefail

REPO_URL="${REPO_URL:?set REPO_URL}"
APP_DIR=/opt/patchpilot
DEPLOY_USER=patchpilot

apt-get update
apt-get install -y ca-certificates curl git ufw openssl
# Docker Engine from Docker's apt repository.
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

if [ "${INSTALL_GVISOR:-0}" = "1" ]; then
  # Optional second isolation layer for sandboxes: set SANDBOX_RUNTIME=runsc in .env afterwards.
  curl -fsSL https://gvisor.dev/archive.key | gpg --dearmor -o /usr/share/keyrings/gvisor-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/gvisor-archive-keyring.gpg] https://storage.googleapis.com/gvisor/releases release main" \
    > /etc/apt/sources.list.d/gvisor.list
  apt-get update && apt-get install -y runsc
  runsc install && systemctl restart docker
fi

# Firewall: SSH and the web only. Postgres, Redis, S3 and Jaeger are never published.
ufw default deny incoming
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

id -u "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash --groups docker "$DEPLOY_USER"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone "$REPO_URL" "$APP_DIR"
fi
mkdir -p "$APP_DIR/secrets" /var/backups/patchpilot
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR" /var/backups/patchpilot
chmod 700 "$APP_DIR/secrets"

# Nightly database backup at 03:17, kept for 14 days.
cat > /etc/cron.d/patchpilot-backup <<CRON
17 3 * * * $DEPLOY_USER $APP_DIR/deploy/backup.sh >> /var/log/patchpilot-backup.log 2>&1
CRON

echo "Next: copy .env (chmod 600) and secrets/app.pem to $APP_DIR, then run deploy/deploy.sh <version> as $DEPLOY_USER."
