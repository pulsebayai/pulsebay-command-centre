# Spec: Client portal (18)
Status: approved by the project coordinator, subject to F1 to F8 · 2026-12-29 · Intent: ./intent.md
**Every line marked [F1] to [F8] rests on a recommended answer that Sankar hasn't given yet.** "If the answer is different" at the end says what changes.

## In two parts
| Part | What a client can do at the end of it |
|---|---|
| **18a** | Be invited, sign in, read and agree to the notice, fill in the company and its people, send for review. Staff see where each invite stands |
| **18b** | Add papers, see what was rejected, open company papers (accounts or legal). Aggregators, reminders, the notice to people whose ID someone else sent |

Two pull requests, reviewed apart: 18a changes who can sign in, 18b who can reach files. 1b goes live only with both.

## Requirements: 18a
### FR-1 Inviting
- On the customer page, a **Client portal** card: "Invite" picks a contact who has an email address, and a role: onboarding contact, or accounts or legal. Any staff member may do it, with no approval [F7].
- Refused: a contact who left, a closed customer, an address that belongs to a staff member or landlord, a made-up address, an address already invited for this customer.
- The email comes from Pulsebay's address, names the person who invited them and the customer, and has one button to onboard.pulsebay.in. The link carries no name, number or secret.
- The card shows each invite: Sent, Opened (first sign-in), In progress, Sent for review, Removed, with dates. "Send again" at most once an hour.
- **Switch in Settings:** "Client invites": Off (default), Pulsebay addresses only, Clients. A super admin, a reason and a fresh code. Off refuses the invite before anything is saved.

### FR-2 Signing in
- Email, then the six-digit code sent to it. No password, no link that signs in by itself.
- The answer to an unknown address is the same as to a known one: "If this address has been invited, a code is on its way."
- A person invited for more than one customer picks one, and can switch from the menu. The two are never on one screen [F5].
- 30 minutes without use signs them out.
- A staff member who opens the portal, or a client who opens cc.pulsebay.in, is told where to go and sees nothing else.

### FR-3 The notice, first
- Before anything else: who asks (the firm that bills the customer's locations, and Pulsebay Private Limited), what is collected and why, who sees it, how long it is kept, which IDs are accepted, how to withdraw or complain (mgmt@pulsebay.in, and the Data Protection Board from 13 May 2027).
- In English and Tamil, with a switch [F3]. The rest of the portal is in English.
- One tick, not ticked in advance. The record holds who, when, the version and the language.
- A new version of the notice asks everyone again at their next sign-in. A version is never edited.
- Until they agree they see the notice and "Sign out", nothing else.
- **The text needs the owner's approval before the switch goes to Clients.**

### FR-4 Company and people
- Company details for each legal entity: 14's fields with 14's checks, 17's Pondicherry GST, and "registration desk" shown but not editable.
- People: 14's contacts and roles. A client can add people and correct them, and can say that someone left. The main contact can be moved to someone else.
- It saves as they go, part by part, and says "Saved" with the time. Leaving and coming back shows the same.
- What staff typed is shown and can be corrected. Two people changing the same part: the second is told, and nothing is lost silently.
- Once the customer has a number, legal name, company type and numbers can't be changed here: "Ask Pulsebay to change this".
- Staff see "Filled in by <name> (client)" with the date, and the audit log holds each change.

### FR-5 Send for review
- The first page lists what is done, missing or rejected, from 17's checklist, in the client's words. Papers show as "coming soon" until 18b, which no client ever sees, as invites stay off.
- "Send for review" works with things still missing: it asks "Send what you have?" and lists them.
- An email goes at once to the lead's owner (the customer's owner if there is no lead) and the super admins. It says how many items are done and missing, not which person or number. Sending again within an hour sends no second email.
- They can go on adding afterwards.

### FR-6 Losing access
- Staff remove an invite with a reason, or mark the contact as having left. Every portal call checks the invite and the contact, so the next click is refused whatever the browser still holds.
- Closing the customer ends every invite. An aggregator's ends when the number is issued [F8].

### FR-7 The action list
Invite not opened after 3 days: for the staff member who sent it. 17's "onboarding idle" counts the client's changes too.

## Requirements: 18b
### FR-8 Papers
- Each checklist item has "Add". The rules of 16 and 17 hold: PDF, JPG or PNG, 10 MB, scanned, people's papers belong to a person.
- On a phone, "Add" offers the camera.
- After it is sent, the client sees the kind, date and state, never the file. They can't delete or replace it. If it is rejected they see the reason and can send another.
- Aadhaar is offered last of the four IDs, under "Any one of these will do", and needs the tick that the copy is masked, with a line on how to get a masked one (17, FR-4a).
- **Someone else's ID** needs a tick: "<name> knows I am sending this and has agreed." If that person's email is known, they get the notice by email, once for each customer [F2].
- Staff can still add papers for a client. The customer can't be verified until one of the client's own contacts has agreed to the notice [F6].

### FR-9 Opening papers
- Only accounts or legal, and only **company** papers that have been accepted. Never a person's ID, address proof or a proprietor's PAN [F1].
- It needs an email code entered in the last 10 minutes; if it is older, the portal sends a new one. The link lasts 60 seconds. Every try is recorded beside staff's, and counts towards the same limit of 20 an hour.

### FR-10 Aggregators
- Staff can invite one aggregator contact for a customer: name, email and which aggregator (from Settings).
- They do everything an onboarding contact does, except agree for the client. Their entries say "Filled in by <name>, <aggregator>".
- When they press "Send for review", the client's own contact is asked by email to look through it and agree. Until then the state is "Waiting for the client to confirm" and nothing can be verified.

### FR-11 Reminders
"Send a reminder" on the card emails the contact what kinds of items are missing or rejected, by kind only. At most one a day. Nothing goes by itself [F4].

## How it is kept apart from the staff app
1. **No table, view or existing function opens to a client.** They reach only functions whose names start with `portal_`. The row rules of every table stay as they are: they need the second step and a staff role, and a client has neither.
2. **A client who sets up an authenticator by going round the screens** gets a two-step session but still has no role, so nothing opens. A test proves it for every table and function.
3. **One gate:** each `portal_` function first calls `portal_gate(access)`. It finds the invite by the signed-in person and the id sent, and checks that it is live, the contact is still there, the customer is open, and the notice is agreed. The customer comes from that row, never from the browser.
4. **A refusal is an answer, not an error,** so that the try stays on record (PRD AC-22). Someone else's id, a removed one and one that doesn't exist get the same words.
5. **What a client reads is chosen field by field.** Owner's email, notes, leads, prices, other customers, staff's reasons for "not applicable" and who checked a paper never leave.
6. **Limits:** codes by Supabase's own limits; writes 300 an hour for each invite; papers 60 a day for each customer. Text has a length limit in the database.
7. **Text typed by a client** is shown as text everywhere, and is escaped in emails as today. Control characters and links in names are refused.

## Data model
| Migration | Object | Holds |
|---|---|---|
| `…21_portal.sql` (18a) | `portal_users` | login, email, name |
| | `portal_access` | person, customer, contact or aggregator, role, invited by, opened, removed (by, when, reason) |
| | `privacy_notices` | version, language, text, from when. Never edited |
| | `consents` | access, contact, version, language, when, withdrawn when. 21 uses it too |
| | `portal_refusals` | who, what they asked for, when |
| | `onboarding_submissions` | access, when, how many done and missing |
| | `email_outbox` | three more kinds: `portal_invite`, `onboarding_submitted`, `client_confirm` |
| `…22_portal_papers.sql` (18b) | `documents`, `document_access` | may be a client's as well as a staff member's, exactly one of the two |
| | `email_outbox` | `portal_reminder`, `id_notice` |

17's `customer_onboarding` view gains "Invited", "Sent for review" and "Waiting for the client to confirm". 17's `verify_customer` and the exception approval also ask for an agreed notice.

Edge functions: `admin` gains `create_portal_account`, after a database check as the caller. `files` accepts a client's session for `start`, `status` and `open`, through `portal_document_…` functions.

## Technical choices (for the coordinator)
- **T1 Same app, same project, same login service as staff.** A second Supabase project would keep them further apart, but would need the customer copied between two databases. The separation is in the database and is tested for every object.
- **T2 Functions only.** No row rule is written for clients, so there is none to get wrong.
- **T3 `portal_gate` has a structural test:** every function a client may call starts with it, or is on a list of three that can't (my invites, the notice, agreeing).
- **T4 One email address, one kind of person.** The staff invite refuses a client's address, and the reverse. A lock covers two people doing both at once.
- **T5 Access is checked in the database at every call,** not by ending the login's session. Supabase sessions last until their token runs out, so ending one isn't immediate.
- **T6 The notice's text is in the database, written by a migration** and shown in Settings, not editable there. Changing it is a pull request, a new version and the owner's yes.
- **T7 The portal keeps its session under its own name in the browser,** because on dev and staging it shares an address with the staff app.
- **T8 The portal is its own bundle.** A test checks that no staff screen's code is loaded by it. It isn't a secret, only smaller for a phone.
- **T9 The code email is Supabase's** and is shared with staff, so its text must suit both. Its hourly limit is raised before go-live; that is an owner step.
- **T10 Architecture lock and schema lock** for 18a; schema lock for 18b.
- **T11 PRD 11.4 sends "onboarding submitted" to "lead owner and super admins".** It follows the approval email switch, not the invite switch, because it goes to staff.

## Acceptance criteria
18a
- **AC-1** Inviting: each refusal in FR-1, and nothing saved or sent after one. An address that is a landlord's; one that a staff invite takes at the same moment.
- **AC-2** Switch: Off, Pulsebay only (a client's address is refused), Clients. Checked when queued and again when sent.
- **AC-3** Unknown, removed and invited addresses get the same answer at sign-in, and no login is created for an unknown one.
- **AC-4** (PRD AC-22) With another customer's invite id: denied, recorded, and the words don't say whether it exists.
- **AC-5** A client's session, with one step and with two, reads no table or view and can run no function outside the list. Checked against every object in `public`, so a later one is covered by itself.
- **AC-6** Before agreeing, every function but the three is refused. A new version asks again. The version and language are on record. A version can't be edited or deleted.
- **AC-7** (PRD AC-29) After "left the company" or "remove", the next call is refused, with the session still valid.
- **AC-8** Two invites, one person: each shows its own customer, and an id from one never works in the other.
- **AC-9** Details: 14's format checks and refusals hold; stale saves are told; the locked fields are refused after the number; staff see who filled it in.
- **AC-10** Send for review: one email to the right people, none within the hour, counts only.
- **AC-11** The invite rule: day 2 nothing, day 3 shown, opened not shown.
- **AC-12** What a client can read is an exact list of fields. Adding one fails the test until it is listed.

18b
- **AC-13** A client can add to a missing or rejected item, and not to one uploaded or accepted. Not for another customer's person. An Aadhaar copy needs the masked tick.
- **AC-14** Someone else's ID needs the tick; the notice goes once; no email means none is sent and staff see that.
- **AC-15** Opening: accounts or legal, accepted company papers, a code under 10 minutes old. Refused and recorded: an onboarding contact, an aggregator, a person's paper, a paper waiting for review, an old code, the 21st.
- **AC-16** Verify and an exception approval are refused without an agreed notice from the client's own contact. An aggregator's sending isn't enough.
- **AC-17** An aggregator loses access when the number is issued, and can't be invited for a customer twice.
- **AC-18** Reminders: one a day, kinds only, refused when nothing is missing.

Both
- **AC-19** The portal at 390 px and by keyboard, every state, labelled fields, no meaning by colour alone, Tamil text readable at large size.
- **AC-20** Emails, refusals and logs hold no ID kind tied to a name, no file name, no company number.
- **AC-21** Each migration runs twice, with every earlier one run again before it.
- **AC-22** Browser journeys: invited, agreed, filled in on a phone, sent; paper rejected and sent again; verified; removed in mid-session.

## Changes to existing tests (for the coordinator)
- **C1** Exact lists in `rls.sql`, `grants.sql`, `audit-log.sql` gain the new objects.
- **C2** `admin` and `files` tests gain the new action and the client's session. Existing refusals stay.
- **C3** Email kinds, the switch list and the action rules gain theirs.
- **C4** 17's verify tests gain an agreed notice in their set-up, because verifying now needs one. This changes what those tests must do first, not what they expect.
- **C5** The staff invite's tests gain one refusal.

## If the answer is different
| | Then |
|---|---|
| F1 accounts or legal may open IDs | one line in AC-15, and I'd advise an authenticator for them, which is a week's work of its own |
| F2 each person must agree themselves | each signatory is invited too, and their ID waits for them. More work for clients; about 3 days |
| F3 English only | the language column stays, one text less |
| F4 automatic reminders | a rule and a setting; about a day |
| F5 one customer each | the picker goes, one refusal more |
| F6 staff may not add papers | 16's and 17's "Add" is hidden for new customers |
| F7 approval needed | one more kind of approval; about 2 days |
| F8 access ends for all at the number | one line |

## Needed from the owner, when 18 is ready
The answers above · the notice's text in English and Tamil · the hourly limit for code emails raised in Supabase · onboard.pulsebay.in opened once and looked at on a phone.

## Not settled
- No lawyer has confirmed the notice or that one tick is enough for everything in it (L8). The review in March 2027 covers it.
- The 22 languages: English and Tamil are a start, not full compliance (intent, F3).
- Supabase's limits for codes are read again from its documentation when 18a is built.
