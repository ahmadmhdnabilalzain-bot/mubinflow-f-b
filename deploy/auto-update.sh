#!/usr/bin/env bash
# Takes a new version at night by itself. Off unless turned on with ./install.sh --auto-update <image>, which asks cron
# to run this each night. Never while a till has an open shift, and with the same way back as ./update.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
setting() { sed -n "s/^$1=//p" .env; }
image=$(setting MF_UPDATE_IMAGE)
[ -n "$image" ] || exit 0
docker pull -q "$image" >/dev/null 2>&1 || true
new=$(docker image inspect -f '{{.Id}}' "$image" 2>/dev/null) || exit 0
running=$(docker inspect -f '{{.Image}}' "$(docker compose ps -q app)")
[ "$new" = "$running" ] && exit 0
./update.sh "$image" --unattended
