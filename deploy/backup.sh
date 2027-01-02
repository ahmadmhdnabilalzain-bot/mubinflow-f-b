#!/usr/bin/env bash
# Makes a backup now.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
docker compose exec -T backup bash /usr/local/bin/nightly now
