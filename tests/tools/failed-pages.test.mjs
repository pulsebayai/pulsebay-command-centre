// scripts/failed-pages.mjs: after a dev regression run fails, prints the text of the page each failed
// browser test was on, read from the error-context.md files Playwright attaches (results.json).
//   node scripts/failed-pages.mjs --target dev --results web/test-results/e2e/results.json
// It is a privacy control as well as a debugging aid: dev only, codes, keys, tokens, passwords,
// addresses and links hidden, output capped, and it never fails the run (exit 0).
//
// The snapshots below have the two shapes Playwright 1.65 writes: a failed expect puts the page under
// the error ("# Error details"), any other failure under "# Page snapshot". Made-up values only.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "failed-pages.mjs");
const HIDDEN = "<hidden>";
const temps = [];
after(() => { for (const t of temps) rmSync(t, { recursive: true, force: true }); });

const failedExpect = (page) => `# Test info\n\n- Name: x\n\n# Error details\n\n\`\`\`\nError: expect(locator).toBeVisible() failed\n\`\`\`\n\n\`\`\`yaml\n${page}\n\`\`\`\n\n# Test source\n\n\`\`\`ts\n  1 | const source = "never printed";\n\`\`\``;
const failedAction = (page) => `# Error details\n\n\`\`\`\nTimeoutError: locator.click\n\`\`\`\n\n# Page snapshot\n\n\`\`\`yaml\n${page}\n\`\`\`\n\n# Test source\n\n\`\`\`ts\n  1 | const source = "never printed";\n\`\`\``;
const noPage = "# Error details\n\n```\nError: plain\n```\n\n# Test source\n\n```ts\nconst source = \"never printed\";\n```";

/** Writes results.json with one failed test per entry ({ title, md, copies }) plus one that passed. */
function results(failed) {
  const dir = mkdtempSync(join(tmpdir(), "failed-pages-"));
  temps.push(dir);
  const passedMd = join(dir, "passed.md");
  writeFileSync(passedMd, failedExpect("- text: page of a passed test"));
  const attach = (path) => ({ name: "error-context", contentType: "text/markdown", path });
  const specs = failed.map(({ title, md, copies = 1 }, i) => {
    const path = join(dir, `${i}.md`);
    if (md !== undefined) writeFileSync(path, md);
    return { title, tests: [{ projectName: "e2e", status: "unexpected", results: [{ status: "failed", attachments: Array.from({ length: copies }, () => attach(path)) }] }] };
  });
  specs.push({ title: "fine", tests: [{ projectName: "e2e", status: "expected", results: [{ status: "passed", attachments: [attach(passedMd)] }] }] });
  const file = join(dir, "results.json");
  writeFileSync(file, JSON.stringify({ suites: [{ title: "approvals.spec.ts", specs: [], suites: [{ title: "journey", specs }] }] }));
  return file;
}
function run(file, target = "dev") {
  assert.ok(existsSync(SCRIPT), "scripts/failed-pages.mjs does not exist");
  const r = spawnSync(process.execPath, [SCRIPT, "--target", target, "--results", file], { encoding: "utf8", timeout: 10_000 });
  assert.equal(r.status, 0, `exit code; stderr:\n${r.stderr}`);
  assert.equal(r.stderr, "", "nothing on stderr");
  return r.stdout;
}
const pageOf = (page, wrap = failedExpect) => run(results([{ title: "t", md: wrap(page) }]));

describe("failed-pages: what it prints", () => {
  test("a failed expect: the test's name and its page's text, once, without the test's source or a passed test's page", () => {
    const out = run(results([{ title: "2. rejects it", copies: 2, md: failedExpect('- heading "Approvals" [level=1]\n- dialog "Confirm it\'s you":\n  - alert: "Something went wrong: try again"') }]));
    assert.match(out, /\[e2e\] approvals\.spec\.ts › journey › 2\. rejects it/);
    assert.match(out, /the page when the check failed/);
    assert.equal(out.split("Something went wrong: try again").length - 1, 1, "printed once although attached twice");
    assert.doesNotMatch(out, /never printed|passed test/);
  });

  test("another kind of failure: the first open page, labelled as possibly not the page the test was using", () => {
    const out = pageOf('- heading "Leads" [level=1] [ref=e2]', failedAction);
    assert.match(out, /heading "Leads"/);
    assert.match(out, /the first open page when the test ended; the test may have been using another/);
    assert.doesNotMatch(out, /never printed/);
  });

  test("no page open, and a missing error-context file: said in words", () => {
    const out = run(results([{ title: "a", md: noPage }, { title: "b" }]));
    assert.equal(out.split("no page text was saved").length - 1, 2, out);
    assert.doesNotMatch(out, /never printed/);
  });

  test("no failed tests, and no readable results file: one line each", () => {
    assert.match(run(results([])), /no failed browser tests/i);
    assert.match(run("/nonexistent/results.json"), /could not read/i);
  });

  for (const target of ["staging", "prod", ""]) {
    test(`target ${JSON.stringify(target)}: no page text at all`, () => {
      const out = run(results([{ title: "t", md: failedExpect('- text: "made-up page"') }]), target);
      assert.doesNotMatch(out, /made-up page/);
      assert.match(out, /only for dev/);
    });
  }
});

describe("failed-pages: what it hides", () => {
  const KEY = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
  const cases = [
    ["the authenticator code (value under a placeholder)", '- textbox "6-digit code":\n  - /placeholder: ••••••\n  - text: "123456"', ["123456"]],
    ["a half-typed code", '- textbox "6-digit code":\n  - /placeholder: ••••••\n  - text: "1234"', ["1234"]],
    ["the email code (inline value)", '- textbox "Code from the email" [active] [ref=e69]: "65432"', ["65432"]],
    ["a code in ordinary text", '- text: Your code is 654321 or 123 456', ["654321", "123 456"]],
    ["the authenticator key", `- code: ${KEY}`, [KEY]],
    ["the authenticator key in groups", "- code [ref=e72]: JBSW Y3DP EHPK 3PXP", ["JBSW", "Y3DP", "EHPK"]],
    ["the authenticator key outside a code element", `- text: key ${KEY}`, [KEY]],
    ["a password box", '- textbox "Password": hunter2', ["hunter2"]],
    ["name and value pairs", '- text: "password: hunter2 token=abc123 api key: zz9"', ["hunter2", "abc123", "zz9"]],
    ["a named token, and a Bearer header", '- text: "refresh_token=v1.abc Bearer abc.def"', ["v1.abc", "abc.def"]],
    ["a box with no name", '- textbox:\n  - text: "1234"', ["1234"]],
    ["a session token", "- text: eyJhbGciOiJI.eyJzdWIiOiJ4.c2lnbmF0dXJl", ["eyJ", "c2lnbmF0dXJl"]],
    ["a Supabase key", "- text: sb_secret_a1b2c3", ["a1b2c3"]],
    ["a long random string", "- text: Zk3-9fQ_x7Lm2Pq8Rt5Vw1", ["Zk3-9fQ", "Vw1"]],
    ["a link's address and query", '- link "x":\n  - /url: https://made-up.example.test/a?token=abc\n- link "y":\n  - /url: /sign-in?next=abc#frag', ["made-up.example", "token=abc", "next=abc", "frag"]],
    ["an otpauth link", "- text: otpauth://totp/x?secret=ABC", ["totp/x", "secret=ABC"]],
    ["a host name", "- text: abcdefghijklmnopqrst.supabase.co refused", ["abcdefghijklmnopqrst"]],
    ["an email that isn't a fixture's", "- text: Signed in as someone@made-up.example", ["someone@"]],
  ];
  for (const [what, page, secrets] of cases) {
    test(what, () => {
      for (const wrap of [failedExpect, failedAction]) {
        const out = pageOf(`${page}\n- text: after`, wrap);
        for (const s of secrets) assert.ok(!out.includes(s), `${JSON.stringify(s)} is in the output:\n${out}`);
        assert.match(out, /<(hidden|email|host|ref|url removed)>|\/sign-in/, "the output says something was hidden");
        assert.match(out, /- text: after/, "the next line is still printed");
      }
    });
  }

  test("ordinary text stays: headings, refs, dates, money, a reason, fixture emails, a short path", () => {
    const lines = ['- heading "Reject request" [level=2]', "- text: LD-00123 · 25 Dec 2026, 09:41 · ₹1,20,000", '- textbox "Reason for rejecting": no reply for weeks', "- text: e2e-staff@example.test", '- button "Confirm" [disabled]', "  - /url: /approvals"];
    const out = pageOf(lines.join("\n"));
    for (const l of lines) assert.ok(out.includes(l), `${JSON.stringify(l)} is missing:\n${out}`);
    assert.ok(!out.includes(HIDDEN), out);
  });

  test("page text can't act as a GitHub Actions command or colour the log", () => {
    const out = pageOf("::error::made up\n##[error]made up\n- text: \u001b[31mred");
    assert.doesNotMatch(out, /^\s*::/m);
    assert.doesNotMatch(out, /##\[/);
    assert.ok(!out.includes("\u001b"));
  });
});

describe("failed-pages: how much it prints", () => {
  test("a long page: at most 120 lines, the dialog in the middle and the end kept, and the gaps counted", () => {
    const rows = (from, n) => Array.from({ length: n }, (_, i) => `- listitem: Card ${from + i}`);
    const page = ["- heading \"Top\"", ...rows(0, 1000), '- dialog "Confirm it\'s you":', "  - text: Something went wrong", ...rows(1000, 1000), "- text: the toast"].join("\n");
    const out = pageOf(page);
    const printed = out.split("\n").filter((l) => /^\s*\| +- /.test(l));
    assert.equal(printed.length, 120);
    for (const s of ['heading "Top"', "Confirm it's you", "Something went wrong", "the toast"]) assert.ok(out.includes(s), `${s} is missing`);
    const left = [...out.matchAll(/(\d+) lines left out/g)].reduce((n, m) => n + Number(m[1]), 0);
    assert.equal(printed.length + left, page.split("\n").length, "printed and left-out lines add up");
  });

  test("a long line is cut to 200 characters, after hiding, so no part of a secret is left at the cut", () => {
    const out = pageOf(`- text: ${"ab ".repeat(62)}123456 ${"cd ".repeat(100)}`);
    const line = out.split("\n").find((l) => l.includes("ab ab"));
    assert.ok(line.length <= 210, `${line.length} characters`);
    assert.doesNotMatch(out, /123/);
  });

  test("a very long line is read in well under 10 seconds, and nothing of a secret is left where it is cut", () => {
    const out = pageOf(`- text: ${"a.".repeat(50_000)}\n- text: ${`${"x".repeat(30)} `.repeat(64)}y 12345678\n- textbox "${"\\\\x".repeat(50_000)}\n- text: after`);
    assert.match(out, /- text: after/);
    assert.doesNotMatch(out, /123/);
  });

  test("at most 5 failed tests are printed; the rest are counted", () => {
    const out = run(results(Array.from({ length: 8 }, (_, i) => ({ title: `t${i}`, md: failedExpect(`- text: page ${i}`) }))));
    assert.match(out, /page 4/);
    assert.doesNotMatch(out, /page 5/);
    assert.match(out, /3 more failed tests/);
  });
});
