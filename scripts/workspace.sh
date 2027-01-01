#!/usr/bin/env bash
# Gives this working copy its own database and ports, so several people or agents can work on one machine.
#   bash scripts/workspace.sh 3
set -euo pipefail
n="${1:?Give this working copy a number, for example: bash scripts/workspace.sh 3}"
cd "$(dirname "$0")/.."
pg=localhost:5432
cat > .env <<ENV
MF_DATABASE_URL=postgres://mubinflow_app:mubinflow_app@$pg/mubinflow_w$n
MF_ADMIN_DATABASE_URL=postgres://mubinflow:mubinflow@$pg/mubinflow_w$n
MF_PORT=$((4000 + n * 10))
MF_WEB_PORT=$((5173 + n * 10))
MF_E2E_PORT=$((4900 + n * 10))
MF_E2E_DB=mubinflow_w${n}_e2e
MF_SHOTS_PORT=$((4905 + n * 10))
ENV
bash scripts/db-start.sh
pnpm install --frozen-lockfile --prefer-offline
pnpm db:reset
echo "Ready. API $((4000 + n * 10)), screens $((5173 + n * 10)), database mubinflow_w$n"
