#!/usr/bin/env bash
# The hosted cloud on this machine, updated while four tills sell: ./deploy/hosting/test.sh <image> [extra processes]
# Fails when a single sale is refused, or when the books do not hold exactly what was sold. Needs Docker and ports 80
# and 443.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
repo=$PWD
image=${1:?Name the image}
extra=${2:-0}
work=$(mktemp -d)
export MF_PROJECT=mfhost-$$ MF_EXTRA_APPS=$extra
cleanup() {
  (cd "$work/deploy" && docker compose --profile rolling --profile https down -v >/dev/null 2>&1) || true
  docker image rm "$image-next" >/dev/null 2>&1 || true
  rm -rf "$work" 2>/dev/null || true
}
trap cleanup EXIT
cp -r deploy "$work/deploy"
printf 'FROM %s\nLABEL mf.version=next\n' "$image" | docker build -q -t "$image-next" - >/dev/null
cd "$work/deploy"
./hosting/setup.sh --domain localhost --image "$image" >"$work/setup.log" 2>&1 || { cat "$work/setup.log" >&2; exit 1; }
[ "$extra" = 0 ] || docker compose up -d >/dev/null 2>&1
# The certificate Caddy made for this machine, so that the drill checks it like any other.
for _ in $(seq 30); do
  docker compose exec -T https cat /data/caddy/pki/authorities/local/root.crt >"$work/root.crt" 2>/dev/null && break
  sleep 1
done
for _ in $(seq 30); do curl -sf --cacert "$work/root.crt" https://localhost/api/ready >/dev/null && break; sleep 1; done

(cd "$repo" && NODE_EXTRA_CA_CERTS="$work/root.crt" node scripts/hosting-sales.ts https://localhost "$work/stop") >"$work/sales.json" &
sales=$!
sleep 8
kill -0 "$sales" 2>/dev/null || { echo "FAILED: the tills are not selling" >&2; exit 1; }
./hosting/update.sh "$image-next"
sleep 8
touch "$work/stop"
wait "$sales" || { echo "FAILED: the tills could not be set up or stopped working" >&2; exit 1; }
cat "$work/sales.json"
docker compose ps --format '{{.Service}} {{.Image}} {{.Status}}'

field() { node -e "console.log(JSON.parse(require('fs').readFileSync('$work/sales.json'))['$1'])"; }
count() { docker compose exec -T db psql -U mubinflow -d mubinflow -Atc "$1"; }
sold=$(field sold) company=$(field companyId)
invoices=$(count "select count(*) from tax.invoice where company_id = '$company'")
taken=$(count "select count(*) from payments.payment where company_id = '$company'")
echo "sold $sold, invoices $invoices, payments $taken, extra processes $extra"
[ "$(field refused)" = 0 ] || { echo 'FAILED: a sale was refused' >&2; exit 1; }
[ "$sold" -gt 0 ] && [ "$invoices" = "$sold" ] && [ "$taken" = "$sold" ] || { echo 'FAILED: books and sales differ' >&2; exit 1; }
echo 'All good'
