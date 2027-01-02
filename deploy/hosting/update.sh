#!/usr/bin/env bash
# A new version with the doors open: ./hosting/update.sh <image>
# The new version prepares the database while the old one goes on serving, a second copy of it takes over, the first is
# replaced, and the second goes away. Only for versions whose database steps the old version can live with, which is
# the rule of this product (new columns have a default or allow empty). docs/HOSTING.md says when not to use it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
stop() { printf '%s\n' "$*" >&2; exit 1; }
new=${1:?Name the new version: a file such as image.tar, or an image}
setting() { sed -n "s/^$1=//p" .env; }
old=$(setting MF_IMAGE)

backup=$(./backup.sh | tail -n 1) || stop 'The backup failed, so nothing was changed.'
echo "Backup: $backup"
if [ -f "$new" ]; then
  new=$(docker load -q -i "$new" | sed -n 's/^Loaded image: //p' | grep -Ev '^(postgres|caddy):' | head -1)
  [ -n "$new" ] || stop 'This file holds no program'
else
  docker pull -q "$new" >/dev/null 2>&1 || docker image inspect "$new" >/dev/null || stop "There is no image $new"
fi
if ! MF_IMAGE=$new docker compose run --rm --no-deps -T migrate; then
  stop "The new version could not prepare the database. $old goes on serving."
fi

# Every container of a service, of which the extra processes have several.
healthy() {
  for _ in $(seq 90); do
    state=$(docker compose ps -q "$1" | xargs -r docker inspect -f '{{.State.Health.Status}}' 2>/dev/null | sort -u)
    [ "$state" = healthy ] && return 0
    sleep 1
  done
  return 1
}
away() { docker compose --profile rolling rm -sfv app2 >/dev/null 2>&1 || true; }

MF_IMAGE=$new docker compose --profile rolling up -d --no-deps app2 >/dev/null
if ! healthy app2; then
  docker compose --profile rolling logs --tail 20 app2 >&2
  away
  stop "The new version does not start. $old goes on serving; nobody noticed."
fi
sed -i "s|^MF_IMAGE=.*|MF_IMAGE=$new|" .env
docker compose up -d --no-deps app >/dev/null
if ! healthy app; then
  # The second copy is serving. Put the first back to what worked.
  sed -i "s|^MF_IMAGE=.*|MF_IMAGE=$old|" .env
  docker compose up -d --no-deps app >/dev/null
  healthy app && away
  stop "The new version did not come up a second time. $old is serving again."
fi
# The extra processes change while the stand-in still serves beside the first.
extra=$(setting MF_EXTRA_APPS)
if [[ $extra == [1-9]* ]]; then
  docker compose up -d --no-deps more >/dev/null
  healthy more || echo 'The extra processes did not come up. The first serves alone: docker compose logs more' >&2
fi
away
# The others follow: they serve nobody's requests.
others='bridge backup'
[[ $(setting COMPOSE_PROFILES) != *ship* ]] || others="$others ship"
# shellcheck disable=SC2086
docker compose up -d --no-deps $others >/dev/null
echo "Now serving $new. To go back: ./hosting/update.sh $old"
