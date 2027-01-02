#!/usr/bin/env bash
# Turns a new server into the cloud: ./hosting/setup.sh --domain app.example.com --image <image>
# Run from the folder deploy, on a machine in a UAE region with Docker. Creates nothing anywhere else.
# Object storage for backups: set MF_S3_ENDPOINT, MF_S3_REGION, MF_S3_BUCKET, MF_S3_ACCESS_KEY and MF_S3_SECRET_KEY
# in the environment when running this, or add them to .env later and run ./hosting/setup.sh again.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
stop() { printf '%s\n' "$*" >&2; exit 1; }
domain='' image=''
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] || stop "$1 needs a value"
  case $1 in
    --domain) domain=$2 ;;
    --image) image=$2 ;;
    *) stop "Unknown choice: $1" ;;
  esac
  shift 2
done

if [ ! -f .env ]; then
  [ -n "$domain" ] && [ -n "$image" ] || stop 'Give --domain and --image'
  ./install.sh --domain "$domain" ${image:+--image "$image"}
fi
set_line() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
set_line COMPOSE_FILE compose.yaml:hosting/compose.yaml
profiles=https
for name in MF_S3_ENDPOINT MF_S3_REGION MF_S3_BUCKET MF_S3_ACCESS_KEY MF_S3_SECRET_KEY MF_S3_PREFIX \
  MF_VENUE_DOMAIN MF_VENUE_DNS_TOKEN; do
  [ -z "${!name:-}" ] || set_line "$name" "${!name}"
done
if grep -q '^MF_S3_ENDPOINT=.' .env; then profiles=https,ship; fi
# Extra processes, for more than about 30 busy branches: one for each spare processor (docs/PERFORMANCE.md).
[ -z "${MF_EXTRA_APPS:-}" ] || set_line MF_EXTRA_APPS "$MF_EXTRA_APPS"
if grep -q '^MF_EXTRA_APPS=[1-9]' .env; then
  set_line MF_HOSTING_CADDYFILE ./hosting/Caddyfile.processes
else
  set_line MF_HOSTING_CADDYFILE ./hosting/Caddyfile
fi
# On a replacement machine .env is brought along and install.sh has not run: the folder is still to be made.
backups=$(sed -n 's/^MF_BACKUP_DIR=//p' .env)
mkdir -p "$backups/status" && chmod 700 "$backups" 2>/dev/null || true
set_line COMPOSE_PROFILES "$profiles"
docker compose up -d --quiet-pull --remove-orphans
echo "Running at https://$(sed -n 's/^MF_DOMAIN=//p' .env) once the name points here."
echo 'Now make your own console account:'
echo '  docker compose exec app node apps/api/src/cli.ts operator-owner <email> <name>'
grep -q '^MF_S3_ENDPOINT=.' .env || echo 'Backups stay on this machine until object storage is set.'
