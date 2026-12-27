# Spec: Converted Leads import (07)
Intent: ./intent.md · Status: **dropped, not built** (Sankar chose to type the leads in, F1, 2026-12-27); the technical side had the project coordinator's approval · Date: 2026-12-27
Written against `main` at `012b9c1`, assuming F1 to F7 as recommended. Q1 may add headings and words to FR-2.

## Decisions
Technical choices, for the project coordinator.

| # | Decision | Why | Cost |
|---|---|---|---|
| T1 | **No new column on `leads`.** Two new tables hold the import and its rows; a row points to its lead. | Answers the roadmap's open point: `lead_overview` is `select l.*` and its columns can't change. | None. |
| T2 | **Rows are saved by the existing `create_lead` and `close_lead_lost`,** called inside one new function. | Every lead rule applies by itself, today's and later ones. | About 30 ms a row. |
| T3 | **A lead's "added" time is the import.** Its earlier contact is recorded at its own date, before that. `lead_first_contact` gains one state, `before`, for contact made before the lead was added, and the figure leaves it out. | Known point from 06a. Leads with contact don't ask for a first contact; never-contacted ones get the normal 1 working day. The enquiry date goes in the history. | 06a's view and `first_contact_by_location` are replaced, with the same columns and arguments. |
| T4 | **The browser reads the file; the database decides.** CSV only, read by about 60 lines of our own. The check and the import use the same database function. | No new library, no upload or stored file. What the check shows is what the import does. | Excel files must be saved as CSV. |
| T5 | **All or nothing.** The import carries the number of ready rows seen in the check. If it differs, nothing is saved. A key per person, unique in the database, stops a second import of the same row. | Two presses, two people or a changed list can't create copies or surprises. | The person checks again. |
| T6 | **At most 100 rows a file.** | Measured: 100 rows against 2,000 leads take 3.5 s; 300 take 10 s, too long for one request. | More rows need several files. |
| T7 | **Rows left out keep only a row number, a name and the reasons.** | Less personal data; the sheet remains the source. | To fix a row, open the file. |
| T8 | **The page is `/leads/import`,** opened from a button on Leads. | It belongs with leads, and Settings' tabs stay as they are. | None. |

**Tried on a scratch Postgres 16 (2026-12-27) with a trial migration, not kept and not on a hosted project.** Of the 1,221 database checks, 1,220 pass unedited and every migration runs twice. The one that fails is the exact policy list (C1). With made-up rows:
- A lead last contacted on 1 October: no first contact asked, one follow-up on the chosen date, not flagged.
- A never-contacted lead: first contact due the next working day.
- A second press was refused, and so were a staff member and an old authenticator code.
- `first_contact_by_location` was left as it is in the trial, and its median became **minus 2,086 hours**. That is why T3 must change it too.

## User stories & acceptance criteria
- As a super admin, I want to see what will happen before anything is saved.
- As a super admin, I want each row that can't come across explained, so that no lead is lost.
- As a staff member, I want my leads from the sheet on my list with their history, so that I can close the sheet.

**The file**
- **AC-1 Reading.** Given a CSV of up to 100 rows and 1 MB, when it is picked, the page reads it without sending it anywhere. Quoted commas, line breaks inside a cell, blank rows and a byte-order mark are handled. A file that isn't UTF-8 text, has no heading row, has two columns with one meaning, or is too long is refused in plain words.
- **AC-2 Columns.** Headings are recognised by name, in any order and case (FR-2). Headings that aren't recognised are listed as "Not imported: …" before the check. Without Source, Stage, Owner and Next follow-up, and one of Name, Mobile, Email or Aggregator ref, the file is refused.
- **AC-3 Template.** "Download the template" gives a CSV with the headings only. The page lists the words accepted for source, aggregator, service, location, stage and owner, from Settings and Team.
- **AC-4 Never guess.** Dates are read day first (`14/02/2027`, `14-Feb-2027`) or as `2027-02-14`. A date with no year, a two-digit year or an impossible day makes the row "To fix". The check shows dates in words. A mobile that a spreadsheet has turned into `9.84E+09` is refused, not repaired.

**The check**
- **AC-5 Nothing is saved.** The check changes no table.
- **AC-6 Four groups, with counts that add up to the rows in the file:** *Ready*, *Look like leads we have*, *To fix*, *Left out* (won, lost without a check-back date, already imported, or twice in the file). Each row shows its row number in the sheet, and every reason at once.
- **AC-7 To fix (PRD 12.1).** No owner, an owner who isn't active, or no next follow-up on an open lead; an unknown word, quoted, for source, aggregator, service, location or stage; any refusal of "New lead", in the same words; a stage after New without a last contact date; a last contact in the future; a lost lead without a known reason, or whose check-back date has passed; a 12-digit number in any text (it could be an Aadhaar number).
- **AC-8 Matches (F5).** A row with the same mobile, WhatsApp, email or company as an open or won lead shows that lead with a link, its stage and owner. It is left out unless "Different enquiry, import it" is ticked. Nothing is merged.
- **AC-9 Past follow-ups (F3).** The page asks for one date, starting at the next working day. Rows whose date has passed show "20 Oct 2026 → 28 Dec 2026".
- **AC-10 How they were contacted.** If ready rows have a last contact date but no "Contact by", the page asks once: call, WhatsApp, email, meeting or site visit. Nothing is chosen in advance.

**The import**
- **AC-11 Who (F6).** Only a super admin with a code entered in the last 10 minutes. Staff don't see the button, and the page tells them it's for Sankar and Raja. The database refuses staff, landlords and sign-ins without the second step.
- **AC-12 All or nothing (T5).** "Import 18 leads" saves the ready rows and the record in one transaction. If anything changed since the check, nothing is saved and the page asks for a new check. After a lost connection the page says to look at past imports first.
- **AC-13 Each lead** has its owner, stage, details and next follow-up. Its history starts with "Imported from {file}, row 14. First enquiry 12 Aug 2026. Follow-up was 20 Oct 2026.", leaving out what the file didn't have. A lost lead has its reason and check-back date.
- **AC-14 Earlier contact.** A last contact date becomes an entry at that date with its kind, "Last contact before Command Centre", and no outcome, because the file doesn't prove a reply. It counts as the first of the four unanswered attempts. No imported lead with a contact date appears under "Make first contact".
- **AC-15 The first morning.** On the day of the import no imported lead is overdue, escalated or flagged "close or extend" (F3, F4). A never-contacted lead has its first contact due after the normal working day.
- **AC-16 First-contact figure.** Leads contacted before they were added count nowhere in the figure or its median, on Home and in the Monday summary. Leads added by hand count exactly as before.
- **AC-17 Never twice.** A row already imported is "Left out" in any later file, even if "Different enquiry" is ticked. Two imports at the same moment: one saves, the other is refused.

**The record**
- **AC-18 Past imports** list the date, person, file name, and numbers imported and left out. Opening one shows each row: its lead with a link, or why it was left out. Only super admins can read it, and nobody can change it. It is the exception queue of PRD 12.1.

## Functional requirements
- **FR-1 Migration** `<date>000014_lead_import.sql`: the data model below, in one transaction, safe to run twice.
- **FR-2 Columns.** Name, Designation, Company, Mobile, WhatsApp (blank: same as mobile), Email, Source, Source detail, Aggregator, Aggregator ref, Services, Seats, Locations, Move-in, Months, Budget a month, Stage, Owner, Next follow-up, Last contact, Contact by, Enquiry date, Lost reason, Lost detail, Check back on, Notes. Several services or locations are separated by commas. After Q1, the sheet's own headings are added as other names for these.
- **FR-3 Words** match the lists' labels or codes, ignoring case and outer spaces. Owners match by full name or email. Nothing is matched "roughly".
- **FR-4 Web:** `leads/import-file.ts` (reading, pure), `leads/ImportPage.tsx`, `leads/import-data.ts`, the route and the button.
- **FR-5 README:** the owner's steps below.

## Non-functional requirements
- **Speed:** checking 100 rows against 2,000 leads takes under 5 s in the database. The first-contact view stays within 06a's limits.
- **Security:** two functions for signed-in users, both checking for a super admin first. No table grants beyond select. `service_role` gets nothing. File text is always shown as text and never becomes part of a query.
- **Privacy:** the file never leaves the browser except as rows sent to the check and the import, and it isn't stored. No refusal quotes a contact detail, because Postgres logs refusals. Problems are returned as data instead.
- **Accessibility:** groups are headings with counts, not colours. The result is announced. Every tick box names its row.
- **Phone:** desktop first; at 390 px it is readable with no sideways scroll.

## Data model changes (needs the schema lock)
- **`lead_imports`:** id, file name, SHA-256 of the file, rows in the file, number imported, follow-up date used, contact kind used, person, time.
- **`lead_import_rows`:** import, row number, name shown, key, `lead_id` or reasons (exactly one of the two). The key is a hash of the normalised name, mobile, email, company and aggregator ref; it is unique among imported rows.
- Both are append-only by trigger, with row-level security in the `(select …)` form: the restrictive `aal2` policy, and read for super admins.

| Function or view | Who | Does |
|---|---|---|
| `check_lead_import(p_rows, p_followup, p_contact_kind)` | super admin | AC-5 to AC-10; `stable`, so Postgres refuses any write in it |
| `import_leads(p_file, p_sha256, p_rows, p_followup, p_contact_kind, p_expected)` | super admin, fresh code | AC-11 to AC-17. Runs the same check, then `create_lead`, the earlier contact, the stage or `close_lead_lost`, the history note and the record. One `LEADS_IMPORTED` event |
| `lead_import_rows_check` | internal | the one place that judges a row; no grants |
| `lead_first_contact`, `first_contact_by_location` | as today | replaced: state `before`, left out of every count and the median |

`action_items` doesn't change. It asks for a first contact only when a lead has no contact at all.

## Existing code affected
| File | Change | Covered today by |
|---|---|---|
| `leads/LeadsPage.tsx` | "Import" button for super admins | e2e only, so a characterization test comes first |
| `main.tsx` | one route, before `leads/:id` | e2e |
| 06a's view and function | T3 | `tests/action-list.sql` §9 and AC-16, unedited |

## Backward compatibility & data migration
Existing leads don't change. No lead added by hand can have contact earlier than its own creation, so none can enter the state `before`. The checks prove this over all test data.

## UX flows & screens
**Leads → Import**, one page, top to bottom:
1. **Choose the file.** What to do in the sheet, the template and the accepted words (folded).
2. **Check.** Counts first: "18 ready · 1 looks like a lead we have · 3 to fix · 2 left out". Then the date (AC-9) and, if needed, the kind of contact (AC-10), then the groups, "To fix" first.
3. **Import 18 leads.** The confirmation says: "18 leads will be added for Asha (11) and Raja (7). This can't be undone in one step."
4. **Done.** "18 leads imported. 6 rows were left out." with links to the leads and the record.

States:
- Empty: "No imports yet." Loading: a spinner. Checking: the button is busy.
- Failed read or check: the reason and "Try again", with the file still chosen.
- Nothing ready: no import button, and "Fix the file and choose it again."
- Changed since the check: "Something changed since the check. Nothing was imported." and "Check again".
- Not a super admin: "Importing leads is for Sankar and Raja."

## Test strategy
| AC | Test | File |
|---|---|---|
| 5–9, 11–18 | DB | `tests/lead-import.sql` (new) |
| 12, 17 | DB, two real sessions | `tests/lead-import-race.sh` (new) |
| 1, 2, 4 | unit | `leads/import-file.test.ts` (new) |
| 2, 3, 6, 8–12, 18 and every state | unit | `leads/ImportPage.test.tsx` (new) |
| 11 (button) | unit | `leads/LeadsPage.test.tsx` (new; characterization first) |
| 1, 5, 6, 11–13, 18 | e2e | `web/e2e/specs/lead-import.spec.ts` (new) |
| 11 | e2e, staff and landlord | same file |

- **Made-up data only:** names start with "E2E", emails end in `@example.test`. The e2e file has three rows (ready, to fix, in the file twice) with the run's tag. Its one lead is closed as lost at the end, as `leads.spec.ts` does.
- **Near misses:** a match on a lost lead (not a match), a last contact today, a follow-up today (not moved), a check-back today (refused), an owner who is disabled, two staff with one name, a 10-digit number in the notes (allowed).
- The new function is called by a press, not on load, so `web/e2e/csp/read-rule.ts` needs no new line.
- All join the regression suite. None is safe for prod smoke.

### Changes to existing tests (for the coordinator)
| # | File | Today | Becomes |
|---|---|---|---|
| C1 | `tests/rls.sql` | 49 policies; who sees what over 27 relations | 53 policies; 29 relations, with both new tables readable by super admins only |
| C2 | `web/e2e/csp/csp.spec.ts` | visits every page | also visits `/leads/import` as a super admin |

Both are stricter than before. `tests/run.sh` gains the two new files.

## The real import (Sankar, at the R1a release)
Not part of the build. Needs production to exist and staff to have accounts, or no row finds its owner.
1. In a **copy** of the tab, name the columns as the page asks and fill in missing owners and dates. Download it as CSV. From here nobody adds rows to the sheet.
2. In production, **Leads → Import**, choose the file and read the check. It saves nothing. Fix the copy until the groups look right.
3. Take a backup in Supabase. Import a file with one row first and look at that lead, then import the rest.
4. Compare the numbers with the tab, then set the sheet to view-only for everyone. Delete the CSV from the computer.

The same steps are rehearsed on staging first with a made-up file.

## Proposed architecture changes
Applied at close-out by whoever holds the architecture lock:
1. **Entities:** `lead_imports` and `lead_import_rows`; a lead's import facts live there, never on `leads`.
2. **Rule:** a lead added with older contact is `before` in `lead_first_contact` and isn't counted.
3. **Known debt:** the `lead_overview` line loses "Sankar's attention before 07".
4. **Decision log:** T1 to T6.

## Risks & areas of concern
- **No undo.** Leads and history can't be deleted, by design. A wrong import means closing leads as lost, or restoring the backup. The check, the one-row trial and the backup are the protection.
- **The sheet is unknown to us.** If its columns differ a lot from FR-2, more tidying falls on step 1 of the real import. Q1 settles this before the build.
- **"Proposal sent" without a proposal.** An imported lead at that stage has no day 2, 5, 10 and 20 plan; its follow-up date drives it. M3 counts only proposals sent from Command Centre.
- **Duplicates of customers** can't be found until customers exist (1b).
- **Reports:** imported leads count as added, and lost ones as lost, on the day of the import. The later sales dashboard (PRD 11.2) should leave them out through `lead_import_rows`.
- **The digest:** if scheduled emails are on, the next morning's digest includes the imported leads' actions. That is intended.

## Out of scope
As the intent.
