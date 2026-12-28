# Changing who is a super admin

> **Approved** by Sankar on 28 December 2026, when asked whether both owners agree (PRD 4.4). It is about who holds the role. What a super admin may decide inside the app is separate: Sankar chose the same day that super admins may approve their own requests there, which is still to be built.

Super admins can do everything in Command Centre: prices, approvals, people and settings. Today they are Sankar and Raja. The app itself can't make, change or remove a super admin, so that nobody can give themselves that power from inside it.

## The rule
1. **Both owners agree in writing** before any change: who, what, from which day and why. An email between them is enough. One owner alone is never enough, except to turn someone off in an emergency (below).
2. **At least two super admins stay active.** If one is locked out or their account is misused, only the other can step in.
3. Only a named person with their own `@pulsebay.in` address can be one. Never a shared mailbox.
4. **An owner makes the change** in Supabase, with the statement below. Claude can fill it in, but doesn't run it on production.
5. The change is recorded by itself in the audit log, with the reason. Add a line to the table at the end of this page by pull request.
6. **Check it afterwards:** the other owner opens **Team** and sees the right people with the right roles.

## How to make the change
In Supabase, project **pulsebay-cc**, **SQL editor**. Check the project name first. Each block must finish without an error; if it shows one, nothing was changed.

**Add a super admin.** First invite them from **Team** as Pulsebay staff, and let them sign in once and set up their authenticator. Then:
```sql
do $$
declare n int;
begin
  perform set_config('pb.reason', 'Agreed by both owners on <date>: <why>', true);
  update public.staff_users set role = 'super_admin', kyc_verifier = false, updated_at = now()
   where email = '<their address>' and role = 'staff' and status = 'active';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Expected 1 person, found %. Nothing was changed.', n; end if;
end $$;
```

**Make a super admin ordinary staff again.** It refuses if fewer than two would be left. It also takes them off the list that makes someone a super admin when their login is created:
```sql
do $$
declare n int;
begin
  perform set_config('pb.reason', 'Agreed by both owners on <date>: <why>', true);
  update public.staff_users set role = 'staff', updated_at = now()
   where email = '<their address>' and role = 'super_admin';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Expected 1 person, found %. Nothing was changed.', n; end if;
  if (select count(*) from public.staff_users where role = 'super_admin' and status = 'active') < 2 then
    raise exception 'Fewer than two active super admins would be left. Nothing was changed.';
  end if;
  update public.settings set value = value - '<their address>' where key = 'bootstrap_super_admins';
end $$;
```
If they are leaving, turn off their access from **Team** afterwards.

`supabase/seed.sql` also holds that list. Change it by pull request at the same time, so that a new project starts with the right people.

## Turn a super admin off in an emergency
When their account or phone may be in someone else's hands, the other owner does this alone and at once, then tells them by phone:
```sql
do $$
declare n int;
begin
  perform set_config('pb.reason', 'Emergency: <why>', true);
  update public.staff_users set status = 'disabled', updated_at = now()
   where email = '<their address>' and role = 'super_admin';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Expected 1 person, found %. Nothing was changed.', n; end if;
end $$;
```
The app stops working for them immediately, even where they are signed in. Then follow `incident-runbook.md`. To turn them on again, once their authenticator has been reset, run it with `'active'` in place of `'disabled'`.

Access to Supabase, Vercel, Amazon, GitHub and Google is separate. A super admin who leaves, or whose account was misused, is removed there too.

## Record of changes
| Date | Change | Agreed by | Reason |
|---|---|---|---|
| At release 1a | Sankar and Raja, from the starting data | – | First set-up |
