# Plan: The menu on phones and tablets (13)
Status: approved by the project coordinator (2026-12-31) · Release: R1a · Branch: `claude/project-thread-v70dm9`

**Why now.** Sankar found on staging (2026-12-29) that the top menu is cut off after Home on a phone. On 2026-12-31, asked for the sign-off to go live, he answered "ok fix the phone menu issue first". It was already built for 1b as part A of feature 15 (branch `claude/project-thread-zvgzkl`). This takes only that part, unchanged.

**Change** (`web/src/staff/Layout.tsx` only): below 1280 px the menu gets its own row under the logo, with the label under each icon. It wraps instead of scrolling. From 1280 px it looks as before.

**Acceptance**
- A-1 At 360, 390, 768, 1024 and 1280 px, for a super admin, a staff member and a landlord: every item is fully on screen without scrolling, is tapped where it stands, and opens its page.
- A-2 Below 1280 px every item is at least 44 px tall, and the page doesn't scroll sideways.
- A-3 Names, order, counts and screen-reader text are unchanged (`Layout.test.tsx` unedited).

**Files that change:** `web/e2e/specs/phone-menu.spec.ts` (new), `web/src/staff/Layout.tsx`, this file. No migration, function or setting.

- [x] 1. Test first: `phone-menu.spec.ts`.
- [x] 2. The change.
- [x] 3. Every check green on the pull request (CI run 52910379032), then merged: PR 87, `f940abc`.
- [x] 4. Staging tests (52911624363) and the live-check rehearsal (52911642360) are green; Sankar checked it on his phone on 2026-12-31 ("Menu works"). Recorded in `sdlc/releases/R1a.md`.

## Session log
**2026-12-31**
- Red, menu unchanged, local browser run: 12 of 15 failed. At 360 and 390 px (all three roles): "a tap in the middle of Home reaches it", expected true, received false. At 768 and 1024 px (all three roles): "Home is at least 44 px tall", expected at least 44, received 36. The three at 1280 px passed, as they should: that layout doesn't change.
- Green: all 15, lint, typecheck, unit tests and build. Looked at screenshots at 360, 390, 768 and 1280 px.
- Review against `REVIEW.md`, three passes over the full diff: no finding. Nothing about sign-in, permissions or data changes.
- The rest of the browser suite runs on the pull request.
