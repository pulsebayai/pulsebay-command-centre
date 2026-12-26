# Intent and overall plan: backup and restore test
Status: approved by the project coordinator, 25 December 2026 (T1 to T8, G1 to G6). F1 to F3 approved by Sankar as recommended, 26 December 2026 (decision card, "Approve all three"); F4 waits for 1b. S3 starts when the owner has done O1. S4 and S5 wait until 1b is near.

## 1. In short
- **There are no stored files to restore yet.** The first release (1a) stores no files. The storage, the backup and the document records all arrive with customer onboarding (1b).
- **The PRD still asks for the test before 1a** (14.1: "first restore drill passed"). It asks for it again before 1b (14.3). The technical design puts the storage set-up "before release 1b". The two documents disagree, and which one holds was the owner's choice (F1): the file test comes before 1b's first real document.
- **1a does hold real data: leads and proposals, in the database.** The PRD's recovery test covers the database as well as files (1.2, 10.4), and no database restore has been tested either.
- **Recommendation:** test a database restore before 1a, and the file restore before 1b takes its first real document. If the owner prefers the PRD as written, both tests run before 1a. The plan is the same; only the date changes.

## 2. What is required
| Source | Requirement |
|---|---|
| PRD 10.4, files | An independent, encrypted copy in a separate storage account with separate credentials, in India, with versioning. Near-real-time preferred, daily at minimum. Records object version, hash, key version and document ID |
| PRD 10.4, tests | Restore sample Aadhaar and agreement files, check hashes, open only under restored access rules. Recover from an accidental delete and from simulated stolen admin credentials. Yearly key recovery test. Quarterly database restore with record reconciliation |
| PRD 10.4, targets (for owner approval) | At most 24 hours of data lost; customer and KYC access back within 8 business hours. "Confirm cost and measured restore time before committing" |
| PRD 10.4, runbook | Who triggers it, roles, order, reconciliation, access lock, checks, customer communication, return to service. Two people for key recovery |
| PRD 14.1, before 1a | Backup provider and account, key management and targets approved; first restore drill passed |
| PRD AC-07 | After a restore from the database backup alone, missing files are detected, and KYC isn't declared available until the files are back and their hashes match |
| Technical design (four choices approved 28 November) | Amazon S3 in Mumbai. Accepted files copied to a second AWS account, locked for 90 days, under that account's own key |

## 3. What is in place and what is missing
| Item | State |
|---|---|
| Design for file storage and backup | Written and approved in outline |
| Main file bucket, encryption key, malware scan | Not in the repository; the design puts them before 1b. I can't see the AWS account, so this is not checked there |
| Second AWS account and backup bucket | As above. The design says the owner creates it before 1b |
| Document table with key, version and hash | Missing. Belongs to 1b |
| Restore script, manifest check, runbook, alert on a failed backup | Missing |
| Production database | Not created yet. Daily backups come with the Pro plan and are kept 7 days |
| Dev and staging database backups | None: the free plan has no automatic backups |
| Database restore test | Never done |

## 4. How files will be backed up
1. A file reaches `verified/` in the main bucket only after a clean scan and acceptance (signed agreements: after a clean scan). S3 then copies it to the backup bucket in the second AWS account. Rejected files are never copied.
2. **Backup bucket:** Mumbai, versioning on, no public access, owned and encrypted by the backup account's own key. Object Lock in *compliance* mode for 90 days, so not even that account's root user can delete a file early.
3. **The backup account stands alone.** It is not a member of an AWS organisation run by the main account, because Object Lock does not survive closure of the account itself. It has its own email, its own two-step sign-in and no shared passwords.
4. **Every document record keeps** document ID, S3 key, S3 version, SHA-256 hash and key version. The hash is calculated by our code from the file, not taken from S3's ETag.
5. **Nightly check (1b):** compares document records with the backup and raises an alert for anything missing, different or more than 24 hours late.

### Gaps found in the design
| # | Gap | Proposal |
|---|---|---|
| G1 | The design doesn't say how a file due for deletion leaves the backup (PRD 10.5). By default S3 doesn't copy deletions to another account | Copy delete markers, and let the backup remove a version 90 days after it was deleted or replaced. A mistaken delete can then be undone for 90 days; a due deletion completes by itself. S3 never copies the deletion of a specific version, so an attacker can't use that route |
| G2 | The 90-day lock runs from the day a file is copied. After that, someone holding the *backup* account's credentials could delete old files. Main-account credentials still can't | Accept, with the backup account used only for restores and alerts on any delete there. A lock for the full 8 years would block deletions the law requires |
| G3 | Bank and ID numbers will be encrypted field by field with the main account's key. If that key is lost, a restored database still can't show them, and AWS keys can't be exported | 1b spec: wrap each field's data key with the backup account's key as well. Must be settled before the first such field is stored |
| G4 | The design says test files have no backup copy, but also that a restore drill runs on staging | Use a separate pair of drill buckets, away from dev, staging and production |
| G5 | Database backups are kept only 7 days, and deleting the Supabase project deletes them too | Accept for 1a. Decide in 1b whether a database copy should also go to the locked bucket |
| G6 | The PRD's "app-level encryption" was replaced in the design by S3 encryption with Pulsebay's key, so that the malware scan can read files | No change; the test follows the design |

## 5. Test 1: database restore
**Where:** one temporary project, `pulsebay-cc-drill`, on the Pro account, with made-up data only. Dev and staging have no backups to test, and test data may never go into production.

1. Apply every migration, add the made-up users and test data, with scheduled emails off.
2. Record a baseline: rows per table, a hash of each table's contents, sign-in users, the schema listing already used by the nightly checks. Then change nothing until the next daily backup exists.
3. Do damage: delete some leads, change some proposals, drop one function.
4. Restore the daily backup in place from the Supabase dashboard. Record the start and finish times.
5. Compare with the baseline, run the checks below, write the record, delete the project.

| # | Pass when |
|---|---|
| D1 | Every table's row count and content hash equal the baseline; the damage is gone |
| D2 | Sign-in users and their authenticator set-up are present |
| D3 | Schema, permissions and row-level security match the reference: 0 differences |
| D4 | History still can't be edited or deleted, and the next lead reference follows the last one |
| D5 | No email is sent during or after the restore |
| D6 | The comparison fails when one row is altered on purpose (proves that it can fail) |
| D7 | Restore plus checks take under 8 hours of clock time, and the backup used was under 24 hours old at the moment of damage |

**Known limit:** a daily backup means losing up to about a day's work, a little more if one runs late. Supabase's point-in-time recovery cuts that to about two minutes, for about $100 a month.

**What the runbook must say, from reading the code and Supabase's documents:**
- Scheduled jobs restart the moment a restore finishes. An older copy doesn't know which emails went out after it was taken, so a restore finishing between 09:00 and 12:00 IST could send that morning's digest twice. Finish outside those hours. If that can't wait, accept the repeat and tell staff.
- Restoring into a *new* project does not bring edge functions, sign-in settings or API keys, and the app would need its new address. So production is restored in place, and a new project is used only to inspect a backup.
- After a restore: reset the `parity_reader` password if that role exists, apply any newer migrations, then reopen the app.

## 6. Test 2: file restore
**Where:** two drill buckets built from the same template as the real ones: `…-drill-files` (main AWS account) and `…-drill-backup` (second account). The only differences are names and a 1-day lock instead of 90, so that they can be cleaned up.

**Files:** about 40 generated PDFs, JPGs and PNGs from 10 KB to 10 MB, each marked "SPECIMEN, NOT A REAL DOCUMENT", in four kinds: masked Aadhaar look-alike with no number at all, company document, address proof, signed agreement. No real person, firm or ID number.

**Stand-in for the database:** a manifest with the same fields as the 1b document record. In 1b the same test runs against the real table.

**How it runs:** a manual GitHub workflow with short-lived AWS access through GitHub's OIDC, so no AWS key is stored. Its roles can reach the drill buckets and keys only, never the production ones. (This repository was created after 15 July 2026, so GitHub's newer identity format with IDs applies; the trust rule must match it exactly.)

| # | Step | Pass when |
|---|---|---|
| R1 | Upload to the main bucket; wait for the copies | Every file is in the backup with the same hash, encrypted with the backup key. Slowest copy under 24 hours (expected: minutes), time recorded |
| R2 | Upload a rejected file outside `verified/` | It never appears in the backup |
| R3 | **Database back, files gone (AC-07):** empty the main bucket and run the check | It lists every missing file by document ID and refuses to say "available" |
| R4 | Restore everything from the backup to a clean bucket | 100% of files back, every hash equal, no extra files; only then does the check say "available" |
| R5 | **Accidental delete:** delete and overwrite single files | The right earlier version is restored, and the hash matches |
| R6 | **Stolen main-account credentials:** with full rights over the main drill bucket, try to delete backup versions, shorten the lock, change the backup's rules and use its key | Every attempt is refused. After all main files are destroyed, R4 passes again |
| R7 | **Backup-account mistake:** its admin role tries to delete a locked version | Refused |
| R8 | **Key loss:** disable the main drill key and schedule its deletion | Files restore with the backup key alone. The scheduled deletion is then cancelled and the key works again |
| R9 | **Access after restore:** open a restored file with no sign-in, with a role that has no KYC right, with the right role, and with a link older than 60 seconds | Only the right role with a fresh link succeeds |
| R10 | **Can the check fail?** Alter one byte in one file; remove one other from the restored set | The check names exactly those two files |
| R11 | Time from "start" to "available" | Under 8 hours of clock time. Also reported per GB, to estimate the real volume |

**Overall pass:** every row passes in one run. One lost file, one wrong hash or one attack that succeeds fails the test. There is no "mostly passed". R1 to R11 have to be repeated in 1b with the real document table and app sign-in, because R9 can only test the storage rules until then.

**Record:** date, commit, run link, file counts, times, each row's result and who signed it, kept in the repository with the release evidence. AWS account numbers are left out.

## 7. Runbook outline
1. **Trigger:** either super admin calls it. The other confirms before anything is overwritten.
2. **Lock:** close the app to users; stop uploads and scheduled emails.
3. **Database first**, then files, then the check (section 6, R3 and R4).
4. **Two people for the backup account:** one holds the password, the other the two-step device. Restores run in the browser (AWS CloudShell), so nobody needs a local machine.
5. **Checks:** record counts, hashes, access rules, one sign-in per role.
6. **Tell people**, reopen, write the record. Personal-data incidents also follow PRD 10.6.

**Repeat:** quarterly for the database and files, twice a year for the runbook, yearly for the key, and after any major change.

## 8. Steps and order
| Step | Who | Needs |
|---|---|---|
| S1 Comparison and check scripts, with their own failing tests first | Claude | This plan approved |
| S2 Database test workflow, runbook, README steps | Claude | S1 |
| S3 Database restore test | Owner clicks, Claude checks | S2, O1. Spans up to two days, waiting for a daily backup |
| S4 AWS template for both accounts, file generator, file test workflow | Claude | S1, T1 to T6 |
| S5 File restore test | Claude runs, owner signs | S4, O2, O3 |
| S6 Real buckets, nightly check, alerts, repeat of test 2 | 1b | 1b's schema |

S1 to S3 don't touch dev, staging, production or the schema, so they can run beside 06c and 07.

## 9. For the coordinator: technical choices
| # | Choice | Recommended |
|---|---|---|
| T1 | Backup region | Mumbai, as designed. Hyderabad would also survive the loss of a whole region, but the database is in Mumbai only |
| T2 | Lock mode | Compliance, 90 days; 1 day for the drill |
| T3 | Deletions in the backup | G1's proposal |
| T4 | How AWS is set up | One CloudFormation template per account, run by the owner in the browser |
| T5 | How the drill signs in to AWS | GitHub OIDC, limited to `main` and to drill buckets |
| T6 | Which database restore is tested | In place, on a temporary Pro project |
| T7 | Key loss and encrypted fields (G3) | Two wrapped copies of each data key; goes into 1b's spec |
| T8 | Roadmap | New item 09, restore test: database part in 1a; file part follows F1 |

## 10. For the owner
Nothing is needed today.

### Functional choices
| # | Question | Recommended |
|---|---|---|
| F1 | Must the *file* restore test pass before 1a, or before 1b takes its first real document? | Before 1b. 1a stores no files, and the database test covers what 1a does store. This changes PRD 14.1, so it needs the owner's yes |
| F2 | Approve the targets: at most 24 hours of data lost, back within 8 business hours? | Yes, confirmed after the first measured test. Daily backups for 1a; reconsider point-in-time recovery when onboarding starts |
| F3 | Who are the two people for a restore? | Sankar and Raja |
| F4 | Who tells customers if onboarding is down, and how? | Can wait for 1b |

### New paid services
| Item | Cost | When |
|---|---|---|
| Temporary Supabase project | Micro size, $10 for a full month, billed by the hour; a dollar or two for a few days | Before 1a |
| Second AWS account | No fee for the account; it needs a payment card | F1 |
| Encryption keys | $1 a month each; two for the drill, two for the real buckets. Yearly rotation adds $1 a month per key for each of its first two rotations | F1 |
| Storage and copying | Not priced for Mumbai. Drill files total well under 1 GB, so I expect cents | F1 |
| Malware scan | Not used in this test. $0.09 per GB plus about $0.22 per 1,000 files in the US; Mumbai price not confirmed | 1b |
| Point-in-time recovery | About $100 a month. Not recommended for 1a | F2 |

### Account steps only the owner can do
| # | Step | Estimated time | When |
|---|---|---|---|
| O1 | On the Supabase Pro account: create `pulsebay-cc-drill`, save its database address as a GitHub secret, press Restore when asked, delete the project afterwards | 30 minutes over two days | Before 1a. Can sit beside creating the production project |
| O2 | Create the second AWS account with its own email and two-step sign-in | 20 minutes | F1 |
| O3 | Run one prepared template in each AWS account and send back the names it prints (no passwords or keys) | 20 minutes | After O2 |
| O4 | Read and sign the test record | 5 minutes | After each test |

Click-by-click steps will be written for each when its turn comes.

## 11. Not confirmed
- Restore times. Nobody has measured one; that is what the tests are for.
- That a new Supabase project gets its first daily backup within a day.
- That the owner's AWS account isn't already part of an organisation, and whether any of the storage exists there already.

## Sources
- PRD v1.2, sections 1.2, 10.2 to 10.6, 14.1, 14.3, 14.7: https://claude.ai/artifact/NDGFxcZjyMz2ZNrF22qUty
- Technical design: https://claude.ai/artifact/TB77jKjC3Qw8H1ZqbiLxta
- Repository at `9beafc5`: `sdlc/product/architecture.md`, `sdlc/releases/README.md`, `supabase/migrations/20261224000012_scheduled_emails.sql`
- S3: [what is replicated](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-what-is-isnot-replicated.html), [replication requirements](https://docs.aws.amazon.com/AmazonS3/latest/userguide/replication-requirements.html), [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html), [Object Lock considerations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html)
- AWS: [key deletion](https://docs.aws.amazon.com/kms/latest/cryptographic-details/key-deletion.html), [key prices](https://aws.amazon.com/kms/pricing/), [malware scan prices](https://aws.amazon.com/guardduty/pricing/)
- Supabase: [backups](https://supabase.com/docs/guides/platform/backups), [restore to a new project](https://supabase.com/docs/guides/platform/clone-project), [scheduled jobs after a restore](https://supabase.com/kb/troubleshooting/how-to-stop-pg_cron-jobs-from-running-on-a-restored-project-or-branch), [prices](https://supabase.com/pricing)
- GitHub: [OIDC reference](https://docs.github.com/actions/reference/openid-connect-reference)
