#!/bin/bash
# 17 AC-7: two verifiers at once, with two real sessions. Run by tests/run.sh after customers-race.sh.
#   1. Two different customers: two consecutive numbers, the second waits for the first.
#   2. The same customer: one number, and the second is told that there is one already.
#   3. A verification that fails after taking a number leaves no gap.
# Session A keeps its transaction open until this script writes to its FIFO; session B must be seen waiting on a lock
# (polled, bounded at 10 s) before A ends. Every session has a time limit. Local only.
set -o pipefail
cd "$(dirname "$0")/.." || exit 1
if [ "$TESTS_FILE_MARKERS" = 1 ]; then echo "## tests/onboarding-race.sh"; fi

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
insert into auth.users (email) values ('or-a@example.test'), ('or-b@example.test');
insert into public.staff_users (user_id, email, full_name, role, status, kyc_verifier) select id, email, 'E2E Onb Race ' || upper(substr(email, 4, 1)), 'staff', 'active', true from auth.users where email in ('or-a@example.test', 'or-b@example.test');
insert into public.customers (name, owner_id) select 'E2E Onb Race ' || n, s.user_id from generate_series(1, 5) n, public.staff_users s where s.email = 'or-a@example.test';
insert into public.legal_entities (customer_id, is_main, company_type, legal_name, registered_address)
select id, true, 'proprietorship', name, '1 Made Up Street' from public.customers where name like 'E2E Onb Race %';
insert into public.customer_contacts (customer_id, name, roles, entity_id) select customer_id, 'E2E Onb Race Person', '{spoc,signatory}', id from public.legal_entities where legal_name like 'E2E Onb Race %';
insert into public.documents (id, series_id, version_no, customer_id, entity_id, area, kind, contact_id, id_kind, given, state, file_name, content_type, size_bytes, created_by, decided_by, decided_at, name_matched)
select i, i, 1, c.customer_id, c.entity_id, 'identity', k, c.id, case when k = 'signatory_id' then 'voter_id' end, true, 'accepted', 'e2e.pdf', 'application/pdf', 10, s.user_id, s.user_id, now(), true
  from public.customer_contacts c, unnest(array['signatory_id', 'proprietor_pan']) k, lateral (select gen_random_uuid() as i where c.id is not null and k is not null) x, public.staff_users s
 where c.name = 'E2E Onb Race Person' and s.email = 'or-a@example.test';
SQL

verify() { echo "select public._as('$1@example.test'); set role authenticated;"; echo "select 'got ' || public.verify_customer((select id from public.customers where name = 'E2E Onb Race $2'));"; }
no() { q -c "select coalesce(substr(customer_no, 5)::int, 0) from public.customers where name = 'E2E Onb Race $1'"; }
# race <A's customer> <B's customer> <how A ends>: B starts while A's transaction is open, and must wait
race() {
  rm -f "$dir/a.in"; mkfifo "$dir/a.in"; exec 3<>"$dir/a.in"
  PGAPPNAME=or-a timeout 60 "${PSQL[@]}" -f "$dir/a.in" > "$dir/a.out" 2>&1 3>&- &
  pid_a=$!
  { echo "begin;"; verify or-a "$1"; } >&3
  wait_for "select exists (select 1 from pg_stat_activity where application_name = 'or-a' and state = 'idle in transaction' and query like '%verify_customer%')" "$pid_a" \
    || fail "session A could not verify: $(first_error "$dir/a.out")"
  verify or-b "$2" | PGAPPNAME=or-b timeout 60 "${PSQL[@]}" > "$dir/b.out" 2>&1 3>&- &
  pid_b=$!
  wait_for "select exists (select 1 from pg_stat_activity where application_name = 'or-b' and wait_event_type = 'Lock')" "$pid_b" \
    || fail "session B never waited for session A: $(first_error "$dir/b.out")"
  echo "$3;" >&3; exec 3>&-
  wait "$pid_a" || fail "session A did not end: $(first_error "$dir/a.out")"; pid_a=""
  wait "$pid_b"; pid_b=""
}
race 1 2 commit
[ "$(no 1)" -gt 0 ] && [ "$(no 2)" = $(( $(no 1) + 1 )) ] || fail "two customers should get consecutive numbers (got $(no 1) and $(no 2))"
echo "ok  race: AC-7 two customers verified at once get two consecutive numbers"
race 3 3 commit
grep -qxF "HINT:  customer_has_number" "$dir/b.out" || fail "the second should hear that there is a number (got: $(first_error "$dir/b.out"))"
[ "$(no 3)" = $(( $(no 2) + 1 )) ] && [ "$(q -c "select count(*) from public.customer_verifications v join public.customers c on c.id = v.customer_id where c.name = 'E2E Onb Race 3'")" = 1 ] || fail "one customer should get one number"
echo "ok  race: AC-7 two people verifying one customer: one number"
race 4 5 rollback
[ "$(no 4)" = 0 ] && [ "$(no 5)" = $(( $(no 3) + 1 )) ] || fail "a verification that failed should leave no gap (got $(no 4) and $(no 5))"
echo "ok  race: AC-7 a verification that fails leaves no gap"
