# Release 1b: what must be true before production
Started 2026-12-29. Each 1b item adds its own lines. This list comes on top of the usual procedure in `../README.md`.

## Before the version that carries 16 is promoted
- [ ] **Both file buckets exist and belong to us:** `pulsebay-cc-files` and `pulsebay-cc-files-test`. The app's security header trusts them by name, and anyone in the world can take a free bucket name. Check: both are listed under S3 in Pulsebay's own main AWS account, in Mumbai (ap-south-1). If a name is already taken, choose another and change it in `web/vercel.json` and `infra/aws/`, test first. Don't promote until this is ticked.
- [ ] 16's migration has run on production before its `files` and `mailer` functions are deployed there.
- [ ] 15's migration has run before its `mailer` is deployed.
- [ ] 17's migration has run before its `files` and `mailer` functions and its app reach production.

## Before customer files are switched on in production
- [ ] The file restore test has passed and is signed (`../restore-runbook.md`, part 3). It comes before the real buckets' 90-day lock, which can't be undone.
- [ ] A decision on roadmap item 23, a full copy of the database in the locked bucket.
- [ ] 18's privacy notice and consent are live. No real identity paper goes in before that (17).
- [ ] The KYC verifiers are named in Team.
- [ ] **The owner has been told this limit (17, FR-4b):** if someone accepts a copy that shows a full Aadhaar number by mistake, a verifier or super admin can remove it, and it leaves the live storage at once. The locked backup in the second AWS account keeps its own copy for about 90 days after that. Nobody can delete it sooner, Pulsebay and Amazon included. The app can't open it; only someone signed in to the backup account, or doing a restore, could. A copy rejected at the check never reaches the backup.
