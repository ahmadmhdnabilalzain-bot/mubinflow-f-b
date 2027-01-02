#!/usr/bin/env bash
# Installs MubinFlow F&B on this computer. Run it again at any time: it keeps what is there.
#
#   ./install.sh                                    a server in the venue, for every device on its network
#   ./install.sh --cloud https://app.example.com    the same, and it works together with this cloud
#   ./install.sh --domain app.example.com           a server on the internet, with https
#
# Other choices: --address http://192.168.1.10 (what devices type), --port 8080, --image name, --backups /mnt/usb
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

address='' port='' domain='' cloud='' image='' backups=''
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || stop "$1 needs a value"
  case $1 in
    --address) address=${2%/} ;;
    --port) port=$2 ;;
    --domain) domain=$2 ;;
    --cloud) cloud=${2%/} ;;
    --image) image=$2 ;;
    --backups) backups=$2 ;;
    *) stop "Unknown choice: $1" ;;
  esac
  shift 2
done

docker compose version >/dev/null 2>&1 || stop 'Docker is missing. Install it first: https://docs.docker.com/engine/install/'
docker info >/dev/null 2>&1 || stop 'Docker is not running, or you may not use it. Try again with sudo.'

[ -f image.tar ] && { say 'Loading the program...'; docker load -q -i image.tar; }

random() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }
if [ ! -f .env ]; then
  key=$(random 32)
  if [ -n "$domain" ]; then
    kind=cloud address="https://$domain" listen="127.0.0.1:${port:-8080}"
  else
    kind=venue listen=${port:-80}
    if [ -z "$address" ]; then
      ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
      address="http://${ip:-localhost}"
      [ "$listen" = 80 ] || address="$address:$listen"
    fi
  fi
  (
    umask 077
    cat > .env.new <<SETTINGS
# Made by install.sh. Keep a copy of this file somewhere safe: without MF_SECRET_KEY, allergies, bank details and
# two-step sign-in in a backup cannot be read by anyone.
MF_NODE_KIND=$kind
MF_PUBLIC_URL=$address
MF_LISTEN=$listen
MF_CLOUD_URL=$cloud
MF_DOMAIN=$domain
COMPOSE_PROFILES=${domain:+https}
MF_IMAGE=${image:-mubinflow}
MF_BACKUP_DIR=${backups:-./backups}
MF_SECRET_KEY=$key
MF_KEY_MARK=$(printf %s "$key" | sha256sum | cut -c1-12)
MF_APP_PASSWORD=$(random 24)
MF_ADMIN_PASSWORD=$(random 24)
SETTINGS
  )
  mv .env.new .env
elif [ -n "$address$port$domain$cloud$image$backups" ]; then
  stop 'Already installed. Change .env in this folder, then run ./install.sh without choices.'
fi

# Backups hold guests, staff and sales. The folder is for whoever installed, and closed to every other account here.
backup_dir=$(sed -n 's/^MF_BACKUP_DIR=//p' .env)
[ -d "$backup_dir" ] || mkdir -p "$backup_dir"
chmod 700 "$backup_dir" 2>/dev/null || say "Close $backup_dir to other users of this computer: it holds backups."

say 'Starting...'
if ! docker compose up -d --quiet-pull; then
  docker compose logs --tail 20 migrate app >&2
  stop 'It did not start. The lines above say why.'
fi
for _ in $(seq 90); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q app)")" = healthy ] && ready=1 && break
  sleep 1
done
if [ -z "${ready:-}" ]; then
  docker compose logs --tail 20 app >&2
  stop 'It started but does not answer. The lines above say why.'
fi
say ''
say "Ready. Open $(sed -n 's/^MF_PUBLIC_URL=//p' .env) on any device."
say "Backups are made every night in $(sed -n 's/^MF_BACKUP_DIR=//p' .env). Keep a copy of them, and of the file .env, on another device."
