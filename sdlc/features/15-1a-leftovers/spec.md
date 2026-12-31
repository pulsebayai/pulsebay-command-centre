# Spec: Left over from 1a, parts B to D (15)
Status: approved by the project coordinator · 2026-12-29 · Part A (phone menu) is in ./plan.md

## B. Tell the other super admin about a price change
PRD 4.4: "High-risk actions notify the other super admin." PRD AC-18: a super admin changes the tariff. Sankar accepted going live without it (F1, 2026-12-27).

- **When:** a super admin sets a new price, ends one, or cancels one that hasn't started. Nobody else can change prices.
- **Who:** every other active super admin. The person who made the change gets nothing.
- **What it says:** who; the service; the location, or "All locations"; the old and new price with their unit; the first or last day; deposit, notice and minimum commitment when they changed; the reason; a link to Settings, Tariffs.
- **How:** 06b's outbox and mailer, in the same transaction as the change. An email problem never stops the price change.
- It follows the existing **approval emails** switch, whose text in Settings then says plainly that it covers approvals and price changes, and that turning it off stops both. It starts off, as today.

**Acceptance**
- B-1 Each of the three changes queues one email per other active super admin, and none to the person who made it, staff, landlords or anyone switched off.
- B-2 A refused change (no reason, no fresh code, not a super admin) queues nothing, and changes nothing.
- B-3 The email holds the old and new values. A first price for a location says that there was none before.
- B-4 With the switch off, nothing is queued. With a fault while queueing, the price is still saved.
- B-5 Made-up and outside addresses are never emailed (06b's rules).
- B-6 `set_tariff`, `end_tariff` and `cancel_scheduled_tariff` otherwise behave as before: `tests/settings.sql` passes unedited.

## C. Audit log screen
PRD 2.1 and the roles table (super admin: "audit log"). The log has been written since 01; only the screen is missing.

- **Where:** a tab in Settings, "Audit log", for super admins only, as "Emails" is. The database already gives the log to nobody else.
- **Each row:** when, who, what in plain words ("Changed a price", "Added a team member"), which record, and the reason. Opening it shows every changed field, before and after. Times are IST, amounts in rupees.
- **Filters:** person, kind of record, from and to date. Newest first, 50 at a time with "Show more".
- It can't be edited or exported here. Exports are their own item in the PRD.
- Changes made by the system or before anyone signed in say "System".

**Acceptance**
- C-1 A super admin sees the rows, filtered by person, kind and date. Staff and landlords don't see the tab, its address refuses them, and the database returns no row.
- C-2 Every audited table has a plain name. A test compares the list with the tables that have an audit trigger, so a later feature can't forget one.
- C-3 Only changed fields show for a change; an added or removed record shows its filled-in fields. Ids show as names where the app has them.
- C-4 Rows added while reading are neither skipped nor shown twice by "Show more".
- C-5 Empty, loading and error states; 390 px with no sideways scroll; works by keyboard.

## D. Remove the unused fallbacks to Supabase's old keys
08's T7. The old keys are off on dev and staging, and production starts without them, so these lines can only hide a missing setting.

- The app reads `VITE_SUPABASE_PUBLISHABLE_KEY` only. `admin` and `mailer` read `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` only.
- The build still refuses a secret key in either browser setting, old name included, because a wrong value there would be public.

**Acceptance**
- D-1 With only the old names set, the app, `admin` and `mailer` stop with their existing "not set up" answer, and make no call.
- D-2 With the new names, everything works as before: the full suite, and a dev regression before merge.

## Technical choices (for the coordinator)
- **T1 One migration**, `<date>000018_tariff_notice.sql`, for B, with one index for C: `audit_events (actor, id desc)`. It needs the schema lock that 14 holds, so it comes after 14 on the same branch.
- **T2 The three price functions call the queue themselves**, rather than a trigger on `tariffs`. Setting a price also closes the version before it, so a trigger would report one change twice. Prices loaded by a migration send nothing.
- **T3 No new switch.** A fourth one would be one more thing to set at go-live, for the same two readers.
- **T4 C reads the table directly** through its existing rule, paging by id. No new function, so there is nothing for the CSP read rule to allow.
- **T5 Order: C, B, D.** C has no database need of its own beyond the index. D goes last, because it touches about 30 test files.
- **T6 A second branch, `claude/15-1a-leftovers`, stacked on 14's**, with its own draft pull request, so that D's change to `admin` is reviewed, and if needed undone, apart from customer records (the coordinator's choice). Neither merges before 1a is live.

## Changes to existing tests (for the coordinator)
- **C1** About 30 web test files set `VITE_SUPABASE_ANON_KEY` to a dummy value: the name becomes `VITE_SUPABASE_PUBLISHABLE_KEY`. Nothing else in them changes.
- **C2** `supabase-key`, `admin-handle`, `mailer-send` and `new-key-names` tests expect the fallbacks. Those cases are turned round: the old key alone is now refused (D-1).
- **C3** Exact lists gain the new email kind and Settings tab: `emails.sql`, `Emails.test.tsx`, `SettingsPage.test.tsx`, `csp.spec.ts`.
- **C4** The approval emails card's text in Settings (B).

## Left out
- **Proposed for the roadmap, not built (coordinator, 2026-12-29):** telling the other super admin when a billing firm's bank details change, because a wrong account sends clients' money astray. The coordinator asks Sankar later.
- Notices for other high-risk actions, such as billing changes and team changes. The PRD names no list; only the tariff has its own acceptance test. The audit log screen shows the others. Adding billing changes later is small.
- 21's work: blanking a deleted lead's details in the audit log.

## Privacy
The audit log holds leads' and customers' contact details, and company tax numbers. Only super admins read it, as today. The screen adds no copy, no log line and no export.
