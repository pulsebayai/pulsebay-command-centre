# Spec: Instant emails (06c)
Intent: ./intent.md · Status: approved (project coordinator, 2026-12-25), F1–F7 approved by Sankar as recommended (2026-12-25); Q1 answered: yes · Date: 2026-12-25
Written against 06b's branch at `a9b0edd` (PR #34, not merged). Re-check "Existing code affected" when 06b has merged.

## Decisions
Technical choices, approved by the project coordinator (2026-12-25).

| # | Decision | Why | Cost |
|---|---|---|---|
| T1 | **Reuse 06b's outbox and mailer.** The email's record is written in the same transaction as the request, decision or send, and the mailer is called at once. `pg_net` starts a call only after the commit. | One queue, one address guard, one record. No email for a change that was rolled back. | None. |
| T2 | **The 5-minute job runs all day** instead of 08:30 to 12:25. The digest keeps its own hours inside the job. | If the instant call is lost, the job picks the email up within 5 minutes. | 288 short runs a day; one line of 06b's test changes (C1). |
| T3 | **An email problem never stops an approval.** Queueing and calling the mailer are each caught separately. | A deal must not wait on Amazon. The queue on Approvals and the next digest still carry the request. | A very rare fault could lose an email with no record. |
| T4 | **"Not confirmed" emails are not sent again automatically,** as in 06b (its T2). For a proposal, staff can press "Email it again" after a warning. | Two copies of a proposal look careless, and only a person can judge. | A click in a rare case. |
| T5 | **The database builds the proposal email from the saved version. The browser sends only the note.** | Otherwise anyone signed in could send any text or price from Pulsebay's address, round the approval rule. | The client wording exists twice (Copy text and the mailer). A test compares them, as 06b does. |
| T6 | **Sending calls 05's `mark_proposal_sent` unchanged, then records how.** The version guard learns one more write-once field, `sent_how`. | Every sending rule stays in one place. 05's checks pass unedited (tried, below). | The guard function is written out again in the migration. |
| T7 | **Three separate switches, all starting off:** scheduled (06b), approval emails, proposal emails. The proposal switch has three positions: Off, Pulsebay addresses only, Clients. | Staff emails can start before client emails. "Pulsebay addresses only" allows a real rehearsal in production. | Two more cards in Settings. |
| T8 | **Dev and staging keep 06b's AWS key,** which can't send outside `@pulsebay.in`. Only production's key may email anyone, and only from `hi@mail.pulsebay.in`. | A second lock that code can't undo. | A client address on staging ends as "Failed". That is intended. |
| T9 | **A new small view, `proposal_email_state`,** instead of new columns on `proposal_version_overview`. | Avoids copying 05's 90-line view. | One more read on the proposal page. |

**Tried on a scratch Postgres 16 (2026-12-25), with 06b's branch and a trial migration, not on a hosted project:** the guard change, `sent_how`, the new kinds, a trigger on `approval_requests` and the all-day schedule. 04's, 05's and 06a's checks pass unedited, and every migration runs twice. The only failing check was 06b's schedule line (C1). With the mailer call deliberately broken, a request was still saved. `sent_how` can be written once after sending, not changed, and not set on an unsent version.

## User stories & acceptance criteria
- As a super admin, I want to know at once that a deal waits for me, so that I can decide from my phone.
- As a staff member, I want the answer at once, so that I can go back to the client.
- As a staff member, I want to send a proposal in one step, so that its follow-up can't be forgotten.
- As a super admin, I want to see how each proposal went out, and any that didn't arrive.

**Approval requested**
- **AC-1 Who.** Given approval emails are on, when any request is made (lead extension, price, deposit, notice), then each active super admin except the person who asked gets one email (F1). When the switch is off, nothing is recorded, and turning it on later sends nothing for older requests.
- **AC-2 Content (F2).** Who asked, the type and AP- reference, the lead's name, company and reference, the proposal and version if there is one, the reason, and the commercial effect in the same words as the Approvals page (for an extension: the date asked for). One button: "Open approvals". Subject: "Approval needed: price exception (AP-00012)", with no name, price or reason.
- **AC-3 Overtaken.** If the request is decided, withdrawn or closed before the email goes, it becomes "skipped: no longer waiting".

**Approval decided**
- **AC-4 Who and what.** When a request is approved or rejected, the person who asked gets one email, if they are still active: the answer, who decided, their reason, and a link to the proposal version or lead. An approved proposal adds "It's ready to send" only if nothing else stops it. Subject: "Approved: price exception (AP-00012)" or "Rejected: …".
- **AC-5 Nothing else.** Withdrawn, closed and cancelled requests send no email.
- **AC-6 Never in the way (T3).** With the mailer call failing, or the content failing, requests and decisions still succeed. A failed call leaves the email queued for the job. A content failure is recorded as "failed".

**Send a proposal by email**
- **AC-7 The button.** "Send by email" shows on a version that is ready to send, when the proposal switch isn't Off and there are no unsaved changes. With the switch off, the page is as today. If the lead has no email, the button is replaced by "Add the client's email to the lead to send it from here", with a link.
- **AC-8 The sheet.** It shows the address (read-only, with a link to the lead), the valid-until date, an optional note of up to 500 characters (F4), the full text the client will get, and what happens next. The button reads "Send to {address}".
- **AC-9 One step (M3).** Sending marks the version sent exactly as "Mark as sent" does (stage, valid-until, follow-up plan, next follow-up, approval used), records `sent_how = app`, queues the email and adds the address and note to the lead's history. All of it happens, or none.
- **AC-10 The same refusals.** Every refusal of "Mark as sent" applies, with the same codes. New ones: `emails_off`, `no_client_email`, `test_address`, `not_allowed` (switch at "Pulsebay addresses only"). After a refusal nothing is sent, frozen or recorded.
- **AC-11 Address (F3).** The address is the lead's saved email at that moment, read by the database under the lead's lock. The browser can't supply one. If the lead's address changed after the sheet opened, sending is refused with `client_email_changed`, and the sheet shows the new one.
- **AC-12 What the client gets.** The same facts and wording as "Copy text", after the note. HTML and plain-text versions. Subject: "Proposal PR-00012 from Pulsebay". It has no link to Command Centre, no internal text (tariff comparison, approval, lead reference), and no "Command Centre" in the header. Map and photo links are shown only if they are `https`. From: Pulsebay `<hi@mail.pulsebay.in>`. Replies and bounces: F5.
- **AC-13 Result.** The page says "Emailed to {address}" and then "Sending…", "Accepted {time}", "Failed: {reason}" or "Not confirmed: it may or may not have arrived". It updates by itself while waiting.
- **AC-14 Again.** "Email it again" shows on the latest sent version while it is unexpired, has no outcome and its lead is open. It is disabled while one is on its way. After "Accepted" or "Not confirmed" the sheet warns that the client may get it twice. At most 5 emails per version. It changes neither the sent date nor the follow-up plan, and it adds a history note. It also works on a version that staff marked sent themselves.
- **AC-15 Overtaken.** If the lead is closed, an outcome is recorded or a newer version is sent before the email goes, it becomes "skipped: overtaken".
- **AC-16 Warning on Home (F6).** The sender sees "Proposal PR-00012 didn't reach Amazon" with a link, while the version's last email failed or wasn't confirmed and AC-14 still allows another. It goes when one is accepted, an outcome is recorded, the version expires, a newer one is sent or the lead closes. If the check itself fails, nothing is claimed.

**How it was sent**
- **AC-17 Recorded (F7).** "Mark as sent" asks "How did you send it?": Email, WhatsApp, On paper, Other. It can't be confirmed without a choice. The Sent panel says "Sent by WhatsApp" and so on. It is written once. Versions sent before this release show nothing extra.

**Sending rules**
- **AC-18 Any hour.** Instant emails go at any hour and on any day. Retries are 06b's: after 5, 15, 30 and 60 minutes, at most 5 tries. One still waiting 3 hours after it was queued becomes "failed: too late", whether the switch is on or off.
- **AC-19 No duplicates.** One email per request and person, one per decision, one per press of Send. Two people pressing Send at once: one succeeds and the other gets `already_sent`.
- **AC-20 Addresses.** Approval emails follow 06b's allowed list. Proposal emails follow the switch. Made-up addresses are refused by 06b's table constraint, whatever the switch says. All of this is checked when queueing and again just before sending.
- **AC-21 06b is unchanged.** The digest and summary keep their hours, content and 12:00 cut-off. An instant email recorded today doesn't hide a missing digest: 06b's warning now looks only for scheduled emails when it checks that some exist.

**Settings → Emails (super admins)**
- **AC-22 Switches.** Two new cards, "Approval emails" and "Proposal emails to clients". Changing either needs a reason and a fresh code, and is audited. Moving to Clients shows: "Anyone on the team can then email a ready proposal to a client."
- **AC-23 Test.** "Send me a test email" also offers "Approval needed", "Approval decided" and "Proposal", with made-up content, to the caller only. 06b's rules apply (20 a day, one try).
- **AC-24 Records.** The list shows the new kinds, with the AP- or PR- reference. For a proposal the client's address shows, with the sender's name.

**Permissions**
- **AC-25** Any active staff member or super admin can email a ready proposal, as with "Mark as sent" today. Staff can read the send records of proposal emails only. Landlords and signed-out users can read and do nothing here.

**Dev and staging**
- **AC-26 Hosted check.** One new row, "Hosted: sample proposal accepted by SES": a sample proposal to Amazon's test mailbox is accepted within 90 seconds. It proves the reply and bounce addresses, which no other row uses. "Hosted: email job ran" tightens from 26 hours to 1 hour, because the job now runs all day.

## Functional requirements
- **FR-1 Migration** `<date>000013_instant_emails.sql`: the data model below. The job `emails-tick` becomes `*/5 * * * *`.
- **FR-2 Mailer:**
  - `render.ts`: three more kinds. The header is "pulsebay" alone for clients.
  - `send.ts`: `ReplyToAddresses` and `FeedbackForwardingEmailAddress` come from the content, for proposals only; everything else keeps `hello@pulsebay.in`. The app's address is needed only by emails with links.
  - The log still holds record IDs and result codes only.
- **FR-3 Web:** `SendByEmailSheet` and `EmailStatus` on the proposal page, the "How did you send it?" choice, `ProposalEmailWarning` on Home, two switch cards and three test kinds in Settings.
- **FR-4 Wording tests:** the mailer's proposal text equals `proposalText()`, and its approval effect equals `commercialEffect()`, over the same cases.
- **FR-5 README:** the owner step, the switches and what each result means.

## Non-functional requirements
- **Speed:** asking, deciding and sending gain at most 50 ms in the database. `proposal_email_state` for one proposal: under 10 ms with 2,000 emails. Home's warning loads after the page's own data (`usePageLoaded()`).
- **Security:** `service_role` gets nothing new. Browsers get execute on the four functions marked below. The content builders and the trigger function have no grants.
- **Privacy:** the content is wiped once an email is finished (06b T7). The client's address stays in the send record, as in the lead's history. No KYC exists in R1a.
- **Accessibility:** results are words, not only colours; the status line is a live region; "How did you send it?" is a labelled group; targets are 44 px at 390 px.

## Data model changes (needs the schema lock)
- **`email_outbox`:** kinds `approval_requested`, `approval_decided`, `proposal`; new column `about_id uuid` (the request or proposal version; no foreign key, as in 05), which the guard keeps fixed. Keys: `approval_requested:<request>:<person>`, `approval_decided:<request>`, `proposal:<version>:<n>`. For a proposal, `user_id` is the sender and `to_email` the client.
- **Policy:** staff may read rows with kind `proposal`, in the `(select …)` form. Super admins read all, as now.
- **`proposal_versions.sent_how`:** `app`, `email`, `whatsapp`, `paper` or `other`; null when unsent or older; written once, only on a sent version.
- **Settings:** `approval_emails_on` (false), `proposal_emails` (`off`, `team`, `clients`; starts `off`), `proposal_bounce_to` (F5). The general settings function keeps refusing them.
- **View `proposal_email_state`** (`security_invoker`): for each sent version, `sent_how`, the number of emails, the last one's address, sender, status, reason and time, `can_email_again`, and `problem` (AC-16).

| Function | Who | Does |
|---|---|---|
| `email_proposal(p_version, p_valid_until, p_to_seen, p_note)` | staff | AC-9 to AC-11. `p_to_seen` is compared with the lead's address, never used |
| `email_proposal_again(p_version, p_to_seen, p_note)` | staff | AC-14 |
| `record_proposal_sent(p_version, p_valid_until, p_how, p_note)` | staff | AC-17: `mark_proposal_sent`, then `sent_how` |
| `set_instant_emails(p_what, p_value, p_project_url, p_reason)` | super admin, fresh code | AC-22 |
| `queue_approval_email()` | trigger on `approval_requests` | AC-1, AC-4 to AC-6 |
| `email_approval_payload`, `email_client_payload` | internal | content |
| `emails_tick`, `claim_emails`, `email_warning`, `send_test_email`, `email_counts` | as in 06b | replaced, with the same arguments and grants: AC-3, AC-15, AC-18, AC-20, AC-21, AC-23 |

No new function name starts with `proposal_`, because 05's check lists those exactly. Lock order stays lead, version, then outbox row.

**Rollback:** turn the switches off; it takes effect at once. The column, view and job can stay.

## Existing code affected
| File | Change | Covered today by |
|---|---|---|
| `proposals/ProposalPage.tsx`, `sheets.tsx`, `data.ts` | button, sheet, status line, "how" | `ProposalPage.test.tsx`, `sheets.test.tsx`, `data.test.ts`, e2e |
| `pages/Home.tsx` | the sender's warning | `Home.test.tsx` |
| `settings/Emails.tsx`, `emails-data.ts` (06b) | cards, kinds, results | `Emails.test.tsx` |
| `supabase/functions/mailer/{render,send}.ts` (06b) | FR-2 | `mailer-render.test.mjs`, `mailer-send.test.mjs` |

## Backward compatibility & data migration
Nothing to migrate. `mark_proposal_sent` stays, so a browser tab opened before the release still works; versions marked that way have no "how". With all switches off, the only visible change is "How did you send it?".

## UX flows & screens
**Approval needed**

> Subject: **Approval needed: price exception (AP-00012)**
>
> Good afternoon Raja,
>
> **Asha** asks you to approve a price exception.
>
> Example Person, Example Co (LD-00012) · Proposal PR-00012, version 1
> Custom space at Example Location: Tariff ₹4,000 per seat a month → Requested ₹3,500 per seat a month
> ₹500 less per seat a month · 12.5% below tariff
> Reason: "12 seats for 11 months"
>
> [Open approvals]

The greeting follows the India time of day.

**Approved**

> Subject: **Approved: price exception (AP-00012)**
>
> Raja approved your request for proposal PR-00012, version 1. Reason: "Good term". It's ready to send. [Open the proposal]

**The proposal page.** Step 2 of "Send this version" gains "Send by email", first and primary, when AC-7 allows. "Copy text" and "Print" stay beside it. "Mark as sent" stays as step 3, "if you sent it yourself".

**Sheet states**
- Loading: spinner; the button waits for the text. Sending: busy.
- Refused: the database's own words, as in 05's sheets, and "Close" reads the page again.
- Network error: "Couldn't tell whether it was sent. Close this and check the proposal before trying again."
- Done: toast "On its way to {address}. Next follow-up {date}.", with focus on the status heading.

**No permission:** landlords are refused before any read, as today.

## Test strategy
| AC | Test | File |
|---|---|---|
| 1, 3–6, 9–11, 14, 15, 18–22, 25 | DB | `tests/instant-emails.sql` (new) |
| 19 | DB, two real sessions | `tests/instant-emails-race.sh` (new) |
| 2, 4, 12 | tool, text and escaping | `tests/tools/mailer-render.test.mjs` (new cases) |
| 12, 18 | tool, fake SES: reply and bounce addresses | `tests/tools/mailer-send.test.mjs` (new cases) |
| 2, 12 | unit, wording against the web's own | `proposals/mail-text.test.tsx` (new) |
| 7, 8, 10, 13, 14, 17 | unit | `proposals/email.test.tsx` (new), `sheets.test.tsx` |
| 16 | unit | `pages/ProposalEmailWarning.test.tsx` (new) |
| 22–24 | unit | `settings/Emails.test.tsx` (new cases) |
| 7 (off), 17, 25 | e2e | `proposals.spec.ts` (C4), `emails.spec.ts` (new cases) |
| 26 | hosted | `web/e2e/hosted/emails.spec.ts` |

- **No test emails a person.** The switches stay off on every hosted project and in fixtures (06b's C6). A local stack can't turn them on, because its address is refused. So the send itself is proven by DB, unit and tool tests, and by AC-26 on dev and staging.
- **Security tests come with near misses:** an address passed by the browser, a landlord, an `aal1` session, a version whose approval was cancelled, a lead whose email changed.
- All join the regression suite. None is safe for prod smoke.

### Changes to existing tests (approved by the project coordinator, 2026-12-25; C4's "how" step depends on F7)
| # | File | Today | Becomes |
|---|---|---|---|
| C1 | `tests/emails.sql` | the job runs `*/5 3-6 * * *` | `*/5 * * * *` |
| C2 | `tests/rls.sql` | 26 relations; the exact policy list | 27, plus the staff policy; a proposal row that staff see beside a digest row that they don't |
| C3 | `repo-config.test.mjs`, `playwright-projects.test.mjs`, `regression-fr1.yml` | 13 hosted rows | 14 |
| C4 | `sheets.test.tsx`, `data.test.ts`, `proposals.spec.ts` | "Mark as sent" confirms at once and calls `mark_proposal_sent` | a choice comes first; calls `record_proposal_sent` with `p_how`. Every other expectation stays |
| C5 | `email-checks.ts`, `guards/email-checks.spec.ts` | the job ran within 26 hours | within 1 hour |

Each is as strict as before, or stricter.

## Owner set-up (Sankar)
Nothing is needed before the build starts. **Never paste a key into a chat.**

**1. Let Amazon send bounces to `hello@pulsebay.in` (5 minutes, before the dev proof).** AWS console → **Asia Pacific (Mumbai)** → **Amazon SES** → **Identities**.
- If `pulsebay.in` itself is listed as **Verified**, there is nothing to do. (`mail.pulsebay.in` alone isn't enough.)
- Otherwise: **Create identity** → **Email address** → `hello@pulsebay.in` → open the email that Amazon sends there and click its link.
- Open the identity `mail.pulsebay.in` → **Notifications** → **Email feedback forwarding** must say **Enabled**, which is Amazon's default.

**2. Staging:** run "Update staging" once after 06c merges, as for 06b.

**3. Production, at the R1a release.** This replaces the policy in 06b's owner step 5:
```json
{ "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Action": "ses:SendEmail", "Resource": "*",
  "Condition": { "StringEquals": { "ses:FromAddress": "hi@mail.pulsebay.in" } } }] }
```
Then, in Settings → Emails: send yourself the three tests, turn on approval emails, set proposal emails to **Pulsebay addresses only**, and send one real proposal to a lead that has your own address. When it looks right, choose **Clients**.

## Proposed architecture changes
Applied at close-out by whoever holds the architecture lock:
1. **Entities:** the new kinds, `sent_how`, `proposal_email_state`.
2. **Email rule:** content is always built by the database, never by the browser. Clients are emailed only through `email_proposal` and `email_proposal_again`.
3. **Decision log:** T1 to T9.
4. **Known debt:** the client wording and the commercial effect exist in two places (compared by tests); bounces go to an inbox and don't show in the app.

## Risks & areas of concern
- **"Accepted" isn't "delivered".** Amazon accepts most wrong addresses and bounces them later. The app won't know; `hello@pulsebay.in` will. This is why Q1 matters. Showing bounces in the app needs Amazon's notification service and another function; it is worth its own item if bounces turn out to be common.
- **The bounce address must be verified,** or Amazon refuses the proposal email. AWS's documentation says so for the older API; for the one we use it is [Likely]. AC-26 proves it before anything goes live.
- **06b may still change** before it merges. Step 0 re-checks every function that this migration replaces.
- **Spam folders:** the first client emails should be checked in Gmail and Outlook inboxes (staging can't; the production rehearsal can).

## Out of scope
As the intent.

## Sources
- AWS: [SendEmail, older API (ReturnPath)](https://docs.aws.amazon.com/ses/latest/APIReference/API_SendEmail.html), [SendEmailRequest v2 (feedback and reply addresses)](https://docs.aws.amazon.com/java/api/latest/software/amazon/awssdk/services/sesv2/model/SendEmailRequest.Builder.html), [limiting senders and recipients](https://docs.aws.amazon.com/ses/latest/dg/control-user-access.html)
- Supabase: [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)
