#!/usr/bin/env bash
# Puts the newest backup back beside the running database and compares every total: ./drill.sh [backup name]
# Nothing running is touched. The report is also kept in the backup folder, under drills. It runs by itself once a month.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
docker compose exec -T backup bash /usr/local/bin/nightly drill "${1:-}"
