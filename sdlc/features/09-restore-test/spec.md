# Spec: Database restore test (09, steps S1 and S2)
Intent: ./intent.md · Status: approved with the coordinator's three additions (2026-12-25) · Date: 2026-12-25
The file part (S4, S5) gets its own spec when 1b is near (F1, Sankar, 2026-12-26).

## What is built
One hand-started workflow, **Restore test**, with three steps to choose from. Between them the owner waits for a daily backup and presses Restore. No migration, no app change, nothing on dev, staging or production.

| Step | What it does |
|---|---|
| `prepare` | On an empty project: marks it as the restore test's, applies the migrations, adds made-up data, starts a probe job that runs every minute, records baseline 1 |
| `damage` | Checks that nothing has changed since baseline 1, then deletes and alters data, drops a function, and prints a **damage code** |
| `verify` | After the restore: compares with the baseline, runs D1 to D7 and prints a record |

## Rules
**FR-1 Only the drill project (coordinator's point 1).** All of these must hold before anything connects; otherwise it stops with a message that shows nothing of the address:
1. `DRILL_REF` in `scripts/restore-test.mjs` is set. It is empty until the owner creates the project, so today every run is refused. It is set by pull request.
2. It isn't dev's or staging's ref, nor any ref on the production gate's allowed list or in `web/vercel.json`'s `connect-src`. Production's address is added there before the first promote, so production is refused from then on without a second list to keep. If either file can't be read, or holds no ref, the run is refused.
3. The secret `DRILL_DB_URL` is exactly that project's Session pooler address (`readPoolerAddress`, shared with Migrate dev).

Then, inside the database: `prepare` refuses a project that already has tables or users and wasn't marked by it; `damage` and `verify` refuse one without the mark for this ref.

**FR-2 The snapshot.** One line per table in `public` (row count and content hash), one each for sign-in users, authenticator set-up and the mailer's Vault secret (hash only), and the parity manifest's schema lines. All data lines come from one repeatable-read transaction. No row content is stored or printed.
- **Sequences are compared on their own.** Postgres writes sequence values ahead by up to 32, so a restore can skip up to 32 numbers. Equal or at most 32 ahead passes; behind fails, because a reference could then be used twice.

- **Views and constraints are compared without brackets, spaces and `AS name`.** The rehearsal showed that a restore from a dump rewrites them that way (`action_items` and `proposal_version_amounts`), with the same meaning. A view's column names and types are still compared exactly, in the manifest's column lines.

**FR-3 A still database (point 2).** Scheduled jobs stay on, because FR-4 needs them. The test shows that they write nothing: `damage` takes the snapshot again and stops unless it equals baseline 1. The probe runs the app's own `emails_tick()` every minute, so this holds for the real job's code and not only for its 09:00 to 12:00 window.
- `damage` asks for the backup's time from the dashboard and stops unless it is after baseline 1 and less than 24 hours old.
- `verify` proves the same from the data: baseline 1 must be in the restored database, and the damage mark must not.

**FR-4 Jobs restart (point 3).** The probe writes a time to `restore_test.beats` each minute. After the restore a beat newer than the restore's start must appear within 5 minutes, and `emails-tick` must still be active. With the jobs running again, D5 then checks that no email was queued and no call left the database.

## Acceptance criteria
| AC | Pass when |
|---|---|
| AC-1 | Every target in FR-1 is refused before `psql` or the Supabase CLI starts, and nothing of the address is printed. With `DRILL_REF` empty, every address is refused |
| AC-2 | `prepare` refuses a database with tables or users that it didn't mark; a `prepare` that stopped half-way can be run again; one that finished can't |
| AC-3 | `damage` refuses: no mark, another ref's mark, a changed row since baseline 1, a backup from before the baseline, over 24 hours old or in the future, no beat, a second run |
| AC-4 | A full rehearsal passes: prepare, dump, damage, restore the dump, verify (D1 to D7 all pass) |
| AC-5 | `verify` fails, naming the reason: no restore yet; a restore from before baseline 1; one altered row; a missing function; a sequence behind; no beat after the restore; an email in the queue; a restore started over 8 hours ago |
| AC-6 | The workflow starts by hand only, reads one secret in one step, has read-only permissions, and can't name another project |

| # | `verify` check | Rows of the intent |
|---|---|---|
| D1 | Every table equals the baseline | D1 |
| D2 | Users, authenticator set-up and the Vault secret equal the baseline | D2 |
| D3 | No schema, permission or policy difference from the baseline | D3 |
| D4 | Audit log and lead history refuse edits; browsers can't write; sequences not behind; a new lead gets a new reference | D4 |
| D5 | Jobs restarted; no email queued, no call sent | D5 |
| D6 | One lead altered inside a transaction that is rolled back is reported as exactly `leads` and `audit_events` | D6 |
| D7 | Backup under 24 hours old when the damage was done; under 8 hours since the restore started | D7 |

## What this can't show
- The rehearsal in CI uses a dump on a plain Postgres 16. Supabase's own restore, its scheduler and its users table are tested only on the drill project (S3).
- Emails stay off, as they are by default, so D5 shows that the jobs restart without sending, not how a morning's digest behaves. The runbook covers restoring while they are on.
- D3 compares with the schema before the damage, not with the reference stack; the nightly run does that on dev.
