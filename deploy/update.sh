#!/usr/bin/env bash
# Brings this installation to a new version: ./update.sh image.tar, or ./update.sh registry.example.com/mubinflow:2
# A backup is made first. If the new version cannot start its database step, the old one goes on running.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
new=${1:?Name the new version: a file such as image.tar, or an image}
echo "Backup: $(./backup.sh)"
if [ -f "$new" ]; then
  new=$(docker load -q -i "$new" | sed -n 's/^Loaded image: //p' | head -1)
  [ -n "$new" ] || { echo 'This file holds no program' >&2; exit 1; }
else
  docker pull -q "$new" || docker image inspect "$new" >/dev/null
fi
old=$(sed -n 's/^MF_IMAGE=//p' .env)
# Put to the test before anything running is touched.
if ! MF_IMAGE=$new docker compose run --rm --no-deps -T migrate; then
  echo "The new version could not prepare the database. $old goes on running." >&2
  exit 1
fi
sed -i "s|^MF_IMAGE=.*|MF_IMAGE=$new|" .env
./install.sh
