#!/usr/bin/env bash
# Takes over from a computer that broke, from the copy away from it: ./recover.sh /mnt/usb <recovery key>
# The recovery key is MF_SECRET_KEY in the old computer's .env. Run ./install.sh on the new computer first.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
stop() { printf '%s\n' "$*" >&2; exit 1; }
from=$(realpath "${1:?Name the folder that holds the copy, for example /mnt/usb}")/mubinflow-copy
key=${2:?Type the recovery key of the old computer}
[[ $key =~ ^[0-9a-f]{64}$ ]] || stop 'The recovery key is 64 letters and numbers'
[ -f .env ] || stop 'Run ./install.sh first'
mark=$(printf %s "$key" | sha256sum | cut -c1-12)
name=$(find "$from" -maxdepth 1 -name "mubinflow-*-$mark.dump.enc" 2>/dev/null | sort | tail -n 1)
[ -n "$name" ] || stop "No copy with this recovery key is in $from"
name=$(basename "$name" .enc)

# The old key opens what is stored sealed.
sed -i "s|^MF_SECRET_KEY=.*|MF_SECRET_KEY=$key|; s|^MF_KEY_MARK=.*|MF_KEY_MARK=$mark|" .env
set -a; . ./.env; set +a
./install.sh >/dev/null
docker compose run --rm --no-deps -T -e MF_SECRET_KEY="$key" -v "$from:/from:ro" backup bash -c '
  set -e
  decrypt() {
    mkdir -p "$(dirname "$2")"
    MF_PASS="mubinflow-copy:$MF_SECRET_KEY" openssl enc -aes-256-cbc -pbkdf2 -md sha256 -iter 100000 -d \
      -pass env:MF_PASS -in "$1" -out "$2.partial"
    mv "$2.partial" "$2"
  }
  decrypt "/from/'"$name"'.enc" "/backups/'"$name"'"
  (cd /from && find files -type f -name "*.enc" 2>/dev/null || true) | while read -r file; do
    decrypt "/from/$file" "/backups/${file%.enc}"
  done'
./restore.sh "$name" --yes
