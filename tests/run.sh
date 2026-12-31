#!/bin/bash
# Every migration on a fresh database, then every check. Needs Postgres 16 on /tmp:5433 with trust auth.
set -eo pipefail
cd "$(dirname "$0")/.."
./tests/reset.sh >/dev/null
for f in tests/foundation.sql tests/settings.sql tests/leads.sql tests/grants.sql tests/audit-log.sql tests/rls.sql tests/approvals.sql tests/proposals.sql tests/action-list.sql tests/emails.sql tests/instant-emails.sql tests/tariff-notice.sql tests/billing-firm.sql tests/customers.sql tests/documents.sql tests/onboarding.sql; do
  if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## $f"; fi
  psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -v ON_ERROR_STOP=1 -f $f 2>&1 | sed "s/^psql:[^ ]* NOTICE:  //" | grep -v "^ *$"
done
# Spec 04 AC-8: the first decision wins, with two real sessions (uses approvals.sql's personas and race request)
./tests/approvals-race.sh
# Spec 05 T5: the lead row is locked before the version, with two and three real sessions (uses proposals.sql's rows)
./tests/proposals-race.sh
# 06b AC-4, AC-15: one record per person and day, and one mailer per email, with two real sessions
./tests/emails-race.sh
# 06c AC-19: two people pressing Send at once send one proposal email, with two real sessions
./tests/instant-emails-race.sh
# 14 AC-3, AC-4: one customer when two people win at once, with two real sessions
./tests/customers-race.sh
# 17 AC-7: consecutive numbers when two people verify at once, and one number for one customer
./tests/onboarding-race.sh
# Parity manifest (spec 00b AC-4): the same read-only query the regression job runs on the
# reference and on dev. Run twice; the outputs must be byte-identical, sorted (collation C),
# hold only manifest lines, and hold every section the comparator needs. Non-vacuity: the
# same section check is fed a copy with the policy lines removed and must report exactly
# "missing section policy", else this script fails.
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/parity/manifest.sql"; fi
manifest_dir=$(mktemp -d)
trap 'rm -rf "$manifest_dir"' EXIT
for n in 1 2; do
  if ! psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -X -v ON_ERROR_STOP=1 -At \
      -f tests/parity/manifest.sql > "$manifest_dir/run$n.txt" 2> "$manifest_dir/err$n.txt"; then
    echo "ERROR:  FAIL parity manifest: psql failed on run $n"; sed 's/ERROR:/error:/' "$manifest_dir/err$n.txt"; exit 1
  fi
done
sections_present() {
  for s in relation column function policy trigger grant; do
    grep -q "^$s " "$1" || { echo "missing section $s"; return 1; }
  done
}
m="$manifest_dir/run1.txt"
if ! cmp -s "$m" "$manifest_dir/run2.txt"; then
  echo "ERROR:  FAIL parity manifest: the two runs differ"; diff "$m" "$manifest_dir/run2.txt" | head -20 | sed 's/ERROR:/error:/'; exit 1
fi
if ! LC_ALL=C sort -c "$m" 2>/dev/null; then
  echo "ERROR:  FAIL parity manifest: the output is not sorted (collation C)"; exit 1
fi
other=$(grep -Ev '^(migration|relation|column|constraint|index|view|sequence|policy|function|trigger|type|grant|default|platform-default) ' "$m" | head -3 || true)
if [ -n "$other" ]; then
  echo "ERROR:  FAIL parity manifest: a line that is not a manifest line: $(echo "$other" | head -1)"; exit 1
fi
if ! missing=$(sections_present "$m"); then
  echo "ERROR:  FAIL parity manifest: $missing"; exit 1
fi
grep -v '^policy ' "$m" > "$manifest_dir/control.txt"
control=$(sections_present "$manifest_dir/control.txt" || true)
if [ "$control" != "missing section policy" ]; then
  echo "ERROR:  FAIL parity manifest: the section check did not report \"missing section policy\" for a copy with no policy lines (got \"$control\")"; exit 1
fi
echo "ok  parity manifest ran: $(wc -l < "$m" | tr -d ' ') lines, identical twice, every section present"
# Every migration must be safe to run twice
for f in supabase/migrations/*.sql; do
  PGOPTIONS="-c client_min_messages=warning" psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -v ON_ERROR_STOP=1 -q -f $f
done
echo "ok  every migration ran a second time without error"
