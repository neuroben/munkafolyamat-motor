#!/usr/bin/env bash

set -Eeuo pipefail

PROJECT_DIR="${PROJECT_DIR:-/srv/apps/formworkflow}"
SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_ARGS=(--env-file "$PROJECT_DIR/.env" -f "$PROJECT_DIR/docker-compose.yml")

log() {
  printf '[deploy] %s\n' "$*"
}

require_command() {
  local command_name="$1"

  if ! command -v "$command_name" >/dev/null 2>&1; then
    printf '[deploy] Missing required command: %s\n' "$command_name" >&2
    exit 1
  fi
}

ensure_dir() {
  local directory_path="$1"

  mkdir -p "$directory_path"
}

require_command docker
require_command rsync

if [[ ! -f "$SOURCE_DIR/docker-compose.yml" ]]; then
  printf '[deploy] Source directory does not look like the repository root: %s\n' "$SOURCE_DIR" >&2
  exit 1
fi

ensure_dir "$PROJECT_DIR"
ensure_dir "$PROJECT_DIR/backend/uploads"
ensure_dir "$PROJECT_DIR/backend/extensions"
ensure_dir "$PROJECT_DIR/backend/data"
ensure_dir "$PROJECT_DIR/.runtime"

if [[ ! -f "$PROJECT_DIR/.env" ]]; then
  printf '[deploy] Missing server environment file: %s/.env\n' "$PROJECT_DIR" >&2
  exit 1
fi

if [[ ! -r "$PROJECT_DIR/.env" ]]; then
  printf '[deploy] Server environment file is not readable by %s: %s/.env\n' "$(id -un)" "$PROJECT_DIR" >&2
  exit 1
fi

saml_enabled="$(
  { grep -E '^[[:space:]]*SAML_ENABLED=' "$PROJECT_DIR/.env" || true; } |
    tail -n 1 |
    cut -d= -f2- |
    tr -d "\"' \r" |
    tr '[:upper:]' '[:lower:]'
)"

# Runs before the sync, so an invalid configuration leaves the live stack untouched.
log "Validating the server configuration"
bash "$SOURCE_DIR/scripts/sso-setup.sh" check "$PROJECT_DIR/.env"

if [[ "$saml_enabled" =~ ^(1|true|yes|on)$ ]]; then
  COMPOSE_ARGS+=(-f "$PROJECT_DIR/docker-compose.sso.yml")
fi

log "Syncing workspace into $PROJECT_DIR"
rsync \
  -a \
  --no-owner \
  --no-group \
  --no-perms \
  --omit-dir-times \
  --delete \
  --human-readable \
  --exclude '/.env' \
  --exclude '/.git/' \
  --exclude '/.runtime/' \
  --exclude 'backend/uploads/' \
  --exclude 'backend/extensions/' \
  --exclude 'backend/data/' \
  "$SOURCE_DIR"/ \
  "$PROJECT_DIR"/

log "Validating compose configuration"
docker compose "${COMPOSE_ARGS[@]}" config -q

log "Removing mock SSO services if they exist"
docker compose "${COMPOSE_ARGS[@]}" --profile saml-mock rm -s -f mock-idp uni-sp

log "Starting stateful dependencies"
docker compose "${COMPOSE_ARGS[@]}" up -d database cache

log "Building and deploying application services"
docker compose "${COMPOSE_ARGS[@]}" up -d --build directus api frontend edge-nginx

log "Current compose status"
docker compose "${COMPOSE_ARGS[@]}" ps
