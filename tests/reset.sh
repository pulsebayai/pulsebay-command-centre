#!/bin/bash
# Recreate a local test database and apply shim + migrations + seed
set -e
export PGOPTIONS="-c client_min_messages=warning"
P="psql -h ${PGHOST:-/tmp} -p ${PGPORT:-5433} -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists cctest" -c "create database cctest" >/dev/null
for r in anon authenticated service_role supabase_auth_admin; do $P -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='$r') then create role $r nologin; end if; end \$\$" ; done
grep -v '^create role' tests/shim.sql | $P -d cctest
for f in supabase/migrations/*.sql; do $P -d cctest -f $f; done
$P -d cctest -f supabase/seed.sql
echo "db ready"
