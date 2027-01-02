#!/usr/bin/env bash
# Installs the MubinFlow bridge on a Linux computer beside the printers, and starts it with the computer.
#
#   sudo ./install.sh --server http://192.168.1.10 --code 12345678     the first time
#   sudo ./install.sh                                                   a new version, over the old one
#   sudo ./install.sh --remove
#
# --prefix <dir> --no-service puts everything under a folder and starts nothing, which is how it is tested.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
say() { printf '%s\n' "$*"; }
stop() { say "$*" >&2; exit 1; }

server='' code='' prefix='' service=1 remove=''
while [ $# -gt 0 ]; do
  case $1 in
    --server | --code | --prefix)
      [ $# -ge 2 ] || stop "$1 needs a value"
      case $1 in --server) server=${2%/} ;; --code) code=$2 ;; *) prefix=$2 ;; esac
      shift 2
      ;;
    --no-service) service=''; shift ;;
    --remove) remove=1; shift ;;
    *) stop "Unknown choice: $1" ;;
  esac
done

app="$prefix/opt/mubinflow-bridge"
data="$prefix/var/lib/mubinflow-bridge"
unit="$prefix/etc/systemd/system/mubinflow-bridge.service"
user=mubinflow-bridge

[ -z "$service" ] || [ "$(id -u)" = 0 ] || stop 'Run it with sudo.'
if [ -n "$remove" ]; then
  [ -z "$service" ] || systemctl disable --now mubinflow-bridge 2>/dev/null || true
  rm -rf "$app" "$unit"
  [ -z "$service" ] || systemctl daemon-reload
  say "Removed. Its connection and journal stay in $data."
  exit 0
fi

# An assembled folder has the program beside this script; a copy of the repository has it in apps/bridge.
source="$here/bridge"
[ -d "$source/src" ] || source="$here/../../apps/bridge"
[ -d "$source/src" ] || stop 'The program is not beside this script.'
[ -f "$data/connection.json" ] || { [ -n "$server" ] && [ -n "$code" ]; } ||
  stop 'The first time, give --server <address> and --code <8 digits> (Settings, Printers and hardware).'

mkdir -p "$app" "$data" "$(dirname "$unit")"
rm -rf "$app/src"
cp -r "$source/src" "$source/package.json" "$app/"

# Node: the computer's own when it is new enough, otherwise the pinned one, checked against nodejs.org's sums.
node=$(command -v node || true)
if [ -z "$node" ] || ! "$node" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)'; then
  version=$(cat "$source/NODE_VERSION" 2>/dev/null ||
    sed -n 's/.*"node": "\([0-9.]*\)".*/\1/p' "$here/../windows/versions.json")
  case $(uname -m) in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) stop "No Node for $(uname -m)" ;; esac
  name="node-v$version-linux-$arch"
  say "Fetching Node $version..."
  work=$(mktemp -d)
  curl -fsSL -o "$work/$name.tar.xz" "https://nodejs.org/dist/v$version/$name.tar.xz"
  curl -fsSL -o "$work/sums" "https://nodejs.org/dist/v$version/SHASUMS256.txt"
  (cd "$work" && grep "  $name.tar.xz\$" sums | sha256sum -c -) >/dev/null || stop 'The Node download is damaged.'
  tar -xJf "$work/$name.tar.xz" -C "$work"
  mkdir -p "$app/node"
  cp "$work/$name/bin/node" "$app/node/node"
  rm -rf "$work"
  node="$app/node/node"
fi

if [ -n "$code" ]; then
  [ -n "$server" ] || stop '--code needs --server'
  "$node" "$app/src/main.ts" --server "$server" --code "$code" --data "$data" --connect-only ||
    stop 'Not connected. Check the address and make a new code.'
fi

cat > "$unit" <<UNIT
[Unit]
Description=MubinFlow bridge: printers, cash drawer, card terminal and scale
Wants=network-online.target
After=network-online.target

[Service]
User=$user
# lp for USB printers and CUPS, dialout for serial ports.
SupplementaryGroups=lp dialout
ExecStart=$node $app/src/main.ts --data $data
Restart=always
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=$data

[Install]
WantedBy=multi-user.target
UNIT

if [ -z "$service" ]; then
  say "Put in $app. Nothing was started."
  exit 0
fi
id "$user" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$user"
chown -R "$user" "$data"
chmod 700 "$data"
systemctl daemon-reload
systemctl enable mubinflow-bridge >/dev/null
systemctl restart mubinflow-bridge
say 'Ready. It starts with the computer. To see what it does: journalctl -u mubinflow-bridge -f'
