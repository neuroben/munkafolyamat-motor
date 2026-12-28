#!/usr/bin/env bash
#
# Restores the database and the uploaded files from a backup. Guide: docs/UZEMELTETES.md
#
#   restore.sh <backup-directory> [--yes]
#
#   --yes   Do not ask for confirmation
#
# PROJECT_DIR selects the deployed directory (default: /srv/apps/formworkflow).
#
# The application is stopped and stays stopped: scripts/deploy-prod.sh starts it.
# The current database is kept as <name>_before_restore. Uploaded files missing
# from the backup are kept too. The .env file and the SAML keys are not touched.

set -Eeuo pipefail

PROJECT_DIR="${PROJECT_DIR:-/srv/apps/formworkflow}"
SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

backup=''
confirmed=false

log() { printf '[restore] %s\n' "$*"; }

die() {
  printf '[restore] ERROR: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '3,7p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

# The compose file comes from the clone, so a new server can be restored before
# its first deploy, and a new PostgreSQL version starts with the new image.
compose() {
  docker compose --project-directory "$PROJECT_DIR" --env-file "$PROJECT_DIR/.env" \
    -f "$SOURCE_DIR/docker-compose.yml" "$@"
}

# Runs a shell command in the database container, which knows POSTGRES_USER and POSTGRES_DB.
in_database() {
  compose exec -T database sh -c "$1"
}

for argument in "$@"; do
  case "$argument" in
    --yes) confirmed=true ;;
    -*) usage ;;
    *)
      [[ -z "$backup" ]] || usage
      backup="$argument"
      ;;
  esac
done
[[ -n "$backup" ]] || usage

command -v docker >/dev/null 2>&1 || die 'Missing required command: docker'
[[ -r "$PROJECT_DIR/.env" ]] || die "Missing or unreadable file: $PROJECT_DIR/.env. On a new server copy it from the backup (env)."
for file in database.dump files.tar.gz SHA256SUMS; do
  [[ -r "$backup/$file" ]] || die "Not a complete backup, missing or unreadable: $backup/$file"
done

log 'Checking the backup'
(cd "$backup" && sha256sum --check --quiet SHA256SUMS) || die 'The backup is damaged. Nothing was changed.'

if [[ "$confirmed" == false ]]; then
  printf 'This stops the application in %s and replaces its database with the backup %s.\n' "$PROJECT_DIR" "$(basename "$backup")"
  read -r -p 'Type "yes" to continue: ' answer || answer=''
  [[ "$answer" == yes ]] || die 'Cancelled. Nothing was changed.'
fi

mkdir -p "$PROJECT_DIR/backend/uploads" "$PROJECT_DIR/backend/extensions" "$PROJECT_DIR/backend/data"

log 'Stopping the application'
compose stop edge-nginx frontend api directus
compose up -d --wait --wait-timeout 240 database cache

# Restored under a temporary name: a failure leaves the current database as it is.
log 'Restoring the database'
# shellcheck disable=SC2016 # The variables belong to the container.
in_database 'dropdb --if-exists -U "$POSTGRES_USER" --maintenance-db=postgres "${POSTGRES_DB}_restoring" &&
  createdb -U "$POSTGRES_USER" --maintenance-db=postgres --template=template0 "${POSTGRES_DB}_restoring"' </dev/null
# shellcheck disable=SC2016
in_database 'exec pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB}_restoring" --no-owner --exit-on-error' \
  <"$backup/database.dump" ||
  die 'The database could not be restored, the current one is unchanged. Start the application again with scripts/deploy-prod.sh.'

# The search path is a setting of the database itself, the dump does not contain it.
# shellcheck disable=SC2016
in_database 'exec psql -q -v ON_ERROR_STOP=1 -v db="$POSTGRES_DB" -v restoring="${POSTGRES_DB}_restoring" -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
ALTER DATABASE :"restoring" SET search_path FROM CURRENT;
SQL
# shellcheck disable=SC2016
in_database 'exec psql -q -v ON_ERROR_STOP=1 -v db="$POSTGRES_DB" -v restoring="${POSTGRES_DB}_restoring" -v before="${POSTGRES_DB}_before_restore" -U "$POSTGRES_USER" -d postgres' <<'SQL'
DROP DATABASE IF EXISTS :"before";
BEGIN;
ALTER DATABASE :"db" RENAME TO :"before";
ALTER DATABASE :"restoring" RENAME TO :"db";
COMMIT;
SQL

# As root, so the files get back the owner stored in the archive.
log 'Restoring the uploaded files'
compose run --rm --no-deps -T --user root --entrypoint tar directus -C /directus -xzpf - <"$backup/files.tar.gz"

# The cache describes the previous database. Everyone has to sign in again.
log 'Clearing the cache and the sessions'
compose exec -T cache redis-cli FLUSHALL </dev/null >/dev/null

log 'The data is restored, the application is stopped.'
if [[ -r "$backup/commit.txt" ]]; then
  log "The backup was made with commit $(<"$backup/commit.txt")"
fi
log 'Start the application with: bash scripts/deploy-prod.sh'
