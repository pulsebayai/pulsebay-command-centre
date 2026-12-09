-- Pulsebay Command Centre — 00b: explicit privileges for the API roles in public
--   * service_role gets exactly the table access the e2e harness needs, and nothing else.
--     Its writes bypass RLS but still fire the version-guard, append-only and audit triggers.
--   * No API role (anon, authenticated, service_role) uses a sequence directly.
--   * Objects that postgres creates in public from now on start with no access for the API
--     roles; every migration grants what it needs explicitly (as all migrations already do).
-- Local stack, CI and hosted projects end in the same state whatever their platform defaults.
-- Runs in one transaction and is safe to run twice.

begin;

-- 1. service_role: start from nothing on every object in public
revoke all on all tables    in schema public from service_role;
revoke all on all sequences in schema public from service_role;
revoke all on all functions in schema public from service_role;

-- 2. Exactly what web/e2e/** needs (spec 00b FR-1); reads also cover the WHERE of each update/delete
grant select, update         on public.settings             to service_role;
grant select                 on public.locations            to service_role;
grant select, update         on public.staff_users          to service_role;
grant select, insert, update on public.staff_invites        to service_role;
grant select, insert, delete on public.staff_user_locations to service_role;
grant select on public.leads, public.lead_activities, public.tariffs, public.audit_events to service_role;
-- As migration 1 granted (the admin edge function and the harness call apply_invite_for_existing)
grant execute on function public.apply_staff_invite(uuid, text), public.apply_invite_for_existing(text) to service_role;

-- 3. Sequences: inserts happen inside security definer functions, as the owner
revoke all on all sequences in schema public from anon, authenticated;

-- 4. Future objects created by postgres in public: no access for the API roles by default
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;

commit;
