#!/usr/bin/env bash
# Runs in the backup container. Without arguments: makes one each night at 04:30. With "now": makes one backup.
#
# The database is saved first and the files after it, so every file a record speaks of is there. Files never change
# once stored, so each is copied only once.
set -euo pipefail

backup() {
  local name
  name="mubinflow-$(date +%Y-%m-%d-%H%M%S)${MF_KEY_MARK:+-$MF_KEY_MARK}.dump"
  rm -f /backups/*.partial
  pg_dump --format=custom --file="/backups/$name.partial"
  # A backup that cannot be read back is none.
  pg_restore --file=/dev/null "/backups/$name.partial"
  # Names with a dot are smaller copies of pictures, which the server makes again, or files still being written.
  mkdir -p /backups/files
  (cd /data && find files -type f ! -name '*.*' 2>/dev/null || true) | while read -r file; do
    [ -e "/backups/$file" ] && continue
    mkdir -p "$(dirname "/backups/$file")"
    cp -p "/data/$file" "/backups/$file.partial"
    mv "/backups/$file.partial" "/backups/$file"
  done
  mv "/backups/$name.partial" "/backups/$name"
  find /backups -maxdepth 1 -name 'mubinflow-*.dump' -mtime "+${MF_BACKUP_KEEP_DAYS:-14}" -delete
  echo "$name"
}

# A venue that works with a cloud tells it how the backup went, so that somebody hears of a failed one.
note() {
  psql -qtAc "select operator.note_backup($1)" >/dev/null 2>&1 || true
}

if [ "${1:-}" = now ]; then
  backup
  note true
  exit
fi
while true; do
  at=${MF_BACKUP_AT:-04:30}
  next=$(date -d "$at" +%s)
  now=$(date +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $at" +%s)
  sleep $((next - now))
  # As a program of its own: inside "backup || ..." bash would carry on after an error.
  bash "$0" now || {
    echo 'THE BACKUP FAILED' >&2
    note false
  }
done
