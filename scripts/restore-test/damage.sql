-- 09: what a bad day could do: rows deleted, history rewritten, a price list changed, a user and
-- their authenticator gone, a function dropped. Run in the caller's transaction.
alter table public.audit_events disable trigger user;
alter table public.lead_activities disable trigger user;
alter table public.leads disable trigger user;
alter table public.tariffs disable trigger user;
delete from public.audit_events where id % 2 = 0;
delete from public.lead_activities;
delete from public.leads l where not exists (select 1 from public.proposals p where p.lead_id = l.id) and not exists (select 1 from public.approval_requests a where a.lead_id = l.id);
update public.leads set company = 'DAMAGED', owner_id = (select user_id from public.staff_users where email = 'restore-super-b@example.test');
update public.tariffs set price_paise = 1;
delete from auth.mfa_factors;
insert into auth.users (id, email) values (gen_random_uuid(), 'intruder@example.test');
drop function public.close_lead_lost(uuid, text, text, date);
