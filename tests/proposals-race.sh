#!/bin/bash
# Spec 05 T5: every proposal action locks the lead row first, then the version (04 T8's one lock order), proved with
# real sessions. Run by tests/run.sh right after tests/approvals-race.sh; uses the fixtures tests/proposals.sql leaves
# (found by their availability notes and request reasons). Needs Postgres 16 on PGHOST/PGPORT (default /tmp:5433) with
# trust auth, like run.sh. Never run against a hosted project.
#   1. Send waits for a won or lost close's lead lock: K holds the lead `for no key update`; a send waits, then succeeds.
#   2. Send, then won: A sends and holds; marking the lead won waits; A commits; both succeed.
#   3. Won, then send: A marks the lead won and holds; a send waits; A commits; the send is refused (lead_closed).
#   4. A decision against a 05 action on the same lead, both orders: the second waits, then succeeds; no deadlock.
#   5. Two starts on one proposal: the second waits, then gets draft_exists naming the first; one new version.
#   6. Two sends of one version: the second waits, then gets already_sent; one PROPOSAL_SENT.
# Session K is the controller: it holds an advisory lock (or the lead row) until told to let go (its input is a FIFO on
# fd 4). Every other session is started with fd 4 closed (`4>&-`), so K sees EOF at the end and ends on its own.
# Waits are polled in pg_stat_activity, bounded at 10 s (state, never a fixed sleep).
# Output is db-junit's format: one `ok  …` line per check; on the first failure, `ERROR:  FAIL proposals-race …` and
# exit 1. A trap stops every background session on any exit, so a failed step can't hang CI.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/proposals-race.sh"; fi

H="${PGHOST:-/tmp}"
P="${PGPORT:-5433}"
LIMIT=60          # seconds any one session may live (GNU timeout), so nothing outlives a stuck step
dir=$(mktemp -d)
pids=""
cleanup() {
  exec 4>&- 2>/dev/null
  for p in $pids; do kill "$p" 2>/dev/null; done
  for p in $pids; do wait "$p" 2>/dev/null; done
  rm -rf "$dir"
}
trap cleanup EXIT

q() { psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "ERROR:  FAIL proposals-race $1"; exit 1; }
first_error() { sed -n 's/^.*ERROR:  //p' "$1" | head -1; }
wait_for() {   # wait_for <sql> <pid or ""> <tenths of a second>: 0 once the query prints 1
  local n=0
  while [ "$n" -lt "$3" ]; do
    [ "$(q -c "$1" 2>/dev/null)" = 1 ] && return 0
    if [ -n "$2" ] && ! kill -0 "$2" 2>/dev/null; then return 1; fi
    sleep 0.1
    n=$((n + 1))
  done
  return 1
}

# Fixtures. Before FR-1 there is no proposal table: each lookup reads '' and setup fails on the first one.
fx() {   # fx <version|proposal|request> <note or reason>: the id, or ''
  q -v kind="$1" -v txt="$2" <<'SQL'
select set_config('race.kind', :'kind', false), set_config('race.txt', :'txt', false) \g /dev/null
do $$ begin
  perform set_config('race.id', '', false);
  if to_regclass('public.proposal_versions') is not null then
    perform set_config('race.id', coalesce(case current_setting('race.kind')
      when 'version' then (select v.id::text from public.proposal_versions v where v.availability_note = current_setting('race.txt'))
      when 'proposal' then (select v.proposal_id::text from public.proposal_versions v where v.availability_note = current_setting('race.txt'))
      else (select r.id::text from public.approval_requests r where r.reason = current_setting('race.txt') and r.decision is null) end, ''), false);
  end if;
end $$;
select current_setting('race.id');
SQL
}
need() {   # need <var> <kind> <text>
  local v
  v=$(fx "$2" "$3") || fail "setup: could not read fixture \"$3\""
  [ -n "$v" ] || fail "setup: fixture \"$3\" not found"
  printf -v "$1" '%s' "$v"
}
need v1 version 'E2E race: send waits for the lead lock'
need v2 version 'E2E race: send, then won'
need v3 version 'E2E race: won, then send'
need r4 request 'E2E race: a decision against a send'
need v4 version 'E2E race: a send against a decision'
need r5 request 'E2E race: a decision after a send'
need v5 version 'E2E race: a send before a decision'
need p6 proposal 'E2E race: two starts'
need v7 version 'E2E race: two sends'
lead_of() {
  q -v v="$1" <<'SQL'
select p.lead_id from public.proposal_versions v join public.proposals p on p.id = v.proposal_id where v.id = :'v';
SQL
}
lead1=$(lead_of "$v1"); lead2=$(lead_of "$v2"); lead3=$(lead_of "$v3")
[ -n "$lead1" ] && [ -n "$lead2" ] && [ -n "$lead3" ] || fail "setup: the fixtures' leads were not found"

start() {   # start <name> <email> <level> <sql>: a background session; its pid goes in spid
  PGAPPNAME="prace-$1" timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 \
    > "$dir/$1.out" 2> "$dir/$1.err" 4>&- <<SQL &
select public._as('$2', '$3');
set role authenticated;
$4
SQL
  spid=$!
  pids="$pids $spid"
}
waits_on() {   # waits_on <name> <pid> <wait_event filter>
  wait_for "select count(*) from pg_stat_activity where application_name = 'prace-$1' and wait_event_type = 'Lock' and $3" "$2" 100
}
row_wait="wait_event in ('transactionid', 'tuple')"
no_deadlock() {
  for f in "$@"; do
    grep -qi "deadlock" "$dir/$f.err" && fail "session $f ended in a deadlock (40P01): $(first_error "$dir/$f.err")"
  done
  return 0
}
ends() {   # ends <name> <pid> <want exit code>
  wait "$2"; local code=$?
  no_deadlock "$1"
  [ "$code" = "$3" ] || fail "session $1 ended with exit $code, want $3 (3: a refusal; 124: it timed out): $(first_error "$dir/$1.err")"
}

mkfifo "$dir/k.in"
exec 4<>"$dir/k.in"
PGAPPNAME=prace-k timeout "$LIMIT" psql -h "$H" -p "$P" -U postgres -d cctest -X -q -At -v ON_ERROR_STOP=1 \
  -f "$dir/k.in" > "$dir/k.out" 2>&1 4>&- &
pid_k=$!
pids="$pids $pid_k"
k_holds() {   # k_holds <advisory key>
  wait_for "select count(*) from pg_locks l join pg_stat_activity s using (pid)
            where s.application_name = 'prace-k' and l.locktype = 'advisory' and l.objid = $1 and l.granted" "$pid_k" 100 \
    || fail "session K could not take advisory lock $1: $(first_error "$dir/k.out")"
}
holds() {   # holds <name> <pid>: the session did its action and now waits on K's advisory lock
  waits_on "$1" "$2" "wait_event = 'advisory'" || fail "session $1 could not act and hold: $(first_error "$dir/$1.err")"
}

# 1. Send waits for the lead lock a won or lost close takes
printf '%s\n' "begin;" "select 1 from public.leads where id = '$lead1' for no key update;" "select pg_advisory_xact_lock(5201);" >&4
k_holds 5201
start b1 pp-staff@example.test aal2 "select public.mark_proposal_sent('$v1'::uuid, null::date, null::text);"
pid_b1=$spid
waits_on b1 "$pid_b1" "$row_wait" || fail "(1) session B never waited on the lead row lock$( [ -s "$dir/b1.err" ] && echo ": $(first_error "$dir/b1.err")")"
echo "ok  proposals-race (1): sending waits while the lead row is locked as a won or lost close locks it"
echo "rollback;" >&4
ends b1 "$pid_b1" 0
got=$(q -v v="$v1" <<'SQL'
select (l.stage = 'proposal_sent' and l.next_followup = v.sent_on + v.followup_days[1] and v.sent_at is not null)::int
  from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id where v.id = :'v';
SQL
)
[ "$got" = 1 ] || fail "(1) after the lock was released the version is not sent, or the lead is not at Proposal sent with the first plan day"
echo "ok  proposals-race (1): once the lock is released the send goes through: Proposal sent, next follow-up on the first plan day"

# 2. Send, then won
echo "select pg_advisory_lock(5202);" >&4
k_holds 5202
start a2 pp-staff@example.test aal2 "begin;
select public.mark_proposal_sent('$v2'::uuid, null::date, null::text);
select pg_advisory_lock(5202);
commit;"
pid_a2=$spid
holds a2 "$pid_a2"
start b2 pp-staff-2@example.test aal2 "select public.mark_lead_won('$lead2'::uuid, 'E2E race: won after a send');"
pid_b2=$spid
waits_on b2 "$pid_b2" "$row_wait" || fail "(2) marking the lead won never waited on the open send$( [ -s "$dir/b2.err" ] && echo ": $(first_error "$dir/b2.err")")"
echo "ok  proposals-race (2): marking a lead won waits while a send on it is open"
echo "select pg_advisory_unlock(5202);" >&4
ends a2 "$pid_a2" 0
ends b2 "$pid_b2" 0
got=$(q -v v="$v2" <<'SQL'
select (v.sent_at is not null and l.stage = 'won')::int
  from public.proposal_versions v join public.proposals p on p.id = v.proposal_id join public.leads l on l.id = p.lead_id where v.id = :'v';
SQL
)
[ "$got" = 1 ] || fail "(2) send, then won: the version is not sent, or the lead is not won"
echo "ok  proposals-race (2): send, then won: the version is sent, the lead is won, and neither session deadlocks"

# 3. Won, then send
echo "select pg_advisory_lock(5203);" >&4
k_holds 5203
start a3 pp-staff-2@example.test aal2 "begin;
select public.mark_lead_won('$lead3'::uuid, 'E2E race: won before a send');
select pg_advisory_lock(5203);
commit;"
pid_a3=$spid
holds a3 "$pid_a3"
start b3 pp-staff@example.test aal2 "select public.mark_proposal_sent('$v3'::uuid, null::date, null::text);"
pid_b3=$spid
waits_on b3 "$pid_b3" "$row_wait" || fail "(3) the send never waited on the open won close$( [ -s "$dir/b3.err" ] && echo ": $(first_error "$dir/b3.err")")"
echo "ok  proposals-race (3): a send waits while marking its lead won is open"
echo "select pg_advisory_unlock(5203);" >&4
ends a3 "$pid_a3" 0
ends b3 "$pid_b3" 3
got=$(first_error "$dir/b3.err")
[ "$got" = "This lead was closed, so the proposal can't be sent. Reopen the lead first." ] || fail "(3) the send after won is not refused as closed (got: $got)"
grep -qxF "HINT:  lead_closed" "$dir/b3.err" || fail "(3) the send after won has no hint lead_closed"
got=$(q -v v="$v3" <<'SQL'
select (sent_at is null)::int from public.proposal_versions where id = :'v';
SQL
)
[ "$got" = 1 ] || fail "(3) won, then send: the version was sent"
echo "ok  proposals-race (3): won, then send: the send is refused with lead_closed and nothing was sent"

# 4. A decision against a 05 action on the same lead, both orders
echo "select pg_advisory_lock(5204);" >&4
k_holds 5204
start a4 pp-super-b@example.test fresh "begin;
select public.decide_approval('$r4'::uuid, 'approved'::text, 'E2E race: approved against a send'::text);
select pg_advisory_lock(5204);
commit;"
pid_a4=$spid
holds a4 "$pid_a4"
start b4 pp-staff@example.test aal2 "select public.mark_proposal_sent('$v4'::uuid, null::date, null::text);"
pid_b4=$spid
waits_on b4 "$pid_b4" "$row_wait" || fail "(4) the send never waited on the open decision$( [ -s "$dir/b4.err" ] && echo ": $(first_error "$dir/b4.err")")"
echo "ok  proposals-race (4): a send waits while a decision on the same lead is open"
echo "select pg_advisory_unlock(5204);" >&4
ends a4 "$pid_a4" 0
ends b4 "$pid_b4" 0
got=$(q -v r="$r4" -v v="$v4" <<'SQL'
select ((select decision = 'approved' from public.approval_requests where id = :'r')
        and (select sent_at is not null from public.proposal_versions where id = :'v'))::int;
SQL
)
[ "$got" = 1 ] || fail "(4) decide, then send: the request is not approved, or the version is not sent"
echo "ok  proposals-race (4): decide, then send: both go through, no deadlock"

echo "select pg_advisory_lock(5205);" >&4
k_holds 5205
start a5 pp-staff@example.test aal2 "begin;
select public.mark_proposal_sent('$v5'::uuid, null::date, null::text);
select pg_advisory_lock(5205);
commit;"
pid_a5=$spid
holds a5 "$pid_a5"
start b5 pp-super-b@example.test fresh "select public.decide_approval('$r5'::uuid, 'approved'::text, 'E2E race: approved after a send'::text);"
pid_b5=$spid
waits_on b5 "$pid_b5" "$row_wait" || fail "(4) the decision never waited on the open send$( [ -s "$dir/b5.err" ] && echo ": $(first_error "$dir/b5.err")")"
echo "ok  proposals-race (4): a decision waits while a send on the same lead is open"
echo "select pg_advisory_unlock(5205);" >&4
ends a5 "$pid_a5" 0
ends b5 "$pid_b5" 0
got=$(q -v r="$r5" -v v="$v5" <<'SQL'
select ((select decision = 'approved' from public.approval_requests where id = :'r')
        and (select sent_at is not null from public.proposal_versions where id = :'v'))::int;
SQL
)
[ "$got" = 1 ] || fail "(4) send, then decide: the version is not sent, or the request is not approved"
echo "ok  proposals-race (4): send, then decide: both go through, no deadlock"

# 5. Two starts on one proposal
echo "select pg_advisory_lock(5206);" >&4
k_holds 5206
start a6 pp-staff@example.test aal2 "begin;
select public.start_proposal_version('$p6'::uuid);
select pg_advisory_lock(5206);
commit;"
pid_a6=$spid
holds a6 "$pid_a6"
start b6 pp-staff-2@example.test aal2 "select public.start_proposal_version('$p6'::uuid);"
pid_b6=$spid
waits_on b6 "$pid_b6" "$row_wait" || fail "(5) the second start never waited on the first$( [ -s "$dir/b6.err" ] && echo ": $(first_error "$dir/b6.err")")"
echo "ok  proposals-race (5): a second start waits while the first is open"
echo "select pg_advisory_unlock(5206);" >&4
ends a6 "$pid_a6" 0
ends b6 "$pid_b6" 3
want=$(q -v p="$p6" <<'SQL'
select 'E2E Proposals Staff already started version 2 at '
       || to_char(created_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') || '.'
  from public.proposal_versions where proposal_id = :'p' and version_no = 2;
SQL
)
got=$(first_error "$dir/b6.err")
[ -n "$want" ] && [ "$got" = "$want" ] || fail "(5) the second start is not refused with the first start (got: $got; want: $want)"
grep -qxF "HINT:  draft_exists" "$dir/b6.err" || fail "(5) the second start has no hint draft_exists"
got=$(q -v p="$p6" <<'SQL'
select count(*) from public.proposal_versions where proposal_id = :'p';
SQL
)
[ "$got" = 2 ] || fail "(5) two starts made $got versions, want 2"
echo "ok  proposals-race (5): the second start gets draft_exists naming the first, and exactly one new version exists"

# 6. Two sends of one version
echo "select pg_advisory_lock(5207);" >&4
k_holds 5207
start a7 pp-staff@example.test aal2 "begin;
select public.mark_proposal_sent('$v7'::uuid, null::date, null::text);
select pg_advisory_lock(5207);
commit;"
pid_a7=$spid
holds a7 "$pid_a7"
start b7 pp-staff-2@example.test aal2 "select public.mark_proposal_sent('$v7'::uuid, null::date, null::text);"
pid_b7=$spid
waits_on b7 "$pid_b7" "$row_wait" || fail "(6) the second send never waited on the first$( [ -s "$dir/b7.err" ] && echo ": $(first_error "$dir/b7.err")")"
echo "ok  proposals-race (6): a second send of the same version waits while the first is open"
echo "select pg_advisory_unlock(5207);" >&4
ends a7 "$pid_a7" 0
ends b7 "$pid_b7" 3
want=$(q -v v="$v7" <<'SQL'
select 'E2E Proposals Staff already marked this version sent at '
       || to_char(sent_at at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am') || '. Nothing was changed.'
  from public.proposal_versions where id = :'v';
SQL
)
got=$(first_error "$dir/b7.err")
[ -n "$want" ] && [ "$got" = "$want" ] || fail "(6) the second send is not refused with the first send (got: $got; want: $want)"
grep -qxF "HINT:  already_sent" "$dir/b7.err" || fail "(6) the second send has no hint already_sent"
got=$(q -v v="$v7" <<'SQL'
select count(*) from public.business_events where type = 'PROPOSAL_SENT' and record_id = :'v';
SQL
)
[ "$got" = 1 ] || fail "(6) two sends logged $got PROPOSAL_SENT events, want 1"
echo "ok  proposals-race (6): the second send gets already_sent, and exactly one PROPOSAL_SENT is logged"

# K must end by itself on EOF once fd 4 is closed; then no session may be left
exec 4>&-
wait "$pid_k"; code=$?
[ "$code" = 0 ] || fail "session K did not end on its own (exit $code, want 0; 124 means it timed out): $(first_error "$dir/k.out")"
for p in $pids; do kill -0 "$p" 2>/dev/null && fail "a race session process ($p) is still running"; done
pids=""
wait_for "select (count(*) = 0)::int from pg_stat_activity where application_name like 'prace-%'" "" 100 \
  || fail "a race session is still connected"
echo "ok  proposals-race: every session ended on its own"
