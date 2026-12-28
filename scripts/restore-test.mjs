#!/usr/bin/env node
// 09: the database restore test. Run by .github/workflows/restore-test.yml; not meant for a laptop.
//   node scripts/restore-test.mjs prepare   DRILL_DB_URL
//   node scripts/restore-test.mjs damage    DRILL_DB_URL, BACKUP_TAKEN_AT
//   node scripts/restore-test.mjs verify    DRILL_DB_URL, DAMAGE_CODE, RESTORE_STARTED_AT
// It works on one temporary project with made-up data, never on dev, staging or production
// (restore-test/target.mjs). Between damage and verify the owner restores the backup:
// sdlc/releases/restore-runbook.md. Nothing of the address or of any row is printed.
import { pushMigrations } from "./hosted-migrations.mjs";
import { Stop, damage, prepare, verify } from "./restore-test/steps.mjs";
import { readTarget } from "./restore-test/target.mjs";

// The drill project. Empty means that there is none, and every run is refused. Set it by pull
// request when the project is made, and empty it again when the project is deleted.
const DRILL_REF = "dgvfdrdripozrloaiwzm";

function stop(message) {
  // One line, because GitHub ends the message at the first line break.
  console.log(`::error::${message.replaceAll("\n", " ")}`);
  process.exit(1);
}

const [step, ...extra] = process.argv.slice(2);
if (!["prepare", "damage", "verify"].includes(step) || extra.length) stop("Name one step: prepare, damage or verify.");
const target = readTarget({ value: process.env.DRILL_DB_URL, ref: DRILL_REF });
if (!target.ok) stop(target.reason);
const db = { ref: DRILL_REF, env: target.pg, hide: target.hide };
const input = (name) => (process.env[name] ?? "").trim();

try {
  if (step === "prepare") {
    const { baselineAt, rows } = await prepare(db, { push: () => {
      if (!pushMigrations(target, ["--yes"]).ok) return { ok: false };
      return pushMigrations(target, ["--dry-run"]);
    } });
    console.log(`Prepared. Baseline of ${rows} rows taken at ${baselineAt}.`);
    console.log("Leave the project alone until the dashboard shows a backup taken after that time. Then run damage.");
  } else if (step === "damage") {
    const { code, damaged } = await damage(db, { backupTakenAt: input("BACKUP_TAKEN_AT") });
    console.log(`Damaged: ${damaged.join(", ")}.`);
    console.log(`Damage code: ${code}`);
    console.log("Now restore that backup in the Supabase dashboard and note when you pressed Restore. Then run verify with both.");
  } else {
    const { ok, checks } = await verify(db, { code: input("DAMAGE_CODE"), restoreStartedAt: input("RESTORE_STARTED_AT") });
    console.log("| # | Check | Result | Detail |\n|---|---|---|---|");
    for (const c of checks) console.log(`| ${c.id} | ${c.what} | ${c.ok ? "pass" : "FAIL"} | ${c.detail} |`);
    if (!ok) stop("The restore test failed. See the table above.");
    console.log("\nThe restore test passed.");
  }
} catch (e) {
  // Only a Stop was written to be printed; anything else could hold part of an address or a row.
  stop(e instanceof Stop ? e.message : `Unexpected ${e?.name ?? "error"} in ${step}. Nothing more is shown, in case it holds data.`);
}
