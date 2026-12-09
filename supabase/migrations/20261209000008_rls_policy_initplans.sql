-- Pulsebay Command Centre — 00b: RLS policies call their helper functions once per statement
--   * Every policy in public wraps is_aal2(), is_staff(), is_super() and auth.uid() in a scalar
--     sub-select, so Postgres runs each one once per statement (an InitPlan) instead of once per
--     row, and the planner estimates the real row count (spec 00b FR-11).
--   * Only the USING expressions change. Policy names, tables, commands, permissive/restrictive
--     and roles stay as migrations 1, 3 and 4 created them. No WITH CHECK, function, grant,
--     view or table changes.
--   * can_see_location(id) takes a column, so it still runs per row.
-- Runs in one transaction and is safe to run twice.

begin;

-- 1. Two-step sign-in (restrictive, all commands) on all 19 RLS tables
do $$ declare t text; begin
  foreach t in array array['settings','locations','staff_users','staff_user_locations','staff_invites',
                           'audit_events','business_events',
                           'operating_entities','location_billing_models','landlords','landlord_locations',
                           'services','tariffs','ref_items','aggregators','holidays',
                           'leads','lead_activities','short_term_enquiries'] loop
    execute format('alter policy require_aal2 on public.%I using ((select public.is_aal2()))', t);
  end loop;
end $$;

-- 2. Staff read reference and lead data (migrations 3 and 4)
do $$ declare t text; begin
  foreach t in array array['operating_entities','location_billing_models','landlords','landlord_locations',
                           'services','tariffs','ref_items','aggregators','holidays',
                           'leads','lead_activities','short_term_enquiries'] loop
    execute format('alter policy staff_read on public.%I using ((select public.is_staff()))', t);
  end loop;
end $$;

-- 3. Foundation read policies (migration 1)
alter policy settings_read             on public.settings             using ((select public.is_staff()));
alter policy business_events_read      on public.business_events      using ((select public.is_staff()));
alter policy staff_invites_read        on public.staff_invites        using ((select public.is_super()));
alter policy audit_events_read         on public.audit_events         using ((select public.is_super()));
alter policy staff_users_read          on public.staff_users          using ((select public.is_staff()) or user_id = (select auth.uid()));
alter policy staff_user_locations_read on public.staff_user_locations using ((select public.is_staff()) or user_id = (select auth.uid()));
alter policy locations_read            on public.locations            using ((select public.is_staff()) or public.can_see_location(id));

commit;
