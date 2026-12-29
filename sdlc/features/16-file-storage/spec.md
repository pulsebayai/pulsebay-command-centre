# Spec: File storage for customer documents (16)
Status: approved by the project coordinator · 2026-12-29 · Intent: ./intent.md

## Requirements
### FR-1 Documents on a customer
- The customer page gains a **Documents** card: each file's kind, legal entity, version, state, who added it and when.
- Kinds in this feature are company papers only: incorporation certificate, entity PAN, GST certificate, Udyam certificate, signing authority, other company paper. The database refuses people's ID, address proofs and bank papers until 17 brings their rules.
- A proprietor's PAN is a person's number, so "entity PAN" is refused for a proprietorship until 17.
- States, in words: Uploading, Being scanned, Waiting for review, Accepted, Rejected (with the reason), Not accepted: a virus was found, Couldn't be read.
- Any staff member can add a file, or a new version of one. The old version is kept and stays listed.
- Empty, loading and error states. Works at 390 px and by keyboard.

### FR-2 Adding a file
1. The app asks the `files` function. The database checks the person and the customer, and creates the record.
2. The function returns a form that S3 accepts for 60 seconds, for one random name, one type, up to 10 MB, encrypted with Pulsebay's key. The browser sends the file straight to S3.
3. GuardDuty scans it. The page asks every few seconds while it is open, and a job every 5 minutes covers a closed page.
4. When it is clean, the function reads the file once: its first bytes must match its type, and its SHA-256 hash, size and S3 version are recorded. From then on **only that exact S3 version** is ever opened, accepted or restored. A second upload through the same form can't replace it.
5. Infected, unreadable (for example password-protected) or mistyped files are deleted with every version, and the person is told to send another.
6. A record with no file after 15 minutes says "The upload didn't finish".

### FR-3 Opening a file
- Only a super admin or a staff member marked as KYC verifier, with an authenticator code from the last 10 minutes, and a purpose picked from a list (Verification, Agreement, Client request, Audit or legal, Other with words).
- The link lasts 60 seconds and opens that one version. It is never logged or stored.
- **Every try is recorded:** who, which document, purpose, and opened or refused. Nobody can change or delete that record. A super admin sees it on the document.
- More than 20 openings by one person in an hour refuses the next one and emails the super admins.

### FR-4 Accept and reject
- By the same people as FR-3. **Accept** copies the exact version to the accepted area, checks the copy's hash, then removes the first one. Only the accepted area is copied to the backup.
- **Reject** needs a reason. The file and all its versions are deleted at once. If a delete fails, the job tries again, and the super admins are emailed if a rejected file still exists after 4 hours.
- Accepting and rejecting are safe to repeat and safe to be interrupted.

### FR-5 The backup
- Same region, second AWS account, its own key, versioning, locked for 90 days in compliance mode.
- Delete markers are copied; versions deleted or replaced leave after 90 days (G1).
- The main account can write copies and list names. It can't read, delete, unlock or change anything.
- In the backup account, any delete, lock, policy or key change, and any root sign-in, emails both super admins (G2).

### FR-6 The nightly check and the file list
- Every night each accepted document's S3 name, version and size is compared with the backup. Missing, different or more than 24 hours late: an email to the super admins, and a line in the Monday summary.
- A daily list (document ID, S3 name and version, hash, size, key; no names, no customer) is written to the backup, so files can be told apart even if the database is gone.
- "Files available" is worked out, never typed: false while any accepted file is missing from the main bucket. While false, nothing opens and the card says so (AC-07).

### FR-7 The switch
`files_mode`: **off** (default everywhere), **test** (dev and staging buckets), **on** (production). Off: the card says "Documents can't be added yet". Turning it on needs a super admin, a reason and a fresh code. In production it goes on only after the restore test is signed (release checklist).

### FR-8 Encrypted fields (G3), settled for 17
Each value gets its own data key. The key is stored twice: wrapped by the main key and by the backup account's key. The app may only *encrypt* with the backup key; only the backup account can decrypt with it. The database keeps the encrypted value, both wrapped keys and the last 4 characters. The templates grant this now, so the owner doesn't run them again in 17.

### FR-9 AWS templates and the restore test
- One template per account, with parameters for real or drill use. The drill's differ only in names and a 1-day lock.
- The file part of 09 (S4): file generator, manual workflow, checks R1 to R11 as already approved. S5 is the test itself.

## Data model (one migration, `<build date>000019_documents.sql`)
| Object | Holds |
|---|---|
| `documents` | customer, legal entity, area, kind, `version_no`, `replaces`, state, file name as uploaded, type, size, SHA-256, S3 name and version (first and accepted), key ID, who and when for each step, reject reason, `purged_at`, `backup_seen_at` |
| `document_access` | append-only: document, person, purpose, words, result, time |
| `document_overview` | what staff may see. Without S3 names, versions or hashes |

- The browser reads the view and nothing else. `document_access` is read by super admins only.
- The browser calls one function, `set_files_mode`. Everything else goes through the `files` function: first a database check as the caller, then a narrow function for `service_role`.
- A refused opening must leave a record, so that check *returns* the refusal instead of raising it.
- Refusals and logs never hold a file name, S3 name, link or customer detail.

## Edge function `files`
Same shape as `admin`: `index.ts` wires the keys, `handle.ts` holds the logic and is tested without a network. Actions for people: `start`, `status`, `open`, `accept`, `reject`. For the timed job, with a secret made and kept by the database, as `mailer` does: `sweep` (every 5 minutes), `nightly`.
It signs requests itself, checked against Amazon's published examples.

## Technical choices (for the coordinator)
- **T1 A third branch, `claude/16-file-storage`, stacked on 15's**, with its own draft pull request. It changes the security header and adds an edge function, so it should be reviewed and undone apart from 15.
- **T2 Form upload (S3 POST), not a signed PUT.** Only a form policy lets S3 itself refuse a file over 10 MB.
- **T3 Two areas in one bucket, `incoming/` and `verified/`.** Amazon states that a copy to the backup can't be triggered by a scan result, so the scan can't be the gate for the backup. Our own accept step is.
- **T4 The scan covers `incoming/` only**, so an accepted file isn't scanned and paid for twice. The bucket refuses to serve anything in `incoming/` that isn't marked clean, and only GuardDuty may write that mark.
- **T5 One access key per environment**, limited to that environment's bucket and key, kept as an edge function secret like the email key, replaced yearly. Supabase functions have no keyless sign-in to AWS that I know of.
- **T6 Dev and staging share one test bucket** with a folder each, made-up files, no backup. Each one's key reaches its own folder only.
- **T7 The nightly check compares names, versions and sizes, not hashes.** A stored S3 version can't change. Full hashes are compared in the restore test, each quarter.
- **T8 Browser tests on pull requests use a small stand-in for S3** on the test machine. The function accepts such an address only for `localhost`. The real bucket is proven by hosted rows in the dev and staging runs.
- **T9 Full database copy (G5): a roadmap item of its own, not here.** It would put a key to the production database in a place that has none today, and the runbook would change. I recommend deciding it before real documents go in. Until then Supabase's 7 daily backups and the file list stand.
- **T10 Security header:** `connect-src` gains the exact addresses of the two buckets, test first. Opening a file is a new tab, so nothing else changes.
- **T11 Architecture lock and schema lock** are both needed.

## Acceptance criteria
- **AC-1** Each kind can be added by staff; people's ID kinds and a proprietor's PAN are refused.
- **AC-2** S3 refuses: over 10 MB, another type, another name, no encryption or another key, a form older than 60 seconds.
- **AC-3** A file that isn't what its name says is deleted and never opened. Near miss: a real PDF, JPG and PNG each pass.
- **AC-4** Before the scan result nobody can open it, super admins included. Infected, unsupported and failed scans each end in their own state, with the file gone.
- **AC-5** Overwriting through the same form after the scan changes nothing: the first version is what opens and what is accepted.
- **AC-6** (PRD AC-06, AC-23) Opening: allowed for a verifier and a super admin with a fresh code and a purpose. Refused and recorded for: staff who aren't verifiers, an old code, no purpose, the 21st in an hour. Refused for a landlord, a disabled user, a half signed-in session, no session.
- **AC-7** The link works at once and not after 60 seconds.
- **AC-8** Accept and reject, each interrupted after every step and run again, end in the right state with one file or none.
- **AC-9** A rejected file and all its versions are gone from the main bucket and were never in the backup.
- **AC-10** (PRD AC-07) With accepted files missing, "available" is false, the missing IDs are listed and nothing opens. With the files back and their hashes equal, it is true.
- **AC-11** The nightly check reports a missing copy, a wrong version and a late one, each once, and nothing when all is well.
- **AC-12** `document_access` can't be changed, deleted or truncated by anyone. No S3 name or hash reaches a browser.
- **AC-13** With the switch off nothing can be added or opened, and no call leaves for AWS.
- **AC-14** Template checks: no public access, TLS only, encryption with the named key only, compliance lock, the main account's rights in the backup as in FR-5, no wildcard rights.
- **AC-15** The restore test R1 to R11 passes in one run and is signed.
- **AC-16** The migration runs twice without error, with every earlier one run again before it.
- **AC-17** The card: every state, empty, loading, error, 390 px, keyboard, labelled fields.

## Changes to existing tests (for the coordinator)
None weakens an expectation.
- **C1** `rls.sql`, `grants.sql`, `audit-log.sql`: exact lists gain the new objects.
- **C2** Security header checks (repo-config, guards, smoke): the exact list gains the bucket addresses.
- **C3** Checks that list the edge functions (Deploy dev functions, Update staging, `config.toml`): gain `files`.
- **C4** Customer page fixtures: an empty document list.
- **C5** Email checks: gain the alert kind.

## Privacy
Company papers are confidential, and some name directors. Test files are generated, marked "SPECIMEN, NOT A REAL DOCUMENT", with made-up names and no real number. File names as uploaded may hold a person's name, so they stay in the database, never in S3 names, logs or emails.

## Not confirmed yet
- That the owner's AWS account isn't in an organisation, and what is already in it (O1).
- That copying between two buckets in Mumbai has no transfer charge. The price list shows none for it; at worst 5 GB would cost a few cents.
- Amazon's free monthly allowance for data out, which I haven't confirmed as a figure.
- How long a scan takes. The page waits without a promise; the dev run will measure it.

## Sources
- Prices: Amazon's price list files for `ap-south-1` (`https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/<service>/current/ap-south-1/index.json`), S3 14 December 2026, KMS and CloudTrail 10 December, GuardDuty and data transfer 16 December, SNS as read on 29 December. The price of key rotations comes from 09's intent
- [Access by scan result](https://docs.aws.amazon.com/guardduty/latest/ug/tag-based-access-s3-malware-protection.html) · [What the scan supports](https://docs.aws.amazon.com/guardduty/latest/ug/supported-s3-features-malware-protection-s3.html)
- [Replication requirements](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-requirements.html) · [Replicating encrypted files](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-config-for-kms-objects.html) · [Delete markers](https://docs.aws.amazon.com/AmazonS3/latest/userguide/delete-marker-replication.html)
- [Form upload](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/RESTObjectPOST.html)
- 09's intent (S3 Object Lock, organisations, R1 to R11), PRD v1.2, technical design
