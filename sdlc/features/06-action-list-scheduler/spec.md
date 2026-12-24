# Spec: Staff action list (06a)
Intent: ./intent.md · Status: approved (project coordinator, 2026-12-24); functional choices F1 to F7 approved by Sankar, 2026-12-24 · Date: 2026-12-24
Database text: [migration.draft.sql](./migration.draft.sql). It is a draft for review, not a migration yet.

## Decisions
Technical choices, approved by the project coordinator (2026-12-24). T1 and T2 depart from earlier documents.

| # | Decision | Why | Cost |
|---|---|---|---|
| T1 | **The list is a live view, not a table filled by a job.** The technical design has `run_timed_rules()` insert rows every 15 minutes, and the roadmap says "action-list tables". | Without pg_cron (06b) nothing would fill a table. A view can't hold a duplicate or a stale row, needs no clean-up when a lead closes, and matches "statuses are worked out, not typed". Each row still has PRD §7.5's unique key (rule, record, due date). | No record of past items. 06b needs its own send record in the outbox, keyed by person and day. If you want a history of lateness later, 06b's daily job can store a snapshot. |
| T2 | **No skip for `@example.test` owners.** Known debt says 06 must skip them. | The browser tests sign in as `.test` staff, so a skip would leave the list untestable. The danger is emailing them, and 06a sends none. | On dev, "Everyone" and "Overdue by owner" include the 2,000 speed-test leads. 06b must carry the `.test` guard. |
| T3 | **The flag and proposal-status rules are repeated in the view.** | No view may be built on another feature's view (architecture.md, 05). | Two copies could drift, so a DB check compares them with `lead_overview` and `proposal_version_overview` (AC-9). |
| T4 | **The menu link's name stays "Home".** The count is a hidden-from-name pill plus a description ("3 actions due"). | The browser tests' shared `expectHome` helper and the nav checks find the link by its exact name. | None: screen readers read the description. |
| T5 | **`useAction` always refreshes the action list** after any saved change. | One place, so no future action can forget it. | One small extra read per save. |

## User stories & acceptance criteria
- As a staff user, I want Home to list what I must do and by when, so that no lead goes cold.
- As a staff user, I want a row to go once I've done the work, so that the list is always true.
- As a super admin, I want to see who has overdue work and how fast new leads are contacted.

**The rules.** Due dates are India calendar dates. "Contact" means a logged call, WhatsApp, email, meeting or site visit, answered or not.

| AC | Rule | Row appears | Due | Goes when |
|---|---|---|---|---|
| AC-1 | `first_contact` | open lead with no contact and no proposal ever sent | the day it was added + `first_contact_working_days` | a contact is logged, a proposal is marked sent, or the lead closes |
| AC-2 | `proposal_followup` | latest sent version, unexpired, no outcome, open lead | the earliest plan day with no contact on or after it | a contact is logged on or after that day (the next step then takes its place), or the version is replaced, answered or expires, or the lead closes |
| AC-3 | `proposal_expired` | same, once `valid_until` has passed | `valid_until` + 1 | a contact is logged after `valid_until`, a new version is sent, or the lead closes |
| AC-4 | `close_or_extend` | the lead is flagged and no request for more time is waiting | the day the flag went up: the Nth unanswered attempt or the last day of silence, whichever is first, or the day after an extension ended | more time is asked for (it returns if the request is rejected or withdrawn), a reply is logged, an extension is approved, or the lead closes |
| AC-5 | `check_back` | lost lead with a check-back date | that date | the lead is reopened, or the date is changed or removed |
| AC-6 | `follow_up` | open lead, unless AC-1 or AC-2 has a row due by the later of today and this date. A waiting request for more time doesn't hide it | `next_followup` | the date is moved, or the lead closes |

**AC-4a Waiting for more time (F4).** Given a flagged lead with a due follow-up, when its owner asks for more time, then only the `close_or_extend` row goes. Its `follow_up`, `first_contact`, `proposal_followup` and `proposal_expired` rows stay, or appear, as their own rules say. When the request is rejected or withdrawn, the `close_or_extend` row comes back with its original due date.

**AC-7 Window.** Given a row due 6 days ahead or sooner, it is listed: before today "Overdue", today "Today", later "This week". Due in 7 days, it isn't. `close_or_extend` never shows before its day.

**AC-8 No duplicates (PRD AC-27).** Every row's key (rule, record, due date) is unique. Reading twice gives the same rows. Missed plan days share one row, with `step_days` naming each.

**AC-9 No drift.** Over all test data, leads with a `close_or_extend` row are exactly those `lead_overview` flags with no waiting extension. Every `proposal_followup` row is a version with status `sent`, and every `proposal_expired` row due by today has status `expired`.

**AC-10 Late.** `escalated` is true exactly when more than `escalation_working_days` working days have passed since the due date (Sundays and holidays skipped), as `working_days_between` counts them.

**AC-11 Who sees what.** Staff and super admins read every row. Landlords, disabled staff, and anyone before the second sign-in step read none. `service_role` has no access. `first_contact_by_location` refuses everyone but super admins.

**AC-12 The card.** Given a signed-in staff user, Home starts with "Action list", on Mine, on the first tab that has rows (Overdue, then Today, then This week; Today if none). Tabs show their counts. Each row shows the action, the lead, the due date, the locations and "Leads" or "Proposals", and is a link. Rows are ordered by due date. "Show more" adds 50, up to 500; past that the card says "Showing the first 500, earliest due first." (the API returns at most 1,000 rows and would cut the list silently).

**AC-13 Everyone.** Choosing "Everyone" lists all owners' rows with the owner's name, plus "(no longer active)" where that applies. Counts follow the choice.

**AC-14 Menu count.** "Home" shows Mine's overdue plus today, refreshed every 2 minutes, on focus and after each save. No pill at 0, while loading, after an error, or for landlords. The count is read only after the page's own data has loaded, so it doesn't slow the page down (added 2026-12-24 after the leads list speed row).

**AC-15 Overdue by owner (super admins).** One line per owner with late items: name, "{n} late", and the oldest due date, most first. Choosing one shows that owner's Overdue rows in the action list. Empty: "Nothing is more than 3 working days late." (the number comes from the setting).

**AC-16 First contact by location (super admins).** For leads added in the last 30 days: a total line, then one line per location ("No location given" last), each with "{x}% in time ({in_time} of {in_time + late + missed})" and the median time. Leads still inside their time are "waiting" and not in the percentage. A lead with two locations counts in both lines and once in the total. "{n} late or missed" opens those leads. No counted leads: "–", never 0%.

**AC-17 Change check-back.** A lost lead's card offers "Change check-back" (or "Set a check-back" if none), with a date and a required note of 3 to 1,000 characters. "No more check-backs" removes the date. History records it. The database refuses a landlord, a lead that isn't lost, a past date or today, and an unchanged date.

**AC-18 Failure is never "nothing due".** If a read fails, the card says "Couldn't load your actions." with "Try again". "Your leads" does the same (known debt: today it shows 0).

**AC-19 Accessibility and phone.** Tabs are labelled buttons with a pressed state; "Overdue" is a word, not only a colour; focus stays on the chosen tab. At 390 px there is no side scroll and targets are 44 px.

**AC-20 Working-day cap.** `add_working_days` counts at most 3,660 days, so one call can't run until the timeout. Results below that are unchanged.

## Functional requirements
- **FR-1 Migration:** the draft file, exactly. It holds `add_working_days` (capped), the views `action_items`, `action_summary` and `lead_first_contact`, and the functions `first_contact_by_location(int)` and `set_lead_check_back(uuid, date, text)`, with their grants. Views are dropped and re-made, per the rule from 05.
- **FR-2 Data hooks**, new `web/src/staff/actions/data.ts`:
  - `useActionSummary(enabled)`: every `action_summary` row (one per owner). The tabs, the menu count and "Overdue by owner" share this one read.
  - `useActionItems(owner | null, bucket, limit)`: ordered by `due_on`, then `key`.
  - `useFirstContact(enabled)`, and `useLateFirstContacts(location, enabled)` on `lead_first_contact`.
  - All keys start with `"actions"`.
- **FR-3 Components**, new in `web/src/staff/actions/`: `ActionList.tsx`, `OverdueByOwner.tsx`, `FirstContact.tsx`. The chosen owner is state in `HomePage`.
- **FR-4 Settings texts:** "Changes apply from the next check." becomes "Changes apply straight away. A sent proposal keeps the follow-up days it was sent with." The empty holidays text becomes "Add the year's public holidays so working-day counts skip them." (follows F3).

## Non-functional requirements
- **Performance:** tried on a scratch Postgres 16 with about 2,000 leads, 5,000 activities and 3,186 due rows. The full list took 28 ms, one owner's first 50 rows 25 ms, one owner's counts 18 ms, all owners' counts 22 ms, first contact 5 ms. A DB check guards it: each large table is aggregated once per statement, not once per lead.
- **Security:** views are `security_invoker`, so RLS on the tables beneath applies. No new policy. `set_lead_check_back` is `security definer` with `require(is_staff())`; the report runs as its caller with `require(is_super())`.
- **Privacy:** rows carry the lead's name and company, never phone, email or notes.

## Data model changes
No new table or column. The three views and two functions above, and one function replaced. Schema lock: 06a.

**Rollback:** revert the web commit; the views can stay, unused. To remove them: `drop view action_summary, action_items, lead_first_contact` and drop the two functions. No data is lost, except check-back changes already made, which are ordinary lead edits kept in history.

## Existing code affected
| File | Change | Covered today by |
|---|---|---|
| `pages/Home.tsx` | three cards; "Your leads" error state; "Action list" leaves the coming list | `Home.test.tsx`, `leads-flag.spec.ts` |
| `Layout.tsx` | the count | `Layout.test.tsx` |
| `settings/data.ts` (`useAction`) | T5 | through every action's tests |
| `settings/Followups.tsx` | FR-4 | nothing: a characterization test comes first |
| `leads/LeadDetail.tsx` | AC-17 | `LeadDetail.test.tsx` |

## Backward compatibility & data migration
Nothing to migrate. Existing leads and proposals appear at once if something is due. **For 07:** imported leads with no logged contact would all show as overdue first contacts, so the import must record the earlier contact.

## API / interfaces
- `action_items`: `key, rule, due_on, bucket, escalated, lead_id, lead_ref, lead_contact_name, lead_company, location_ids, owner_id, owner_name, owner_active, proposal_id, proposal_ref, version_no, step_days, valid_until`.
- `action_summary`: `owner_id, owner_name, owner_active, overdue, today, week, escalated, oldest_due_on`.
- `lead_first_contact`: `lead_id, lead_ref, lead_contact_name, lead_company, owner_id, location_ids, created_at, created_on, due_on, first_contact_at, state` (`in_time | late | missed | pending | closed`).
- **For 06b:** the digest reads one person's `action_items`; the Monday summary reads `action_summary`. 06b adds any `service_role` grants itself.

## UX flows & screens
**Order on Home.** Staff: Action list, Your leads, My requests, Coming. Super admins: Action list, Overdue by owner, Your leads, Approvals, My requests, First contact by location, Coming. Landlords: unchanged.

**Row texts**

| Rule | Text | Second line | Opens |
|---|---|---|---|
| `first_contact` | Make first contact | | lead |
| `proposal_followup` | Follow up on proposal {ref} | "Day 2", or "Day 2, 5 and 10" when missed · "Valid until {date}" | lead |
| `proposal_expired` | Proposal {ref} has expired (before its day: "Proposal {ref} expires on {valid_until}") | "Send a new version, or close the lead" | that version |
| `close_or_extend` | Close this lead, or ask for more time | | lead |
| `check_back` | Check back with this lost lead | | lead |
| `follow_up` | Follow up | | lead |

Every row then has the lead's name, company and ref, its locations ("No location yet"), "Leads" or "Proposals", and the due date ("Overdue · 20 Dec 2026", "Today", or the date).

**States**
- Loading: spinner "Loading your actions…"; tab counts show "–".
- Empty: Overdue "Nothing overdue." · Today "Nothing due today." · This week "Nothing else due in the next 6 days."
- Error: AC-18. If only the counts fail, rows still show and the tabs drop their numbers.
- A row whose lead has just changed: the link still works, and the list refreshes on return.

No new `<p>` may hold exactly "Overdue follow-ups", "Due today" or "Close or extend" (the nightly speed check counts them).

## Test strategy
| AC | Test | File |
|---|---|---|
| 1–11, 17, 20 | DB | `tests/action-list.sql` (new, added to `tests/run.sh`) |
| 11 | DB | `tests/rls.sql`, `tests/grants.sql` (stricter) |
| 12, 13, 15, 16, 18 | unit | `actions/ActionList.test.tsx`, `OverdueByOwner.test.tsx`, `FirstContact.test.tsx` (new), `Home.test.tsx` |
| 14 | unit | `Layout.test.tsx` (new cases) |
| 17 | unit | `LeadDetail.test.tsx` (new cases) |
| 12, 14, 17, 19 | e2e | `web/e2e/specs/action-list.spec.ts` (new) |

- DB cases for each rule: the day before, on, and after its due date; what clears it; and a near miss that must not. For AC-4a the near miss is a flagged lead with a waiting request and a due follow-up, and another with a due plan step: both keep that row and lose only `close_or_extend`. Dates are set relative to `today_ist()`, with Sundays and holidays controlled by the test, so results don't depend on the day it runs.
- Four e2e tests, set up through the API: a new lead shows and leaves after a logged call; Everyone; check-back moved; phone size. They look for their own run's rows, because dev holds thousands.
- All join the regression suite. None is safe for prod smoke: they write data.

### Changes to existing tests (approved by the project coordinator, 2026-12-24)
| # | File | Today | Becomes |
|---|---|---|---|
| C1 | `Home.test.tsx` | "Coming" has four cards, first "Action list" | three, without it; "Action list" is a real card |
| C2 | same | super admin's card order | the order above |
| C3 | same | staff's card order | the order above |
| C4 | same, `home()` helper | fakes two tables | also fakes `action_items`, `action_summary` and the report, empty by default |
| C5 | `leads-flag.spec.ts` | four coming cards | three |
| C6 | `rls.sql` | matrix of 22 relations | 25, with the three new views |
| C7 | `leads-flag.spec.ts` | the staff menu compares each link's raw text | compares accessible names, same exact order and count. Why: T4's number is part of the raw text ("Home 3") but not of the name. Approved by the coordinator while building, 2026-12-24 |

None is deleted or loosened. 05b's tests in `Home.test.tsx` stay as they are.

## Proposed architecture changes
Applied at close-out, once 00c has released the architecture lock:
1. Core entities: `action_items` is derived, and later releases add their rules to it.
2. Decision log: T1, replacing the technical design's stored items and `run_timed_rules()`.
3. Known debt: close "`add_working_days`" and "Home's 'Your leads' tiles"; reword "2,000 speed-test leads" so that the `.test` guard belongs to 06b's emails; add T3's repeated rules.

## Risks & areas of concern
- **A wrong clearing rule hides work.** This is the worst failure, so each rule has a near-miss test.
- **Two rules on one lead** can still give two rows, for example a follow-up and a close-or-extend decision. That is intended: they are different jobs.
- **Any contact clears the plan step on every proposal of that lead**, because contacts are logged on the lead, not on a proposal.
- **CI time:** the last PR runs took about 9 minutes against a 10-minute target. Four e2e tests are budgeted, and the time is reported before merge.

## Out of scope
As the intent.
