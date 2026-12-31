# Intent: File storage for customer documents (16)
Status: approved by the project coordinator · 2026-12-29 · Release 1b · Branch: `claude/16-file-storage`

## Problem
Customer papers sit in Drive folders and inboxes. Nobody can say who opened one, whether it was scanned, or whether it could be brought back. Command Centre has nowhere to keep a file, and onboarding (17) and the client portal (18) can't start without one.

## Outcome
- Staff attach a PDF, JPG or PNG to a customer. It is checked and scanned before anyone can open it.
- Only a KYC verifier or a super admin opens a file, for a stated purpose, through a link that lasts 60 seconds. Every opening is recorded, and so is every refusal.
- An accepted file has a second copy in a separate AWS account that nobody can delete for 90 days, not even someone holding the main account's password.
- A nightly check says whether every file has its copy, and emails the super admins if one doesn't.
- The file restore test (09, S4 and S5) passes. **Until then no real document goes in.**

## What the PRD fixes
10.1 to 10.5, 6.6 (who uploads, who opens, old versions kept), AC-06, AC-07, AC-23, the "rejected and deleted" half of AC-05, NFR-06 and NFR-11. The technical design (approved 2026-11-28) fixes S3 in Mumbai, scanning by GuardDuty, and the locked copy in a second account. It replaced the PRD's "app-level encryption" with S3 encryption under Pulsebay's own key, because a scanner can't read a file the app has encrypted.

## Rules taken up from 1a (architecture.md, "Rules waiting for 1b")
| Rule | How 16 meets it |
|---|---|
| G1 deletions in the backup | Delete markers are copied; the backup removes a version 90 days after it was deleted or replaced |
| G2 backup account | Used only for restores; any delete, lock change or key change there emails both super admins |
| G3 second key for encrypted fields | Settled here (spec, FR-8). The first such field is stored in 17 |
| File restore test first | A switch, off everywhere, that goes on in production only after the test is signed |
| G5 database copy in the locked bucket | A daily list of files goes there now. A full database copy is proposed as its own item (spec, T9) |

## Not included, and where it comes
| Left out | Comes in |
|---|---|
| Checklist by company type, "Verified" on a customer, PBC- numbers, people's ID documents and the masked-Aadhaar tick, expiry reminders | 17 |
| Uploads by clients | 18 |
| Signed agreements and e-stamp papers | 1c (the storage area is ready for them) |
| Deleting files when their retention ends | 21 (the way a deletion leaves the backup is proven here) |
| Files from Drive | 20 |

## Monthly cost, Mumbai
Prices are from Amazon's own price list for Mumbai, published 10 to 16 December 2026, in US dollars before tax. **The volumes are my estimates:** 300 customers with 8 papers of 2 MB each (2,400 files, about 5 GB), then 100 new files a month.

| Item | Price | A month |
|---|---|---|
| Encryption keys: real files, backup, test files | $1.00 each | $3.00 |
| Storage, both copies | $0.025 per GB | $0.25 |
| Malware scan | First 1,000 files and 1 GB a month free, then $0.271 per 1,000 files and $0.1125 per GB | $0.00 |
| Uploads, copies, nightly check | $0.005 per 1,000 writes, $0.004 per 10,000 reads | under $0.05 |
| Record of activity in the backup account, and alert emails | $1 per million events; first 1,000 emails free | under $0.05 |
| Opening files | Free up to Amazon's monthly allowance, then $0.1093 per GB | $0.00 |
| **Total** | | **about $3.35** |

- **Allow $5 a month.** Three times the files would add about $0.50.
- **Keys get dearer slowly:** each yearly rotation adds $1 a month per key, for the first two rotations. From the third year the total is about $9.35.
- **Once:** bringing in all 2,400 files in one month costs about $0.85 in scans. Each restore test costs up to $2 for its two temporary keys.
- The second AWS account has no fee of its own. It needs a payment card.

## Needed from the owner
Nothing is a functional choice; the two people who hold the backup account were settled on 2026-12-26 (Sankar and Raja).

| # | Step | About |
|---|---|---|
| O1 | Say whether the AWS account used for email belongs to an AWS organisation | 2 minutes, with directions |
| O2 | Create the second AWS account: its own email address, its own two-step sign-in, not in any organisation. One super admin holds the password, the other the two-step device | 20 minutes |
| O3 | Run one prepared template in each account, in the browser, and send back the names it prints (no passwords or keys) | 20 minutes |
| O4 | Save the access key made by the template in Supabase, for dev, staging and production. Never in chat | 10 minutes |
| O5 | Sign the restore test record | 5 minutes |

O1 and O2 can be asked for together with the cost. O3 waits until the templates are built and reviewed. Everything up to O3 is built without any AWS account.
