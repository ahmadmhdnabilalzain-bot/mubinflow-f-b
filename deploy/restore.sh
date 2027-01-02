#!/usr/bin/env bash
# Puts a backup back: ./restore.sh mubinflow-2027-01-31-043000-0123456789ab.dump
# On a new computer: copy this folder with its .env and backups there, run ./install.sh, then this.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
stop() { printf '%s\n' "$*" >&2; exit 1; }
set -a; . ./.env; set +a
name=$(basename "${1:?Name the backup, for example mubinflow-2027-01-31-043000-0123456789ab.dump}")
[ -f "$MF_BACKUP_DIR/$name" ] || stop "There is no $name in $MF_BACKUP_DIR"
case $name in
  *"-$MF_KEY_MARK.dump") ;;
  *) stop 'This backup belongs to another installation. Put the .env file of that installation here first.' ;;
esac
if [ "${2:-}" != --yes ]; then
  read -rp "Everything entered after this backup will be gone. Type yes to go on: " answer
  [ "$answer" = yes ] || stop 'Nothing was changed.'
fi
in_backup() { docker compose exec -T backup "$@"; }

docker compose up -d db backup
echo "Saving what is there now: $(in_backup bash /usr/local/bin/nightly now)"
docker compose stop app more
# Into a second database first. The present one goes only when the backup was read completely.
# Sorting as the app's own database does (apps/api/src/platform/migrate.ts), also if this server was made without it.
in_backup psql -qd postgres -c 'drop database if exists mubinflow_restore with (force)' \
  -c "create database mubinflow_restore template template0 locale_provider icu icu_locale 'en-US'"
in_backup bash -c 'set -o pipefail
  bash /usr/local/bin/nightly plain "$1" | pg_restore --exit-on-error --no-owner --dbname=mubinflow_restore' _ "$name"
if [ "$(in_backup psql -qtAd mubinflow_restore -c "select count(*) from platform.sync_peer where kind = 'cloud' and revoked_at is null")" != 0 ]; then
  in_backup psql -qd postgres -c 'drop database mubinflow_restore with (force)'
  ./install.sh >/dev/null
  stop 'This server works together with the cloud, which has everything. Nothing was changed. On a new computer, run
./install.sh --cloud <address of the cloud> and connect it there under Settings, Venue servers: "The computer is lost or broken".'
fi
in_backup psql -qd postgres -c 'drop database mubinflow with (force)' -c 'alter database mubinflow_restore rename to mubinflow'
# The unpacked files are readable, so they go even when copying them fails.
trap 'in_backup rm -rf /backups/restore-files' EXIT
in_backup bash /usr/local/bin/nightly unpack
docker compose run --rm --no-deps -T --user root --cap-add CHOWN --cap-add DAC_OVERRIDE \
  -v "$(realpath "$MF_BACKUP_DIR")/restore-files:/from:ro" --entrypoint sh app \
  -c 'mkdir -p /data/files && cp -rn /from/. /data/files/ && chown -R node:node /data'
in_backup rm -rf /backups/restore-files
docker compose run --rm --no-deps -T migrate
docker compose run --rm --no-deps -T app node apps/api/src/cli.ts restored
./install.sh
