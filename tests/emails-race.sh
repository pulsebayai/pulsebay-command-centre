#!/bin/bash
# 06b AC-4 and AC-15 with two real sessions: queueing twice at once makes one record per person, and an email
# is claimed by one mailer only. Run by tests/run.sh. Same output rules as approvals-race.sh; never against a
# hosted project. Session A's input is a FIFO, so it holds its transaction open until told to commit; every
# wait is on a state, bounded at 10 seconds. Nothing is sent: the shim only writes the mailer's call down.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/emails-race.sh"; fi
dir=$(mktemp -d)
pids=""
cleanup() { exec 3>&- 2>/dev/null; for p in $pids; do kill "$p" 2>/dev/null; done; wait 2>/dev/null; rm -rf "$dir"; }
trap cleanup EXIT
sql() { timeout 60 psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "ERROR:  FAIL emails race: $1"; exit 1; }
wait_for() { for _ in $(seq 100); do [ "$(sql -c "$1" 2>/dev/null)" = 1 ] && return 0; sleep 0.1; done; return 1; }

sql <<'SQL' > /dev/null || fail "the people for the race could not be made"
insert into auth.users (email) values ('em-race-a@pulsebay.in'), ('em-race-b@pulsebay.in');
insert into public.staff_users (user_id, email, full_name, role) select id, email, 'E2E Race Person', 'super_admin' from auth.users where email like 'em-race-%';
update public.settings set value = 'true' where key = 'emails_on';
SQL
queue="select public.queue_scheduled_emails('monday_summary', public.today_ist(), public.today_ist());"
mine="from public.email_outbox where to_email like 'em-race-%'"

mkfifo "$dir/a.in"
exec 3<>"$dir/a.in"
PGAPPNAME=emails-race-a sql -f "$dir/a.in" > "$dir/a.out" 2> "$dir/a.err" 3>&- &
pids="$!"
printf '%s\n' "begin;" "$queue" "select 'queued';" >&3
wait_for "select count(*) from pg_stat_activity where application_name = 'emails-race-a' and state = 'idle in transaction' and query like '%''queued''%'" || fail "session A did not queue: $(cat "$dir/a.err")"
PGAPPNAME=emails-race-b sql -c "$queue" > "$dir/b.out" 2> "$dir/b.err" 3>&- &
b=$!; pids="$pids $b"
wait_for "select count(*) from pg_stat_activity where application_name = 'emails-race-b' and wait_event_type = 'Lock'" || fail "session B did not wait for session A's records"
echo "commit;" >&3
wait "$b" || fail "session B failed: $(cat "$dir/b.err")"
[ "$(sql -c "select count(*) || ' ' || count(distinct user_id) $mine")" = "2 2" ] || fail "not one record per person: $(sql -c "select count(*) $mine")"
echo "ok  emails race (AC-4): two sessions queueing at once make one record per person"

# Only the race's two records may be waiting, so the claims below can't pick another
sql -c "update public.email_outbox set status = 'skipped', reason = 'inactive', payload = null, finished_at = now() where status = 'queued' and to_email not like 'em-race-%'"
claim="select to_email from public.claim_emails(public.mailer_secret(), 1);"
printf '%s\n' "begin;" "$claim" "select 'claimed';" >&3
wait_for "select count(*) from pg_stat_activity where application_name = 'emails-race-a' and state = 'idle in transaction' and query like '%''claimed''%'" || fail "session A did not claim: $(cat "$dir/a.err")"
second=$(sql -c "$claim") || fail "session B could not claim while A's claim was open"
third=$(sql -c "$claim")
echo "commit;" >&3
exec 3>&-
first=$(grep -h '^em-race' "$dir/a.out" || { wait; grep -h '^em-race' "$dir/a.out"; })
[ -n "$first" ] && [ -n "$second" ] && [ "$first" != "$second" ] || fail "the two mailers did not get different emails (got: '$first' and '$second')"
[ -z "$third" ] || fail "a third claim got '$third' although both emails were taken"
wait
[ "$(sql -c "select count(*) $mine and status = 'sending' and attempts = 1")" = 2 ] || fail "each email should have been claimed once"
echo "ok  emails race (AC-15): two mailers at once get different emails, without waiting, and nobody gets one twice"
sql -c "update public.settings set value = 'false' where key = 'emails_on'"
