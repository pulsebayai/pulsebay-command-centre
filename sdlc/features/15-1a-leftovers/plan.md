# Plan: Left over from 1a (15)
Status: part A approved by the project coordinator (2026-12-29); parts B to D not planned yet · Branch: `claude/project-thread-zvgzkl`

Four small parts: **A** the phone menu (roadmap 13), **B** telling the other super admin about a tariff change (PRD 4.4, AC-18), **C** an audit log screen, **D** removing the unused fallbacks to Supabase's old keys. Only B needs a migration. B to D get their own spec here before they start.

## Part A: the menu on phones and tablets
**Problem.** Sankar found on staging that the top menu is cut off after Home on a phone. The menu could scroll sideways inside a strip too narrow to use. The browser tests opened pages by address, so they missed it. A tablet held upright hides items the same way.

**Change** (`web/src/staff/Layout.tsx` only): below 1280 px the menu gets its own row under the logo, with the label under each icon. It wraps instead of scrolling. From 1280 px it looks as before.

**Acceptance**
- A-1 At 360, 390, 768, 1024 and 1280 px, for a super admin, a staff member and a landlord: every item is fully on screen without scrolling, is tapped where it stands, and opens its page.
- A-2 Below 1280 px every item is at least 44 px tall, and the page doesn't scroll sideways.
- A-3 Names, order, counts and screen-reader text are unchanged (`Layout.test.tsx` unedited).

**Merging.** It has no migration, but shares one branch with 14, so it goes to `main` with 14 once 1a is live. The owner has accepted that phone use is rare.

- [ ] A1. Test first: `web/e2e/specs/phone-menu.spec.ts`. Red on today's menu, all roles: "a tap in the middle of Home reaches it: expected true, received false".
- [ ] A2. The change. Proof: that file, the whole local browser suite, lint, typecheck, unit tests.
