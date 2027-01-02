#!/usr/bin/env bash
# Brings this installation to a new version: ./update.sh image.tar, or ./update.sh registry.example.com/mubinflow:2
# Never while a till has an open shift. A backup is made first. If the new version does not start, the database and the
# version before come back. --yes: the venue is closed, do not ask.
# --unattended: nobody is there (auto-update.sh): go on only when it is certain that no shift is open.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
stop() { printf '%s\n' "$*" >&2; exit 1; }
new=${1:?Name the new version: a file such as image.tar, or an image}
setting() { sed -n "s/^$1=//p" .env; }

if [ "$(setting MF_NODE_KIND)" = venue ]; then
  # A version from before this question existed cannot be asked.
  busy=$(docker compose exec -T app node apps/api/src/cli.ts busy 2>/dev/null | tail -n 1) || busy=''
  case $busy in
    *'"openShifts":0'*) ;;
    *openShifts*) stop 'A till has an open shift. Close all shifts first. Nothing was changed.' ;;
    *)
      [ "${2:-}" != --unattended ] || stop 'Could not ask whether a till has an open shift. Nothing was changed.'
      echo 'Could not ask whether a till has an open shift. Make sure that all shifts are closed.' >&2
      ;;
  esac
  hour=$(date +%H)
  if [ "${2:-}" != --yes ] && [ "${2:-}" != --unattended ] && { [ "$((10#$hour))" -lt 3 ] || [ "$((10#$hour))" -ge 9 ]; }; then
    read -rp "This stops the server for a minute. Is the venue closed? Type yes to go on: " answer
    [ "$answer" = yes ] || stop 'Nothing was changed.'
  fi
fi

if ! backup=$(./backup.sh | tail -n 1); then stop 'The backup failed, so nothing was changed.'; fi
echo "Backup: $backup"
if [ -f "$new" ]; then
  # A file for a computer without internet also holds the database's and the certificate program's.
  new=$(docker load -q -i "$new" | sed -n 's/^Loaded image: //p' | grep -Ev '^(postgres|caddy):' | head -1)
  [ -n "$new" ] || stop 'This file holds no program'
else
  docker pull -q "$new" || docker image inspect "$new" >/dev/null
fi
old=$(setting MF_IMAGE)
# Put to the test before anything running is touched.
if ! MF_IMAGE=$new docker compose run --rm --no-deps -T migrate; then
  stop "The new version could not prepare the database. $old goes on running."
fi
sed -i "s|^MF_IMAGE=.*|MF_IMAGE=$new|" .env
./install.sh && exit 0

echo "The new version does not start. Going back to $old." >&2
sed -i "s|^MF_IMAGE=.*|MF_IMAGE=$old|" .env
docker compose stop app more
in_backup() { docker compose exec -T backup "$@"; }
# Nothing was sold since the backup, so going back to it loses nothing.
in_backup psql -qd postgres -c 'drop database mubinflow with (force)' \
  -c "create database mubinflow template template0 locale_provider icu icu_locale 'en-US'"
in_backup bash -c 'set -o pipefail
  bash /usr/local/bin/nightly plain "$1" | pg_restore --exit-on-error --no-owner --dbname=mubinflow' _ "$backup"
./install.sh
mkdir -p "$(setting MF_BACKUP_DIR)/status"
docker compose exec -T backup bash -c 'printf "{\"id\":\"%s\",\"kind\":\"update\",\"ok\":false,\"at\":\"%s\",\"detail\":\"taken_back:new\"}\n" "$(cat /proc/sys/kernel/random/uuid)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> /backups/status/status.jsonl'
exit 1
