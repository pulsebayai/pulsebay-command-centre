# Plan: Left over from 1a (15)
Status: part A shipped in 1a (PR 87, 2026-12-31); parts B to D approved the same day, spec in ./spec.md · Branch: `claude/project-thread-zvgzkl`

Four small parts: **A** the phone menu (roadmap 13), **B** telling the other super admin about a tariff change (PRD 4.4, AC-18), **C** an audit log screen, **D** removing the unused fallbacks to Supabase's old keys. Only B needs a migration. B to D get their own spec here before they start.

## Part A: the menu on phones and tablets
**Problem.** Sankar found on staging that the top menu is cut off after Home on a phone. The menu could scroll sideways inside a strip too narrow to use. The browser tests opened pages by address, so they missed it. A tablet held upright hides items the same way.

**Change** (`web/src/staff/Layout.tsx` only): below 1280 px the menu gets its own row under the logo, with the label under each icon. It wraps instead of scrolling. From 1280 px it looks as before.

**Acceptance**
- A-1 At 360, 390, 768, 1024 and 1280 px, for a super admin, a staff member and a landlord: every item is fully on screen without scrolling, is tapped where it stands, and opens its page.
- A-2 Below 1280 px every item is at least 44 px tall, and the page doesn't scroll sideways.
- A-3 Names, order, counts and screen-reader text are unchanged (`Layout.test.tsx` unedited).

**Merging.** It has no migration, but shares one branch with 14, so it goes to `main` with 14 once 1a is live. The owner has accepted that phone use is rare.

- [x] A1. Test first: `web/e2e/specs/phone-menu.spec.ts`. Red on today's menu, all roles: "a tap in the middle of Home reaches it: expected true, received false".
- [x] A2. The change. Proof: that file, the whole local browser suite, lint, typecheck, unit tests.

## Parts B to D
Each step is a failing `test:` commit, then the code. On branch `claude/15-1a-leftovers`, stacked on 14's (T6).
- [x] C1. The screen: list, filters, detail, paging. Red: no "Audit log" tab. Proof: `npx vitest run src/staff/settings`.
- [x] C2. Browser test: super admin, refused roles, 390 px; the CSP routes.
- [x] B1. Migration 18: the email kind, its content and the three functions. Red: nothing queued. Proof: `npm run test:db`, with `tests/settings.sql` unedited.
- [x] B2. The email's wording in `render.ts` and the switch's text. Proof: the mailer's tests.
- [x] D1. The fallbacks go. A security review of `admin` of its own, as 08 had.
- [ ] Full suite, review of the whole diff (done locally; GitHub's run is the proof). After 1a is live: dev, with 14.

## Session log
**2026-12-29, part A.**
- Red (A1), menu unchanged: 6 of 6 failed (three roles at 390 and 360 px) with "a tap in the middle of Home reaches it", expected true, received false. The widths 768, 1024 and 1280 were added after a screenshot showed that a tablet still hid three items, so the breakpoint moved from 768 to 1280 px.
- Green (A2): every phone-menu test, lint, typecheck, 1,043 unit tests. Whole local browser suite: 644 passed, 7 failed, 5 did not run after a failure, 1 skipped.
- The 7 come from the cloud container, not from the change: 2 guard tests start a second Playwright that looks for Chrome in its default folder ("Executable doesn't exist"), and 4 `admin-access` tests got BOOT_ERROR because the `admin` function can't fetch its library there; `team.spec.ts` step 1 invites through the same function. **CI must show all of them green before merge.**

**2026-12-29, parts C, B and D** (branch `claude/15-1a-leftovers`).
- C red: the Settings tabs lacked "Audit log", and `./AuditLog` couldn't be resolved. Green: settings tests, a DB list of the audited tables, and the browser test for a super admin, the refused roles and 390 px.
- B red: 24 DB checks failed because nothing was queued (first one: "got: none; want: tn-three queued, tn-two queued"); 7 mailer tests with "unknown kind of email"; 5 Emails tab tests on the missing text and "Price change". Three of my new checks read a value inside the same statement that wrote it and were split before the red commit; two more had a wrong count (nine changes, not eight) and no mailer address, corrected in a `test:` commit of their own.
- D red: `apiKeys` and `dbKey` still returned the old keys, and the app sent the old one. Green after the fallbacks went.
- **Review, three passes.** One Important finding, fixed test first: `cancel_scheduled_tariff` read the reopened price with `returning ... into`, which fails (P0003) when two earlier prices end on the same day, so the cancel would have been refused. It now reads the open price separately, and the update is as it was.
- **Security review of `admin`:** only `apiKeys` changed. A missing key makes `createClient` throw before any call, inside the function's own catch, so the answer is the existing 500 and nothing is done. The database still checks the caller before the secret key is used. No new log line. The build guard still refuses a secret in either browser setting.
- **Deviations:** the email also lists GST and minimum quantity when they change, because a change to those alone would otherwise show the same price twice. The new checks are in their own file, `tests/tariff-notice.sql`, so `emails.sql` (C3) didn't have to change. The approval emails card keeps its sentences and gains one (C4), so no existing expectation changed. "Price change" is also offered as a test email. Limiting the log by record type has no index of its own; add one if it gets slow.
- Local results: 1,544 DB checks, `settings.sql` unedited; 1,324 hook and tool tests; 1,141 unit tests; lint and typecheck clean; 40 browser tests for the changed screens.
- Before release: the mailer and `admin` are deployed after the migration, or a waiting price notice fails as "unknown kind of email".

**2026-12-31, part A went into 1a.** Sankar: "ok fix the phone menu issue first". Commits b7a5e0c and a3a4ae8 reached `main` unchanged through PR 87 (f940abc), as feature 13. Here only the Customers item and its tighter spacing sit on top of it.
