#!/usr/bin/env bash
# Starts the local PostgreSQL used for development and tests, and makes sure the admin role exists.
set -euo pipefail
if ! pg_isready -q -h localhost -p 5432; then
  service postgresql start >/dev/null
  for _ in $(seq 1 30); do pg_isready -q -h localhost -p 5432 && break; sleep 0.5; done
fi
if ! PGPASSWORD=mubinflow psql -h localhost -U mubinflow -d postgres -qtAc 'select 1' >/dev/null 2>&1; then
  su postgres -c "psql -qc \"create role mubinflow login superuser password 'mubinflow'\""
fi
echo "PostgreSQL ready on localhost:5432"
