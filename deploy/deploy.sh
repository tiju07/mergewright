#!/usr/bin/env bash
# Roll out a tagged version on the VM (run as the deploy user from /opt/mergewright).
#   deploy/deploy.sh v1.2.0
set -euo pipefail
VERSION="${1:?usage: deploy.sh <version>}"
cd "$(dirname "$0")/.."
test -f .env || { echo ".env is missing"; exit 1; }
git fetch --tags --quiet && git checkout --quiet "$VERSION"
export VERSION
PREFIX="${IMAGE_PREFIX:-ghcr.io/tiju07/mergewright}"
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml)
"${COMPOSE[@]}" pull --quiet web api worker migrate pypi-proxy
# Sandbox base images: the worker starts sandboxes from these local tags.
for lang in python node; do
  docker pull --quiet "$PREFIX-sandbox-$lang:$VERSION"
  docker tag "$PREFIX-sandbox-$lang:$VERSION" "mergewright-sandbox-$lang:latest"
done
"${COMPOSE[@]}" up -d --wait --remove-orphans
docker image prune -f --filter "until=168h" >/dev/null
echo "Deployed $VERSION"
