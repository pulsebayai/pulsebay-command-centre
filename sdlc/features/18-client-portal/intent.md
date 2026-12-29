# Intent: Client portal (18)
Status: approved by the project coordinator, subject to the owner's answers to F1 to F8 · 2026-12-29 · Release 1b · Depends on 14, 16 and 17
The spec and plan are written on the recommended answers to F1 to F8. The coordinator asks the owner at a time of their choosing.

## Problem
New customers send their company papers and IDs by email and WhatsApp. They sit in inboxes and phones, nobody can show that the person agreed to it, and staff retype what the client already knows. The client can't see what is still missing, so they ask.

## Outcome
- Staff invite a client's contact from the customer page. The contact signs in at onboard.pulsebay.in with a code sent to their email.
- They see one customer only: theirs. They read what Pulsebay collects and why, agree, fill in company details and contacts, and add papers, on a phone if they like. They can stop and come back.
- They see what is done, missing or rejected, and why. When they press "Send for review", the lead's owner and the super admins get an email.
- Staff see each invite: sent, opened, in progress, submitted. An invite nobody opens comes up after 3 days.
- A contact who leaves the company, or whom staff remove, loses access the same day.

## Who it is for
| Portal role | Can | Can't |
|---|---|---|
| Onboarding contact | Fill in details, add papers, agree | Open a stored paper |
| Accounts or legal | The same, and see the company's papers and GST and billing details | Delete or replace a paper |
| Aggregator contact | Fill in for the one client they were invited for | See another client, open a stored paper |

When an aggregator fills it in, the record says so, and the client's own contact still confirms the details and agrees.

## What the PRD fixes
4.2 (roles), 6.6 (portal), 7.2 (Invited, Submitted), 7.5 (invite unopened), 9.2 (invites from Pulsebay's address), 10.2 (alternatives to Aadhaar offered), 11.4 ("onboarding submitted" email), NFR-09 (fully usable on a phone), AC-05, AC-22 and AC-29. The checklist, the checks by verifiers and the number are 17's. The file rules are 16's.

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Agreements, addenda and deposit status for accounts or legal | 1c |
| Bank details for a refund | 1d |
| Requests to see, correct or delete personal data, and complaints | 21. Until then the notice names mgmt@pulsebay.in |
| Existing customers from the sheet | 20. They are invited only if papers are missing |

## Functional questions for Sankar
For one card, later. Each has a recommendation, so none stops the spec from being drafted.

| # | Question | Recommended |
|---|---|---|
| F1 | May accounts or legal open people's IDs? The PRD says they may view "the company's KYC documents" | Company papers only. They sign in with an email code alone, which is a weaker lock than the staff's two steps |
| F2 | One person often sends the ID of another, such as a director. How does that person agree? | The sender ticks that the person agreed, and Pulsebay emails that person the notice if their email is known |
| F3 | Which languages for the notice? | English and Tamil. Someone on the team who reads Tamil checks it. See below |
| F4 | Do clients get automatic reminder emails? The PRD reminds staff only | No. Staff get a "Send a reminder" button, so nobody is chased while they are on the phone with us |
| F5 | May one person be invited for more than one customer, such as an aggregator's manager or a consultant with several clients? The PRD says one customer each | Yes. They pick one after signing in and never see two together. Otherwise they need a different email address for each client |
| F6 | May staff still add papers for a client who sends them by email? 1b's acceptance says new customers onboard "only through the portal", but 6.6 lets staff upload | Yes, but the client's own contact still agrees in the portal before the customer is verified |
| F7 | Who may send an invite, and does anyone approve it? | Any staff member, with no approval, once a super admin has switched client invites on |
| F8 | How long does access last once the customer has their number? (found while writing the spec) | An aggregator's ends that day. The client's own contacts keep theirs until staff remove them or they leave, because agreements arrive there in 1c |

**The notice itself needs the owner's approval** before real clients see it, as the 1a texts did. It is drafted with the spec. No lawyer has confirmed the draft contents in the lawyer document (L8).

**On F3.** From 13 May 2027 the law gives a person the option to read the notice in English or any of the 22 languages in the Constitution's Eighth Schedule ([section 5(3)](https://dpdpa.com/dpdpa2023/chapter-2/section5.html)). Tamil is one of them. English and Tamil at launch, with the other languages on request by email, is a practical start and not full compliance; the review before May 2027 (E5 in 1a's checklist) should settle it.

## What makes this one harder, for the spec
1. **A new kind of person signs in.** Today every rule in the database refuses a session without the second step. A client has one step only, so they must reach nothing directly: no table, no view, no staff function. The portal gets its own few functions, each of which finds the customer from the signed-in person and never from what the browser sends. This changes the sign-in design, so 18 needs the architecture lock.
2. **Public sign-up stays off.** An invite creates the login. A staff member's or landlord's email address can't be invited, so nobody holds both kinds.
3. **A forwarded invite must open nothing.** The link names no customer and holds no secret; only the code sent to the invited address works.
4. **Loss of access the same day** means at once: every portal call checks the invite and the contact again, whatever the browser still holds.
5. **Codes and invites can be abused** to flood someone's inbox or guess a way in. Both need limits, for each address and overall.
6. **Clients are strangers to us.** What they type is shown to staff and must never run as code or break an email. Their files take 16's route: scanned and checked before anyone opens them.
7. **Dev and staging can't email a client.** Their Amazon key reaches only @pulsebay.in, so invites are proven there with a Pulsebay address, and "client invites" gets its own switch: off, Pulsebay addresses only, clients.
8. **onboard.pulsebay.in** shows a welcome page only until this is live. Both addresses are the same app, so the database rules, not the address, decide what anyone sees.

## Measures
- New customers whose own contact agreed in the portal: 100%.
- Days from invite to "Send for review": shown, no target yet.
- Papers rejected per customer: shown. Many rejections mean the instructions are unclear.

## Rough size
Larger than 17: a new sign-in, a new set of screens, and a security review of its own. The spec should say whether to split it into (a) invite, sign-in, notice and details, and (b) papers, roles for accounts and aggregators, and reminders.
