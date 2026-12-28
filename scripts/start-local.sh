#!/usr/bin/env bash
#
# Full local dev stack with a single command, on Linux.
# The Windows counterpart is scripts/start-local.ps1. Guide: docs/FEJLESZTOI-KORNYEZET.md
#
#   start-local.sh [--fresh] [--skip-frontend] [--skip-backend]
#
#   --fresh           Recreate the database and cache containers. The database files are kept.
#   --skip-frontend   Start everything except Vite. The API keeps running in the background.
#   --skip-backend    Start everything except the host API (requires an API elsewhere).
#
# Docker runs only the infrastructure. The API (tsx watch) and the frontend
# (Vite) run on the host, so no image rebuild is needed while developing.
# The `api` and `frontend` compose services are never started here: edge-nginx
# proxies to the host processes (see docker-compose.dev.yml).

set -Eeuo pipefail

VITE_PORT=5173
MIN_NODE_MAJOR=24

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
RUNTIME_DIR="$ROOT_DIR/.runtime"
ENV_FILE="$ROOT_DIR/.env"
BACKEND_PID_FILE="$RUNTIME_DIR/backend.pid"

fresh=false
skip_frontend=false
skip_backend=false
backend_pid=''

log() { printf '[start-local] %s\n' "$*"; }

die() {
  printf '[start-local] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() { sed -n '3,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "Required command is not available: $1"
}

compose() {
  docker compose -f "$ROOT_DIR/docker-compose.yml" -f "$ROOT_DIR/docker-compose.dev.yml" "$@"
}

# Reads a value without sourcing the file, so its content is never executed.
env_value() {
  local key="$1" default="${2:-}" value
  value="$(
    { grep -E "^[[:space:]]*${key}[[:space:]]*=" "$ENV_FILE" || true; } |
      tail -n 1 |
      cut -d= -f2- |
      sed -e 's/\r$//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e "s/^[\"']//" -e "s/[\"']$//"
  )"
  printf '%s' "${value:-$default}"
}

listener_pids() {
  ss -H -ltnp "sport = :$1" | { grep -oE 'pid=[0-9]+' || true; } | cut -d= -f2 | sort -u
}

port_in_use() {
  [[ -n "$(ss -H -ltn "sport = :$1")" ]]
}

wait_for_free_port() {
  local port="$1" attempt
  for ((attempt = 0; attempt < 20; attempt++)); do
    port_in_use "$port" || return 0
    sleep 0.25
  done
  return 1
}

free_dev_port() {
  local port="$1" owner="$2" pid
  port_in_use "$port" || return 0

  local pids
  pids="$(listener_pids "$port")"
  # ss shows the process only when it belongs to the current user.
  [[ -n "$pids" ]] || die "Port $port ($owner) is used by another user's process. Stop it first: sudo ss -ltnp 'sport = :$port'"

  for pid in $pids; do
    log "Port $port is occupied by $(ps -o comm= -p "$pid" || true) (PID $pid). Stopping it for $owner."
    kill -TERM "$pid" 2>/dev/null || true
  done

  if ! wait_for_free_port "$port"; then
    for pid in $pids; do
      kill -KILL "$pid" 2>/dev/null || true
    done
    wait_for_free_port "$port" || die "Port $port is still occupied after stopping its processes ($owner)."
  fi
}

# The API runs in its own session, so its whole process group is stopped at once.
stop_process_group() {
  local pid="$1" attempt
  kill -TERM -- "-$pid" 2>/dev/null || return 0
  for ((attempt = 0; attempt < 20; attempt++)); do
    kill -0 -- "-$pid" 2>/dev/null || return 0
    sleep 0.25
  done
  kill -KILL -- "-$pid" 2>/dev/null || true
}

# An API left behind by --skip-frontend: its watcher would restart the server
# if only the process on the port was stopped.
stop_previous_backend() {
  local pid
  [[ -f "$BACKEND_PID_FILE" ]] || return 0
  pid="$(<"$BACKEND_PID_FILE")"
  # The working directory check protects against a reused process id.
  if [[ "$pid" =~ ^[0-9]+$ && "$(readlink "/proc/$pid/cwd" || true)" == "$BACKEND_DIR" ]]; then
    log "Stopping the API dev server of the previous run (PID $pid)"
    stop_process_group "$pid"
  fi
  rm -f "$BACKEND_PID_FILE"
}

cleanup() {
  local exit_code=$?
  trap - EXIT
  # A second Ctrl+C must not interrupt the cleanup.
  trap '' INT TERM HUP
  if [[ -n "$backend_pid" ]]; then
    log 'Shutting down the API dev server (Docker services keep running)'
    stop_process_group "$backend_pid"
    rm -f "$BACKEND_PID_FILE"
  fi
  exit "$exit_code"
}

check_http() {
  local url="$1" attempts="${2:-10}" attempt
  for ((attempt = 1; attempt <= attempts; attempt++)); do
    if curl -fsSL --max-time 15 -o /dev/null "$url" 2>/dev/null; then
      log "Smoke check passed: $url"
      return 0
    fi
    if ((attempt < attempts)); then
      sleep 5
    fi
  done
  return 1
}

check_sso_enabled() {
  local url="$1" attempt config
  for ((attempt = 1; attempt <= 10; attempt++)); do
    config="$(curl -fsSL --max-time 15 "$url" 2>/dev/null || true)"
    if [[ "$config" =~ \"ssoEnabled\"[[:space:]]*:[[:space:]]*true ]]; then
      log "Smoke check passed: SSO enabled ($url)"
      return 0
    fi
    sleep 5
  done
  return 1
}

check_node_version() {
  local version
  version="$(node -p 'process.versions.node')"
  ((${version%%.*} >= MIN_NODE_MAJOR)) || die "Node.js $MIN_NODE_MAJOR or newer is required, found $version."
}

# Docker would create a root-owned directory in place of a missing key file.
check_certificates() {
  local file
  for file in mock-idp/cert/server.key mock-idp/cert/server.crt backend/.certs-saml/sp.key backend/.certs-saml/sp.crt; do
    [[ -f "$ROOT_DIR/$file" ]] || die "Missing certificate file: $file. Create the key pairs first: docs/FEJLESZTOI-KORNYEZET.md, step 2."
  done
}

install_dependencies() {
  local directory="$1"
  if [[ ! -d "$directory/node_modules" ]]; then
    log "$(basename "$directory")/node_modules is missing, running npm ci"
    npm --prefix "$directory" ci
  fi
}

run_schema_migration() {
  local container_id exit_code
  log 'Building the schema migrator'
  compose build directus-bootstrap

  log 'Applying the version-controlled Directus schema and indexes'
  compose up -d --force-recreate --no-deps directus-bootstrap
  container_id="$(compose ps --all -q directus-bootstrap)"
  [[ -n "$container_id" ]] || die 'The directus-bootstrap container was not created.'

  exit_code="$(timeout 180 docker wait "$container_id")" || die 'Timed out waiting for directus-bootstrap to finish.'
  if [[ "$exit_code" != 0 ]]; then
    compose logs directus-bootstrap
    die "The schema migration failed with exit code $exit_code."
  fi
}

start_backend() {
  local name
  # The backend reads plain process.env (no dotenv), so every value it needs on
  # the host is passed explicitly. Hostnames point at the published container
  # ports (see docker-compose.dev.yml).
  local backend_env=(
    "PORT=$api_port"
    "DIRECTUS_URL=http://localhost:$directus_port"
    "FILES_UPSTREAM=http://localhost:$directus_port"
    "PROXY_REDIS_URL=redis://localhost:$(env_value REDIS_PORT 6379)"
    "DIRECTUS_ADMIN_EMAIL=$(env_value ADMIN_EMAIL)"
    "DIRECTUS_ADMIN_PASSWORD=$(env_value ADMIN_PASSWORD)"
    "SUPERADMIN_EMAIL=$(env_value ADMIN_EMAIL)"
    "SUPERADMIN_PASSWORD=$(env_value ADMIN_PASSWORD)"
    "CORS_ORIGIN=http://localhost:$edge_port,http://localhost:$VITE_PORT"
    "WORKFLOW_FILE_STAGING_TTL_SECONDS=$(env_value WORKFLOW_FILE_STAGING_TTL_SECONDS 86400)"
  )
  for name in DIRECTUS_TOKEN ADMIN_ALLOWLIST_EMAILS \
    SAML_ENABLED SAML_SP_ENTITY_ID SAML_SP_ACS_URL SAML_SP_METADATA_URL \
    SAML_IDP_METADATA_PATH SAML_SP_PRIVATE_KEY_PATH SAML_SP_CERT_PATH \
    SAML_JIT_PROVISIONING SAML_FRONTEND_BASE_URL; do
    backend_env+=("$name=$(env_value "$name")")
  done

  log "Starting API dev server on port $api_port (logs: .runtime/backend.log and backend-error.log)"
  # A separate session: Ctrl+C reaches only Vite, the API is stopped by cleanup.
  (
    cd "$BACKEND_DIR"
    export "${backend_env[@]}"
    exec setsid npm run dev </dev/null >"$RUNTIME_DIR/backend.log" 2>"$RUNTIME_DIR/backend-error.log"
  ) &
  backend_pid=$!
  printf '%s\n' "$backend_pid" >"$BACKEND_PID_FILE"

  log 'Waiting for the API dev server to become healthy'
  check_http "http://127.0.0.1:$api_port/api/healthz" 24 ||
    die 'The API dev server did not become healthy. See .runtime/backend.log and .runtime/backend-error.log.'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --fresh) fresh=true ;;
    --skip-frontend) skip_frontend=true ;;
    --skip-backend) skip_backend=true ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      printf '[start-local] Unknown option: %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

[[ "$(uname -s)" == Linux ]] || die 'This script runs on Linux. On Windows use scripts/start-local.ps1.'

for command_name in docker curl ss setsid timeout; do
  require_command "$command_name"
done
if [[ "$skip_frontend" == false || "$skip_backend" == false ]]; then
  require_command node
  require_command npm
  check_node_version
fi
docker info >/dev/null 2>&1 || die 'Docker is not reachable. Start the Docker service, and make sure your user may use it (docker group).'

cd "$ROOT_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
  log '.env not found, copying from .env.example - review secrets before production use'
  cp "$ROOT_DIR/.env.example" "$ENV_FILE"
fi

api_port="$(env_value API_DEV_PORT 8081)"
directus_port="$(env_value DIRECTUS_PORT 8055)"
mock_idp_port="$(env_value MOCK_IDP_PORT 8089)"
edge_port="$(env_value EDGE_BIND_PORT 8088)"
edge_host="$(env_value EDGE_BIND_HOST 127.0.0.1)"
if [[ "$edge_host" == 0.0.0.0 ]]; then
  edge_host=127.0.0.1
fi
edge_base="http://$edge_host:$edge_port"
# The SAML addresses in .env.example use localhost, and cookies do not cross to 127.0.0.1.
app_url="http://${edge_host/#127.0.0.1/localhost}:$edge_port/"

saml_enabled=false
if [[ "$(env_value SAML_ENABLED false)" =~ ^([Tt][Rr][Uu][Ee]|1|[Yy][Ee][Ss]|[Oo][Nn])$ ]]; then
  saml_enabled=true
  check_certificates
elif [[ "$skip_backend" == false ]]; then
  die 'SAML_ENABLED=true is required in .env: SSO is the only login, locally through the mock IdP.'
fi

# Created here, because Docker would create the missing bind mounts as root.
mkdir -p "$RUNTIME_DIR" "$BACKEND_DIR/uploads" "$BACKEND_DIR/extensions" "$BACKEND_DIR/data"

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

if [[ "$skip_backend" == false ]]; then
  stop_previous_backend
  free_dev_port "$api_port" 'API dev server'
  install_dependencies "$BACKEND_DIR"
fi
if [[ "$skip_frontend" == false ]]; then
  free_dev_port "$VITE_PORT" 'Vite dev server'
  install_dependencies "$FRONTEND_DIR"
fi

log 'Validating Compose configuration'
compose config -q

# Dev mode runs the API and the frontend on the host, so stale containers from
# the image-based flow must not keep running.
log 'Removing stale api/frontend containers if they exist'
compose rm -s -f api frontend

recreate_args=()
if [[ "$fresh" == true ]]; then
  log 'Fresh mode: recreating database and cache containers (database files are kept)'
  recreate_args=(--force-recreate)
else
  log 'Starting database and cache (volumes are kept)'
fi
compose up -d "${recreate_args[@]}" --no-deps --wait --wait-timeout 240 database cache

log 'Starting Directus'
compose up -d --no-deps --wait --wait-timeout 300 directus
compose exec -T directus test -w /directus/uploads </dev/null ||
  die 'Directus (uid 1000) cannot write backend/uploads. Fix it with: sudo chown -R 1000:1000 backend/uploads'

run_schema_migration

if [[ "$saml_enabled" == true ]]; then
  log 'Starting SAML mock IdP (saml-mock profile) for SSO login'
  compose --profile saml-mock up -d --no-deps --wait --wait-timeout 240 mock-idp uni-sp
fi

if [[ "$skip_backend" == false ]]; then
  start_backend
fi

log 'Starting edge Nginx'
compose up -d --force-recreate --no-deps --wait --wait-timeout 240 edge-nginx

log 'Running smoke checks through edge Nginx'
check_http "$edge_base/healthz" || die "Smoke check failed for $edge_base/healthz."
if [[ "$skip_backend" == false ]]; then
  check_http "$edge_base/api/healthz" ||
    die "The edge-nginx container cannot reach the API on host port $api_port. A host firewall usually causes this: docs/FEJLESZTOI-KORNYEZET.md, troubleshooting."
fi
check_http "$edge_base/cms/server/ping" || die "Smoke check failed for $edge_base/cms/server/ping."
if [[ "$saml_enabled" == true ]]; then
  mock_idp_url="http://127.0.0.1:$mock_idp_port/simplesaml/saml2/idp/metadata.php"
  check_http "$mock_idp_url" || die "Smoke check failed for $mock_idp_url."
  if [[ "$skip_backend" == false ]]; then
    check_sso_enabled "$edge_base/api/auth/config" ||
      die 'The API does not report ssoEnabled=true. Check the SAML_* values in .env.'
  fi
fi

if [[ "$skip_frontend" == true ]]; then
  log 'Stack is up (frontend was skipped).'
  log 'Start the frontend manually:'
  log '    cd frontend'
  log "    npm run dev -- --host 0.0.0.0 --port $VITE_PORT --strictPort"
  log "Then open: $app_url"
  if [[ -n "$backend_pid" ]]; then
    log "Stop the API dev server with: kill -- -$backend_pid"
    backend_pid=''
  fi
  log 'Stop the Docker services with: docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock down'
  exit 0
fi

log "The app is at $app_url - starting Vite on 0.0.0.0:$VITE_PORT"
log 'Press Ctrl+C to stop Vite and the API dev server (Docker services keep running).'
cd "$FRONTEND_DIR"
npm run dev -- --host 0.0.0.0 --port "$VITE_PORT" --strictPort
