#!/bin/bash
# Spec 04 AC-8: the first decision wins, proved with two real sessions. Run by tests/run.sh right after
# tests/approvals.sql, whose personas and waiting "E2E race request" it uses. Needs Postgres 16 on
# PGHOST/PGPORT (default /tmp:5433) with trust auth, like run.sh. Never run against a hosted project.
#   1. Session C takes advisory lock 4204.
#   2. Session A (Super A, fresh code) decides the request, then waits on C while holding the row lock.
#   3. Session B (Super B, fresh code) decides the same request and must block on A's row lock
#      (polled in pg_stat_activity, bounded at 10 s: waiting on state, never a fixed sleep).
#   4. C lets go, A commits, and B must get A's "already approved … Nothing was changed." with hint
#      approval_already_decided. Exactly one decision is recorded: A's.
# Output is db-junit's format: one `ok  …` line per check; on the first failure, `ERROR:  FAIL race: …`
# and exit 1. A trap stops every background session on any exit, so a failed step can't hang CI.
# Every session's psql is started with fd 3 closed (`3>&-`): fd 3 is this script's read-write handle on
# C's FIFO, and a psql holding it would keep the FIFO's write end open, so C would never see EOF and would
# end only when `timeout` killed it. Each session must end on its own: exit 124 (timed out) fails the run.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/approvals-race.sh"; fi

H="${PGHOST:-/tmp}"
P="${PGPORT:-5433}"
LIMIT=60          # seconds any one session may live (GNU timeout), so nothing outlives a stuck step
dir=$(mktemp -d)
pid_a="" pid_b="" pid_c=""
cleanup() {
  exec 3>&- 2>/dev/null
  for p in $pid_a $pid_b $pid_c; do kill "$p" 2>/dev/null; done
  for p in $pid_a $pid_b $pid_c; do wait "$p" 2>/dev/null; done
  rm -rf "$dir"
}
trap cleanup EXIT

q() { psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "ERROR:  FAIL race: $1"; exit 1; }
# The first error text a session printed, with psql's "ERROR:" prefix taken off
first_error() { sed -n 's/^.*ERROR:  //p' "$1" | head -1; }
# Wait (bounded) until the query prints 1; returns 1 on timeout or when the watched process has ended
wait_for() {   # wait_for <sql> <pid or ""> <tenths of a second>
  local n=0
  while [ "$n" -lt "$3" ]; do
    [ "$(q -c "$1" 2>/dev/null)" = 1 ] && return 0
    if [ -n "$2" ] && ! kill -0 "$2" 2>/dev/null; then return 1; fi
    sleep 0.1
    n=$((n + 1))
  done
  return 1
}

# The request approvals.sql §8 left waiting. Before FR-1 exists there is no table: rid stays empty, and
# session A is the first to fail (on decide_approval), which is the red reason in plan step 2a.
rid=$(q <<'SQL'
do $$ begin
  perform set_config('race.rid', '', false);
  if to_regclass('public.approval_requests') is not null then
    perform set_config('race.rid', coalesce((select id::text from public.approval_requests
                                              where reason = 'E2E race request: two sessions decide it' and decision is null), ''), false);
  end if;
end $$;
select current_setting('race.rid');
SQL
) || fail "could not read the race request"

# 1. Session C holds advisory lock 4204 until told to let go (its input is a FIFO kept open on fd 3)
mkfifo "$dir/c.in"
exec 3<>"$dir/c.in"
PGAPPNAME=race-c timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 \
  -f "$dir/c.in" > "$dir/c.out" 2>&1 3>&- &
pid_c=$!
all_pids="$pid_c"
echo "select pg_advisory_lock(4204);" >&3
wait_for "select count(*) from pg_locks l join pg_stat_activity s using (pid)
          where s.application_name = 'race-c' and l.locktype = 'advisory' and l.objid = 4204 and l.granted" "$pid_c" 100 \
  || fail "session C could not take advisory lock 4204: $(first_error "$dir/c.out")"

# 2. Session A decides, then waits on C while it holds the row lock
PGAPPNAME=race-a timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 -v rid="$rid" \
  > "$dir/a.out" 2> "$dir/a.err" 3>&- <<'SQL' &
select public._as('ap-super-a@example.test', 'fresh');
set role authenticated;
begin;
select public.decide_approval(nullif(:'rid', '')::uuid, 'approved'::text, 'E2E race A'::text);
select pg_advisory_lock(4204);
commit;
SQL
pid_a=$!
all_pids="$all_pids $pid_a"
wait_for "select count(*) from pg_stat_activity where application_name = 'race-a' and wait_event_type = 'Lock' and wait_event = 'advisory'" \
  "$pid_a" 100 \
  || fail "session A could not decide and hold the row: $(first_error "$dir/a.err")"

# 3. Session B decides the same request and must block on A's row lock
PGAPPNAME=race-b timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 -v rid="$rid" \
  > "$dir/b.out" 2> "$dir/b.err" 3>&- <<'SQL' &
select public._as('ap-super-b@example.test', 'fresh');
set role authenticated;
select public.decide_approval(nullif(:'rid', '')::uuid, 'rejected'::text, 'E2E race B'::text);
SQL
pid_b=$!
all_pids="$all_pids $pid_b"
wait_for "select count(*) from pg_stat_activity where application_name = 'race-b' and wait_event_type = 'Lock'
          and wait_event in ('transactionid', 'tuple')" "$pid_b" 100 \
  || fail "session B never waited on the row lock$( [ -s "$dir/b.err" ] && echo ": $(first_error "$dir/b.err")")"
echo "ok  race: session B waits on session A's row lock while A's decision is open"

# 4. C lets go; A commits; B gets A's decision as its refusal
echo "select pg_advisory_unlock(4204);" >&3
wait "$pid_a"; code_a=$?; pid_a=""
[ "$code_a" = 0 ] || fail "session A did not commit (exit $code_a): $(first_error "$dir/a.err")"
wait "$pid_b"; code_b=$?; pid_b=""
[ "$code_b" = 3 ] || fail "session B did not end with its refusal (exit $code_b, want 3: a script error; 124 means it timed out)"

want=$(q -v rid="$rid" <<'SQL'
select 'E2E Approvals Super A already approved this request at '
       || to_char(decided_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') || ': "E2E race A". Nothing was changed.'
  from public.approval_requests where id = :'rid';
SQL
) || fail "could not read session A's decision"
got=$(first_error "$dir/b.err")
[ -n "$want" ] && [ "$got" = "$want" ] || fail "session B's refusal is not A's decision (got: $got; want: $want)"
grep -qxF "HINT:  approval_already_decided" "$dir/b.err" || fail "session B's refusal has no hint approval_already_decided"
echo "ok  race: the second decision is refused with the first decider, time and reason, and hint approval_already_decided"

# C must end by itself on EOF (exit 0) once fd 3 is closed: 124 means it needed the timeout
exec 3>&-
wait "$pid_c"; code_c=$?; pid_c=""
[ "$code_c" = 0 ] || fail "session C did not end on its own (exit $code_c, want 0; 124 means it timed out): $(first_error "$dir/c.out")"
for p in $all_pids; do kill -0 "$p" 2>/dev/null && fail "a race session process ($p) is still running"; done
wait_for "select (count(*) = 0)::int from pg_stat_activity where application_name in ('race-a', 'race-b', 'race-c')" "" 100 \
  || fail "a race session is still connected"
one=$(q -v rid="$rid" <<'SQL'
select (r.decision = 'approved' and r.decision_reason = 'E2E race A'
        and r.decided_by = (select user_id from public.staff_users where email = 'ap-super-a@example.test')
        and (select count(*) from public.audit_events where entity = 'approval_requests' and action = 'update' and entity_id = r.id::text) = 1
        and (select count(*) from public.business_events where record_id = r.id and type in ('APPROVAL_APPROVED', 'APPROVAL_REJECTED')) = 1
        and (select count(*) from public.lead_activities where lead_id = r.lead_id and kind = 'update' and note like 'Extension%') = 1)::int
  from public.approval_requests r where r.id = :'rid';
SQL
)
[ "$one" = 1 ] || fail "more or less than one decision was recorded, or it is not session A's approval"
echo "ok  race: exactly one decision is recorded, session A's approval, and every session ended"
