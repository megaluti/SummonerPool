#!/usr/bin/env bash
# Applies every migration to a throwaway local PostgreSQL database (with a
# Supabase auth stub), runs the SQL tests, then applies the rollback scripts
# in reverse order to prove they are reversible.
# Usage: PGDATABASE_ADMIN=postgres npm run test:db   (needs psql + a local server)
set -euo pipefail
shopt -s nullglob
cd "$(dirname "$0")/../.."
DB="${TEST_DB_NAME:-riftbound_test}"
ADMIN_DB="${PGDATABASE_ADMIN:-postgres}"
psql -q -v ON_ERROR_STOP=1 -d "$ADMIN_DB" -c "drop database if exists $DB" -c "create database $DB"
run() { psql -q -X -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
run -f tests/db/supabase_stub.sql
for f in supabase/migrations/*.sql; do
  echo "migrate: $f"; run -f "$f"
  # Data created with the original schema must survive the new migrations.
  if [[ "$f" == *202610080001_shared_pool.sql ]]; then run -o /dev/null -f tests/db/legacy_seed.sql; fi
done
for f in tests/db/*.test.sql; do echo "test: $f"; run -o /dev/null -f "$f"; done
rollbacks=(supabase/rollbacks/*.down.sql)
for ((i=${#rollbacks[@]}-1; i>=0; i--)); do f="${rollbacks[$i]}"; echo "rollback: $f"; run -f "$f"; done
run -o /dev/null -f tests/db/after_rollback.sql
# Re-apply after rollback: the forward migrations must still work.
for f in supabase/rollbacks/*.down.sql; do m="supabase/migrations/$(basename "$f" .down.sql).sql"; echo "re-migrate: $m"; run -f "$m"; done
psql -q -d "$ADMIN_DB" -c "drop database if exists $DB"
echo "database tests passed"
