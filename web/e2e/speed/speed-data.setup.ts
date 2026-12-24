// Project `speed-data`: spec 00b FR-6 "Data, created once". Defined only when E2E_TARGET=dev
// (playwright.config.ts); depends on `auth`, and `hosted` depends on it. Node only (no
// browser). Tester-owned.
//
// 1. Reads the existing speed leads with the service key (`leads` where owner_id is the speed
//    fixture and company like "E2E Speed Co %", with each lead's lead_activities count).
// 2. For each missing number n in 0001…2000 (helpers/speed.ts missingNumbers), calls
//    create_lead with the staff fixture's saved token, so require(), the duplicate check,
//    log_event and the audit trigger all run. No mobile; p_duplicates_checked false.
// 3. For each speed lead with no activity, calls log_lead_activity(lead, "call", "no_answer",
//    "Speed data", <its next_followup>) with the staff token. A lead whose next_followup has
//    already passed (a run finishing an earlier day's part-way set) gets null instead, which
//    keeps its date: log_lead_activity refuses a past date.
// 4. Concurrency 4. Resumable: a run that stops part-way is finished by the next, and a
//    complete set costs one read (step 1) and no write.
//
// The lookups that service_role can't read on hosted projects (ref_items, services,
// today_ist(); migration 20261208000007) use the staff token too. Made-up data only:
// "Speed Lead <n>", "E2E Speed Co <n>", speed-<n>@example.test. The leads are never purged
// (append-only history); the run-scope teardown passes them by the FR-6 speed-lead rule.
import { expect, test as setup } from "@playwright/test";
import { fixtureUsers } from "../fixtures/users";
import { e2eTarget, isHostedTarget } from "../helpers/env";
import { rest, rpcAs, savedAccessToken } from "../helpers/rest";
import { service } from "../helpers/service";
import { missingNumbers, SPEED_LEAD_COUNT, speedCompany, speedFollowup, speedNumber } from "../helpers/speed";

const CONCURRENCY = 4;
const PAGE = 1000;

type SpeedLead = { id: string; company: string; next_followup: string | null; activities: number };

/** Runs `work` on every item, at most `limit` at a time; the first failure stops the rest. */
async function pool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (failed === null && next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch (e) {
        failed ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed !== null) throw failed;
}

/** Step 1: every speed lead (service key), with its lead_activities count, every page. */
async function readSpeedLeads(ownerId: string): Promise<SpeedLead[]> {
  const out: SpeedLead[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await service().from("leads")
      .select("id, company, next_followup, lead_activities(count)")
      .eq("owner_id", ownerId).like("company", "E2E Speed Co %")
      .order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`Speed data: reading the speed leads failed: ${error.message}`);
    const page = (data ?? []) as unknown as { id: string; company: string; next_followup: string | null; lead_activities: { count: number }[] }[];
    for (const r of page) out.push({ id: r.id, company: r.company, next_followup: r.next_followup, activities: r.lead_activities?.[0]?.count ?? 0 });
    if (page.length < PAGE) break;
  }
  return out;
}

/** The first row's code of a staff-token REST read; HTTP 200 first. */
async function firstCode(token: string, path: string, what: string): Promise<string> {
  const res = await rest(token, path);
  expect(res.status, `GET ${what} answers 200`).toBe(200);
  const rows = res.body as { code: string }[];
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`Speed data: no ${what} found`);
  return rows[0].code;
}

setup("speed data: 2,000 speed leads, each with one activity", async () => {
  expect(isHostedTarget(e2eTarget()), "the speed data is written only on dev or staging").toBe(true);
  const token = savedAccessToken("staff");

  const owner = await service().from("staff_users").select("user_id").eq("email", fixtureUsers.speed.email).maybeSingle();
  if (owner.error) throw new Error(`Speed data: reading the speed fixture failed: ${owner.error.message}`);
  if (!owner.data) throw new Error(`Speed data: ${fixtureUsers.speed.email} has no staff_users row (the fixtures project creates it)`);
  const ownerId = String(owner.data.user_id);

  // 1. What exists.
  const before = await readSpeedLeads(ownerId);
  const missing = missingNumbers(before.map((l) => l.company));

  // 2. Create the missing leads with the staff token.
  if (missing.length > 0) {
    // FR-6: the first active lead source by sort (skipping the two that need an aggregator or
    // consultant picked, which create_lead would refuse), the first active long-term service.
    const source = await firstCode(token, "ref_items?select=code&list=eq.lead_source&active=is.true&code=not.in.(aggregator,consultant)&order=sort.asc,code.asc&limit=1", "active lead source");
    const serviceCode = await firstCode(token, "services?select=code&term=eq.long&active=is.true&order=sort.asc,code.asc&limit=1", "active long-term service");
    const today = await rpcAs<string>(token, "today_ist", {});
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today))) throw new Error(`Speed data: today_ist() returned ${JSON.stringify(today)}`);

    await pool(missing, CONCURRENCY, async (n) => {
      const nnnn = String(n).padStart(4, "0");
      await rpcAs<string>(token, "create_lead", {
        p: {
          kind: "new",
          contact_name: `Speed Lead ${nnnn}`,
          company: speedCompany(n),
          email: `speed-${nnnn}@example.test`,
          source,
          service_codes: [serviceCode],
          owner_id: ownerId,
          next_followup: speedFollowup(today, n),
        },
        p_duplicates_checked: false,
      });
    });
  }

  // 3. One activity on every speed lead that has none (including any created just now).
  const leads = missing.length > 0 ? await readSpeedLeads(ownerId) : before;
  const bare = leads.filter((l) => l.activities === 0 && speedNumber(l.company) !== null);
  if (bare.length > 0) {
    const today = await rpcAs<string>(token, "today_ist", {});
    await pool(bare, CONCURRENCY, async (l) => {
      const next = l.next_followup !== null && l.next_followup >= today ? l.next_followup : null;
      await rpcAs<string>(token, "log_lead_activity", {
        p_lead: l.id, p_kind: "call", p_outcome: "no_answer", p_note: "Speed data", p_next_followup: next,
      });
    });
  }

  // The set is complete: every number present, each with at least one activity.
  const after = missing.length > 0 || bare.length > 0 ? await readSpeedLeads(ownerId) : before;
  const speedLeads = after.filter((l) => speedNumber(l.company) !== null);
  // Test strategy "AC-6 in detail": annotate `created <a> leads, <b> activities; 2000 present`.
  setup.info().annotations.push({
    type: "detail",
    description: `created ${missing.length} leads, ${bare.length} activities; ${speedLeads.length} present`,
  });
  expect(missingNumbers(after.map((l) => l.company)), "speed lead numbers still missing").toEqual([]);
  expect(speedLeads.length, "speed leads present").toBe(SPEED_LEAD_COUNT);
  expect(speedLeads.filter((l) => l.activities === 0).length, "speed leads with no activity").toBe(0);
});
