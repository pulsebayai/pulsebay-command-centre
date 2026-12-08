#!/bin/bash
# Every migration on a fresh database, then every check. Needs Postgres 16 on /tmp:5433 with trust auth.
set -eo pipefail
cd "$(dirname "$0")/.."
./tests/reset.sh >/dev/null
for f in tests/foundation.sql tests/settings.sql tests/leads.sql tests/grants.sql; do
  if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## $f"; fi
  psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -v ON_ERROR_STOP=1 -f $f 2>&1 | sed "s/^psql:[^ ]* NOTICE:  //" | grep -v "^ *$"
done
# Every migration must be safe to run twice
for f in supabase/migrations/*.sql; do
  PGOPTIONS="-c client_min_messages=warning" psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -v ON_ERROR_STOP=1 -q -f $f
done
echo "ok  every migration ran a second time without error"
