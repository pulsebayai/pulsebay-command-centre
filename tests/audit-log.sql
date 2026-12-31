-- 15 part C: which tables write to the audit log, and who may read it. Runs after grants.sql. Run: ./tests/run.sh
-- web/src/staff/settings/AuditLog.test.tsx reads the list below and checks that the screen has a plain name for each,
-- so a later feature that audits a table fails here first, then there.
\set QUIET 1
\pset tuples_only on
\o /dev/null
with want(t) as (select unnest(string_to_array(
  -- audited:
  'aggregators approval_requests checklist_marks customer_contacts customer_locations customer_onboarding_facts customer_references customer_verifications customers documents holidays kyc_exceptions landlord_locations landlords lead_customers leads legal_entities location_billing_models locations onboarding_policies operating_entities proposal_lines proposal_versions proposals ref_items services settings short_term_enquiries staff_invites staff_user_locations staff_users tariffs'
  , ' '))),
have(t) as (select distinct c.relname::text from pg_trigger g join pg_proc p on p.oid = g.tgfoid join pg_class c on c.oid = g.tgrelid
             where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and p.proname in ('audit_row', 'audit_user_locations'))
select _t(not exists (select t from want except select t from have) and not exists (select t from have except select t from want),
          'the audited tables are exactly the ones the audit log screen names (differs: '
          || coalesce((select string_agg(t, ', ') from ((select t from want except select t from have) union (select t from have except select t from want)) d), 'none') || ')');
