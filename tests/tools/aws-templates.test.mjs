// 16 AC-14 (and G1, G2, G3): the two AWS templates that the owner runs, infra/aws/{main,backup}.json. Nothing here talks to AWS:
// fixtures/iam.mjs fills in the templates and works out who may do what. The drill (AC-15) proves it against the real thing.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, may, statementsOf } from "./fixtures/iam.mjs";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "infra", "aws");
const read = (name) => {
  assert.ok(existsSync(join(DIR, name)), `infra/aws/${name} does not exist`);
  return JSON.parse(readFileSync(join(DIR, name), "utf8"));
};
// Made-up account numbers, put together here so that no 12-digit number is written down
const MAIN = "1".repeat(12), BACKUP = "2".repeat(12), OTHER = "3".repeat(12);
const EMAILS = { AlertEmailOne: "one@example.test", AlertEmailTwo: "two@example.test" };
const backup = (use) => build(read("backup.json"), { account: BACKUP, MainAccountId: MAIN, Use: use, ...EMAILS });
const main = (use) => build(read("main.json"), { account: MAIN, Use: use, ...(use === "test" ? {} : { BackupAccountId: BACKUP, BackupKeyArn: `arn:aws:kms:ap-south-1:${BACKUP}:key/BackupKey` }) });
const policy = (stack, id, prop) => { const s = stack[id].Properties[prop].Statement; return id.endsWith("Key") ? Object.assign([...s], { wholeKey: true }) : s; };
const FILES = { real: "pulsebay-cc-files", test: "pulsebay-cc-files-test", drill: "pulsebay-cc-files-drill" };
const COPIES = { real: "pulsebay-cc-files-backup", drill: "pulsebay-cc-files-drill-backup" };
const CLEAN = { "s3:ExistingObjectTag/GuardDutyMalwareScanStatus": "NO_THREATS_FOUND" };

/** Who may do what in one set-up. `as`: a resource's name in the main template, or an outsider's ARN with full rights of their own */
function world(use) {
  const m = main(use), b = use === "test" ? null : backup(use);
  const all = [{ Effect: "Allow", Action: "*", Resource: "*" }];
  const files = `arn:aws:s3:::${FILES[use]}`, copies = `arn:aws:s3:::${COPIES[use]}`;
  const key = `arn:aws:kms:ap-south-1:${MAIN}:key/FilesKey`, backupKey = `arn:aws:kms:ap-south-1:${BACKUP}:key/BackupKey`;
  return (as, action, resource, ctx) => {
    const r = m[as];
    const who = r ? `arn:aws:iam::${MAIN}:${r.Type === "AWS::IAM::User" ? `user/${r.Properties.UserName}` : `role/${r.Properties.RoleName}`}` : as;
    const at = resource.startsWith("files") ? [resource.replace("files", files), policy(m, "FilesBucketPolicy", "PolicyDocument"), MAIN]
      : resource.startsWith("copies") ? [resource.replace("copies", copies), policy(b, "BackupBucketPolicy", "PolicyDocument"), BACKUP]
        : resource === "key" ? [key, policy(m, "FilesKey", "KeyPolicy"), MAIN] : [backupKey, policy(b, "BackupKey", "KeyPolicy"), BACKUP];
    return may({ who, own: r ? statementsOf(r) : all, action, resource: at[0], on: at[1], owner: at[2], ctx });
  };
}
const yes = (can, ...rows) => { for (const r of rows) assert.equal(can(...r), true, `should be allowed: ${r.slice(0, 3).join(" ")}`); };
const no = (can, ...rows) => { for (const r of rows) assert.equal(can(...r), false, `should be refused: ${r.slice(0, 3).join(" ")}`); };
const buckets = (stack) => Object.entries(stack).filter(([, r]) => r.Type === "AWS::S3::Bucket");
const everyStack = () => [...["real", "test", "drill"].map((u) => [`main ${u}`, main(u)]), ...["real", "drill"].map((u) => [`backup ${u}`, backup(u)])];

describe("every bucket and key", () => {
  test("no public access, no access lists, and kept when a stack is deleted", () => {
    for (const [name, stack] of everyStack()) for (const [id, b] of buckets(stack)) {
      assert.deepEqual(b.Properties.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true }, `${name} ${id}`);
      assert.equal(b.Properties.OwnershipControls.Rules[0].ObjectOwnership, "BucketOwnerEnforced", `${name} ${id}`);
      assert.deepEqual([b.DeletionPolicy, b.UpdateReplacePolicy], ["Retain", "Retain"], `${name} ${id}`);
    }
  });
  test("only over TLS 1.2 or newer", () => {
    for (const [name, stack] of everyStack()) for (const [id, b] of buckets(stack)) {
      const p = Object.values(stack).find((r) => r.Type === "AWS::S3::BucketPolicy" && r.Properties.Bucket === b.Properties.BucketName);
      assert.ok(p, `${name} ${id} has a policy`);
      const root = { who: `arn:aws:iam::${name.startsWith("main") ? MAIN : BACKUP}:user/admin`, owner: name.startsWith("main") ? MAIN : BACKUP, own: [{ Effect: "Allow", Action: "*", Resource: "*" }], on: p.Properties.PolicyDocument.Statement, action: "s3:ListBucket", resource: `arn:aws:s3:::${b.Properties.BucketName}` };
      assert.equal(may(root), true);
      assert.equal(may({ ...root, ctx: { "aws:SecureTransport": "false" } }), false, `${name} ${id} plain http`);
      assert.equal(may({ ...root, ctx: { "s3:TlsVersion": "1.1" } }), false, `${name} ${id} old TLS`);
    }
  });
  test("files are encrypted with the stack's own key; keys are renewed yearly, kept, and slow to delete", () => {
    for (const [name, stack] of everyStack()) {
      const [bucket, key] = name.startsWith("main") ? ["FilesBucket", "FilesKey"] : ["BackupBucket", "BackupKey"];
      assert.deepEqual(stack[bucket].Properties.BucketEncryption.ServerSideEncryptionConfiguration[0].ServerSideEncryptionByDefault, { SSEAlgorithm: "aws:kms", KMSMasterKeyID: `arn:aws:kms:ap-south-1:${name.startsWith("main") ? MAIN : BACKUP}:key/${key}` });
      assert.deepEqual([stack[key].Properties.EnableKeyRotation, stack[key].DeletionPolicy, stack[key].Properties.PendingWindowInDays], [true, "Retain", 30], name);
    }
  });
  test("no permission of ours is for every action, and none for every resource but a log's or a key's own", () => {
    for (const [name, stack] of everyStack()) for (const [id, r] of Object.entries(stack)) {
      for (const s of statementsOf(r)) {
        const drill = name.endsWith("drill") && /^Drill/.test(id);
        for (const a of [s.Action].flat()) assert.ok(drill || !a.includes("*"), `${name} ${id}: ${a}`);
        for (const x of [s.Resource].flat()) assert.notEqual(x, "*", `${name} ${id}: every resource`);
      }
    }
  });
});

describe("the main bucket", () => {
  test("the app's key: the calls that the files function makes, in its own folder, and no others", () => {
    for (const [use, user, folder] of [["real", "AppUser", ""], ["test", "DevUser", "dev/"], ["test", "StagingUser", "staging/"]]) {
      const can = world(use);
      const enc = { "s3:x-amz-server-side-encryption-aws-kms-key-id": `arn:aws:kms:ap-south-1:${MAIN}:key/FilesKey`, "s3:x-amz-server-side-encryption": "aws:kms" };
      yes(can, [user, "s3:PutObject", `files/${folder}incoming/x`, enc], [user, "s3:PutObject", `files/${folder}verified/x`, enc], [user, "s3:PutObject", `files/${folder}lists/x`, enc],
        [user, "s3:GetObjectVersion", `files/${folder}incoming/x`, CLEAN], [user, "s3:GetObjectVersion", `files/${folder}verified/x`], [user, "s3:GetObjectVersionTagging", `files/${folder}incoming/x`],
        [user, "s3:DeleteObjectVersion", `files/${folder}incoming/x`], [user, "s3:DeleteObjectVersion", `files/${folder}verified/x`], [user, "s3:ListBucketVersions", "files", { "s3:prefix": `${folder}verified/` }],
        // 17 FR-4b: the mark that the backup copies, so that its own copy leaves when its lock ends. Removing versions alone isn't copied
        [user, "s3:DeleteObject", `files/${folder}verified/x`],
        [user, "kms:GenerateDataKey", "key"], [user, "kms:Decrypt", "key"]);
      no(can, [user, "s3:PutObject", "files/elsewhere/x", enc], [user, "s3:GetObject", `files/${folder}lists/x`], [user, "s3:DeleteObjectVersion", `files/${folder}lists/x`], [user, "s3:DeleteObject", `files/${folder}incoming/x`], [user, "s3:DeleteObject", `files/${folder}lists/x`],
        [user, "s3:PutObjectVersionTagging", `files/${folder}incoming/x`], [user, "s3:PutBucketPolicy", "files"], [user, "s3:PutLifecycleConfiguration", "files"], [user, "s3:PutReplicationConfiguration", "files"], [user, "kms:ScheduleKeyDeletion", "key"], [user, "kms:DisableKey", "key"]);
    }
    const can = world("test");
    no(can, ["DevUser", "s3:GetObjectVersion", "files/staging/verified/x"], ["StagingUser", "s3:PutObject", "files/dev/incoming/x"], ["DevUser", "s3:ListBucketVersions", "files", { "s3:prefix": "staging/verified/" }], ["DevUser", "s3:ListBucketVersions", "files"]);
  });
  test("a file that isn't marked clean can't be read by anyone but the scanner, and nobody else can mark one", () => {
    for (const use of ["real", "test", "drill"]) {
      const can = world(use), admin = `arn:aws:iam::${MAIN}:user/admin`, folder = use === "test" ? "dev/" : "";
      for (const tag of [{}, { "s3:ExistingObjectTag/GuardDutyMalwareScanStatus": "THREATS_FOUND" }, { "s3:ExistingObjectTag/GuardDutyMalwareScanStatus": "UNSUPPORTED" }]) {
        no(can, [admin, "s3:GetObject", `files/${folder}incoming/x`, tag], [admin, "s3:GetObjectVersion", `files/${folder}incoming/x`, tag]);
        yes(can, ["ScanRole", "s3:GetObject", `files/${folder}incoming/x`, tag]);
      }
      yes(can, [admin, "s3:GetObjectVersion", `files/${folder}incoming/x`, CLEAN], ["ScanRole", "s3:PutObjectTagging", `files/${folder}incoming/x`]);
      no(can, [admin, "s3:PutObjectTagging", `files/${folder}incoming/x`], [admin, "s3:PutObjectVersionTagging", `files/${folder}incoming/x`], [admin, "s3:DeleteObjectTagging", `files/${folder}incoming/x`]);
    }
  });
  test("a file can't be stored with another key or another kind of encryption, whoever asks", () => {
    const can = world("real"), admin = `arn:aws:iam::${MAIN}:user/admin`;
    no(can, [admin, "s3:PutObject", "files/verified/x", { "s3:x-amz-server-side-encryption": "AES256" }],
      [admin, "s3:PutObject", "files/verified/x", { "s3:x-amz-server-side-encryption": "aws:kms", "s3:x-amz-server-side-encryption-aws-kms-key-id": `arn:aws:kms:ap-south-1:${OTHER}:key/x` }]);
    yes(can, [admin, "s3:PutObject", "files/verified/x"]);   // the bucket's own setting, which is the right key
  });
  test("versions are kept, and the scan covers incoming/ only", () => {
    for (const [use, prefixes] of [["real", ["incoming/"]], ["test", ["dev/incoming/", "staging/incoming/"]], ["drill", ["incoming/"]]]) {
      const m = main(use);
      assert.equal(m.FilesBucket.Properties.BucketName, FILES[use]);
      assert.equal(m.FilesBucket.Properties.VersioningConfiguration.Status, "Enabled");
      assert.deepEqual(m.Scan.Properties.ProtectedResource.S3Bucket, { BucketName: FILES[use], ObjectPrefixes: prefixes });
      assert.equal(m.Scan.Properties.Actions.Tagging.Status, "ENABLED");
      assert.equal(m.Scan.Properties.Role, `arn:aws:iam::${MAIN}:role/${m.ScanRole.Properties.RoleName}`);
      // Nothing may quietly remove a file that waits for review, or an accepted one
      for (const r of m.FilesBucket.Properties.LifecycleConfiguration.Rules) assert.ok(!Object.keys(r).some((k) => /Expir|Transition/.test(k)), JSON.stringify(r));
    }
  });
  test("uploads are taken only from our own addresses", () => {
    const origins = (u) => main(u).FilesBucket.Properties.CorsConfiguration.CorsRules.flatMap((r) => { assert.deepEqual(r.AllowedMethods, ["POST"]); return r.AllowedOrigins; });
    assert.deepEqual(origins("real"), ["https://cc.pulsebay.in", "https://onboard.pulsebay.in"]);
    assert.deepEqual(origins("test"), ["https://*-pulsebay-ai.vercel.app", "http://localhost:5173", "http://127.0.0.1:4173"]);
  });
  test("only verified/ and lists/ are copied, deletions too, under the backup's own key", () => {
    assert.equal(main("test").FilesBucket.Properties.ReplicationConfiguration, undefined, "made-up files have no backup (T6)");
    for (const use of ["real", "drill"]) {
      const c = main(use).FilesBucket.Properties.ReplicationConfiguration;
      assert.deepEqual(c.Rules.map((r) => r.Filter), [{ Prefix: "verified/" }, { Prefix: "lists/" }]);
      assert.equal(new Set(c.Rules.map((r) => r.Priority)).size, 2);
      for (const r of c.Rules) {
        assert.equal(r.Status, "Enabled");
        assert.equal(r.DeleteMarkerReplication.Status, "Enabled", "G1");
        assert.equal(r.SourceSelectionCriteria.SseKmsEncryptedObjects.Status, "Enabled");
        assert.equal(r.Destination.Bucket, `arn:aws:s3:::${COPIES[use]}`);
        assert.equal(r.Destination.EncryptionConfiguration.ReplicaKmsKeyID, `arn:aws:kms:ap-south-1:${BACKUP}:key/BackupKey`);
      }
    }
  });
});

describe("the backup", () => {
  const S3 = { "kms:ViaService": "s3.ap-south-1.amazonaws.com" };
  test("locked in compliance mode, 90 days for real and 1 for the drill; a version leaves only after that", () => {
    for (const [use, days] of [["real", 90], ["drill", 1]]) {
      const p = backup(use).BackupBucket.Properties;
      assert.equal(p.BucketName, COPIES[use]);
      assert.equal(p.VersioningConfiguration.Status, "Enabled");
      assert.equal(p.ObjectLockEnabled, true);
      assert.deepEqual(p.ObjectLockConfiguration, { ObjectLockEnabled: "Enabled", Rule: { DefaultRetention: { Mode: "COMPLIANCE", Days: days } } });
      const rules = p.LifecycleConfiguration.Rules.filter((r) => r.Status === "Enabled");
      assert.deepEqual(rules.map((r) => r.NoncurrentVersionExpiration?.NoncurrentDays).filter(Boolean), [days], "G1");
      for (const r of rules) for (const k of ["ExpirationInDays", "ExpirationDate", "Transitions"]) assert.equal(r[k], undefined, "a current file never leaves by itself");
    }
  });
  test("copying works: the copy role may add copies and deletions, with both keys", () => {
    for (const use of ["real", "drill"]) {
      const can = world(use);
      yes(can, ["CopyRole", "s3:GetObjectVersionForReplication", "files/verified/x"], ["CopyRole", "s3:GetObjectVersionForReplication", "files/lists/x"], ["CopyRole", "s3:GetReplicationConfiguration", "files"], ["CopyRole", "s3:ListBucket", "files"],
        ["CopyRole", "s3:ReplicateObject", "copies/verified/x"], ["CopyRole", "s3:ReplicateDelete", "copies/verified/x"], ["CopyRole", "kms:Decrypt", "key", S3], ["CopyRole", "kms:Encrypt", "backup key", S3]);
      no(can, ["CopyRole", "s3:GetObjectVersionForReplication", "files/incoming/x"], ["CopyRole", "kms:Encrypt", "backup key"], ["CopyRole", "kms:Decrypt", "backup key", S3], ["CopyRole", "s3:GetObjectVersion", "copies/verified/x"]);
    }
  });
  test("FR-5, R6: nobody in the main account, even with every right there, can read, change, unlock or remove a copy", () => {
    const can = world("real"), thief = `arn:aws:iam::${MAIN}:user/thief`;
    for (const who of [thief, `arn:aws:iam::${MAIN}:root`, `arn:aws:iam::${OTHER}:user/thief`, "AppUser", "CopyRole"]) {
      no(can, ...["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject", "s3:DeleteObject", "s3:DeleteObjectVersion", "s3:PutObjectRetention", "s3:BypassGovernanceRetention"].map((a) => [who, a, "copies/verified/x"]),
        ...["s3:PutBucketPolicy", "s3:PutLifecycleConfiguration", "s3:PutBucketObjectLockConfiguration", "s3:PutBucketVersioning", "s3:DeleteBucket"].map((a) => [who, a, "copies"]),
        ...["kms:Decrypt", "kms:PutKeyPolicy", "kms:DisableKey", "kms:ScheduleKeyDeletion", "kms:CreateGrant"].map((a) => [who, a, "backup key"]));
    }
    no(can, [thief, "s3:ReplicateObject", "copies/verified/x"], [thief, "s3:ListBucketVersions", "copies"], [thief, "kms:Encrypt", "backup key", S3]);
  });
  test("the app's key can list the copies for the nightly check, and lock a value with the backup's key but not unlock it (G3)", () => {
    const can = world("real");
    yes(can, ["AppUser", "s3:ListBucketVersions", "copies", { "s3:prefix": "verified/" }], ["AppUser", "kms:Encrypt", "backup key"]);
    no(can, ["AppUser", "kms:Decrypt", "backup key"], ["AppUser", "s3:ReplicateDelete", "copies/verified/x"]);
  });
  test("a restore: the backup account can put accepted files back in the main bucket, and nothing more there", () => {
    const can = world("real"), restorer = `arn:aws:iam::${BACKUP}:user/restorer`;
    yes(can, [restorer, "s3:PutObject", "files/verified/x"], [restorer, "s3:ListBucketVersions", "files"], [restorer, "kms:GenerateDataKey", "key", S3], [restorer, "s3:GetObjectVersion", "copies/verified/x"]);
    no(can, [restorer, "s3:PutObject", "files/incoming/x"], [restorer, "s3:GetObjectVersion", "files/verified/x"], [restorer, "s3:DeleteObjectVersion", "files/verified/x"], [restorer, "s3:PutBucketPolicy", "files"], [restorer, "kms:Decrypt", "key", S3], [restorer, "kms:GenerateDataKey", "key"]);
  });
  test("G2: a removal, a changed lock, policy or key, and any root sign-in emails both super admins", () => {
    const b = backup("real"), of = (t) => Object.values(b).filter((r) => r.Type === t).map((r) => r.Properties);
    const [trail] = of("AWS::CloudTrail::Trail");
    assert.deepEqual([trail.IsLogging, trail.IsMultiRegionTrail, trail.IncludeGlobalServiceEvents, trail.EnableLogFileValidation], [true, true, true, true], "a root sign-in is recorded in another region");
    assert.ok(trail.CloudWatchLogsLogGroupArn && trail.CloudWatchLogsRoleArn);
    const [selector] = trail.EventSelectors;
    assert.deepEqual([selector.IncludeManagementEvents, selector.ReadWriteType, selector.DataResources], [true, "WriteOnly", [{ Type: "AWS::S3::Object", Values: [`arn:aws:s3:::${COPIES.real}/`] }]]);
    const filters = of("AWS::Logs::MetricFilter");
    const metric = (f) => `${f.MetricTransformations[0].MetricNamespace}/${f.MetricTransformations[0].MetricName}`;
    const alarmed = new Set(of("AWS::CloudWatch::Alarm").filter((a) => a.AlarmActions.length === 1 && a.Threshold === 1 && a.ComparisonOperator === "GreaterThanOrEqualToThreshold" && a.TreatMissingData === "notBreaching").map((a) => `${a.Namespace}/${a.MetricName}`));
    for (const f of filters) { assert.ok(alarmed.has(metric(f)), metric(f)); assert.ok(f.FilterPattern.length <= 1024); }
    const text = filters.map((f) => f.FilterPattern).join("\n");
    assert.match(text, /\$\.userIdentity\.type = "Root"/);
    const names = [...text.matchAll(/\$\.eventName = "([^"]+)"/g)].map((m) => m[1]);
    const caught = (e) => names.some((n) => new RegExp(`^${n.replaceAll("*", ".*")}$`).test(e));
    for (const e of ["DeleteObject", "DeleteObjects", "DeleteBucket", "DeleteBucketPolicy", "PutBucketPolicy", "PutBucketObjectLockConfiguration", "PutObjectRetention", "PutBucketLifecycle", "PutBucketVersioning", "PutBucketPublicAccessBlock", "ScheduleKeyDeletion", "DisableKey", "PutKeyPolicy", "CreateGrant",
      "StopLogging", "DeleteTrail", "UpdateTrail", "PutEventSelectors", "DeleteAlarms", "DisableAlarmActions", "DeleteMetricFilter", "Unsubscribe", "CreateUser", "CreateAccessKey", "AttachUserPolicy", "DeleteStack", "UpdateStack"]) assert.ok(caught(e), `${e} raises an alert`);
    for (const e of ["PutObject", "CreateLogStream"]) assert.ok(!caught(e) || text.includes(`$.eventName != "${e}"`), `${e} happens all day and must not`);
    assert.deepEqual(of("AWS::SNS::Subscription").map((s) => [s.Protocol, s.Endpoint]), [["email", EMAILS.AlertEmailOne], ["email", EMAILS.AlertEmailTwo]]);
  });
});

describe("the drill's sign-in", () => {
  const SUB = "repo:pulsebayai@341257753/pulsebay-command-centre@1475333459:ref:refs/heads/main";
  test("GitHub can sign in only for the drill, only from main, and no key is made anywhere", () => {
    for (const [name, stack] of everyStack()) {
      const oidc = Object.values(stack).filter((r) => JSON.stringify(r).includes("token.actions.githubusercontent.com"));
      if (!name.endsWith("drill")) assert.deepEqual(oidc, [], name);
      for (const r of Object.values(stack)) assert.notEqual(r.Type, "AWS::IAM::AccessKey", "a key would be shown in the stack");
      const roles = oidc.filter((r) => r.Type === "AWS::IAM::Role");
      if (name.endsWith("drill")) assert.ok(roles.length >= 1);
      for (const r of roles) {
        const [s] = r.Properties.AssumeRolePolicyDocument.Statement;
        assert.deepEqual([s.Action, s.Condition], ["sts:AssumeRoleWithWebIdentity", { StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com", "token.actions.githubusercontent.com:sub": SUB } }]);
        for (const x of statementsOf(r).flatMap((p) => p.Resource)) assert.match(x, /drill|:key\//, `${name}: ${x}`);
      }
    }
  });
  test("the thief has every right over the drill's main bucket and key, and still none over the backup", () => {
    const can = world("drill");
    yes(can, ["DrillThief", "s3:DeleteObjectVersion", "files/verified/x"], ["DrillThief", "s3:PutBucketPolicy", "files"], ["DrillThief", "kms:ScheduleKeyDeletion", "key"], ["DrillThief", "kms:CancelKeyDeletion", "key"]);
    no(can, ["DrillThief", "s3:DeleteObjectVersion", "copies/verified/x"], ["DrillThief", "s3:GetObjectVersion", "copies/verified/x"], ["DrillThief", "s3:PutBucketObjectLockConfiguration", "copies"], ["DrillThief", "s3:PutLifecycleConfiguration", "copies"], ["DrillThief", "kms:Decrypt", "backup key"]);
    // It asks for those rights in its own account, so a refusal can only come from the backup
    const own = statementsOf(main("drill").DrillThief);
    for (const [a, r] of [["s3:DeleteObjectVersion", `arn:aws:s3:::${COPIES.drill}/verified/x`], ["kms:Decrypt", `arn:aws:kms:ap-south-1:${BACKUP}:key/BackupKey`]]) assert.equal(may({ who: `arn:aws:iam::${BACKUP}:user/x`, own, owner: BACKUP, action: a, resource: r }), true, a);
  });
  test("one role may do what the app may, and one may do nothing", () => {
    const can = world("drill");
    yes(can, ["DrillApp", "s3:GetObjectVersion", "files/verified/x"], ["DrillApp", "s3:ListBucketVersions", "copies", { "s3:prefix": "verified/" }]);
    assert.deepEqual(statementsOf(main("drill").DrillNobody), []);
    no(can, ["DrillNobody", "s3:GetObjectVersion", "files/verified/x"]);
  });
});
