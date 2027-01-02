#!/usr/bin/env bash
# Installs the product the way a customer does, in a folder of its own, and proves that it starts, keeps its data
# through a backup, a lost computer and an update, and does not give away secrets. Needs Docker and the image: first argument.
set -euo pipefail
image=${1:?Name the image to test}
work=$(mktemp -d)
cp "$(dirname "${BASH_SOURCE[0]}")"/{compose.yaml,Caddyfile,*.sh} "$work"
cd "$work"
export MF_PROJECT=mubinflow-test-$$
port=${MF_TEST_PORT:-4180}
url=http://127.0.0.1:$port
clean() {
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker run --rm -v "$work:/work" postgres:16-bookworm rm -rf /work/backups /work/usb >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT
set -E
trap 'echo "  FAILED in line $LINENO: $BASH_COMMAND" >&2' ERR
ok() { echo "  ok: $*"; }
# Reads everything before looking, because "| grep -q" stops the program in front of it.
has() { local all; all=$(cat); [[ $all == *"$1"* ]]; }
fail() { echo "  FAILED: $*" >&2; docker compose logs --tail 30 >&2 || true; exit 1; }
post() { curl -sS --fail-with-body -H 'content-type: application/json' -d "$2" "${@:3}" "$url/api$1"; }
login='{"email":"owner@example.com","password":"correct horse battery"}'
token() { post /identity/login "$login" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p'; }

echo 'Install'
./install.sh --address "$url" --port "$port" --image "$image" >/dev/null || fail 'install.sh'
[ "$(stat -c %a .env)" = 600 ] || fail '.env can be read by others'
[ "$(stat -c %a backups)" = 700 ] || fail 'the backups can be read by others'
ok 'one command, and secrets only the owner can read'
curl -sS "$url/" | has '<div id="root"' || fail 'the screens are not served'
curl -sS "$url/api/health" | has '"node":"venue"' || fail 'health'
ok 'screens and server answer'
post /identity/sign-up '{"companyName":"Palm","ownerName":"Noura","email":"owner@example.com","password":"correct horse battery","language":"en","branch":{"name":"Marina","emirate":"DXB","venueTypes":["restaurant"]}}' >/dev/null || fail 'sign up'
[ -n "$(token)" ] || fail 'sign in'
ok 'a company can sign up and sign in'
docker compose exec -T app sh -c 'env; tr "\0" "\n" < /proc/1/environ' > app.env
has MF_DATABASE_URL < app.env || fail 'could not look at the settings of the app'
has "$(sed -n 's/^MF_ADMIN_PASSWORD=//p' .env)" < app.env && fail 'the app knows the password of the database owner'
[ "$(docker compose exec -T app id -u)" != 0 ] || fail 'the app runs as root'
ok 'the app is not root and does not know the owner of the database'
before=$(docker compose ps -q app)
./install.sh >/dev/null
[ "$before" = "$(docker compose ps -q app)" ] || fail 'installing again replaced the running app'
ok 'installing again changes nothing'

echo 'Backup and a lost computer'
file=$(curl -sS --fail-with-body -H "authorization: Bearer $(token)" -F 'file=@compose.yaml;type=text/plain;filename=a.txt' "$url/api/files?origin=document" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
[ -n "$file" ] || fail 'upload'
name=$(./backup.sh)
ok "made $name"
docker compose down -v >/dev/null 2>&1
./install.sh >/dev/null
[ -z "$(token 2>/dev/null || true)" ] || fail 'the computer was not empty'
./restore.sh "$name" --yes >/dev/null 2>restore.log || { cat restore.log >&2; fail 'restore'; }
session=$(token)
[ -n "$session" ] || fail 'sign in after restoring'
curl -sS --fail-with-body -H "authorization: Bearer $session" "$url/api/files/$file" | cmp -s - compose.yaml || fail 'the file is gone'
ok 'people, passwords and files are back'
[ "$(docker compose exec -T db psql -qtAU mubinflow mubinflow -c "select count(*) from platform.audit where action = 'sync.backup_restored'")" = 1 ] || fail 'the step after restoring did not run'
ok 'invoices go on with a new prefix'
docker compose exec -T db psql -qU mubinflow mubinflow -c "insert into platform.sync_peer (id, company_id, kind, name, state) select gen_random_uuid(), id, 'cloud', 'Cloud', 'live' from identity.company" || fail 'playing a venue that follows a cloud'
linked=$(./backup.sh)
./restore.sh "$linked" --yes >/dev/null 2>&1 && fail 'put a backup back on a venue server that follows a cloud'
[ -n "$(token)" ] || fail 'the server did not go on after refusing'
docker compose exec -T db psql -qU mubinflow mubinflow -c "delete from platform.sync_peer"
ok 'refuses on a server that works together with the cloud'
mv "backups/$name" "backups/mubinflow-2020-01-01-000000-ffffffffffff.dump" 2>/dev/null || docker compose exec -T backup cp "/backups/$name" /backups/mubinflow-2020-01-01-000000-ffffffffffff.dump
./restore.sh mubinflow-2020-01-01-000000-ffffffffffff.dump --yes >/dev/null 2>&1 && fail 'took a backup of another installation'
ok 'refuses the backup of another installation'

echo 'Update'
broken=$image-broken-$$
printf 'FROM %s\nUSER root\nRUN echo "select broken;" > /app/apps/api/migrations/9999_broken.sql\nUSER node\n' "$image" | docker build -q -t "$broken" - >/dev/null
./update.sh "$broken" >/dev/null 2>&1 && fail 'took a broken version'
docker image rm "$broken" >/dev/null
[ -n "$(token)" ] || fail 'the old version stopped'
ok 'a version that cannot start leaves the old one running'
docker tag "$image" "$image-next"
./update.sh "$image-next" >/dev/null 2>update.log || { cat update.log >&2; fail 'update'; }
docker image rm "$image-next" >/dev/null 2>&1 || true
[ -n "$(token)" ] || fail 'sign in after the update'
ok 'updated, and the data is still there'
echo 'All good'
