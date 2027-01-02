#!/usr/bin/env bash
# Installs the product the way a customer does, in a folder of its own, and proves that it starts, keeps its data
# through a backup, a lost computer and an update, and does not give away secrets. Needs Docker and the image: first argument.
set -euo pipefail
image=${1:?Name the image to test}
work=$(mktemp -d)
cp "$(dirname "${BASH_SOURCE[0]}")"/{compose.yaml,Caddyfile,*.sh} "$work"
mkdir "$work/box"
cp "$(dirname "${BASH_SOURCE[0]}")/box/totals.sql" "$work/box"
cd "$work"
export MF_PROJECT=mubinflow-test-$$
port=${MF_TEST_PORT:-4180}
url=http://127.0.0.1:$port
clean() {
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  docker run --rm -v "$work:/work" postgres:16-bookworm rm -rf /work/backups /work/usb >/dev/null 2>&1 || true
  docker image rm "$image-broken-$$" "$image-dead-$$" "$image-auto-$$" >/dev/null 2>&1 || true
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
mkdir usb
./install.sh --address "$url" --port "$port" --image "$image" --copy "$work/usb" >/dev/null || fail 'install.sh'
[ "$(stat -c %a .env)" = 600 ] || fail '.env can be read by others'
[ "$(stat -c %a backups)" = 700 ] || fail 'the backups can be read by others'
ok 'one command, and secrets only the owner can read'
curl -sS "$url/" | has '<div id="root"' || fail 'the screens are not served'
curl -sS "$url/api/health" | has '"node":"venue"' || fail 'health'
ok 'screens and server answer'
sorts() { [ "$(docker compose exec -T db psql -qtAU mubinflow mubinflow -c "select datlocprovider from pg_database where datname = 'mubinflow'")" = i ]; }
sorts || fail 'the database does not sort with ICU'
post /identity/sign-up '{"companyName":"Palm","ownerName":"Noura","email":"owner@example.com","password":"correct horse battery","language":"en","branch":{"name":"Marina","emirate":"DXB","venueTypes":["restaurant"]}}' >/dev/null || fail 'sign up'
[ -n "$(token)" ] || fail 'sign in'
ok 'a company can sign up and sign in'
for _ in $(seq 60); do
  paired=$(docker compose exec -T db psql -qtAU mubinflow mubinflow -c "select count(*) from identity.device where kind = 'bridge' and name = 'This computer' and paired_at is not null")
  [ "$paired" = 1 ] && break
  sleep 2
done
[ "$paired" = 1 ] || { docker compose logs --tail 20 bridge >&2; fail 'the server did not connect its own bridge'; }
ok 'the server is also the printing computer, without anybody typing a code'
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
name=$(./backup.sh | tail -n 1)
ok "made $name"
for kind in backup restore_test copy; do
  grep -q "\"kind\":\"$kind\",\"ok\":true" backups/status/status.jsonl || fail "no good $kind in the status"
done
[ "$(head -c 8 "usb/mubinflow-copy/$name.enc")" = Salted__ ] || fail 'the copy is not encrypted'
ok 'the backup was tried by putting it back, and copied away encrypted'
[ "$(head -c 8 "backups/$name")" = Salted__ ] || fail 'the backup on the computer is not encrypted'
[ -z "$(find backups/files -type f ! -name '*.enc')" ] || fail 'a stored file is in the backup folder unencrypted'
ok 'the backup on the computer is encrypted too'
for _ in $(seq 40); do
  health=$(curl -sS -H "authorization: Bearer $(token)" "$url/api/upkeep/health")
  [[ $health == *'"key":"restore_test","level":"ok"'* ]] && break
  sleep 1
done
[[ $health == *'"key":"backup","level":"ok"'* ]] || fail "the health page does not show the backup: $health"
[[ $health == *'"key":"copy","level":"ok"'* ]] || fail 'the health page does not show the copy'
ok 'the health page shows the backup, its test and the copy'
said=$(./drill.sh "$name") || fail "the restore drill: $said"
[[ $said == *PASSED* && $said == *'rows.identity.company'* && $said == *'ledger.debit_fils'* ]] || fail "the drill report: $said"
grep -q '"kind":"drill","ok":true' backups/status/status.jsonl || fail 'no good drill in the status'
docker compose exec -T backup bash -c 'ls /backups/drills/drill-*.txt' >/dev/null || fail 'no report was kept'
[[ $(docker compose exec -T db psql -qtAU mubinflow postgres -c "select count(*) from pg_database where datname = 'mubinflow_drill'") == 0 ]] || fail 'the drill left its database behind'
ok 'the restore drill put the backup back beside the running one and every total matched'
# The same backup, with one figure changed in what was written down when it was made.
forged=mubinflow-2000-01-01-000000-${name##*-}
docker compose exec -T backup bash -c 'set -e
  export MF_PASS="mubinflow-copy:$MF_SECRET_KEY"
  c="openssl enc -aes-256-cbc -pbkdf2 -md sha256 -iter 100000 -pass env:MF_PASS"
  cp "/backups/$1" "/backups/$2"
  $c -d -in "/backups/$1.totals" | sed "s/^rows.identity.company|1$/rows.identity.company|2/" | $c -e -out "/backups/$2.totals"' _ "$name" "$forged"
./drill.sh "$forged" >drill.log 2>&1 && fail 'the drill passed although a figure differs'
grep -q 'rows.identity.company.*DIFFERS' drill.log || { cat drill.log >&2; fail 'the drill did not say what differs'; }
docker compose exec -T backup rm "/backups/$forged" "/backups/$forged.totals"
./drill.sh >/dev/null || fail 'the drill of the newest backup'
ok 'a drill that finds a difference fails and says which'
# An unplugged drive leaves an empty folder behind, without the mark that install.sh wrote on it.
mv usb/.mubinflow-copy-here mark
./backup.sh >/dev/null
tail -n 1 backups/status/status.jsonl | has '"kind":"copy","ok":false' || fail 'copied into an empty mount point'
mv mark usb/.mubinflow-copy-here
ok 'says when the drive is not there'
docker compose down -v >/dev/null 2>&1
./install.sh >/dev/null
[ -z "$(token 2>/dev/null || true)" ] || fail 'the computer was not empty'
./restore.sh "$name" --yes >/dev/null 2>restore.log || { cat restore.log >&2; fail 'restore'; }
session=$(token)
[ -n "$session" ] || fail 'sign in after restoring'
curl -sS --fail-with-body -H "authorization: Bearer $session" "$url/api/files/$file" | cmp -s - compose.yaml || fail 'the file is gone'
sorts || fail 'the restored database does not sort with ICU'
ok 'people, passwords and files are back'
[ "$(docker compose exec -T db psql -qtAU mubinflow mubinflow -c "select count(*) from platform.audit where action = 'sync.backup_restored'")" = 1 ] || fail 'the step after restoring did not run'
ok 'invoices go on with a new prefix'
docker compose exec -T db psql -qU mubinflow mubinflow -c "insert into platform.sync_peer (id, company_id, kind, name, state) select gen_random_uuid(), id, 'cloud', 'Cloud', 'live' from identity.company" || fail 'playing a venue that follows a cloud'
linked=$(./backup.sh | tail -n 1)
./restore.sh "$linked" --yes >/dev/null 2>&1 && fail 'put a backup back on a venue server that follows a cloud'
[ -n "$(token)" ] || fail 'the server did not go on after refusing'
docker compose exec -T db psql -qU mubinflow mubinflow -c "delete from platform.sync_peer"
ok 'refuses on a server that works together with the cloud'
# A new second, so that this backup has its own name: the newest copy must not be the one made while linked.
sleep 1
./backup.sh >/dev/null
mv "backups/$name" "backups/mubinflow-2020-01-01-000000-ffffffffffff.dump" 2>/dev/null || docker compose exec -T backup cp "/backups/$name" /backups/mubinflow-2020-01-01-000000-ffffffffffff.dump
./restore.sh mubinflow-2020-01-01-000000-ffffffffffff.dump --yes >/dev/null 2>&1 && fail 'took a backup of another installation'
ok 'refuses the backup of another installation'

echo 'A new computer, from the copy and the recovery key'
key=$(sed -n 's/^MF_SECRET_KEY=//p' .env)
docker compose down -v >/dev/null 2>&1
rm -f .env
docker run --rm -v "$work:/work" postgres:16-bookworm rm -rf /work/backups
# The new computer has no internet: one file holds the program and the database, and nothing may be downloaded.
docker save "$image" postgres:16-bookworm -o image.tar
docker image rm "$image" postgres:16-bookworm >/dev/null || fail 'could not empty the computer of its programs'
docker image inspect postgres:16-bookworm >/dev/null 2>&1 && fail 'the database program is still there'
MF_PULL=never ./install.sh --address "$url" --port "$port" --image "$image" --copy "$work/usb" >/dev/null || fail 'install without internet'
rm image.tar
ok 'installs without internet from the one file'
./recover.sh "$work/usb" "$(printf 'a%.0s' $(seq 64))" >/dev/null 2>&1 && fail 'took a wrong recovery key'
./recover.sh "$work/usb" "$key" >/dev/null 2>recover.log || { cat recover.log >&2; fail 'recover'; }
session=$(token)
[ -n "$session" ] || fail 'sign in on the new computer'
curl -sS --fail-with-body -H "authorization: Bearer $session" "$url/api/files/$file" | cmp -s - compose.yaml || fail 'the file is gone'
ok 'people, passwords and files are on the new computer'

echo 'Update'
broken=$image-broken-$$
printf 'FROM %s\nUSER root\nRUN echo "select broken;" > /app/apps/api/migrations/9999_broken.sql\nUSER node\n' "$image" | docker build -q -t "$broken" - >/dev/null
./update.sh "$broken" --yes >/dev/null 2>&1 && fail 'took a broken version'
[ -n "$(token)" ] || fail 'the old version stopped'
ok 'a version that cannot prepare the database leaves the old one running'
dead=$image-dead-$$
printf 'FROM %s\nUSER root\nRUN echo "process.exit(1)" > /app/apps/api/src/main.ts && echo "create table public.half_done (id int);" > /app/apps/api/migrations/9999_half.sql\nUSER node\n' "$image" | docker build -q -t "$dead" - >/dev/null
./update.sh "$dead" --yes >/dev/null 2>&1 && fail 'took a version that does not start'
[ -n "$(token)" ] || fail 'the old version did not come back'
[ -z "$(docker compose exec -T db psql -qtAU mubinflow mubinflow -c "select to_regclass('public.half_done')")" ] || fail 'the database was not put back'
sorts || fail 'the database put back after the update does not sort with ICU'
ok 'a version that does not start is taken back, database and all'
branch=$(curl -sS -H "authorization: Bearer $(token)" "$url/api/identity/me" | sed -n 's/.*"branches":\[{"id":"\([^"]*\)".*/\1/p')
post /payments/shifts '{"drawer":"Front","floatFils":0}' -H "authorization: Bearer $(token)" -H "x-branch-id: $branch" >/dev/null || fail 'open a shift'
./update.sh "$image" --yes >/dev/null 2>&1 && fail 'updated while a till had an open shift'
docker compose exec -T db psql -qU mubinflow mubinflow -c "update payments.shift set status = 'closed', closed_at = now()" >/dev/null
ok 'no update while a till has an open shift'
docker tag "$image" "$image-next"
# As carried to a computer without internet: one file with the program and the database.
docker save "$image-next" postgres:16-bookworm -o next.tar
./update.sh next.tar --yes >/dev/null 2>update.log || { cat update.log >&2; fail 'update'; }
[ "$(sed -n 's/^MF_IMAGE=//p' .env)" = "$image-next" ] || fail 'took the wrong image out of the file'
docker image rm "$image-next" >/dev/null 2>&1 || true
[ -n "$(token)" ] || fail 'sign in after the update'
ok 'updated, and the data is still there'
echo 'A new version at night by itself'
[ -z "$(sed -n 's/^MF_UPDATE_IMAGE=//p' .env)" ] || fail 'updating by itself is on without being asked for'
./auto-update.sh || fail 'auto-update.sh when off'
newer=$image-auto-$$
printf 'FROM %s\nLABEL release=newer\n' "$image" | docker build -q -t "$newer" - >/dev/null
sed -i "s|^MF_UPDATE_IMAGE=.*|MF_UPDATE_IMAGE=$newer|" .env
running=$(sed -n 's/^MF_IMAGE=//p' .env)
branch=$(curl -sS -H "authorization: Bearer $(token)" "$url/api/identity/me" | sed -n 's/.*"branches":\[{"id":"\([^"]*\)".*/\1/p')
post /payments/shifts '{"drawer":"Back","floatFils":0}' -H "authorization: Bearer $(token)" -H "x-branch-id: $branch" >/dev/null || fail 'open a shift'
./auto-update.sh >/dev/null 2>&1 && fail 'updated by itself while a till had an open shift'
[ "$(sed -n 's/^MF_IMAGE=//p' .env)" = "$running" ] || fail 'changed the version with a shift open'
docker compose exec -T db psql -qU mubinflow mubinflow -c "update payments.shift set status = 'closed', closed_at = now()" >/dev/null
./auto-update.sh >/dev/null 2>auto.log || { cat auto.log >&2; fail 'auto update'; }
[ "$(sed -n 's/^MF_IMAGE=//p' .env)" = "$newer" ] || fail 'did not take the new version'
[ -n "$(token)" ] || fail 'sign in after updating by itself'
./auto-update.sh || fail 'nothing newer is not a failure'
ok 'takes a new version by itself, never with a shift open'

echo 'https in a venue that works with a cloud'
docker compose down -v >/dev/null 2>&1
rm -f .env
export MF_HTTPS_PORT=$((port + 1))
./install.sh --address "$url" --port "$port" --image "$image" --cloud https://cloud.invalid >/dev/null || fail 'install with a cloud'
curl -sS "$url/api/health" | has '"node":"venue"' || fail 'plain http stopped working'
ok 'plain http goes on working through the front door'
# What the app writes once the cloud has given it a certificate. Here one of our own stands in for it.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 60 -subj /CN=v1.venues.example.com \
  -addext subjectAltName=DNS:v1.venues.example.com -keyout k.pem -out c.pem 2>/dev/null
pem() { awk '{printf "%s\\n", $0}' "$1"; }
printf '{"name":"v1.venues.example.com","key":"%s","cert":"%s"}' "$(pem k.pem)" "$(pem c.pem)" |
  docker compose exec -T app sh -c 'cat > /certificates/cloud-certificate.json' || fail 'the app cannot write certificates'
for _ in $(seq 90); do
  # Straight to the front door, also on a machine that sends https through a proxy.
  answer=$(curl -sS --noproxy '*' --max-time 5 --cacert c.pem --resolve "v1.venues.example.com:$MF_HTTPS_PORT:127.0.0.1" \
    "https://v1.venues.example.com:$MF_HTTPS_PORT/api/health" 2>/dev/null) && break
  sleep 1
done
[[ ${answer:-} == *'"node":"venue"'* ]] || fail 'the front door did not take the certificate'
ok 'phones get https as soon as the certificate is there'
echo 'All good'
