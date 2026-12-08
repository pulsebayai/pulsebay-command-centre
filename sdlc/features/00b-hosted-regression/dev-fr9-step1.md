# Dev (pulsebay-cc-dev) FR-9 step 1, query 1 — table grants in public for anon/authenticated/service_role
Run by Sankar in the dev SQL editor, 2026-12-08. Read-only.

Summary (22 relations, identical pattern on each):
- anon: no privileges on any relation.
- authenticated: SELECT only.
- service_role: MAINTAIN, REFERENCES, TRIGGER, TRUNCATE (no SELECT/INSERT/UPDATE/DELETE).

Relations: aggregators, audit_events, business_events, current_billing_models, current_tariffs, holidays, landlord_locations, landlords, lead_activities, lead_overview, leads, location_billing_models, locations, operating_entities, ref_items, services, settings, short_term_enquiries, staff_invites, staff_user_locations, staff_users, tariffs.

Note: MAINTAIN exists only from Postgres 17, so hosted dev runs Postgres 17 (CI's DB container is Postgres 16; the e2e local stack uses major_version 17).

# Query 2 — pg_default_acl (verbatim, 2026-12-08)
| defaclrole | defaclnamespace | defaclobjtype | defaclacl |
|---|---|---|---|
| supabase_admin | public | S | {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin} |
| supabase_admin | public | f | {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin} |
| supabase_admin | public | r | {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin} |
| supabase_admin | extensions | S | {postgres=r*w*U*/supabase_admin} |
| supabase_admin | extensions | f | {postgres=X*/supabase_admin} |
| supabase_admin | extensions | r | {postgres=a*r*w*d*D*x*t*m*/supabase_admin} |
| supabase_admin | realtime | S | {postgres=rwU/supabase_admin,dashboard_user=rwU/supabase_admin} |
| supabase_admin | realtime | f | {postgres=X/supabase_admin,dashboard_user=X/supabase_admin} |
| supabase_admin | realtime | r | {postgres=a*r*wdDxtm/supabase_admin,dashboard_user=arwdDxtm/supabase_admin} |
| supabase_admin | graphql_public | S | {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin} |
| supabase_admin | graphql_public | f | {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin} |
| supabase_admin | graphql_public | r | {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin} |
| supabase_admin | graphql | S | {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin} |
| supabase_admin | graphql | f | {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin} |
| supabase_admin | graphql | r | {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin} |
| postgres | public | S | {postgres=rwU/postgres} |
| postgres | public | f | {postgres=X/postgres} |
| postgres | public | r | {postgres=arwdDxtm/postgres,anon=Dxtm/postgres,authenticated=Dxtm/postgres,service_role=Dxtm/postgres} |
| postgres | storage | S | {postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres} |
| postgres | storage | f | {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres} |
| postgres | storage | r | {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres} |
| supabase_auth_admin | auth | S | {postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin} |
| supabase_auth_admin | auth | f | {postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin} |
| supabase_auth_admin | auth | r | {postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin} |

Reading (orchestrator): for objects postgres creates in public — tables give anon/authenticated/service_role only D (truncate), x (references), t (trigger), m (maintain); sequences and functions give them nothing by default. Objects created by supabase_admin in public would get full access.

# Query 3 — supabase_migrations.schema_migrations (verbatim, 2026-12-08)
| version | name |
|---|---|
| 20261128000001 | foundation |
| 20261128000002 | audit_actor_and_reset_reason |
| 20261128000003 | settings_reference |
| 20261128000004 | leads |
| 20261128000005 | website_prices |
| 20261201000006 | stop_virtual_office |

All six migration files in supabase/migrations/ are recorded as applied; no `migration repair` needed.

# After the grants push (S2f), query 1 again — 2026-12-08, Sankar, read-only
Sankar pushed `20261208000007_service_role_grants.sql` to dev (`supabase db push --remote`, CLI 3.4.0). Query 1 then shows:
- service_role, exactly 15: audit_events SELECT; lead_activities SELECT; leads SELECT; locations SELECT; settings SELECT, UPDATE; staff_invites INSERT, SELECT, UPDATE; staff_user_locations DELETE, INSERT, SELECT; staff_users SELECT, UPDATE; tariffs SELECT. No MAINTAIN, TRUNCATE, REFERENCES or TRIGGER.
- authenticated: SELECT on all 22 relations (unchanged).
- anon: nothing (unchanged).
