# Intent: Converted Leads import (07)
Author: Claude (project thread) · Status: **dropped, not built** (Sankar chose to type the leads in, F1, 2026-12-27); the technical side had the project coordinator's approval · Date: 2026-12-27
Roadmap item: 07-converted-leads-import · Release: R1a (last feature) · Moves product metrics: M4 (leads tracked in the sheet: 0), M1

## Problem
1. **Leads live in two places.** The Converted Leads tab is still in daily use, so Command Centre can't be trusted as the full list. While both exist, a lead can be chased twice or by nobody.
2. **The sheet doesn't insist on anything.** A lead there can lack an owner or a next date. Command Centre refuses both (PRD AC-01), so rows can't simply be copied across.
3. **A careless import would do harm on day one.** Leads with no contact recorded show as first contacts to make, old follow-up dates show as overdue and go to Sankar and Raja as escalated, and copies of existing leads appear.

R1a is accepted only when "leads are no longer tracked in the sheet" (PRD 14.2).

## Proposed outcome
- A super admin picks the file, sees a **check** of every row that saves nothing, and imports only the rows that are ready.
- Every imported lead has an owner, a next follow-up date and its earlier contact.
- A row that can't come across is listed with the reason. It is fixed in the file and checked again.
- Rows that look like a lead already in Command Centre are shown beside it, never merged.
- The sheet then becomes read-only.

## Users & systems affected
- Sankar and Raja: run the import. Staff: see the leads on their lists the same day. Landlords: nothing.
- Database: one migration (schema lock). Web: one new page, one button on Leads.
- The Google Sheet: read-only afterwards. Command Centre never connects to it.

## Success metrics
1. **M4:** 0 leads tracked in the sheet from the day of the import.
2. **Nothing lost:** imported rows + rows left out with a reason = rows in the file, on every import.
3. **M1:** 100% of imported open leads have an owner and a next follow-up date.
4. **A clean first morning:** no imported lead is overdue on the day it arrives, and none counts in the first-contact figure for contact made before Command Centre.

## Constraints
- About 1 week. Made-up data only in development, tests, dev and staging. **The real file is used only in production, by Sankar or Raja, when Sankar decides.**
- PRD 12.1: never guess a missing date. Similar rows are for a person to judge.
- `lead_overview`'s columns are frozen (architecture.md).

## Behaviour that must not change
- The lead rules, the duplicate check and append-only history. An import can't get round any of them.
- The first-contact figure for leads added by hand.
- Landlords never see leads.

## Out of scope
- The 276 rows of the Master tab, invoices and White Town clients (1b and 1d). Linking to customers (1b).
- A live link to Google Sheets, Excel files, repeated or scheduled imports.
- Changing existing leads from a file. Undoing an import with one button (see the spec's risks).
- Proposals sent before Command Centre: the lead comes across, not the proposal.

## Open questions
Functional choices, for Sankar.

| # | Question | Recommendation | The alternative |
|---|---|---|---|
| F1 | **Build an import, or type the leads in?** In November the PRD counted only 20 rows. | *Changed on 2026-12-27: with about 30 open leads or fewer, type them in; with more, build. On November's 20 rows, type them in.* First draft: build it, kept small (about 1 week). It keeps earlier contact dates and a record of where each lead came from, and its file check can be reused for the 276 customer rows in 1b. | Type them in with "New lead": an hour or two for 20 rows, and R1a could be ready about a week sooner. Earlier contact dates can then only go in the notes, so every typed lead asks for a first contact. Reasonable if there are still about 20 rows. |
| F2 | **Which rows come across?** | Open leads, and lost ones with a date to check back. Won and other lost leads stay in the read-only sheet. | Everything, for a complete history. More rows to tidy, and customers arrive properly in 1b anyway. |
| F3 | **What happens to follow-up dates that have passed?** | They move to one date chosen at import, normally the next working day. The old date is kept in the lead's history. | Keep them. The leads show as overdue at once, and old ones are escalated to Sankar and Raja. |
| F4 | **When does "30 days of silence" start for an imported lead?** | On the day of the import, so each gets a fresh 30 days. | On its last contact date. Old leads are flagged "close or extend" at once, which forces a clear-out in the first week. |
| F5 | **A row looks like a lead already in Command Centre. What then?** | It is left out unless the person importing ticks "Different enquiry, import it". | Import it and mark it for checking later. |
| F6 | **Who can import?** | Sankar and Raja only, with a fresh authenticator code. | Any staff member. |
| F7 | **When does the sheet become read-only?** | The same day, once the numbers match. Sankar changes the sharing, and nobody adds rows after the file is downloaded. | Run both for a week or two. Safer in feel, but leads split again. |

**Facts needed from Sankar (Q1), without any names or numbers of leads:**
- the tab's column headings;
- about how many rows it has, and how many are still open;
- what "converted" means there: an enquiry that became a serious lead, or a lead that became a client?
- the words used for status, source and location.

The headings and words let the page recognise the sheet as it is. The last question matters most: if most rows are clients, F1's answer is to type in the few open ones.
