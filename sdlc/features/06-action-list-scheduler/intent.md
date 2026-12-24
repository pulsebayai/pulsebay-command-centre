# Intent: Staff action list (06a)
Author: Claude (project thread) · Status: approved (project coordinator, 2026-12-24), on condition of F1 to F7, which Sankar hasn't answered yet · Date: 2026-12-24
Roadmap item: 06a-action-list-scheduler · Release: R1a · Moves product metrics: M2, M3 (and protects M1)

> **About the earlier version.** PR #23 records that Sankar approved a 06 intent on 2026-12-23. It was never pushed and is lost. This one is rebuilt from the roadmap row, PRD v1.2 (§6.1, §7.5, §11.1, §11.2, AC-27), the technical design and the notes 04 and 05 left for 06. Points that had to be guessed are marked **[Guess]**.

## Problem
Command Centre knows what is due, but doesn't tell anyone.
1. **Follow-ups depend on memory.** Home shows four counts. To learn which lead needs what, staff open the Leads list and work it out.
2. **The proposal plan is stored but does nothing.** Sending a proposal saves days 2, 5, 10 and 20, and only day 2 reaches anyone, as the lead's next follow-up date.
3. **Some rules are invisible.** Nobody is told that a new lead has had no contact in one working day, that a proposal has expired, or that a lost lead's check-back date has come. The screen for closing a lead already promises "The lead comes back to your list on this date".
4. **Sankar and Raja can't see what is slipping, or whose it is.**

The workaround is reading through the Leads list. There is no real use yet (pre-launch), but PRD §14.2 requires the action list for R1a.

## Proposed outcome
- **Action list at the top of Home**, with Overdue, Today and This week. Each row says what to do, for which lead, by when, where and who owns it, and opens the right page.
- **Six kinds of action:** first contact; proposal follow-up (days 2, 5, 10, 20); proposal expired; close or extend; check back with a lost lead; and the ordinary next follow-up.
- **Rows clear themselves.** Doing the work (logging a contact, moving a date, closing the lead) removes the row. Nothing is ticked off by hand.
- **A count on "Home"** in the menu: overdue plus today.
- **For super admins:** "Overdue by owner" (items more than 3 working days late) and "First contact by location" (share contacted in time, and the median time).
- **Check-back dates can be moved.** Today the only way to answer one is to reopen the lead.

## Users & systems affected
- Staff and super admins. Landlords see no change: they have no access to leads.
- Database: one migration (06a holds the schema lock). Web: Home, the menu, the lead page's lost card, two texts in Settings.

## Success metrics
1. **Nothing is missed or doubled (AC-27):** for each rule, a database check proves that the row appears on its day, appears once however often it is read, and goes when the work is done.
2. **M3 in action:** every sent, unexpired, unanswered proposal on an open lead has a follow-up row when a step is due (query over all rows, 100%).
3. **M2 measurable:** the first-contact figure matches a hand-worked example in the tests. After launch: at least 90% within one working day.
4. **Speed:** Home stays under 3 s on 2,000 leads (NFR-02).
5. **After launch, at the R1a review:** no open lead has an item more than 3 working days late without appearing in "Overdue by owner".

## Constraints
- About 2 weeks (roadmap). No email, no pg_cron: those are 06b and 06c.
- Build starts only after PR #19 and then PR #24 (05b) have merged. 05b also changes Home.
- 00c (PR #19) holds the architecture lock, so architecture changes are listed in the spec and applied at close-out.
- No role agents (Sankar, 2026-12-24).

## Behaviour that must not change
- The Leads list, the lead page's flag and extension flow, proposal statuses, the approvals queue and "My requests".
- "Your leads" keeps its four tiles and labels: the nightly speed check reads them.
- No lead is ever closed automatically (PRD §6.2).
- Landlords never see leads.

## Out of scope
- Emails: the daily digest and Monday summary (06b), instant emails (06c).
- The rest of the Sales dashboard and the staff workload view (roadmap "Later").
- Rules for onboarding, agreements, subscriptions, invoices and the Hub link (R1b to R1d). They add rows to the same list.
- Price requests waiting or returned (PRD §11.1 "Proposals"): already on Home as "Approvals" and "My requests". **[Guess]**
- Assigning, snoozing or ticking off actions.

## Open questions
Functional choices the PRD leaves open. Each has a recommendation, which the spec already follows. Only F5 would change the size of the work.

| # | Question | Recommendation | The alternative |
|---|---|---|---|
| F1 | **What clears a proposal follow-up, and what if several days were missed?** | Any logged contact on or after that day, answered or not. Missed days share one row ("Day 2, 5 and 10"), and one contact clears them. | A row per missed day, each cleared separately: three rows for one phone call. |
| F2 | **Can staff see colleagues' actions?** | Yes: a "Mine / Everyone" switch, starting on Mine. Staff can already open every lead, and this covers someone's day off. | Only super admins get "Everyone". |
| F3 | **What if a due date falls on a Sunday or holiday?** | Keep the date. The row shows as overdue the next working day, but the "3 working days late" count skips Sundays and holidays. The date then matches the lead page. | Move it to the next working day on the action list only. The lead page would then say "Overdue" while the list says "Today". |
| F4 | **The owner of a flagged lead has asked for more time and is waiting for an answer. What stays on their list?** | The "close, or ask for more time" row goes until Sankar or Raja decides, because the owner has already done it. Follow-ups on that lead still show when due, because staff can keep working it while they wait. | Every row stays, and the one they can't act on counts as overdue while they wait. |
| F5 | **A check-back date comes and the client still isn't ready. What can staff do?** | Add "Change check-back" on the lost lead: a new date or none, with a short note. About half a day. | Reopen the lead and close it as lost again. |
| F6 | **What does "This week" cover?** | The next 6 days after today, so it is never empty on a Saturday. | Monday to Sunday of the calendar week. |
| F7 | **What counts as first contact?** | Any logged attempt, even unanswered, or a proposal marked sent. The figure covers leads added in the last 30 days. A lead closed before any contact isn't counted. | Only a conversation counts, which makes 90% depend on clients picking up. |
