#!/usr/bin/env bash
#
# First-time SSO setup helper. Guide: docs/EGYETEMI-SSO-BEKOTES.md
#
#   sso-setup.sh init <host> [idp-metadata-url]   Create the SP key pair and fetch the IdP metadata
#   sso-setup.sh check [env-file]                 Validate the production configuration, change nothing
#
# SAML_SECRETS_DIR selects the directory for init (default: /etc/formworkflow/saml).
# check reads it from the env file (default env file: /srv/apps/formworkflow/.env).
# The file-based SSO settings are only checked when SAML_ENABLED is on.

set -Eeuo pipefail

DEFAULT_SECRETS_DIR=/etc/formworkflow/saml
DEFAULT_ENV_FILE=/srv/apps/formworkflow/.env
CERT_VALID_DAYS=1095
CERT_WARNING_SECONDS=$((60 * 60 * 24 * 30))

errors=0

log() { printf '[sso-setup] %s\n' "$*"; }
pass() { printf '  ok    %s\n' "$*"; }
warn() { printf '  warn  %s\n' "$*"; }
fail() {
  printf '  FAIL  %s\n' "$*"
  errors=$((errors + 1))
}

usage() {
  sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf '[sso-setup] Missing required command: %s\n' "$1" >&2
    exit 1
  fi
}

# Reads a value without sourcing the file, so its content is never executed.
env_value() {
  { grep -E "^[[:space:]]*$1=" "$ENV_FILE" || true; } |
    tail -n 1 |
    cut -d= -f2- |
    sed -e 's/\r$//' -e 's/[[:space:]]*$//' -e "s/^[\"']//" -e "s/[\"']$//"
}

check_equals() {
  local name="$1" expected="$2" actual
  actual="$(env_value "$name")"
  if [[ "$actual" == "$expected" ]]; then
    pass "$name"
  else
    fail "$name must be $expected (current: ${actual:-empty})"
  fi
}

check_replaced() {
  local name="$1" pattern="$2"
  local value
  value="$(env_value "$name")"
  if [[ -z "$value" || "$value" =~ $pattern ]]; then
    fail "$name still has an empty or sample value"
  else
    pass "$name is set"
  fi
}

check_secret_files() {
  local directory="$1"
  local key="$directory/sp.key" cert="$directory/sp.crt" metadata="$directory/idp-metadata.xml"

  if [[ ! -d "$directory" ]]; then
    fail "SAML_SECRETS_DIR does not exist: $directory (run: sso-setup.sh init)"
    return
  fi

  if [[ -r "$key" && -r "$cert" ]]; then
    if [[ "$(openssl x509 -in "$cert" -noout -pubkey 2>/dev/null)" == "$(openssl pkey -in "$key" -pubout 2>/dev/null)" ]]; then
      pass "SP private key matches the certificate"
    else
      fail "sp.key and sp.crt do not belong together"
    fi

    if ! openssl x509 -in "$cert" -noout -checkend 0 >/dev/null 2>&1; then
      fail "SP certificate has expired"
    elif ! openssl x509 -in "$cert" -noout -checkend "$CERT_WARNING_SECONDS" >/dev/null 2>&1; then
      warn "SP certificate expires within 30 days"
    else
      pass "SP certificate is valid"
    fi
  else
    fail "sp.key or sp.crt is missing or unreadable in $directory"
  fi

  if [[ ! -r "$metadata" ]]; then
    fail "idp-metadata.xml is missing or unreadable in $directory"
    return
  fi

  local entity_count
  entity_count="$({ grep -oE '<([A-Za-z0-9_.-]+:)?EntityDescriptor[[:space:]>]' "$metadata" || true; } | wc -l | tr -d ' ')"
  if [[ "$entity_count" != "1" ]]; then
    fail "idp-metadata.xml must describe exactly one IdP (found: $entity_count entities)"
  elif grep -qiE 'mock-idp|entityID="https?://(localhost|127\.0\.0\.1)' "$metadata"; then
    fail "idp-metadata.xml is the local mock IdP"
  elif ! grep -q 'HTTP-Redirect' "$metadata"; then
    fail "idp-metadata.xml has no HTTP-Redirect SingleSignOnService"
  else
    pass "IdP metadata: $(grep -oE 'entityID="[^"]+"' "$metadata" | head -n 1)"
  fi
}

check_file_based_sso() {
  local acs host jit
  acs="$(env_value SAML_SP_ACS_URL)"

  if [[ "$acs" =~ ^https://([^/]+)/api/auth/saml/acs$ ]]; then
    host="${BASH_REMATCH[1]}"
    pass "SAML_SP_ACS_URL ($host)"
    check_equals SAML_SP_ENTITY_ID "https://$host/api/auth/saml/metadata"
    check_equals SAML_SP_METADATA_URL "https://$host/api/auth/saml/metadata"
    check_equals SAML_FRONTEND_BASE_URL "https://$host"
    check_equals PUBLIC_URL "https://$host/cms"
    check_equals CORS_ORIGIN "https://$host"
  else
    fail "SAML_SP_ACS_URL must look like https://<host>/api/auth/saml/acs (current: ${acs:-empty})"
  fi

  jit="$(env_value SAML_JIT_PROVISIONING)"
  if [[ "$jit" =~ ^(1|true|yes|on)$ ]]; then
    warn "JIT provisioning is on: every IdP-authenticated user gets an account"
  fi

  check_secret_files "$(env_value SAML_SECRETS_DIR)"
}

run_check() {
  ENV_FILE="${1:-$DEFAULT_ENV_FILE}"

  if [[ ! -r "$ENV_FILE" ]]; then
    printf '[sso-setup] Env file is not readable: %s\n' "$ENV_FILE" >&2
    exit 1
  fi

  log "Checking the production configuration in $ENV_FILE"

  check_replaced DIRECTUS_KEY '^replace-with'
  check_replaced DIRECTUS_SECRET '^replace-with'
  check_replaced POSTGRES_PASSWORD '^change-me$'
  check_replaced ADMIN_PASSWORD '^change-me$'

  # ADMIN_EMAIL and ADMIN_PASSWORD are the superadmin's sign-in on the login page.
  local admin_email admin_password
  admin_email="$(env_value ADMIN_EMAIL)"
  admin_password="$(env_value ADMIN_PASSWORD)"
  if [[ -z "$admin_email" || "$admin_email" == *@example.com ]]; then
    fail "ADMIN_EMAIL must be the superadmin's real e-mail address"
  elif [[ "$admin_email" != "${admin_email,,}" ]]; then
    fail "ADMIN_EMAIL must be lower case"
  else
    pass "ADMIN_EMAIL is set"
  fi

  if ((${#admin_password} < 16)); then
    fail "ADMIN_PASSWORD must be at least 16 characters: it signs in the superadmin from the internet"
  else
    pass "ADMIN_PASSWORD is long enough"
  fi

  local saml_enabled
  saml_enabled="$(env_value SAML_ENABLED)"
  if [[ "${saml_enabled,,}" =~ ^(1|true|yes|on)$ ]]; then
    require_command openssl
    check_file_based_sso
  else
    log 'SAML_ENABLED is off: SSO is set up on the admin page, its file-based settings are not checked'
    # With SAML_ENABLED on, docker-compose.sso.yml sets this.
    check_equals PROXY_SESSION_COOKIE_SECURE true
  fi

  if ((errors > 0)); then
    log "Failed with $errors error(s). Nothing was changed."
    exit 1
  fi

  log 'The configuration looks valid.'
}

run_init() {
  local host="${1:-}" metadata_url="${2:-}"
  local directory="${SAML_SECRETS_DIR:-$DEFAULT_SECRETS_DIR}"
  require_command openssl

  if [[ ! "$host" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
    printf '[sso-setup] Expected a public host name, got: %s\n' "${host:-empty}" >&2
    usage
  fi

  umask 077
  mkdir -p "$directory"

  if [[ -s "$directory/sp.key" && -s "$directory/sp.crt" ]]; then
    # Replacing a registered key pair would break the IdP trust without notice.
    log "Keeping the existing SP key pair in $directory"
  elif [[ -e "$directory/sp.key" || -e "$directory/sp.crt" ]]; then
    printf '[sso-setup] Incomplete SP key pair in %s, remove it and run init again.\n' "$directory" >&2
    exit 1
  else
    log "Generating the SP key pair in $directory"
    # Written under temporary names, so a failure never leaves a partial pair.
    # MSYS_NO_PATHCONV stops Git Bash from rewriting the subject into a path.
    MSYS_NO_PATHCONV=1 openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days "$CERT_VALID_DAYS" \
      -subj "/CN=$host" \
      -keyout "$directory/sp.key.tmp" -out "$directory/sp.crt.tmp"
    mv "$directory/sp.key.tmp" "$directory/sp.key"
    mv "$directory/sp.crt.tmp" "$directory/sp.crt"
  fi

  if [[ -n "$metadata_url" ]]; then
    require_command curl
    log "Downloading the IdP metadata from $metadata_url"
    curl --fail --silent --show-error --location --proto '=https' \
      --output "$directory/idp-metadata.xml.tmp" "$metadata_url"
    mv "$directory/idp-metadata.xml.tmp" "$directory/idp-metadata.xml"
  elif [[ ! -e "$directory/idp-metadata.xml" ]]; then
    log "Place the IdP metadata at $directory/idp-metadata.xml"
  fi

  log 'SP certificate fingerprint:'
  openssl x509 -in "$directory/sp.crt" -noout -fingerprint -sha256

  cat <<EOF

Add to the server .env:

SAML_ENABLED=true
SAML_JIT_PROVISIONING=false
SAML_SECRETS_DIR=$directory
SAML_SP_ENTITY_ID=https://$host/api/auth/saml/metadata
SAML_SP_ACS_URL=https://$host/api/auth/saml/acs
SAML_SP_METADATA_URL=https://$host/api/auth/saml/metadata
SAML_FRONTEND_BASE_URL=https://$host
SERVER_NAME=$host
PUBLIC_URL=https://$host/cms
CORS_ORIGIN=https://$host
EOF
}

command_name="${1:-}"
if [[ $# -gt 0 ]]; then
  shift
fi

case "$command_name" in
  init) run_init "$@" ;;
  check) run_check "$@" ;;
  *) usage ;;
esac
