#!/bin/bash
# 14 AC-4 and AC-3: two people at once, with two real sessions. Run by tests/run.sh, last of the race scripts.
#   1. Two people win the same lead: one customer, and the second is told that the lead is already won.
#   2. Two people win two leads of the same company: the second gets the duplicate refusal, because the check waits
#      for the first to finish.
# Session A does its work and keeps its transaction open until this script writes `commit` to its FIFO; session B must
# be seen waiting on a lock (polled, bounded at 10 s) before A commits. Every session has a time limit. Local only.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/customers-race.sh"; fi

dir=$(mktemp -d)
pid_a="" pid_b=""
cleanup() {
  exec 3>&- 2>/dev/null
  for p in $pid_a $pid_b; do kill "$p" 2>/dev/null; wait "$p" 2>/dev/null; done
  rm -rf "$dir"
}
trap cleanup EXIT
PSQL=(psql -h "${PGHOST:-/tmp}" -p "${PGPORT:-5433}" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1)
q() { "${PSQL[@]}" "$@"; }
fail() { echo "ERROR:  FAIL race: $1"; exit 1; }
first_error() { sed -n 's/^.*ERROR:  //p' "$1" | head -1; }
wait_for() {   # wait_for <sql that prints t> <pid>
  for _ in $(seq 100); do
    [ "$(q -c "$1" 2>/dev/null)" = t ] && return 0
    kill -0 "$2" 2>/dev/null || return 1
    sleep 0.1
  done
  return 1
}

q <<'SQL' >/dev/null || fail "could not make the made-up rows"
insert into auth.users (email) values ('cr-a@example.test'), ('cr-b@example.test');
insert into public.staff_users (user_id, email, full_name, role, status) select id, email, 'E2E Race ' || upper(substr(email, 4, 1)), 'staff', 'active' from auth.users where email in ('cr-a@example.test', 'cr-b@example.test');
insert into public.locations (code, name) values ('CRX', 'E2E Race Centre');
insert into public.leads (contact_name, company, email, source, owner_id, next_followup)
select 'E2E Race Person', v.c, v.e, 'website', s.user_id, public.today_ist() + 1
  from (values ('E2E Race One', 'cr-one@example.test'), ('E2E Race Pair', 'cr-two@example.test'), ('E2E Race Pair Pvt Ltd', 'cr-three@example.test')) v(c, e), public.staff_users s where s.email = 'cr-a@example.test';
SQL

win() {   # win <who> <lead email> <customer name>
  echo "select public._as('$1@example.test', 'aal2'); set role authenticated;"
  echo "select public.win_lead((select id from public.leads where email = '$2'), 'E2E race', jsonb_build_object('name', '$3', 'contact_name', 'E2E Race Person', 'location_ids', jsonb_build_array((select id from public.locations where code = 'CRX'))));"
}
# race <A's lead> <A's customer> <B's lead> <B's customer> <hint B must get> <label>
race() {
  rm -f "$dir/a.in"; mkfifo "$dir/a.in"; exec 3<>"$dir/a.in"
  PGAPPNAME=cr-a timeout 60 "${PSQL[@]}" -f "$dir/a.in" > "$dir/a.out" 2>&1 3>&- &
  pid_a=$!
  { echo "begin;"; win cr-a "$1" "$2"; } >&3
  wait_for "select exists (select 1 from pg_stat_activity where application_name = 'cr-a' and state = 'idle in transaction' and query like '%win_lead%')" "$pid_a" \
    || fail "session A could not win its lead: $(first_error "$dir/a.out")"
  win cr-b "$3" "$4" | PGAPPNAME=cr-b timeout 60 "${PSQL[@]}" > "$dir/b.out" 2>&1 3>&- &
  pid_b=$!
  wait_for "select exists (select 1 from pg_stat_activity where application_name = 'cr-b' and wait_event_type = 'Lock')" "$pid_b" \
    || fail "session B never waited for session A ($6): $(first_error "$dir/b.out")"
  echo "commit;" >&3; exec 3>&-
  wait "$pid_a" || fail "session A did not commit ($6): $(first_error "$dir/a.out")"; pid_a=""
  wait "$pid_b"; pid_b=""
  grep -qxF "HINT:  $5" "$dir/b.out" || fail "$6: session B should get $5 (got: $(first_error "$dir/b.out"))"
  echo "ok  race: $6"
}
race cr-one@example.test 'E2E Race One' cr-one@example.test 'E2E Race One' lead_already_won "AC-4 two people win one lead: the second waits, then hears that it is already won"
race cr-two@example.test 'E2E Race Pair' cr-three@example.test 'E2E Race Pair' customer_duplicate "AC-3 two leads of one company won at once: the second waits, then gets the duplicate check"
[ "$(q -c "select count(*) from public.customers where name like 'E2E Race%'")" = 2 ] || fail "each race should leave exactly one customer"
echo "ok  race: each race leaves exactly one customer"
