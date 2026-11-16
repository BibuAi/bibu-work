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
DOCKER_GUARD_TOKEN=$(rand)
RUNNER_ID=e2e
RUNNER_LABELS=cloud
RUNNER_SCREEN=true
CORE_RUNNER_PORT=3315
BOX_SUBNET_POOL=10.214.0.0/16
BIBU_NET_PREFIX=10.215
BIBU_DATA_VOLUME=bibu-e2e-data
LOG_LEVEL=info
ENV

compose() { docker compose --env-file "$envfile" -f docker-compose.yml -f tests/e2e/compose.e2e.yml "$@"; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then compose logs --no-color --tail=200 core runner docker-guard egress-list mock-llm || true; fi
  if [ "${E2E_KEEP:-0}" != "1" ]; then
    docker ps -a --format '{{.ID}} {{.Label "bibu.runner"}}' | awk '$2 ~ /^e2e/ {print $1}' | xargs -r docker rm -f >/dev/null 2>&1 || true
    docker ps -aq --filter label=com.docker.compose.project=bibu-e2e | xargs -r docker rm -f >/dev/null 2>&1 || true
    docker network ls --format '{{.ID}} {{.Label "bibu.runner"}}' | awk '$2 ~ /^e2e/ {print $1}' | xargs -r docker network rm >/dev/null 2>&1 || true
    compose down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT

if [ "${E2E_BUILD:-1}" = "1" ]; then compose --profile screen build migrate runner web egress-list box-image box-desktop-image; fi
compose up -d --wait --wait-timeout 300 postgres mock-llm greenmail lan-bait core docker-guard egress-list egress-open runner web
echo "E2E_ENV_FILE=$envfile" >&2
E2E_ENV_FILE="$envfile" E2E_BASE_URL="http://localhost:$port" npx vitest run tests/e2e "$@"
