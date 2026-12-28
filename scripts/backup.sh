#!/usr/bin/env bash
#
# Backs up the running system. Guide: docs/UZEMELTETES.md
#
#   backup.sh      Create one backup, then delete the expired ones
#
# Settings from the environment:
#   PROJECT_DIR       Deployed directory (default: /srv/apps/formworkflow)
#   BACKUP_DIR        Target directory (default: /var/backups/formworkflow)
#   BACKUP_KEEP_DAYS  Backups older than this are deleted, 0 keeps all (default: 14)
#
# A backup is a directory named by its date. It holds secrets: the .env file,
# and the SAML private key.

set -Eeuo pipefail

PROJECT_DIR="${PROJECT_DIR:-/srv/apps/formworkflow}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/formworkflow}"
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAME_FORMAT='%Y-%m-%d_%H%M%S'
NAME_PATTERN='^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}$'

partial_dir=''

log() { printf '[backup] %s\n' "$*"; }

die() {
  printf '[backup] ERROR: %s\n' "$*" >&2
  exit 1
}

compose() {
  docker compose --project-directory "$PROJECT_DIR" --env-file "$PROJECT_DIR/.env" \
    -f "$PROJECT_DIR/docker-compose.yml" "$@"
}

# Reads a value without sourcing the file, so its content is never executed.
env_value() {
  { grep -E "^[[:space:]]*$1=" "$PROJECT_DIR/.env" || true; } |
    tail -n 1 |
    cut -d= -f2- |
    sed -e 's/\r$//' -e 's/[[:space:]]*$//' -e "s/^[\"']//" -e "s/[\"']$//"
}

cleanup() {
  if [[ -n "$partial_dir" ]]; then
    rm -rf -- "$partial_dir"
    log 'The backup failed, its partial files were removed.' >&2
  fi
}

delete_expired() {
  local cutoff directory name
  [[ "$BACKUP_KEEP_DAYS" != 0 ]] || return 0
  cutoff="$(date -d "-$BACKUP_KEEP_DAYS days" +"$NAME_FORMAT")"
  for directory in "$BACKUP_DIR"/*/; do
    name="$(basename "$directory")"
    # Anything not named by this script is left alone.
    if [[ "$name" =~ $NAME_PATTERN && "$name" < "$cutoff" ]]; then
      log "Deleting the expired backup $name"
      rm -rf -- "${BACKUP_DIR:?}/$name"
    fi
  done
}

[[ "$BACKUP_KEEP_DAYS" =~ ^[0-9]+$ ]] || die "BACKUP_KEEP_DAYS must be a whole number, got: $BACKUP_KEEP_DAYS"
command -v docker >/dev/null 2>&1 || die 'Missing required command: docker'
[[ -r "$PROJECT_DIR/.env" ]] || die "Missing or unreadable file: $PROJECT_DIR/.env"
[[ -r "$PROJECT_DIR/docker-compose.yml" ]] || die "Not a deployed directory: $PROJECT_DIR"

umask 077
mkdir -p "$BACKUP_DIR"
[[ -w "$BACKUP_DIR" ]] || die "The backup directory is not writable: $BACKUP_DIR"

name="$(date +"$NAME_FORMAT")"
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
partial_dir="$BACKUP_DIR/.partial-$name"
mkdir "$partial_dir"

# The database comes first: a file uploaded meanwhile is then only an extra
# file in the backup, not a missing one.
log 'Dumping the database'
# shellcheck disable=SC2016 # The variables belong to the container.
compose exec -T database sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  </dev/null >"$partial_dir/database.dump"
compose exec -T database pg_restore --list <"$partial_dir/database.dump" >/dev/null ||
  die 'The database dump is not readable.'

log 'Archiving the uploaded files'
compose exec -T directus tar -C /directus -czf - uploads extensions </dev/null >"$partial_dir/files.tar.gz"
gzip -t "$partial_dir/files.tar.gz"

log 'Copying the configuration'
cp "$PROJECT_DIR/.env" "$partial_dir/env"
saml_dir="$(env_value SAML_SECRETS_DIR)"
if [[ -n "$saml_dir" && -d "$saml_dir" ]]; then
  tar -C "$saml_dir" -czf "$partial_dir/saml.tar.gz" .
fi

# Only a Git clone knows the commit, the deployed directory has no .git.
if commit="$(git -C "$SOURCE_DIR" rev-parse HEAD 2>/dev/null)"; then
  printf '%s\n' "$commit" >"$partial_dir/commit.txt"
fi

(cd "$partial_dir" && sha256sum -- * >SHA256SUMS)
mv "$partial_dir" "$BACKUP_DIR/$name"
partial_dir=''
log "Backup created: $BACKUP_DIR/$name ($(du -sh "$BACKUP_DIR/$name" | cut -f1))"

delete_expired
