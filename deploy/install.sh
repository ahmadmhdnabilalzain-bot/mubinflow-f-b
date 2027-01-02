#!/usr/bin/env bash
# Installs MubinFlow F&B on this computer. Run it again at any time: it keeps what is there.
#
#   ./install.sh                                    a server in the venue, for every device on its network
#   ./install.sh --cloud https://app.example.com    the same, and it works together with this cloud
#   ./install.sh --domain app.example.com           a server on the internet, with https
#
# Other choices: --address http://192.168.1.10 (what devices type), --port 8080, --image name, --backups /mnt/usb
# A copy away from this computer: --copy /mnt/usb
# New versions at night by itself, off unless asked for: --auto-update registry.example.com/mubinflow:stable
# https for phones in a venue: --https-name palm-marina.duckdns.org --https-token <token>
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

profiles='' provider='' ip='' address='' port='' domain='' cloud='' image='' backups='' copy='' https_name='' https_token='' auto_update=''
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || stop "$1 needs a value"
  case $1 in
    --address) address=${2%/} ;;
    --port) port=$2 ;;
    --domain) domain=$2 ;;
    --cloud) cloud=${2%/} ;;
    --image) image=$2 ;;
    --backups) backups=$2 ;;
    --copy) copy=$2 ;;
    --https-name) https_name=$2 ;;
    --https-token) https_token=$2 ;;
    --auto-update) auto_update=$2 ;;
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
    ip=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p') || ip=''
    if [ -n "$https_name" ]; then
      [ -n "$https_token" ] || stop '--https-name needs --https-token'
      address="https://$https_name" profiles=https-venue
      provider=cloudflare
      [[ $https_name == *.duckdns.org ]] && provider=duckdns
    fi
    if [ -z "$address" ]; then
      address="http://${ip:-localhost}"
      [ "$listen" = 80 ] || address="$address:$listen"
    fi
    # With a name of its own, or a cloud that may give it one, devices come through the front door, which also speaks
    # https. The app itself is then reached by this computer only.
    if [ -n "$https_name$cloud" ]; then listen=127.0.0.1:8080 profiles=https-venue; fi
  fi
  # Is the disk under the database encrypted? yes, no, or nothing where that cannot be told.
  disk=''
  device=$(findmnt -no SOURCE --target /var/lib/docker 2>/dev/null | sed 's/\[.*//' || true)
  if [ -b "$device" ] && chain=$(lsblk -nso TYPE "$device" 2>/dev/null); then
    if printf '%s' "$chain" | grep -qw crypt; then disk=yes; else disk=no; fi
  fi
  [ "$disk" = yes ] || say 'Encrypt the disk of this computer (or the volume at your host): the database itself is not. docs/INSTALL.md says how.'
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
COMPOSE_PROFILES=${domain:+https}${profiles:-}
MF_HTTPS_NAME=$https_name
MF_HTTPS_PROVIDER=${provider:-}
MF_HTTPS_TOKEN=$https_token
MF_LAN_ADDRESS=${ip:-}
MF_HTTP_PORT=${port:-80}
MF_PROXIES=${profiles:+1}
MF_COPY_DIR=$copy
MF_DISK_ENCRYPTED=$disk
MF_UPDATE_IMAGE=$auto_update
MF_IMAGE=${image:-mubinflow}
MF_BACKUP_DIR=${backups:-./backups}
MF_SECRET_KEY=$key
MF_KEY_MARK=$(printf %s "$key" | sha256sum | cut -c1-12)
MF_APP_PASSWORD=$(random 24)
MF_ADMIN_PASSWORD=$(random 24)
SETTINGS
  )
  mv .env.new .env
elif [ -n "$address$port$domain$cloud$image$backups$copy$https_name$https_token$auto_update" ]; then
  stop 'Already installed. Change .env in this folder, then run ./install.sh without choices.'
fi

# Backups hold guests, staff and sales. The folder is for whoever installed, and closed to every other account here.
backup_dir=$(sed -n 's/^MF_BACKUP_DIR=//p' .env)
[ -d "$backup_dir" ] || mkdir -p "$backup_dir"
chmod 700 "$backup_dir" 2>/dev/null || say "Close $backup_dir to other users of this computer: it holds backups."

# Marks the drive or folder, so that a backup is never "copied" into an empty mount point on this disk.
copy_dir=$(sed -n 's/^MF_COPY_DIR=//p' .env)
if [ -n "$copy_dir" ] && [ -n "$copy" ]; then
  [ -d "$copy_dir" ] || stop "There is no folder $copy_dir"
  touch "$copy_dir/.mubinflow-copy-here"
fi
# The backup container writes what happened here, and the app reads it. An older installation may have a folder only root
# can write in: Docker then makes this one.
mkdir -p "$backup_dir/status" 2>/dev/null || true

say 'Starting...'
# MF_PULL=never: this computer has no internet, and everything it needs came in image.tar.
if ! docker compose up -d --quiet-pull --pull "${MF_PULL:-missing}"; then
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
# Only when asked for: cron then looks for a new version each night.
if [ -n "$auto_update" ]; then
  if command -v crontab >/dev/null; then
    (crontab -l 2>/dev/null | grep -v 'auto-update.sh' || true
      echo "10 5 * * * $PWD/auto-update.sh >>$PWD/auto-update.log 2>&1") | crontab -
  else
    say "This computer has no cron. Run $PWD/auto-update.sh each night to take new versions."
  fi
fi

say ''
say "Ready. Open $(sed -n 's/^MF_PUBLIC_URL=//p' .env) on any device."
say "Backups are made every night in $(sed -n 's/^MF_BACKUP_DIR=//p' .env). Keep a copy of them, and of the file .env, on another device."
