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
lk_pids=""        # the Stage 5 lead-lock sessions (below)
cleanup() {
  exec 3>&- 4>&- 2>/dev/null
  for p in $pid_a $pid_b $pid_c $lk_pids; do kill "$p" 2>/dev/null; done
  for p in $pid_a $pid_b $pid_c $lk_pids; do wait "$p" 2>/dev/null; done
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

# ── Stage 5 (spec 04 T8, finding N4): decide_approval locks the lead row before the request ──────────────
# Three more waiting requests from approvals.sql §8, found by their reasons. Session K (postgres) is the
# controller: it holds an advisory lock, or a lead row lock, until told to let go (FIFO on fd 4). Every other
# session is started with fd 4 closed (`4>&-`) for the same reason as fd 3 above.
#   (1) decide, then won: A decides and holds; marking the lead won waits; A commits; both succeed, the request
#       stays approved by A and the lead is won.
#   (2) won, then decide: marking the lead won holds; a decision waits; after the commit the decision is
#       refused as closed because the lead was won (approval_already_closed); the request is no_longer_needed.
#   (3) K holds the lead `for no key update` (what a won or lost update takes); decide_approval must wait for it.
# (1) and (2) hold today and after; (3) is the new order. No session may end in a deadlock (40P01).
lk_rid() {   # the waiting request with this reason
  q -v reason="$1" <<'SQL'
select id from public.approval_requests where reason = :'reason' and decision is null;
SQL
}
lk_lead() {   # the lead of this request
  q -v rid="$1" <<'SQL'
select lead_id from public.approval_requests where id = :'rid';
SQL
}
lk_start() {   # lk_start <name> <role email> <level> <sql>: a background session; its pid goes in lk_pid
  PGAPPNAME="race-$1" timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 \
    > "$dir/$1.out" 2> "$dir/$1.err" 3>&- 4>&- <<SQL &
select public._as('$2', '$3');
set role authenticated;
$4
SQL
  lk_pid=$!
  lk_pids="$lk_pids $lk_pid"
}
waits_on() {   # waits_on <name> <pid> <wait_event filter>: bounded at 10 s; fails early if the session ended
  wait_for "select count(*) from pg_stat_activity where application_name = 'race-$1' and wait_event_type = 'Lock' and $3" "$2" 100
}
row_wait="wait_event in ('transactionid', 'tuple')"
no_deadlock() {
  for f in "$@"; do
    grep -qi "deadlock" "$dir/$f.err" && fail "session $f ended in a deadlock (40P01): $(first_error "$dir/$f.err")"
  done
  return 0
}

lk1=$(lk_rid 'E2E race request: decide waits for the lead lock') && [ -n "$lk1" ] || fail "could not read the lead-lock race request"
lk2=$(lk_rid 'E2E race request: decided, then won') && [ -n "$lk2" ] || fail "could not read the decide-then-won race request"
lk3=$(lk_rid 'E2E race request: won, then decided') && [ -n "$lk3" ] || fail "could not read the won-then-decide race request"
lead1=$(lk_lead "$lk1"); lead2=$(lk_lead "$lk2"); lead3=$(lk_lead "$lk3")

mkfifo "$dir/k.in"
exec 4<>"$dir/k.in"
PGAPPNAME=race-k timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 \
  -f "$dir/k.in" > "$dir/k.out" 2>&1 3>&- 4>&- &
pid_k=$!
lk_pids="$lk_pids $pid_k"
k_holds() {   # k_holds <advisory key>: wait until K holds it
  wait_for "select count(*) from pg_locks l join pg_stat_activity s using (pid)
            where s.application_name = 'race-k' and l.locktype = 'advisory' and l.objid = $1 and l.granted" "$pid_k" 100 \
    || fail "session K could not take advisory lock $1: $(first_error "$dir/k.out")"
}

# (1) decide, then won
echo "select pg_advisory_lock(4206);" >&4
k_holds 4206
lk_start a2 ap-super-a@example.test fresh "begin;
select public.decide_approval('$lk2'::uuid, 'approved'::text, 'E2E race: decided before the lead was won'::text);
select pg_advisory_lock(4206);
commit;"
pid_a2=$lk_pid
waits_on a2 "$pid_a2" "wait_event = 'advisory'" || fail "session A2 could not decide and hold the request: $(first_error "$dir/a2.err")"
lk_start b2 ap-staff@example.test aal2 "select public.mark_lead_won('$lead2'::uuid, 'E2E won: after an open decision');"
pid_b2=$lk_pid
waits_on b2 "$pid_b2" "$row_wait" \
  || fail "marking the lead won never waited on the open decision$( [ -s "$dir/b2.err" ] && echo ": $(first_error "$dir/b2.err")")"
echo "ok  race (T8): marking a lead won waits while a decision on its request is open"
echo "select pg_advisory_unlock(4206);" >&4
wait "$pid_a2"; code=$?
no_deadlock a2 b2
[ "$code" = 0 ] || fail "session A2 did not commit its decision (exit $code): $(first_error "$dir/a2.err")"
wait "$pid_b2"; code=$?
no_deadlock a2 b2
[ "$code" = 0 ] || fail "marking the lead won failed after the decision (exit $code): $(first_error "$dir/b2.err")"
got=$(q -v rid="$lk2" <<'SQL'
select (r.decision = 'approved' and r.decision_reason = 'E2E race: decided before the lead was won'
        and r.decided_by = (select user_id from public.staff_users where email = 'ap-super-a@example.test')
        and (select stage = 'won' from public.leads where id = r.lead_id))::int
  from public.approval_requests r where r.id = :'rid';
SQL
)
[ "$got" = 1 ] || fail "decide, then won: the request is not approved by Super A, or the lead is not won"
echo "ok  race (T8): decide, then won: the request stays approved by Super A, the lead is won, and neither session deadlocks"

# (2) won, then decide
echo "select pg_advisory_lock(4207);" >&4
k_holds 4207
lk_start a3 ap-staff@example.test aal2 "begin;
select public.mark_lead_won('$lead3'::uuid, 'E2E won: before the decision');
select pg_advisory_lock(4207);
commit;"
pid_a3=$lk_pid
waits_on a3 "$pid_a3" "wait_event = 'advisory'" || fail "session A3 could not mark the lead won and hold it: $(first_error "$dir/a3.err")"
lk_start b3 ap-super-b@example.test fresh \
  "select public.decide_approval('$lk3'::uuid, 'approved'::text, 'E2E race: decided after the lead was won'::text);"
pid_b3=$lk_pid
waits_on b3 "$pid_b3" "$row_wait" \
  || fail "the decision never waited on the open won close$( [ -s "$dir/b3.err" ] && echo ": $(first_error "$dir/b3.err")")"
echo "ok  race (T8): a decision waits while marking its lead won is open"
echo "select pg_advisory_unlock(4207);" >&4
wait "$pid_a3"; code=$?
no_deadlock a3 b3
[ "$code" = 0 ] || fail "session A3 did not commit the won close (exit $code): $(first_error "$dir/a3.err")"
wait "$pid_b3"; code=$?
no_deadlock a3 b3
[ "$code" = 3 ] || fail "the decision after won did not end with its refusal (exit $code, want 3; 124 means it timed out)"
got=$(first_error "$dir/b3.err")
[ "$got" = "This request closed because the lead was won. Nothing was changed." ] \
  || fail "the decision after won is not refused as closed (got: $got)"
grep -qxF "HINT:  approval_already_closed" "$dir/b3.err" || fail "the decision after won has no hint approval_already_closed"
got=$(q -v rid="$lk3" <<'SQL'
select decision from public.approval_requests where id = :'rid';
SQL
)
[ "$got" = no_longer_needed ] || fail "won, then decide: the request is $got, not no_longer_needed"
echo "ok  race (T8): won, then decide: the decision is refused as closed because the lead was won, the request is no longer needed, no deadlock"

# (3) decide waits for the lead row lock
printf '%s\n' "begin;" "select 1 from public.leads where id = '$lead1' for no key update;" "select pg_advisory_xact_lock(4208);" >&4
k_holds 4208
lk_start d1 ap-super-b@example.test fresh \
  "select public.decide_approval('$lk1'::uuid, 'approved'::text, 'E2E race: decided after the lead lock'::text);"
pid_d1=$lk_pid
waits_on d1 "$pid_d1" "$row_wait" \
  || fail "decide never waited on the lead row lock$( [ -s "$dir/d1.err" ] && echo ": $(first_error "$dir/d1.err")")"
echo "ok  race (T8): decide_approval waits for the lead row lock that marking a lead won or lost takes"
echo "rollback;" >&4
wait "$pid_d1"; code=$?
no_deadlock d1
[ "$code" = 0 ] || fail "the decision did not go through once the lead lock was released (exit $code): $(first_error "$dir/d1.err")"
got=$(q -v rid="$lk1" <<'SQL'
select (decision = 'approved' and decision_reason = 'E2E race: decided after the lead lock'
        and decided_by = (select user_id from public.staff_users where email = 'ap-super-b@example.test'))::int
  from public.approval_requests where id = :'rid';
SQL
)
[ "$got" = 1 ] || fail "after the lead lock was released, the request is not approved by Super B"

exec 4>&-
wait "$pid_k"; code=$?
[ "$code" = 0 ] || fail "session K did not end on its own (exit $code, want 0; 124 means it timed out): $(first_error "$dir/k.out")"
lk_pids=""
wait_for "select (count(*) = 0)::int from pg_stat_activity where application_name like 'race-%'" "" 100 \
  || fail "a lead-lock race session is still connected"
echo "ok  race (T8): once the lead lock is released the waiting decision goes through, and every session ended"
