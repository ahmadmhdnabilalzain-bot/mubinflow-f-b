#!/usr/bin/env bash
# Runs in the backup container. Without arguments: each night at 04:30 makes a backup, tries that it can be put back,
# and copies it away from the computer. With "now": does that once.
#
# The database is saved first and the files after it, so every file a record speaks of is there. Files never change
# once stored, so each is copied only once. What happened is written to status/status.jsonl, which the app shows.
set -euo pipefail

# kind, true or false, detail
report() {
  local detail
  detail=$(printf %s "$3" | tr -d '\\"\r' | tr '\n' ' ' | cut -c1-200)
  mkdir -p /backups/status
  printf '{"id":"%s","kind":"%s","ok":%s,"at":"%s","detail":"%s"}\n' \
    "$(cat /proc/sys/kernel/random/uuid)" "$1" "$2" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$detail" \
    >> /backups/status/status.jsonl
  tail -n 500 /backups/status/status.jsonl > /backups/status/status.tmp
  cat /backups/status/status.tmp > /backups/status/status.jsonl
  rm /backups/status/status.tmp
}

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

# Puts the backup into a second database, looks that the records are there, and removes it again.
try_restore() {
  local other=mubinflow_restore_test
  psql -qd postgres -v ON_ERROR_STOP=1 -c "drop database if exists $other with (force)" \
    -c "create database $other template template0 locale_provider icu icu_locale 'en-US'"
  pg_restore --exit-on-error --no-owner --dbname=$other "/backups/$1"
  [ "$(psql -qtAd $other -c 'select count(*) from public.migration')" -gt 0 ]
  psql -qd postgres -c "drop database $other with (force)"
}

# The same format as deploy/box/copy.ts: "openssl enc" with a key from MF_SECRET_KEY.
encrypt() {
  mkdir -p "$(dirname "$2")"
  MF_PASS="mubinflow-copy:$MF_SECRET_KEY" openssl enc -aes-256-cbc -pbkdf2 -md sha256 -iter 100000 -e \
    -pass env:MF_PASS -in "$1" -out "$2.partial"
  mv "$2.partial" "$2"
}

copy_away() {
  # Written by install.sh: without it the drive is not plugged in, and this would fill the computer's own disk.
  [ -e /copy/.mubinflow-copy-here ]
  encrypt "/backups/$1" "/copy/mubinflow-copy/$1.enc"
  (cd /backups && find files -type f ! -name '*.*' 2>/dev/null || true) | while read -r file; do
    [ -e "/copy/mubinflow-copy/$file.enc" ] || encrypt "/backups/$file" "/copy/mubinflow-copy/$file.enc"
  done
  find /copy/mubinflow-copy -maxdepth 1 -name 'mubinflow-*.enc' -mtime "+${MF_BACKUP_KEEP_DAYS:-14}" -delete
}

# A venue that works with a cloud tells it how the backup went, so that somebody hears of a failed one.
note() {
  psql -qtAc "select operator.note_backup($1)" >/dev/null 2>&1 || true
}

# Each step as a program of its own: inside "step || ..." bash would carry on after an error.
round() {
  local name said
  if ! name=$(bash "$0" backup 2>/tmp/said); then
    cat /tmp/said >&2
    report backup false "$(tail -n 1 /tmp/said)"
    note false
    return 1
  fi
  report backup true "$name"
  note true
  if said=$(bash "$0" try "$name" 2>&1); then report restore_test true "$name"; else
    echo "$said" >&2
    report restore_test false "$(echo "$said" | tail -n 1)"
  fi
  if [ -n "${MF_COPY_ENABLED:-}" ]; then
    if said=$(bash "$0" copy "$name" 2>&1); then report copy true "$name"; else
      echo "$said" >&2
      report copy false "$(echo "$said" | tail -n 1)"
    fi
  fi
  echo "$name"
}

case ${1:-} in
  backup) backup; exit ;;
  try) try_restore "$2"; exit ;;
  copy) copy_away "$2"; exit ;;
  now) round; exit ;;
esac
while true; do
  at=${MF_BACKUP_AT:-04:30}
  next=$(date -d "$at" +%s)
  now=$(date +%s)
  [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $at" +%s)
  sleep $((next - now))
  bash "$0" now || echo 'THE BACKUP FAILED' >&2
done
