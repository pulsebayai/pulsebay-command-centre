# Intent: Instant emails (06c)
Author: Claude (project thread) · Status: approved (project coordinator, 2026-12-25), F1–F7 approved by Sankar as recommended (2026-12-25); Q1 answered: yes · Date: 2026-12-25
Roadmap item: 06c-instant-emails · Release: R1a · Moves product metrics: M3 (and "no below-tariff price goes out without approval", product.md)

## Problem
1. **Approvals wait unseen.** Every discounted deal now needs Sankar or Raja (04, 05a). They learn about a request only by opening Command Centre, or from the next morning's digest (06b). The PRD names the risk "Approvals slow down deals" and its answer: instant approval emails (§11.4).
2. **The person who asked doesn't know the answer** until they look at Home. The client waits meanwhile.
3. **Sending a proposal is three steps in two places:** copy the text, send it from a mailbox, come back and mark it sent. If the last step is forgotten, the follow-up plan never starts (M3). PRD §6.3 promises "an email from the app".
4. **Nobody can tell how a proposal went out.** PRD §6.3 asks for "how it was sent" to be saved with each version.

## Proposed outcome
- **Approval requested:** the super admins who can decide get an email at once, with what is asked, why, and a link.
- **Approval decided:** the person who asked gets an email at once, with the answer and the reason.
- **Send by email:** staff send a ready version to the client from the proposal page. That one step sends it, marks it sent and starts the follow-up plan.
- **How it was sent** is recorded for every version: from the app, own email, WhatsApp, on paper or other.
- **A failed proposal email is visible** to the person who sent it, on the proposal and on Home.

## Users & systems affected
- Staff and super admins. **Clients get email from Command Centre for the first time.** Landlords: nothing.
- Database: one migration (schema lock, after 06b). The `mailer` function: three new emails. Web: proposal page, Home, Settings → Emails.
- Sankar: one short step in AWS, and the go-live switch at the R1a release.

## Success metrics
1. **Fast:** at least 95% of instant emails are accepted by Amazon within 1 minute of the action, from the send record, over the first 20 working days after launch.
2. **M3:** 100% of proposals sent from the app start the follow-up plan. Sending and marking are one database transaction, proven by a check on every run.
3. **Recorded:** 100% of versions sent after this release say how they were sent.
4. **Never twice, never to the wrong person:** one email per request and person, and per press of Send; a proposal goes only to its own lead's saved address. Proven on every run.

## Constraints
- About 1.5 weeks (roadmap). Documents only until the coordinator says that 06b has merged.
- Built on 06b's outbox, mailer and safety rules. No second way to send.
- No real email is sent to a person by any automated test. Dev and staging can't email a client.
- PRD §9.2: no KYC in any email.

## Behaviour that must not change
- The approval rules: who decides, the fresh code, first decision wins. An email never decides anything.
- **An email problem never blocks a request or a decision.**
- Every rule on when a proposal can be sent (approval, today's tariff, minimums, lead open, accepted is final).
- "Copy text", "Print" and "Mark as sent" stay, for WhatsApp, paper or a personal mailbox.
- 06b's digest and Monday summary, their hours and their switch.

## Out of scope
- PDF attachments and the branded PDF (PRD: Phase 2). The email holds the whole proposal as text.
- Approving from the email. Deciding needs a fresh authenticator code.
- Emails about withdrawn requests, requests closed because the lead was won or lost, or cancelled approvals. They stay on Home.
- Reading bounces or replies inside the app; copying other people in; editing the standard wording.
- Reminders to clients. WhatsApp (PRD: not provided). Approval types from later releases, which will use the same emails.

## Open questions
Functional choices, approved by Sankar as recommended (2026-12-25).

| # | Question | Recommendation | The alternative |
|---|---|---|---|
| F1 | **Who gets the "approval needed" email?** The PRD says Sankar and Raja. | Only those who can decide it. If Raja asks, only Sankar gets it, because nobody can approve their own request. | Both, always. |
| F2 | **How much does an approval email show?** | Everything needed to judge it: who asks, the lead, tariff and asked price, and the reason. The subject line shows no client name or price. | Only "a request is waiting", with a link. No prices in inboxes, but every request means opening the app. |
| F3 | **Which address does a proposal go to?** | Only the email saved on the lead, one person. If it is missing or wrong, staff correct the lead first. | Staff can type any address when sending. Quicker, but a slip sends a client's prices to a stranger, and the lead keeps the wrong address. |
| F4 | **Can staff add their own words to a proposal email?** | Yes, an optional note of up to 500 characters above the proposal, kept in the lead's history. Prices and terms can't be edited there. | No, standard wording only. |
| F5 | **Where do the client's replies go, and emails that bounce?** | Replies go to the staff member who sent it and to `hello@pulsebay.in`. Bounces go to `hello@pulsebay.in`. | Replies to `hello@pulsebay.in` only. One inbox, but someone must pass each reply on. |
| F6 | **If Amazon refuses a proposal email after staff press Send, is the proposal still "Sent"?** | Yes. The follow-up plan runs, and the sender sees a red warning on the proposal and on Home until it is sent again. | It counts as sent only once Amazon accepts it. More exact, but the version hangs between "ready" and "sent" for up to two hours. About 2 days more. |
| F7 | **When staff mark a proposal as sent themselves, must they say how?** | Yes: Email, WhatsApp, On paper or Other. One extra tap. | Optional. Some versions would stay "not recorded". |

**One fact is needed from Sankar (Q1):** does someone read `hello@pulsebay.in` every working day? Bounces go there, and a bounced proposal means the client never saw it. If nobody does, name another address. **Answer (Sankar, 2026-12-25): yes, it is read daily.**
