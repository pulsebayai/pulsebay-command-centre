// 16 AC-2, AC-3, AC-7: how the files function signs for Amazon S3 (supabase/functions/files/s3.ts).
// The expected signatures are the ones Amazon publishes with its Signature Version 4 examples for S3
// (docs.aws.amazon.com/AmazonS3/latest/API: sig-v4-header-based-auth, sigv4-query-string-auth), made with Amazon's example key.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FakeS3 } from "./fixtures/fake-s3.mjs";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "supabase", "functions", "files", "s3.ts");
const load = async () => {
  assert.ok(existsSync(FILE), "supabase/functions/files/s3.ts does not exist");
  return import(pathToFileURL(FILE).href);
};
const AMAZON = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
const DAY = Date.parse("2013-05-24T00:00:00Z");
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

describe("signing, against Amazon's own examples", () => {
  const cases = [
    ["a read with a range", "GET", "https://examplebucket.s3.amazonaws.com/test.txt", { range: "bytes=0-9" }, EMPTY, "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"],
    ["a write, with a key that needs encoding", "PUT", "https://examplebucket.s3.amazonaws.com/test$file.text", { date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" },
      createHash("sha256").update("Welcome to Amazon S3.").digest("hex"), "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"],
    ["a setting with no value in its address", "GET", "https://examplebucket.s3.amazonaws.com/?lifecycle", {}, EMPTY, "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543"],
    ["a list", "GET", "https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J", {}, EMPTY, "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7"],
  ];
  for (const [name, method, url, headers, hash, want] of cases) {
    test(name, async () => {
      const { signedHeaders } = await load();
      const h = await signedHeaders(AMAZON, method, new URL(url), headers, hash, DAY);
      assert.equal(h.authorization.split("Signature=")[1], want);
      assert.equal(h["x-amz-date"], "20130524T000000Z");
      assert.equal(h["x-amz-content-sha256"], hash);
    });
  }
  test("a link", async () => {
    const { signedLink } = await load();
    const link = new URL(await signedLink(AMAZON, new URL("https://examplebucket.s3.amazonaws.com/test.txt"), 86400, DAY));
    assert.equal(link.searchParams.get("X-Amz-Signature"), "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
    assert.equal(link.searchParams.get("X-Amz-Expires"), "86400");
  });
});

const CONFIG = { accessKeyId: "AKIAMADEUP", secretAccessKey: "made-up", region: "ap-south-1", bucket: "e2e-files", folder: "dev/", kmsKey: "arn:aws:kms:ap-south-1:000000000000:key/made-up" };
const NOW = Date.parse("2026-12-29T10:00:00Z");
/** A form as the browser would send it, and what S3 answers */
async function send(change = {}, { size = 100, fields = {}, later = 0, bucket } = {}) {
  const { s3Client } = await load();
  let t = NOW;
  const fake = new FakeS3({ secret: CONFIG.secretAccessKey, now: () => t });
  const form = await s3Client(CONFIG, fake.fetch, () => t).uploadForm("dev/incoming/abc", "application/pdf");
  t += later;
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...form.fields, ...change })) if (v !== null) f.append(k, v);
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append("file", new Blob([Buffer.alloc(size, 65)]), "x.pdf");
  const res = await fake.fetch(bucket ? form.url.replace("e2e-files", bucket) : form.url, { method: "POST", body: f });
  return { status: res.status, code: (await res.text()).match(/<Code>(.*?)</)?.[1], form, fake };
}

describe("the upload form (AC-2)", () => {
  test("goes to the bucket in Mumbai and is taken as it is", async () => {
    const { status, form, fake } = await send();
    assert.equal(status, 204);
    assert.equal(form.url, "https://e2e-files.s3.ap-south-1.amazonaws.com/");
    assert.equal(fake.versions("e2e-files", "dev/incoming/abc").length, 1);
    assert.equal(fake.versions("e2e-files", "dev/incoming/abc")[0].enc, CONFIG.kmsKey);
  });
  test("its signature is the one Amazon's rule gives", async () => {
    const { form } = await send();
    const k = ["20261229", "ap-south-1", "s3", "aws4_request"].reduce((key, s) => createHmac("sha256", key).update(s).digest(), `AWS4${CONFIG.secretAccessKey}`);
    assert.equal(form.fields["x-amz-signature"], createHmac("sha256", k).update(form.fields.policy).digest("hex"));
  });
  test("lasts 60 seconds", async () => {
    assert.equal((await send({}, { later: 59_000 })).status, 204);
    assert.equal((await send({}, { later: 61_000 })).code, "AccessDenied");
  });
  test("10 MB is taken; one byte more, and nothing at all, are refused", async () => {
    assert.equal((await send({}, { size: 10 * 1024 * 1024 })).status, 204);
    assert.equal((await send({}, { size: 10 * 1024 * 1024 + 1 })).code, "EntityTooLarge");
    assert.equal((await send({}, { size: 0 })).code, "EntityTooSmall");
  });
  for (const [what, change] of [["another type", { "Content-Type": "text/html" }], ["another name", { key: "dev/verified/abc" }], ["no encryption", { "x-amz-server-side-encryption": null }],
    ["Amazon's own key", { "x-amz-server-side-encryption": "AES256" }], ["another key", { "x-amz-server-side-encryption-aws-kms-key-id": "arn:other" }]]) {
    test(`${what} is refused`, async () => assert.equal((await send(change)).code, "AccessDenied"));
  }
  test("nothing can be added to it, such as a tag that says it is clean", async () => assert.equal((await send({}, { fields: { tagging: "<Tagging/>" } })).code, "AccessDenied"));
  test("another bucket is refused", async () => assert.equal((await send({}, { bucket: "e2e-other" })).code, "AccessDenied"));
});

describe("links to open a file (AC-7)", () => {
  test("open one version for 60 seconds, and say nothing about the document", async () => {
    const { s3Client } = await load();
    let t = NOW;
    const fake = new FakeS3({ now: () => t });
    const v = fake.put(CONFIG.bucket, "dev/verified/abc", "first");
    const link = await s3Client(CONFIG, fake.fetch, () => t).link("dev/verified/abc", v.id, "application/pdf");
    fake.put(CONFIG.bucket, "dev/verified/abc", "second");
    const u = new URL(link);
    assert.equal(u.searchParams.get("X-Amz-Expires"), "60");
    assert.equal(u.searchParams.get("versionId"), v.id);
    assert.doesNotMatch(link, /\+/, "a space is written %20, as it was signed");
    assert.equal(u.searchParams.get("response-content-disposition"), 'inline; filename="document.pdf"');
    assert.equal(u.searchParams.get("response-cache-control"), "no-store");
    assert.equal(await (await fake.fetch(link)).text(), "first");
    t += 61_000;
    assert.equal((await fake.fetch(link)).status, 403);
  });
});

describe("what a file really is (AC-3)", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], text = (s) => [...Buffer.from(s, "latin1")];
  const PDF = text("%PDF-1.7\nSPECIMEN, NOT A REAL DOCUMENT"), JPG = [0xff, 0xd8, 0xff, 0xe0, 1, 2];
  for (const [name, type, bytes, want] of [
    ["a real PDF", "application/pdf", PDF, true], ["a real JPG", "image/jpeg", JPG, true], ["a real PNG", "image/png", [...PNG, 0, 0], true],
    ["a PDF after a byte order mark", "application/pdf", [0xef, 0xbb, 0xbf, ...PDF], true],
    ["a web page called PDF", "application/pdf", text("<html><script>"), false], ["a web page that mentions %PDF- later", "application/pdf", text("<html>%PDF-1.7"), false],
    ["a JPG called PNG", "image/png", JPG, false], ["a PNG called PDF", "application/pdf", PNG, false], ["a cut-off PNG", "image/png", PNG.slice(0, 7), false],
    ["an empty file", "application/pdf", [], false], ["a type nobody allowed", "text/html", text("<html>"), false],
  ]) test(`${name}: ${want ? "yes" : "no"}`, async () => assert.equal((await load()).isWhatItSays(type, Uint8Array.from(bytes)), want));
});

describe("the settings", () => {
  const ENV = { FILES_AWS_KEY_ID: "AKIAMADEUP", FILES_AWS_SECRET: "made-up", FILES_BUCKET: "e2e-files", FILES_KMS_KEY: "arn:aws:kms:ap-south-1:000000000000:key/made-up" };
  test("all four are needed", async () => {
    const { filesConfig } = await load();
    assert.equal(filesConfig(ENV).bucket, "e2e-files");
    for (const k of Object.keys(ENV)) assert.equal(filesConfig({ ...ENV, [k]: " " }), null, k);
  });
  test("a folder ends with one slash", async () => {
    const { filesConfig } = await load();
    assert.equal(filesConfig(ENV).folder, "");
    assert.equal(filesConfig({ ...ENV, FILES_FOLDER: "dev" }).folder, "dev/");
    assert.equal(filesConfig({ ...ENV, FILES_FOLDER: "dev/" }).folder, "dev/");
  });
  test("a stand-in for S3 is taken only on localhost (T8)", async () => {
    const { filesConfig } = await load();
    assert.equal(filesConfig({ ...ENV, FILES_S3_ENDPOINT: "http://localhost:4600" }).endpoint, "http://localhost:4600");
    for (const e of ["http://localhost.evil.example:80", "https://evil.example", "http://localhost:4600/x", "http://10.0.0.1:4600", "http://evil.example#http://localhost:1"]) {
      assert.equal(filesConfig({ ...ENV, FILES_S3_ENDPOINT: e }), null, e);
    }
  });
});
