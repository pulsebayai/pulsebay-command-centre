#!/bin/bash
# 06c AC-19 with two real sessions: two people press Send on one version at once. The second waits, then gets
# already_sent; one email is recorded. Run by tests/run.sh; uses proposals.sql's people and catalogue. Same output
# rules as emails-race.sh; never against a hosted project. Session A's input is a FIFO, so it holds its transaction
# open until told to commit; every wait is on a state, bounded at 10 seconds. Nothing is sent.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/instant-emails-race.sh"; fi
dir=$(mktemp -d)
pids=""
cleanup() { exec 3>&- 2>/dev/null; for p in $pids; do kill "$p" 2>/dev/null; done; wait 2>/dev/null; rm -rf "$dir"; }
trap cleanup EXIT
sql() { timeout 60 psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "ERROR:  FAIL instant emails race: $1"; exit 1; }
wait_for() { for _ in $(seq 100); do [ "$(sql -c "$1" 2>/dev/null)" = 1 ] && return 0; sleep 0.1; done; return 1; }

as() { echo "select set_config('request.jwt.claims', jsonb_build_object('sub', user_id, 'aal', 'aal2')::text, false) from public.staff_users where email = '$1';"; }
version=$(sql <<SQL | tail -1
$(as pp-staff@example.test)
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select 'E2E Race Contact', 'E2E Race Co', 'client-race@ie-client.in', 'website', user_id, public.today_ist() + 1 from public.staff_users where email = 'pp-staff@example.test';
select v.id from public.proposal_versions v where v.proposal_id = (select public.create_proposal(l.id, jsonb_build_object('availability_note', '', 'lines', jsonb_build_array(jsonb_build_object(
  'service_code', 'pp_seat', 'location_id', (select id from public.locations where code = 'PPX1'), 'quantity', 2, 'price_paise', null)))) from public.leads l where l.email = 'client-race@ie-client.in');
SQL
)
[ -n "$version" ] || version=$(sql -c "select v.id from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id where l.email = 'client-race@ie-client.in'")
[ -n "$version" ] || fail "the proposal for the race could not be made"
sql -c "update public.settings set value = '\"clients\"' where key = 'proposal_emails'" || fail "the switch could not be set"
send="select public.email_proposal('$version', null, 'client-race@ie-client.in', null);"

mkfifo "$dir/a.in"
exec 3<>"$dir/a.in"
PGAPPNAME=ie-race-a sql -f "$dir/a.in" > "$dir/a.out" 2> "$dir/a.err" 3>&- &
pids="$!"
printf '%s\n' "$(as pp-staff@example.test)" "begin;" "$send" "select 'emailed';" >&3
wait_for "select count(*) from pg_stat_activity where application_name = 'ie-race-a' and state = 'idle in transaction' and query like '%''emailed''%'" || fail "session A did not send: $(cat "$dir/a.err")"
printf '%s\n' "$(as pp-staff-2@example.test)" "\\set VERBOSITY verbose" "$send" > "$dir/b.sql"
PGAPPNAME=ie-race-b sql -f "$dir/b.sql" > "$dir/b.out" 2> "$dir/b.err" 3>&- &
b=$!; pids="$pids $b"
wait_for "select count(*) from pg_stat_activity where application_name = 'ie-race-b' and wait_event_type = 'Lock'" || fail "session B did not wait for session A: $(cat "$dir/b.err")"
echo "commit;" >&3
exec 3>&-
wait "$b" && fail "session B was not refused"
grep -q '^HINT:  already_sent$' "$dir/b.err" || fail "session B was refused for another reason: $(cat "$dir/b.err")"
wait
[ "$(sql -c "select count(*) || ' ' || min(o.status) || ' ' || min(v.sent_how) from public.email_outbox o join public.proposal_versions v on v.id = o.about_id where v.id = '$version'")" = "1 queued app" ] || fail "not one email for the version"
sql -c "update public.settings set value = '\"off\"' where key = 'proposal_emails'"
echo "ok  instant emails race (AC-19): two people sending at once: one email goes, and the other gets already_sent"
