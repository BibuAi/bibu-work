#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

port="${E2E_PORT:-3310}"
work="$(mktemp -d)"
envfile="$work/e2e.env"
rand() { openssl rand -hex 24; }
cat > "$envfile" <<ENV
COMPOSE_PROFILES=
WEB_PORT=$port
POSTGRES_USER=bibu
POSTGRES_PASSWORD=$(rand)
POSTGRES_DB=bibu
DB_OWNER_PASSWORD=$(rand)
DB_APP_PASSWORD=$(rand)
DB_SYSTEM_PASSWORD=$(rand)
BETTER_AUTH_SECRET=$(rand)
RUNNER_TOKEN=$(rand)
BIBU_DATA_VOLUME=bibu-e2e-data
LOG_LEVEL=info
ENV

compose() { docker compose --env-file "$envfile" -f docker-compose.yml -f tests/e2e/compose.e2e.yml "$@"; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then compose logs --no-color --tail=200 core runner mock-llm || true; fi
  if [ "${E2E_KEEP:-0}" != "1" ]; then
    docker ps -aq --filter label=bibu.runner=e2e | xargs -r docker rm -f >/dev/null 2>&1 || true
    compose down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

if [ "${E2E_BUILD:-1}" = "1" ]; then compose build core runner web; fi
docker image inspect bibuwork-box:latest >/dev/null 2>&1 || docker build -t bibuwork-box:latest box
compose up -d --wait --wait-timeout 300 postgres mock-llm core runner web
E2E_BASE_URL="http://localhost:$port" npx vitest run tests/e2e "$@"
