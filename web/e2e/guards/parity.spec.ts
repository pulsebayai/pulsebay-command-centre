// Migration parity comparator: spec 00b FR-4 ("Comparison", "Platform defaults", "Detail
// annotations"), Test strategy "AC-4 in detail". Project `guards`: Node only, no browser, no
// network. Tester-owned.
//
// Interface fixed here for helpers/parity.ts (written in S6c; hosted/parity.spec.ts calls it):
//   ROW_TITLES: the three FR-8 row names, in row order.
//   readParityInputs(dir): ParityInputs
//     Reads files.txt, reference.txt, dev.txt and dev.error.txt from dir; a missing file
//     (or a missing dir) gives null. Contents are returned verbatim.
//   compareParity(inputs): { rows: [row1, row2, row3] }, pure (no network, no clock, no fs).
//     row: { title, pass, detail, differences, informational, message }
//   Inputs:
//     files.txt      one migration version per line (from supabase/migrations/<version>_*.sql)
//     reference.txt  manifest lines from the local reference stack (tests/parity/manifest.sql)
//     dev.txt        the same manifest from dev
//     dev.error.txt  present only when psql on dev failed (FR-7 step 6)
//     Lines: "\r\n" and "\n" both end a line; empty lines are ignored; nothing else is trimmed.
//   Routing by the first word of a line: `migration` → row 1 (dev's versions against
//     files.txt; the reference's migration lines are not compared); `grant` and `default` →
//     row 3; `platform-default` → row 3's informational count only, never pass/fail;
//     every other line → row 2.
//   Comparison: multisets, so order never matters and a line duplicated on one side is
//     one difference per extra copy.
//   Difference strings, sorted by the line (code-unit order), each exactly `<item> (<reason>)`:
//     row 1: `<version> (not applied on dev)`, `<version> (applied on dev but has no file)`
//     rows 2 and 3: `<line> (on dev only)`, `<line> (missing on dev)`
//   detail (FR-4 "Detail annotations"):
//     row 1: `<a> of <f> migrations`; rows 2 and 3: `<d> differences in <n> lines`, where
//     <n> counts that row's lines in reference.txt (row 3: grant and default lines only);
//     row 3 adds `; platform defaults: <k> differences (informational)` when k > 0.
//     Plain integers; a noun is singular when its count is exactly 1.
//   message: the detail on pass; on failure the detail, then up to 20 lines `- <difference>`,
//     then, when there are more, `(20 of <total> differences listed)`.
//   informational: row 3's platform-default differences (same string format); [] elsewhere.
//     Never in `differences` and never in `message`.
//   Input problems (any of them): every row fails with detail null, differences [] and the
//     same message, one line per problem in the order files, reference, dev:
//       `<file> is missing` · `<file> is empty` (no non-empty line) ·
//       `dev manifest failed: <dev.error.txt text, trimmed>` when dev.error.txt exists (then
//       dev.txt itself is not checked; an empty error file reads `dev.error.txt is empty`).
//     Every `postgres://…` or `postgresql://…` URL (any case; it runs to the next whitespace
//     or quote) in the error text becomes `<url removed>`; nothing of the URL appears
//     anywhere in the result.
//
// The module is loaded with a dynamic import so that, before S6c, this file still
// typechecks and each case fails on the missing module rather than the whole file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";

type ParityInputs = { files: string | null; reference: string | null; dev: string | null; devError: string | null };
type ParityRow = {
  title: string;
  pass: boolean;
  detail: string | null;
  differences: string[];
  informational: string[];
  message: string;
};
type ParityResult = { rows: ParityRow[] };
type ParityModule = {
  ROW_TITLES: readonly string[];
  readParityInputs: (dir: string) => ParityInputs;
  compareParity: (inputs: ParityInputs) => ParityResult;
};

const MODULE = "../helpers/parity.ts";

async function parity(): Promise<ParityModule> {
  return (await import(MODULE)) as ParityModule;
}

async function compare(inputs: ParityInputs): Promise<ParityResult> {
  const result = (await parity()).compareParity(inputs);
  expect(result.rows.map((r) => r.title), "three rows, titled exactly as the FR-8 summary rows").toEqual(TITLES);
  return result;
}

const TITLES = [
  "Parity: every migration applied",
  "Parity: no unrecorded objects",
  "Parity: grants match the migrations",
];

// --- Made-up manifest content (shapes from tests/parity/manifest.sql; no real data) ---
const H = (n: number) => n.toString(16).padStart(32, "0");
const VERSIONS = ["20261128000001", "20261128000002", "20261128000003"];
const OBJECTS = [
  "relation holidays kind=r owner=postgres rls=t force=f",
  `column holidays.name text notnull=t default=none identity=- generated=-`,
  `index holidays.holidays_pkey md5=${H(1)}`,
  `policy holidays.staff_read cmd=r permissive=t roles=authenticated using=${H(2)} check=none`,
  `function is_staff() returns boolean lang=sql secdef=t volatility=s config=search_path=public owner=postgres body=${H(3)}`,
];
const GRANTS = [
  "grant relation holidays to authenticated: SELECT",
  "grant function is_staff() to authenticated: EXECUTE",
  "default tables in public for postgres to service_role: SELECT",
];
const PLATFORM_A = "platform-default tables in public for supabase_admin to anon: SELECT";
const PLATFORM_B = "platform-default sequences in public for supabase_admin to anon: USAGE";
const migrationLines = (vs: string[]) => vs.map((v) => `migration ${v}`);

/** Lines joined with "\n" plus a trailing newline, as psql -At writes them. */
const text = (lines: string[]) => lines.join("\n") + "\n";

/** A matching set: the reference and dev hold the same lines, files.txt the same versions. */
function base(over: Partial<{ files: string[]; reference: string[]; dev: string[] }> = {}): ParityInputs {
  const all = [...migrationLines(VERSIONS), ...OBJECTS, ...GRANTS];
  return {
    files: text(over.files ?? VERSIONS),
    reference: text(over.reference ?? all),
    dev: text(over.dev ?? all),
    devError: null,
  };
}
const REF_ALL = () => [...migrationLines(VERSIONS), ...OBJECTS, ...GRANTS];

test.describe("compareParity: all three rows pass on matching inputs", () => {
  test("matching inputs: every row passes, with the exact pass details", async () => {
    const { rows } = await compare(base());
    expect(rows.map((r) => r.pass)).toEqual([true, true, true]);
    expect(rows.map((r) => r.detail)).toEqual([
      "3 of 3 migrations",
      "0 differences in 5 lines",
      "0 differences in 3 lines",
    ]);
    for (const r of rows) {
      expect(r.differences).toEqual([]);
      expect(r.informational).toEqual([]);
      expect(r.message, "on pass the message is the detail").toBe(r.detail);
    }
  });

  test("FR-4's examples: 7 of 7 migrations, 0 differences in 612 lines (rows 2 and 3)", async () => {
    const versions = Array.from({ length: 7 }, (_, i) => `2026120800000${i + 1}`);
    const objects = Array.from({ length: 612 }, (_, i) => `index t${i}.t${i}_pkey md5=${H(i)}`);
    const grants = Array.from({ length: 612 }, (_, i) => `grant relation t${i} to authenticated: SELECT`);
    const all = [...migrationLines(versions), ...objects, ...grants];
    const { rows } = await compare({ files: text(versions), reference: text(all), dev: text(all), devError: null });
    expect(rows.map((r) => [r.pass, r.detail])).toEqual([
      [true, "7 of 7 migrations"],
      [true, "0 differences in 612 lines"],
      [true, "0 differences in 612 lines"],
    ]);
  });

  test("the module exports ROW_TITLES, exactly the three FR-8 names in row order", async () => {
    expect([...(await parity()).ROW_TITLES]).toEqual(TITLES);
  });
});

test.describe("row 1: every migration applied", () => {
  test("a file not applied on dev: fails, named \"not applied on dev\"; rows 2 and 3 untouched", async () => {
    const files = [...VERSIONS, "20991231000099"];
    const { rows } = await compare(base({ files }));
    expect(rows[0]).toEqual({
      title: TITLES[0],
      pass: false,
      detail: "3 of 4 migrations",
      differences: ["20991231000099 (not applied on dev)"],
      informational: [],
      message: "3 of 4 migrations\n- 20991231000099 (not applied on dev)",
    });
    expect(rows[1].pass && rows[2].pass).toBe(true);
  });

  test("a version applied on dev with no file: fails, named \"applied on dev but has no file\"", async () => {
    const dev = [...REF_ALL(), "migration 20261130000009"];
    const { rows } = await compare(base({ dev }));
    expect(rows[0].pass).toBe(false);
    expect(rows[0].detail).toBe("3 of 3 migrations");
    expect(rows[0].differences).toEqual(["20261130000009 (applied on dev but has no file)"]);
    expect(rows[0].message).toBe("3 of 3 migrations\n- 20261130000009 (applied on dev but has no file)");
  });

  test("both directions at once, differences sorted by version", async () => {
    const files = ["20261128000001", "20261128000003", "20261128000002"];
    const dev = [
      "migration 20261128000003",
      "migration 20261127000000",
      ...OBJECTS,
      ...GRANTS,
    ];
    const { rows } = await compare(base({ files, dev }));
    expect(rows[0].pass).toBe(false);
    expect(rows[0].detail).toBe("1 of 3 migrations");
    expect(rows[0].differences).toEqual([
      "20261127000000 (applied on dev but has no file)",
      "20261128000001 (not applied on dev)",
      "20261128000002 (not applied on dev)",
    ]);
  });

  test("the reference's own migration lines are never compared", async () => {
    const reference = [...OBJECTS, ...GRANTS, "migration 20200101000000"];
    const { rows } = await compare(base({ reference }));
    expect(rows.map((r) => [r.pass, r.detail])).toEqual([
      [true, "3 of 3 migrations"],
      [true, "0 differences in 5 lines"],
      [true, "0 differences in 3 lines"],
    ]);
  });

  test("singular wording: 1 of 1 migration, 0 of 1 migration, 1 of 2 migrations", async () => {
    const one = ["20261128000001"];
    const withDev = (dev: string[]) => [...dev, ...OBJECTS, ...GRANTS];
    const ref = withDev(migrationLines(one));
    let r = await compare({ files: text(one), reference: text(ref), dev: text(withDev(migrationLines(one))), devError: null });
    expect([r.rows[0].pass, r.rows[0].detail]).toEqual([true, "1 of 1 migration"]);
    r = await compare({ files: text(one), reference: text(ref), dev: text(withDev([])), devError: null });
    expect([r.rows[0].pass, r.rows[0].detail]).toEqual([false, "0 of 1 migration"]);
    const two = ["20261128000001", "20261128000002"];
    r = await compare({ files: text(two), reference: text(ref), dev: text(withDev(migrationLines(one))), devError: null });
    expect([r.rows[0].pass, r.rows[0].detail]).toEqual([false, "1 of 2 migrations"]);
  });
});

test.describe("detail wording: plain integers, singular at exactly 1", () => {
  test("plain integers, no thousands separator: 1200 of 1200 migrations, 1001 differences in 1234 lines", async () => {
    const versions = Array.from({ length: 1200 }, (_, i) => `2026${String(i).padStart(10, "0")}`);
    const objects = Array.from({ length: 1234 }, (_, i) => `index t${i}.t${i}_pkey md5=${H(i)}`);
    const grants = Array.from({ length: 1234 }, (_, i) => `grant relation t${i} to authenticated: SELECT`);
    const reference = [...migrationLines(versions), ...objects, ...grants];
    const dev = [...migrationLines(versions), ...objects.slice(1001), ...grants];
    const { rows } = await compare({ files: text(versions), reference: text(reference), dev: text(dev), devError: null });
    expect(rows.map((r) => [r.pass, r.detail])).toEqual([
      [true, "1200 of 1200 migrations"],
      [false, "1001 differences in 1234 lines"],
      [true, "0 differences in 1234 lines"],
    ]);
    expect(rows[1].message.split("\n").at(-1)).toBe("(20 of 1001 differences listed)");
  });

  test("one line in the reference: \"0 differences in 1 line\", then \"1 difference in 1 line\"", async () => {
    const reference = [...migrationLines(VERSIONS), OBJECTS[0], GRANTS[0]];
    let r = await compare({ files: text(VERSIONS), reference: text(reference), dev: text(reference), devError: null });
    expect(r.rows.map((x) => [x.pass, x.detail])).toEqual([
      [true, "3 of 3 migrations"],
      [true, "0 differences in 1 line"],
      [true, "0 differences in 1 line"],
    ]);
    const dev = [...migrationLines(VERSIONS), OBJECTS[1], GRANTS[0]];
    r = await compare({ files: text(VERSIONS), reference: text(reference), dev: text(dev), devError: null });
    expect([r.rows[1].pass, r.rows[1].detail]).toEqual([false, "2 differences in 1 line"]);
    r = await compare({ files: text(VERSIONS), reference: text(reference), dev: text([...reference, GRANTS[1]]), devError: null });
    expect([r.rows[2].pass, r.rows[2].detail]).toEqual([false, "1 difference in 1 line"]);
  });
});

test.describe("row 2: no unrecorded objects", () => {
  test("an object line on dev only: fails, named \"on dev only\"", async () => {
    const extra = `index business_events.business_events_type_idx md5=${H(40)}`;
    const { rows } = await compare(base({ dev: [...REF_ALL(), extra] }));
    expect(rows[1]).toEqual({
      title: TITLES[1],
      pass: false,
      detail: "1 difference in 5 lines",
      differences: [`${extra} (on dev only)`],
      informational: [],
      message: `1 difference in 5 lines\n- ${extra} (on dev only)`,
    });
    expect(rows[0].pass && rows[2].pass).toBe(true);
  });

  test("an object line missing on dev: fails, named \"missing on dev\"", async () => {
    const plant = `index holidays.zz_parity_proof_idx md5=${H(41)}`;
    const { rows } = await compare(base({ reference: [...REF_ALL(), plant] }));
    expect(rows[1].pass).toBe(false);
    expect(rows[1].detail).toBe("1 difference in 6 lines");
    expect(rows[1].differences).toEqual([`${plant} (missing on dev)`]);
  });

  test("P1's shape: exactly the two index lines, sorted, one each way", async () => {
    const onDevOnly = `index business_events.business_events_type_idx md5=${H(40)}`;
    const missing = `index holidays.zz_parity_proof_idx md5=${H(41)}`;
    const { rows } = await compare(base({ reference: [...OBJECTS, ...GRANTS, ...migrationLines(VERSIONS), missing], dev: [...REF_ALL(), onDevOnly] }));
    expect(rows[1].pass).toBe(false);
    expect(rows[1].detail).toBe("2 differences in 6 lines");
    expect(rows[1].differences).toEqual([`${onDevOnly} (on dev only)`, `${missing} (missing on dev)`]);
    expect(rows[1].message).toBe(`2 differences in 6 lines\n- ${onDevOnly} (on dev only)\n- ${missing} (missing on dev)`);
  });

  test("a changed object (same name, other hash) shows as one line each way", async () => {
    const was = OBJECTS[4];
    const now = was.replace(`body=${H(3)}`, `body=${H(99)}`);
    const dev = REF_ALL().map((l) => (l === was ? now : l));
    const { rows } = await compare(base({ dev }));
    expect(rows[1].differences).toEqual([`${was} (missing on dev)`, `${now} (on dev only)`]);
    expect(rows[1].detail).toBe("2 differences in 5 lines");
  });
});

test.describe("row 3: grants match the migrations", () => {
  test("a grant line on dev only: fails, named \"on dev only\" (P1's grant plant)", async () => {
    const extra = "grant relation audit_events to service_role: SELECT";
    const { rows } = await compare(base({ dev: [...REF_ALL(), extra] }));
    expect(rows[2]).toEqual({
      title: TITLES[2],
      pass: false,
      detail: "1 difference in 3 lines",
      differences: [`${extra} (on dev only)`],
      informational: [],
      message: `1 difference in 3 lines\n- ${extra} (on dev only)`,
    });
    expect(rows[0].pass && rows[1].pass).toBe(true);
  });

  test("a grant line missing on dev: fails, named \"missing on dev\"", async () => {
    const dev = REF_ALL().filter((l) => l !== GRANTS[0]);
    const { rows } = await compare(base({ dev }));
    expect(rows[2].pass).toBe(false);
    expect(rows[2].differences).toEqual([`${GRANTS[0]} (missing on dev)`]);
    expect(rows[2].detail).toBe("1 difference in 3 lines");
  });

  test("a default line on dev only, and one missing on dev", async () => {
    const extra = "default sequences in public for postgres to anon: USAGE";
    let r = await compare(base({ dev: [...REF_ALL(), extra] }));
    expect([r.rows[2].pass, r.rows[2].differences]).toEqual([false, [`${extra} (on dev only)`]]);
    r = await compare(base({ dev: REF_ALL().filter((l) => l !== GRANTS[2]) }));
    expect([r.rows[2].pass, r.rows[2].differences]).toEqual([false, [`${GRANTS[2]} (missing on dev)`]]);
  });

  test("the PUBLIC default line on the reference only: fails, named \"missing on dev\"", async () => {
    const pub = "default functions in public for postgres to PUBLIC: EXECUTE";
    const { rows } = await compare(base({ reference: [...REF_ALL(), pub] }));
    expect(rows[2].pass).toBe(false);
    expect(rows[2].detail).toBe("1 difference in 4 lines");
    expect(rows[2].differences).toEqual([`${pub} (missing on dev)`]);
    expect(rows[1].pass).toBe(true);
  });

  test("the PUBLIC default line on dev only: fails, named \"on dev only\"", async () => {
    const pub = "default functions in public for postgres to PUBLIC: EXECUTE";
    const { rows } = await compare(base({ dev: [...REF_ALL(), pub] }));
    expect(rows[2].pass).toBe(false);
    expect(rows[2].differences).toEqual([`${pub} (on dev only)`]);
    expect(rows[1].pass).toBe(true);
  });

  test("a grant to PUBLIC on a function routes to row 3 like any grantee", async () => {
    const pub = "grant function norm_company(text) to PUBLIC: EXECUTE";
    const { rows } = await compare(base({ dev: [...REF_ALL(), pub] }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, false]);
    expect(rows[2].differences).toEqual([`${pub} (on dev only)`]);
  });
});

test.describe("platform-default lines: informational in row 3 only, never pass/fail", () => {
  const SUFFIX = (k: number) => `; platform defaults: ${k} ${k === 1 ? "difference" : "differences"} (informational)`;

  test("one on dev only: row 3 passes, detail \"…; platform defaults: 1 difference (informational)\"", async () => {
    const { rows } = await compare(base({ dev: [...REF_ALL(), PLATFORM_A] }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, true]);
    expect(rows[2].detail).toBe("0 differences in 3 lines; platform defaults: 1 difference (informational)");
    expect(rows[2].differences).toEqual([]);
    expect(rows[2].informational).toEqual([`${PLATFORM_A} (on dev only)`]);
    expect(rows[2].message).toBe(rows[2].detail);
    expect(rows[1].detail, "never counted in row 2").toBe("0 differences in 5 lines");
  });

  test("one on the reference only: row 3 passes with k = 1", async () => {
    const { rows } = await compare(base({ reference: [...REF_ALL(), PLATFORM_A] }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, true]);
    expect(rows[2].detail).toBe("0 differences in 3 lines" + SUFFIX(1));
    expect(rows[2].informational).toEqual([`${PLATFORM_A} (missing on dev)`]);
    expect(rows[2].detail, "<n> never counts platform-default lines").toMatch(/^0 differences in 3 lines;/);
  });

  test("one of each: row 3 passes with k = 2", async () => {
    const { rows } = await compare(base({ reference: [...REF_ALL(), PLATFORM_A], dev: [...REF_ALL(), PLATFORM_B] }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, true]);
    expect(rows[2].detail).toBe("0 differences in 3 lines; platform defaults: 2 differences (informational)");
    expect(rows[2].informational).toEqual([`${PLATFORM_B} (on dev only)`, `${PLATFORM_A} (missing on dev)`]);
    expect(rows[1].pass).toBe(true);
  });

  test("the same platform line on both sides: no suffix", async () => {
    const { rows } = await compare(base({ reference: [...REF_ALL(), PLATFORM_A], dev: [...REF_ALL(), PLATFORM_A] }));
    expect(rows[2].detail).toBe("0 differences in 3 lines");
    expect(rows[2].informational).toEqual([]);
  });

  test("a row-3 failure from a grant line keeps the suffix and never lists the platform lines", async () => {
    const extra = "grant relation audit_events to service_role: SELECT";
    const { rows } = await compare(base({ reference: [...REF_ALL(), PLATFORM_A], dev: [...REF_ALL(), PLATFORM_B, extra] }));
    expect(rows[2].pass).toBe(false);
    expect(rows[2].detail).toBe("1 difference in 3 lines; platform defaults: 2 differences (informational)");
    expect(rows[2].differences).toEqual([`${extra} (on dev only)`]);
    expect(rows[2].message).toBe(`1 difference in 3 lines; platform defaults: 2 differences (informational)\n- ${extra} (on dev only)`);
    expect(rows[2].message).not.toContain("platform-default ");
    expect(rows[1].pass).toBe(true);
  });
});

test.describe("routing by the first word", () => {
  const ROW2_SHAPES = [
    "relation zz_extra kind=r owner=postgres rls=t force=t",
    "column holidays.zz_extra text notnull=f default=none identity=- generated=-",
    `constraint holidays.zz_extra_check md5=${H(50)}`,
    `index holidays.zz_extra_idx md5=${H(51)}`,
    `view zz_extra_view md5=${H(52)}`,
    "sequence zz_extra_seq bigint start=1 increment=1 cycle=f",
    `policy holidays.zz_extra cmd=r permissive=t roles=authenticated using=${H(53)} check=none`,
    `function zz_extra() returns void lang=plpgsql secdef=f volatility=v config=none owner=postgres body=${H(54)}`,
    `trigger auth.users.zz_extra enabled=O md5=${H(55)}`,
    "type zz_extra kind=e labels=a,b",
    "something-new zz_extra",
  ];

  for (const line of ROW2_SHAPES) {
    test(`"${line.split(" ")[0]}" lines go to row 2 only`, async () => {
      const { rows } = await compare(base({ dev: [...REF_ALL(), line] }));
      expect(rows.map((r) => r.pass)).toEqual([true, false, true]);
      expect(rows[1].differences).toEqual([`${line} (on dev only)`]);
    });
  }

  test("\"grant\" (relation, sequence, function, schema) and \"default\" lines go to row 3 only", async () => {
    const lines = [
      "grant relation holidays to anon: SELECT",
      "grant sequence lead_ref_seq to service_role: USAGE",
      "grant function is_staff() to anon: EXECUTE",
      "grant schema public to anon: USAGE",
      "default tables in public for postgres to anon: SELECT",
    ];
    const { rows } = await compare(base({ dev: [...REF_ALL(), ...lines] }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, false]);
    expect(rows[2].differences).toEqual([...lines].sort().map((l) => `${l} (on dev only)`));
    expect(rows[2].detail).toBe("5 differences in 3 lines");
  });

  test("\"migration\" lines go to row 1 only", async () => {
    const { rows } = await compare(base({ dev: [...REF_ALL(), "migration 20261130000009"] }));
    expect(rows.map((r) => r.pass)).toEqual([false, true, true]);
    expect(rows[1].detail).toBe("0 differences in 5 lines");
  });
});

test.describe("order, line endings and duplicates", () => {
  test("order-insensitive: shuffled files, reference and dev still pass", async () => {
    const shuffled = [...REF_ALL()].reverse();
    const { rows } = await compare(base({ files: [...VERSIONS].reverse(), reference: [GRANTS[1], ...REF_ALL().filter((l) => l !== GRANTS[1])], dev: shuffled }));
    expect(rows.map((r) => r.pass)).toEqual([true, true, true]);
  });

  test("CRLF line endings, no trailing newline and blank lines are tolerated", async () => {
    const crlf = (ls: string[]) => ls.join("\r\n") + "\r\n";
    const inputs: ParityInputs = {
      files: VERSIONS.join("\r\n"),
      reference: crlf(REF_ALL()) + "\r\n",
      dev: "\n" + REF_ALL().join("\n"),
      devError: null,
    };
    const { rows } = await compare(inputs);
    expect(rows.map((r) => [r.pass, r.detail])).toEqual([
      [true, "3 of 3 migrations"],
      [true, "0 differences in 5 lines"],
      [true, "0 differences in 3 lines"],
    ]);
  });

  test("a line duplicated on dev is one difference \"on dev only\"", async () => {
    const { rows } = await compare(base({ dev: [...REF_ALL(), OBJECTS[0]] }));
    expect(rows[1].pass).toBe(false);
    expect(rows[1].differences).toEqual([`${OBJECTS[0]} (on dev only)`]);
    expect(rows[1].detail).toBe("1 difference in 5 lines");
  });

  test("a line duplicated on the reference is one difference \"missing on dev\"", async () => {
    const { rows } = await compare(base({ reference: [...REF_ALL(), GRANTS[0]] }));
    expect(rows[2].pass).toBe(false);
    expect(rows[2].differences).toEqual([`${GRANTS[0]} (missing on dev)`]);
    expect(rows[2].detail).toBe("1 difference in 4 lines");
  });
});

test.describe("the 20-difference cap in the message", () => {
  test("25 differences: the message lists the first 20 and says 25 in total; differences holds all 25", async () => {
    const extra = Array.from({ length: 25 }, (_, i) => `relation zz_${String(i).padStart(2, "0")} kind=r owner=postgres rls=t force=f`);
    const { rows } = await compare(base({ dev: [...REF_ALL(), ...[...extra].reverse()] }));
    const all = extra.map((l) => `${l} (on dev only)`);
    expect(rows[1].pass).toBe(false);
    expect(rows[1].detail).toBe("25 differences in 5 lines");
    expect(rows[1].differences).toEqual(all);
    expect(rows[1].message).toBe(
      ["25 differences in 5 lines", ...all.slice(0, 20).map((d) => `- ${d}`), "(20 of 25 differences listed)"].join("\n"),
    );
  });

  test("exactly 20 differences: all listed, no count line", async () => {
    const extra = Array.from({ length: 20 }, (_, i) => `grant relation t${String(i).padStart(2, "0")} to anon: SELECT`);
    const { rows } = await compare(base({ dev: [...REF_ALL(), ...extra] }));
    expect(rows[2].message).toBe(["20 differences in 3 lines", ...extra.map((l) => `- ${l} (on dev only)`)].join("\n"));
  });
});

test.describe("missing, empty and error inputs: every row fails with the reason, no count annotation", () => {
  async function expectAllFail(inputs: ParityInputs, message: string) {
    const { rows } = await compare(inputs);
    for (const r of rows) {
      expect(r, r.title).toEqual({ title: r.title, pass: false, detail: null, differences: [], informational: [], message });
    }
  }

  test("files.txt missing", async () => {
    await expectAllFail({ ...base(), files: null }, "files.txt is missing");
  });

  test("reference.txt missing", async () => {
    await expectAllFail({ ...base(), reference: null }, "reference.txt is missing");
  });

  test("dev.txt missing (and no dev.error.txt)", async () => {
    await expectAllFail({ ...base(), dev: null }, "dev.txt is missing");
  });

  test("files.txt empty", async () => {
    await expectAllFail({ ...base(), files: "" }, "files.txt is empty");
  });

  test("reference.txt holding only line endings counts as empty", async () => {
    await expectAllFail({ ...base(), reference: "\n\r\n\n" }, "reference.txt is empty");
  });

  test("dev.txt empty", async () => {
    await expectAllFail({ ...base(), dev: "" }, "dev.txt is empty");
  });

  test("several problems: one line each, in the order files, reference, dev", async () => {
    await expectAllFail({ files: "", reference: null, dev: null, devError: null }, "files.txt is empty\nreference.txt is missing\ndev.txt is missing");
  });

  test("dev.error.txt present: every row fails with its text (dev.txt not checked)", async () => {
    await expectAllFail(
      { ...base(), dev: null, devError: "DEV_PARITY_DB_URL is not set\n" },
      "dev manifest failed: DEV_PARITY_DB_URL is not set",
    );
  });

  test("dev.error.txt wins even when a dev.txt is also there", async () => {
    await expectAllFail({ ...base(), devError: "psql: error: timeout expired\n" }, "dev manifest failed: psql: error: timeout expired");
  });

  test("an empty dev.error.txt still fails every row", async () => {
    await expectAllFail({ ...base(), dev: null, devError: "" }, "dev manifest failed: dev.error.txt is empty");
  });

  test("a postgres:// or postgresql:// URL in dev.error.txt is never echoed", async () => {
    const secretUrl = "postgresql://parity_reader.abcdefghijklmnopqrst:not-a-real-password@pooler.example.test:5432/postgres";
    const otherUrl = "POSTGRES://someone:other-password@db.example.test/postgres?sslmode=require";
    const error = `psql: error: connection to "${secretUrl}" failed\nretry with ${otherUrl} also failed\n`;
    const { rows } = await compare({ ...base(), dev: null, devError: error });
    const all = JSON.stringify(rows);
    for (const fragment of ["postgres://", "postgresql://", "not-a-real-password", "other-password", "pooler.example.test", "db.example.test", "parity_reader."]) {
      expect(all.toLowerCase(), `"${fragment}" must not appear in the result`).not.toContain(fragment.toLowerCase());
    }
    for (const r of rows) {
      expect(r.pass).toBe(false);
      expect(r.detail).toBeNull();
      expect(r.message).toBe(
        'dev manifest failed: psql: error: connection to "<url removed>" failed\nretry with <url removed> also failed',
      );
    }
  });

  test("an input problem together with the dev error: both named, files first", async () => {
    await expectAllFail(
      { files: null, reference: text(REF_ALL()), dev: null, devError: "could not translate host name\n" },
      "files.txt is missing\ndev manifest failed: could not translate host name",
    );
  });
});

test.describe("readParityInputs(dir)", () => {
  let dir = "";

  test.beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "parity-spec-"));
  });

  test.afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("reads the four files verbatim; a missing file gives null", async () => {
    writeFileSync(path.join(dir, "files.txt"), "20261128000001\r\n");
    writeFileSync(path.join(dir, "reference.txt"), "migration 20261128000001\n");
    writeFileSync(path.join(dir, "dev.error.txt"), "psql: error: timeout expired\n");
    expect((await parity()).readParityInputs(dir)).toEqual({
      files: "20261128000001\r\n",
      reference: "migration 20261128000001\n",
      dev: null,
      devError: "psql: error: timeout expired\n",
    });
  });

  test("an empty file reads as \"\", not null", async () => {
    for (const f of ["files.txt", "reference.txt", "dev.txt"]) writeFileSync(path.join(dir, f), "");
    expect((await parity()).readParityInputs(dir)).toEqual({ files: "", reference: "", dev: "", devError: null });
  });

  test("a missing folder: every input null, and compareParity names all three files", async () => {
    const mod = await parity();
    const missing = path.join(dir, "no-such-folder");
    const inputs = mod.readParityInputs(missing);
    expect(inputs).toEqual({ files: null, reference: null, dev: null, devError: null });
    const { rows } = mod.compareParity(inputs);
    expect(rows.map((r) => r.message)).toEqual(Array(3).fill("files.txt is missing\nreference.txt is missing\ndev.txt is missing"));
  });

  test("end to end on a folder: matching files pass all three rows", async () => {
    mkdirSync(dir, { recursive: true });
    const b = base();
    writeFileSync(path.join(dir, "files.txt"), b.files!);
    writeFileSync(path.join(dir, "reference.txt"), b.reference!);
    writeFileSync(path.join(dir, "dev.txt"), b.dev!);
    const mod = await parity();
    expect(mod.compareParity(mod.readParityInputs(dir)).rows.map((r) => r.pass)).toEqual([true, true, true]);
  });
});
