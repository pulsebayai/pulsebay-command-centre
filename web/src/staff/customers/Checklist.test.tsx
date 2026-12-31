// 17: the Onboarding card on the customer page and everything it opens (FR-1 to FR-9; AC-3, AC-5, AC-5a, AC-6, AC-8, AC-10,
// AC-11, AC-13, AC-15). The rules themselves are proven in tests/onboarding.sql; here the screens. Everything is made up.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://checklist-fake.example.test", S3 = "https://s3-fake.example.test/";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://checklist-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import CustomerPage from "./CustomerPage";
import { addDays, fmtDate, todayIST } from "../../shared/format";
import { CUST, ENT, LOCATIONS, MAIN, checklistRow, contactRow, customerRow, documentRow, doneRow, entityRow, onboardingRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, STAFF_TWO, SUPER_A, SUPER_B, approvalRow, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

configure({ asyncUtilTimeout: 4000 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ENT2 = uid(14102), OTHER = uid(14205);
const PVT = entityRow({ company_type: "private_limited", legal_name: "E2E Zeta Private Limited" });
const SIGNER = contactRow({ roles: ["spoc", "signatory"], entity_id: ENT, signs_since: "2026-12-29T05:00:00+00:00" });
const NUMBERED = customerRow({ customer_no: "PBC-00042", state: "customer" });
const VERIFIED = onboardingRow({ state: "verified", open_items: 0, verified_at: "2026-12-30T05:00:00+00:00", verified_by_name: SUPER_A.full_name });
type Opts = { items?: FakeRow[]; onboarding?: FakeRow; customer?: FakeRow; entities?: FakeRow[]; contacts?: FakeRow[]; docs?: FakeRow[]; references?: FakeRow[]; approvals?: FakeRow[]; events?: FakeRow[];
  who?: "staff" | "verifier" | "super"; mode?: string; fail?: string; save?: (fn: string) => FakeAnswer };
function page(o: Opts = {}) {
  const down = { broken: o.fail };
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { customer_overview: [o.customer ?? customerRow()], legal_entities: o.entities ?? [PVT], customer_contacts: o.contacts ?? [SIGNER], lead_customers: [], leads: [], business_events: o.events ?? [],
      staff_users: PEOPLE as unknown as FakeRow[], locations: LOCATIONS, document_overview: o.docs ?? [], document_access: [], settings: [{ key: "files_mode", value: o.mode ?? "test" }],
      customer_checklist: o.items ?? [], customer_onboarding: o.customer?.state === "closed" ? [] : [o.onboarding ?? onboardingRow()], customer_references: o.references ?? [], approval_overview: o.approvals ?? [] },
    fail: (r) => (r.path === `/rest/v1/${down.broken}` ? { status: 500, body: { message: "E2E down" } } : undefined),
    rpc: (fn): FakeAnswer => (fn === "files_available" ? { status: 200, body: true } : fn === "find_duplicate_customers" ? { status: 200, body: [] } : o.save?.(fn) ?? { status: 200, body: null }),
  });
  const asked: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(S3)) return new Response(null, { status: 204 });
    if (url === `${SUPABASE_URL}/functions/v1/files`) {
      const a = JSON.parse(String(init?.body)) as Record<string, unknown>;
      asked.push(a);
      return new Response(JSON.stringify(a.action === "start" ? { id: uid(16099), url: S3, fields: { key: "incoming/x" } } : { state: "accepting" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return fake.fetch(input, init);
  });
  renderSignedIn(<CustomerPage />, { me: o.who === "super" ? SUPER_A : STAFF, verifier: o.who === "verifier", route: "/customers/:id", path: `/customers/${CUST}` });
  return { down, sent: (fn: string) => fake.requests.filter((r) => r.path === `/rest/v1/rpc/${fn}`).map((r) => r.body), asked: (action: string) => asked.filter((a) => a.action === action) };
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
const region = async (name: string) => within(await screen.findByRole("region", { name }));
const card = () => region("Onboarding");
const row = async (item: string) => (await (await card()).findByText(item)).closest("li") as HTMLElement;
const dialog = () => within(screen.getByRole("dialog"));
const btn = (name: string | RegExp) => dialog().getByRole("button", { name }) as HTMLButtonElement;
const box = (name: RegExp) => dialog().getByRole("textbox", { name });
const PDF = new File(["%PDF-1.7 SPECIMEN, NOT A REAL DOCUMENT"], "E2E made up.pdf", { type: "application/pdf" });
const choose = () => act(async () => { fireEvent.change(dialog().getByLabelText(/^File/), { target: { files: [PDF] } }); });

describe("the card (AC-15)", () => {
  it("each item says what it is, whose, how far it is and why, in words", async () => {
    page({ items: [doneRow(2, "company_details"), doneRow(3, "incorporation"), checklistRow(4, "entity_pan", { status: "rejected", reason: "E2E blurred" }), checklistRow(7, "signatory_id", { contact_id: MAIN, status: "uploaded" }),
      checklistRow(8, "signing_authority"), checklistRow(11, "gst", { need: "optional", is_open: false }), doneRow(12, "udyam", { need: "after", status: "after_registration" })], onboarding: onboardingRow({ state: "needs_correction", open_items: 3 }) });
    const c = await card();
    await c.findByText("Needs correction");
    for (const [item, ...words] of [["Company details", "Filled in"], ["Incorporation certificate", "Verified"], ["Company PAN", "Rejected", "E2E blurred"], ["Signatory's ID", "Uploaded", "E2E Zeta Person"], ["Signing authority", "Pending"],
      ["GST certificate", "Optional"], ["Udyam certificate", "After registration"]]) for (const w of words) expect(textOf(await row(item)), item).toContain(w);
    expect(textOf(await row("GST certificate"))).not.toContain("Pending");
  });
  it("two companies each have their own list", async () => {
    page({ entities: [PVT, entityRow({ id: ENT2, is_main: false, trade_name: "E2E Second" })], items: [doneRow(3, "incorporation"), checklistRow(1, "company_type", { entity_id: ENT2 })] });
    const c = await card();
    await c.findByRole("heading", { name: "E2E Second" });
    c.getByRole("heading", { name: "E2E Zeta Private Limited" });
  });
  it("an exception says who promised it and by when, and one that is late says so", async () => {
    page({ customer: NUMBERED, onboarding: onboardingRow({ ...VERIFIED, state: "verified_exceptions" }), items: [
      checklistRow(4, "entity_pan", { numbered: true, exception_id: uid(1), exception_reason: "E2E on its way", responsible_id: STAFF_TWO.user_id, exception_due_on: addDays(todayIST(), 3) }),
      checklistRow(8, "signing_authority", { numbered: true, exception_id: uid(2), exception_reason: "E2E board meets", responsible_id: STAFF_TWO.user_id, exception_due_on: addDays(todayIST(), -1) })] });
    await waitFor(async () => expect(textOf(await row("Company PAN"))).toContain(`Exception until ${fmtDate(addDays(todayIST(), 3))}, ${STAFF_TWO.full_name}: E2E on its way`));
    expect(textOf(await row("Company PAN"))).not.toContain("Overdue");
    expect(textOf(await row("Signing authority"))).toContain("Overdue");
  });
  it("verified: who, when and nothing more to do; the list folds away", async () => {
    page({ customer: NUMBERED, onboarding: VERIFIED, items: [doneRow(3, "incorporation", { numbered: true })] });
    const c = await card();
    await c.findByText(`Verified by ${SUPER_A.full_name} on ${fmtDate("2026-12-30")}.`);
    expect(c.getByText("Show the checklist").closest("details")!.open).toBe(false);
    for (const n of [/^Verify/, /exception/]) expect(c.queryByRole("button", { name: n })).toBeNull();
  });
  it("a customer whose company type isn't known yet: that comes first", async () => {
    page({ entities: [entityRow()], items: [checklistRow(1, "company_type")], onboarding: onboardingRow({ state: "not_started" }) });
    await (await card()).findByText("Set the company type first.");
    await click((await card()).getByRole("button", { name: "Fill in Company type" }));
    screen.getByRole("dialog", { name: "Edit company" });
  });
  it("a failed read spoils only this card, and can be tried again", async () => {
    const { down } = page({ items: [checklistRow(3, "incorporation")], fail: "customer_checklist" });
    const c = await card();
    await c.findByText("Couldn't load the checklist.");
    await region("Contacts");
    down.broken = undefined;
    await click(c.getByRole("button", { name: "Try again" }));
    await row("Incorporation certificate");
  });
  it("a closed customer has no onboarding", async () => {
    page({ customer: customerRow({ state: "closed", closed_at: "2026-12-30T05:00:00+00:00", closed_reason: "E2E" }) });
    await region("Contacts");
    expect(screen.queryByRole("region", { name: "Onboarding" })).toBeNull();
  });
});

describe("adding a paper from the list (AC-5, AC-5a)", () => {
  const ID = [checklistRow(7, "signatory_id", { contact_id: MAIN })];
  const add = async (name: string) => { await click(await (await card()).findByRole("button", { name })); };
  it("someone's ID: which kind, and that they gave it; Aadhaar is last", async () => {
    const { asked } = page({ items: ID });
    await add("Add Signatory's ID of E2E Zeta Person");
    dialog().getByText("Any one of these will do.");
    expect(within(dialog().getByRole("group", { name: "Which ID is it?" })).getAllByRole("button").map(textOf)).toEqual(["Passport", "Voter ID", "Driving licence", "Masked Aadhaar"]);
    await choose();
    await click(btn("Passport"));
    expect(btn("Add").disabled).toBe(true);
    expect(dialog().queryByRole("checkbox", { name: /last 4 digits/ })).toBeNull();
    await click(dialog().getByRole("checkbox", { name: "E2E Zeta Person gave this to us for this purpose." }));
    await click(btn("Add"));
    await waitFor(() => expect(asked("start")).toEqual([{ action: "start", customer: CUST, entity: ENT, kind: "signatory_id", replaces: null, file_name: "E2E made up.pdf", type: "application/pdf", size: PDF.size, contact: MAIN, id_kind: "passport", given: true, masked: false }]));
  });
  it("a masked Aadhaar needs a second tick, and says what to do with an unmasked one", async () => {
    const { asked } = page({ items: ID });
    await add("Add Signatory's ID of E2E Zeta Person");
    await choose();
    await click(btn("Masked Aadhaar"));
    dialog().getByText(/ask for a masked copy or another ID, and delete the email it came with/i);
    await click(dialog().getByRole("checkbox", { name: /gave this to us/ }));
    expect(btn("Add").disabled).toBe(true);
    await click(dialog().getByRole("checkbox", { name: "This copy is masked: only the last 4 digits show." }));
    // The tick belongs to Aadhaar alone
    await click(btn("Voter ID"));
    await click(btn("Masked Aadhaar"));
    expect(btn("Add").disabled).toBe(true);
    await click(dialog().getByRole("checkbox", { name: "This copy is masked: only the last 4 digits show." }));
    await click(btn("Add"));
    await waitFor(() => expect(asked("start")[0]).toMatchObject({ id_kind: "masked_aadhaar", given: true, masked: true }));
  });
  it("a paper that needs a person asks which one, among those who sign for this company", async () => {
    const { asked } = page({ entities: [entityRow({ company_type: "llp" })], items: [checklistRow(9, "address_proof")], contacts: [SIGNER, contactRow({ id: OTHER, name: "E2E Second Signer", roles: ["signatory"], entity_id: ENT }),
      contactRow({ id: uid(14206), name: "E2E Finance", roles: ["finance"] }), contactRow({ id: uid(14207), name: "E2E Gone", roles: ["signatory"], entity_id: ENT, left_on: "2026-12-30" })] });
    await add("Add Address proof");
    const who = dialog().getByRole("combobox", { name: /^Whose is it/ });
    expect(within(who).getAllByRole("option").map(textOf)).toEqual(["Pick someone", "E2E Zeta Person", "E2E Second Signer"]);
    await type(who, OTHER);
    await choose();
    await click(dialog().getByRole("checkbox", { name: "E2E Second Signer gave this to us for this purpose." }));
    await click(btn("Add"));
    await waitFor(() => expect(asked("start")[0]).toMatchObject({ kind: "address_proof", contact: OTHER, id_kind: null, given: true, masked: false }));
  });
  it("a company paper asks nothing about people, and replaces the one that was turned down", async () => {
    const { asked } = page({ items: [checklistRow(3, "incorporation", { status: "rejected", reason: "E2E" })], docs: [documentRow(1, { kind: "incorporation", state: "rejected", is_latest: false })] });
    await add("Add Incorporation certificate");
    expect(dialog().queryByRole("checkbox")).toBeNull();
    await choose();
    await click(btn("Add"));
    await waitFor(() => expect(asked("start")).toEqual([{ action: "start", customer: CUST, entity: ENT, kind: "incorporation", replaces: uid(16001), file_name: "E2E made up.pdf", type: "application/pdf", size: PDF.size }]));
  });
  it("nobody named yet: the way to add a signatory instead", async () => {
    page({ contacts: [contactRow()], items: [checklistRow(7, "signatory_id")] });
    expect(textOf(await row("Signatory's ID"))).toContain("Nobody named yet");
    await add("Add a signatory");
    expect((dialog().getByRole("checkbox", { name: "Authorised signatory" }) as HTMLInputElement).checked).toBe(true);
  });
  it("files switched off: nothing to add", async () => {
    page({ items: ID, mode: "off" });
    await row("Signatory's ID");
    await waitFor(async () => expect((await region("Documents")).getByText("Documents can't be added yet.")).toBeTruthy());
    expect((await card()).queryByRole("button", { name: /^Add/ })).toBeNull();
  });
});

describe("reviewing a person's paper (AC-5, AC-5a)", () => {
  const paper = (over: FakeRow) => documentRow(1, { kind: "signatory_id", area: "identity", contact_id: MAIN, id_kind: "passport", ...over });
  const accept = async (over: FakeRow = {}) => {
    const p = page({ docs: [paper(over)], who: "verifier" });
    await click(await (await region("Documents")).findByRole("button", { name: "Accept Signatory's ID of E2E Zeta Person" }));
    return p;
  };
  it("it is listed with whose it is and which kind", async () => {
    page({ docs: [paper({ state: "accepted", expires_on: "2030-01-31", name_matched: true })] });
    const d = await region("Documents");
    await d.findByText("Signatory's ID of E2E Zeta Person");
    d.getByText(/Passport/); d.getByText(/Valid until 31 Jan 2030/);
  });
  it("a passport: the name matches, and when it expires", async () => {
    const { asked } = await accept();
    expect(btn("Accept").disabled).toBe(true);
    await click(dialog().getByRole("checkbox", { name: "The name on it matches E2E Zeta Person." }));
    expect(btn("Accept").disabled).toBe(true);
    await type(dialog().getByLabelText(/^Expires on/), "2030-01-31");
    expect(dialog().queryByRole("checkbox", { name: /last 4 digits/ })).toBeNull();
    await click(btn("Accept"));
    await waitFor(() => expect(asked("accept")).toEqual([{ action: "accept", id: uid(16001), name_matches: true, expires_on: "2030-01-31", masked: false }]));
  });
  it("one that has expired can't be accepted", async () => {
    await accept();
    await click(dialog().getByRole("checkbox"));
    await type(dialog().getByLabelText(/^Expires on/), addDays(todayIST(), -1));
    dialog().getByText("This has expired. Reject it and ask for a valid one.");
    expect(btn("Accept").disabled).toBe(true);
    await type(dialog().getByLabelText(/^Expires on/), todayIST());
    expect(btn("Accept").disabled).toBe(false);
  });
  it("a masked Aadhaar: the verifier's own tick, no expiry date", async () => {
    const { asked } = await accept({ id_kind: "masked_aadhaar" });
    expect(dialog().queryByLabelText(/^Expires on/)).toBeNull();
    await click(dialog().getByRole("checkbox", { name: /The name on it matches/ }));
    expect(btn("Accept").disabled).toBe(true);
    await click(dialog().getByRole("checkbox", { name: "I checked that only the last 4 digits show." }));
    await click(btn("Accept"));
    await waitFor(() => expect(asked("accept")[0]).toMatchObject({ name_matches: true, expires_on: null, masked: true }));
  });
  it("rejecting any paper: a ready-made reason for a full Aadhaar number", async () => {
    const { asked } = page({ docs: [documentRow(1)], who: "verifier" });
    await click(await (await region("Documents")).findByRole("button", { name: "Reject GST certificate" }));
    await click(btn("It shows a full Aadhaar number"));
    dialog().getByText(/Ask for a masked copy or another ID, and delete the email it came with/);
    await click(btn("Reject"));
    await waitFor(() => expect(asked("reject")).toEqual([{ action: "reject", id: uid(16001), reason: "It shows a full Aadhaar number" }]));
  });
});

describe("not applicable, asked for, and the registration desk (AC-3, FR-3)", () => {
  it("only a verifier can say that something isn't applicable, with a reason", async () => {
    page({ items: [checklistRow(8, "signing_authority")] });
    await row("Signing authority");
    expect((await card()).queryByRole("button", { name: /not applicable/ })).toBeNull();
    cleanup();
    const { sent } = page({ items: [checklistRow(8, "signing_authority")], who: "verifier" });
    await click(await (await card()).findByRole("button", { name: "Mark Signing authority as not applicable" }));
    expect(btn("Mark as not applicable").disabled).toBe(true);
    await type(box(/^Reason/), "E2E sole director");
    await click(btn("Mark as not applicable"));
    await waitFor(() => expect(sent("mark_checklist_item")).toEqual([{ p_entity: ENT, p_contact: null, p_item: "signing_authority", p_mark: "not_applicable", p_reason: "E2E sole director" }]));
  });
  it("it can be undone until there is a number", async () => {
    const na = doneRow(8, "signing_authority", { status: "not_applicable", na_id: uid(5), reason: "E2E sole director" });
    const { sent } = page({ items: [na], who: "verifier" });
    expect(textOf(await row("Signing authority"))).toContain("Not applicable");
    await click((await card()).getByRole("button", { name: "Undo not applicable: Signing authority" }));
    await waitFor(() => expect(sent("undo_checklist_mark")).toEqual([{ p_mark: uid(5) }]));
    cleanup();
    page({ items: [{ ...na, numbered: true }], who: "verifier", customer: NUMBERED, onboarding: VERIFIED });
    await row("Signing authority");
    expect((await card()).queryByRole("button", { name: /^Undo/ })).toBeNull();
  });
  it("one more item can be asked for, only what isn't on the list; and it can be taken back", async () => {
    const { sent } = page({ items: [checklistRow(9, "address_proof", { asked_id: uid(6), asked_reason: "E2E big deal" })] });
    expect(textOf(await row("Address proof"))).toContain("Asked for: E2E big deal");
    await click((await card()).getByRole("button", { name: "Ask for one more item" }));
    expect(within(dialog().getByRole("combobox", { name: /^What/ })).getAllByRole("option").map(textOf)).toEqual(["Local reference contact"]);
    await type(box(/^Reason/), "E2E unknown client");
    await click(btn("Ask for it"));
    await waitFor(() => expect(sent("mark_checklist_item")).toEqual([{ p_entity: ENT, p_contact: null, p_item: "reference", p_mark: "asked_for", p_reason: "E2E unknown client" }]));
    await click((await card()).getByRole("button", { name: "Stop asking for Address proof" }));
    await waitFor(() => expect(sent("undo_checklist_mark")).toEqual([{ p_mark: uid(6) }]));
  });
  it("the registration desk: what the proposal says can be changed, with a reason", async () => {
    const { sent } = page({ items: [checklistRow(3, "incorporation")] });
    await (await card()).findByText("Not taking a registration desk.");
    await click((await card()).getByRole("button", { name: "Change registration desk" }));
    await type(box(/^Reason/), "E2E they added one");
    await click(btn("They are taking one"));
    await waitFor(() => expect(sent("set_registration_desk")).toEqual([{ p_customer: CUST, p_desk: true, p_reason: "E2E they added one" }]));
  });
});

describe("local references (FR-11)", () => {
  it("added from the list, shown to staff, and changed", async () => {
    const { sent } = page({ items: [checklistRow(10, "reference")] });
    await click(await (await card()).findByRole("button", { name: "Add Local reference contact" }));
    await type(box(/^Name/), "E2E Ref Person"); await type(box(/^How they know/), "E2E old landlord");
    expect(btn("Add").disabled).toBe(true);
    await type(box(/^Mobile/), "91111 00009");
    await click(btn("Add"));
    await waitFor(() => expect(sent("save_customer_reference")).toEqual([{ p_id: null, p_customer: CUST, p: { name: "E2E Ref Person", relation: "E2E old landlord", mobile: "91111 00009" } }]));
    cleanup();
    const again = page({ items: [doneRow(10, "reference")], references: [{ id: uid(8), customer_id: CUST, name: "E2E Ref Person", relation: "E2E old landlord", mobile: "91111 00009" }] });
    await waitFor(async () => { for (const t of ["E2E Ref Person", "E2E old landlord", "91111 00009"]) expect(textOf(await row("Local reference contact"))).toContain(t); });
    await click((await card()).getByRole("button", { name: "Edit reference E2E Ref Person" }));
    await type(box(/^Mobile/), "91111 00010");
    await click(btn("Save"));
    await waitFor(() => expect(again.sent("save_customer_reference")).toMatchObject([{ p_id: uid(8), p: { mobile: "91111 00010" } }]));
  });
});

describe("verifying (AC-6)", () => {
  const READY = { items: [doneRow(3, "incorporation"), doneRow(8, "signing_authority", { status: "not_applicable", na_id: uid(5), reason: "E2E" })], onboarding: onboardingRow({ state: "ready", open_items: 0 }) };
  it("offered to a verifier only, once nothing is open", async () => {
    page(READY);
    await (await card()).findByText("Waiting for a KYC verifier or a super admin to verify this customer.");
    expect((await card()).queryByRole("button", { name: /^Verify/ })).toBeNull();
    cleanup();
    page({ items: [checklistRow(3, "incorporation")], who: "verifier" });
    await row("Incorporation certificate");
    expect((await card()).queryByRole("button", { name: /^Verify/ })).toBeNull();
    cleanup();
    const { sent } = page({ ...READY, who: "verifier", save: (fn) => ({ status: 200, body: fn === "verify_customer" ? "PBC-00007" : null }) });
    await click(await (await card()).findByRole("button", { name: "Verify and issue the number" }));
    dialog().getByText(/The number can't be taken back/); dialog().getByText(/1 item is marked as not applicable/);
    await click(btn("Verify and issue the number"));
    await waitFor(() => expect(sent("verify_customer")).toEqual([{ p_customer: CUST }]));
    await screen.findByText("Verified. The number is PBC-00007.");
  });
  it("a refusal is shown, and the sheet stays", async () => {
    page({ ...READY, who: "super", save: () => ({ status: 400, body: { message: "Something on the checklist is still open.", hint: "checklist_open" } }) });
    await click(await (await card()).findByRole("button", { name: "Verify and issue the number" }));
    await click(btn("Verify and issue the number"));
    await dialog().findByText("Something on the checklist is still open.");
  });
});

describe("exceptions (AC-8)", () => {
  const OPEN = [doneRow(3, "incorporation"), checklistRow(4, "entity_pan"), checklistRow(7, "signatory_id", { contact_id: MAIN, status: "uploaded" }), checklistRow(11, "gst", { need: "optional", is_open: false })];
  it("asks for every open item: a reason each, who and by when", async () => {
    const { sent } = page({ items: OPEN });
    await click(await (await card()).findByRole("button", { name: "Ask for an exception" }));
    const groups = dialog().getAllByRole("group");
    expect(groups.map((g) => textOf(g.querySelector("legend") as HTMLElement))).toEqual(["Company PAN", "Signatory's ID of E2E Zeta Person"]);
    expect(btn("Send for approval").disabled).toBe(true);
    const day = addDays(todayIST(), 14);
    for (const [n, g] of groups.entries()) {
      await type(within(g).getByRole("textbox", { name: /^Reason/ }), `E2E reason ${n}`);
      await type(within(g).getByRole("combobox", { name: /^Who gets it/ }), STAFF_TWO.user_id);
      await type(within(g).getByLabelText(/^By when/), day);
    }
    await type(within(groups[0]).getByLabelText(/^By when/), addDays(todayIST(), 91));
    expect(btn("Send for approval").disabled).toBe(true);
    await type(within(groups[0]).getByLabelText(/^By when/), day);
    await click(btn("Send for approval"));
    const item = (over: FakeRow) => ({ entity_id: ENT, contact_id: null, responsible_id: STAFF_TWO.user_id, due_on: day, ...over });
    await waitFor(() => expect(sent("request_kyc_exceptions")).toEqual([{ p_customer: CUST, p_items: [item({ item: "entity_pan", reason: "E2E reason 0" }), item({ item: "signatory_id", contact_id: MAIN, reason: "E2E reason 1" })] }]));
  });
  it("not before each company has a type and a signatory", async () => {
    page({ items: [checklistRow(1, "company_type")], entities: [entityRow()] });
    await (await card()).findByText("Set the company type first.");
    expect((await card()).queryByRole("button", { name: "Ask for an exception" })).toBeNull();
    cleanup();
    page({ items: [checklistRow(7, "signatory_id")], contacts: [contactRow()] });
    await row("Signatory's ID");
    expect((await card()).queryByRole("button", { name: "Ask for an exception" })).toBeNull();
  });
  const request = (over: FakeRow = {}) => approvalRow(1, { type: "kyc_exception", lead_id: null, lead_ref: null, target_type: "customer", target_id: CUST, extend_until: null, terms: { items: [] }, ...over });
  it("while one waits: who asked, a way to withdraw it, and no second one", async () => {
    const { sent } = page({ items: OPEN, approvals: [request()] });
    await (await card()).findByText(new RegExp(`${STAFF.full_name} asked for an exception`));
    expect((await card()).queryByRole("button", { name: "Ask for an exception" })).toBeNull();
    await click((await card()).getByRole("button", { name: "Withdraw the request" }));
    dialog().getByText(/The request to give this customer its number closes without a decision/);
    await type(box(/^Why/), "E2E papers came");
    await click(btn("Withdraw request"));
    await waitFor(() => expect(sent("withdraw_approval")).toEqual([{ p_request: uid(7001), p_reason: "E2E papers came" }]));
  });
  it("after a no: who, why, and it can be asked again", async () => {
    page({ items: OPEN, approvals: [request({ status: "rejected", decision: "rejected", decider_name: SUPER_B.full_name, decision_reason: "E2E get the ID first", decided_at: "2026-12-30T05:00:00+00:00" })] });
    await (await card()).findByText(new RegExp(`${SUPER_B.full_name} rejected an exception.*E2E get the ID first`));
    (await card()).getByRole("button", { name: "Ask for an exception" });
  });
  it("a super admin can move the date", async () => {
    const items = [checklistRow(4, "entity_pan", { numbered: true, exception_id: uid(1), exception_reason: "E2E", responsible_id: STAFF_TWO.user_id, exception_due_on: addDays(todayIST(), -1) })];
    const o = { customer: NUMBERED, onboarding: onboardingRow({ ...VERIFIED, state: "verified_exceptions" }), items };
    page(o);
    await row("Company PAN");
    expect((await card()).queryByRole("button", { name: /new date/ })).toBeNull();
    cleanup();
    const { sent } = page({ ...o, who: "super" });
    await click(await (await card()).findByRole("button", { name: "Give Company PAN a new date" }));
    await type(dialog().getByLabelText(/^New date/), addDays(todayIST(), 5));
    await type(box(/^Reason/), "E2E one more week");
    await click(btn("Save"));
    await waitFor(() => expect(sent("move_exception_date")).toEqual([{ p_exception: uid(1), p_due_on: addDays(todayIST(), 5), p_reason: "E2E one more week" }]));
  });
});

describe("after the number (AC-10)", () => {
  it("a new signatory isn't verified yet, the old one is; the number stays", async () => {
    page({ customer: NUMBERED, onboarding: VERIFIED, contacts: [SIGNER, contactRow({ id: OTHER, name: "E2E New Signer", roles: ["signatory"], entity_id: ENT, signs_since: "2026-12-31T05:00:00+00:00" })],
      items: [doneRow(7, "signatory_id", { contact_id: MAIN, numbered: true }), checklistRow(7, "signatory_id", { contact_id: OTHER, numbered: true }), checklistRow(8, "signing_authority", { numbered: true })] });
    const c = await region("Contacts");
    await waitFor(() => expect(textOf(c.getByText("E2E New Signer").closest("li") as HTMLElement)).toContain("Not verified yet"));
    expect(textOf(c.getByText("E2E Zeta Person").closest("li") as HTMLElement)).not.toContain("Not verified yet");
    expect(textOf(await row("Signing authority"))).toContain("Still needed");
    screen.getByText("PBC-00042");
  });
  it("their ID was accepted, but not the signing authority: still not verified", async () => {
    page({ customer: NUMBERED, onboarding: VERIFIED, contacts: [contactRow(), contactRow({ id: OTHER, name: "E2E New Signer", roles: ["signatory"], entity_id: ENT, signs_since: "2026-12-31T05:00:00+00:00" })],
      items: [doneRow(7, "signatory_id", { contact_id: OTHER, numbered: true }), checklistRow(8, "signing_authority", { numbered: true })] });
    const c = await region("Contacts");
    await waitFor(() => expect(textOf(c.getByText("E2E New Signer").closest("li") as HTMLElement)).toContain("Not verified yet"));
  });
  it("a company to be registered has promoters, others don't", async () => {
    const { sent } = page({ entities: [entityRow({ company_type: "to_be_registered", proposed_name: "E2E Soon" })], contacts: [contactRow()] });
    await click(await (await region("Contacts")).findByRole("button", { name: "Edit E2E Zeta Person" }));
    await click(dialog().getByRole("checkbox", { name: "Promoter" }));
    await click(btn("Save"));
    await waitFor(() => expect(sent("save_customer_contact")[0]).toMatchObject({ p: { roles: ["spoc", "promoter"], entity_id: ENT } }));
    cleanup();
    page();
    await click(await (await region("Contacts")).findByRole("button", { name: "Edit E2E Zeta Person" }));
    expect(dialog().queryByRole("checkbox", { name: "Promoter" })).toBeNull();
  });
  it("still waiting for the registration: checked, and the next reminder starts again", async () => {
    const { sent } = page({ entities: [entityRow({ company_type: "to_be_registered", registration_checked_on: "2026-12-30" })], onboarding: onboardingRow({ registration_pending: true }) });
    await (await card()).findByText("Registration pending");
    const c = await region("Companies");
    await c.findByText(/Last checked on 30 Dec 2026/);
    await click(c.getByRole("button", { name: "Registration checked, still waiting" }));
    await waitFor(() => expect(sent("onboarding_checked")).toEqual([{ p_entity: ENT, p_what: "registration" }]));
  });
});

describe("Pondicherry GST (AC-11)", () => {
  const open = async (over: FakeRow = {}, o: Opts = {}) => {
    const p = page({ entities: [entityRow({ company_type: "private_limited", ...over })], ...o });
    await click(await (await region("Companies")).findByRole("button", { name: "Change Pondicherry GST" }));
    return p;
  };
  it("applied asks for the ARN, obtained for the GSTIN", async () => {
    const { sent } = await open();
    const pick = dialog().getByRole("combobox", { name: /^How far is it/ });
    expect(dialog().queryByRole("textbox")).toBeNull();
    await type(pick, "applied");
    expect(btn("Save").disabled).toBe(true);
    await type(box(/^ARN/), "AA340000000000Z");
    await click(btn("Save"));
    await waitFor(() => expect(sent("set_pondy_gst")).toEqual([{ p_entity: ENT, p_status: "applied", p_arn: "AA340000000000Z", p_gstin: null }]));
    cleanup();
    const got = await open({ pondy_gst: "applied", pondy_arn: "AA340000000000Z", pondy_checked_on: "2026-12-30" });
    await type(dialog().getByRole("combobox"), "obtained");
    await type(box(/^GSTIN/), "34ZZZZZ0000Z1Z5");
    await click(btn("Save"));
    await waitFor(() => expect(got.sent("set_pondy_gst")).toEqual([{ p_entity: ENT, p_status: "obtained", p_arn: "AA340000000000Z", p_gstin: "34ZZZZZ0000Z1Z5" }]));
  });
  it("another state's number is refused in the database's words", async () => {
    await open({ pondy_gst: "to_apply", pondy_checked_on: "2026-12-30" }, { save: () => ({ status: 400, body: { message: "That GSTIN is for another state. A Pondicherry GSTIN starts with 34.", hint: "gstin_other_state" } }) });
    await type(dialog().getByRole("combobox"), "obtained");
    await type(box(/^GSTIN/), "33ZZZZZ0000Z1Z5");
    await click(btn("Save"));
    await dialog().findByText(/starts with 34/);
  });
  it("still waiting: checked today", async () => {
    const { sent } = page({ entities: [entityRow({ pondy_gst: "applied", pondy_arn: "AA340000000000Z", pondy_checked_on: "2026-12-30" })] });
    const c = await region("Companies");
    await c.findByText(/Applied, ARN AA340000000000Z/);
    await click(c.getByRole("button", { name: "Pondicherry GST checked, still waiting" }));
    await waitFor(() => expect(sent("onboarding_checked")).toEqual([{ p_entity: ENT, p_what: "gst" }]));
  });
});

const event = (n: number, t: string, data: Record<string, unknown> = {}, over: FakeRow = {}): FakeRow => ({ id: n, customer_id: CUST, at: `2026-12-30T0${n}:00:00+00:00`, type: t, record_id: ENT, actor: STAFF.user_id, data, ...over });
it("the history says what was decided about an exception (review N2)", async () => {
  page({ events: [event(2, "APPROVAL_APPROVED", { type: "kyc_exception" }), event(1, "APPROVAL_REJECTED", { type: "kyc_exception" })] });
  const h = within(await screen.findByRole("region", { name: "History" }));
  await waitFor(() => expect(h.getAllByRole("listitem").map((li) => textOf(li).split(" · ")[0])).toEqual(["The exception was approved", "The exception was rejected"]));
});

it("the history says that an accepted document was removed (FR-4b)", async () => {
  page({ events: [event(1, "DOCUMENT_REMOVED", { kind: "signatory_id", version: "2" })] });
  const h = within(await screen.findByRole("region", { name: "History" }));
  await waitFor(() => expect(textOf(h.getByRole("listitem"))).toContain("Accepted document removed: Signatory's ID, version 2"));
});

it("the history says what happened, in words", async () => {
  page({ events: [event(5, "CUSTOMER_VERIFIED", { customer_no: "PBC-00007", with_exceptions: true }), event(4, "APPROVAL_CLOSED", { type: "kyc_exception" }), event(3, "CHECKLIST_MARK_UNDONE", { item: "reference", mark: "asked_for" }),
    event(2, "CHECKLIST_MARKED", { item: "signing_authority", mark: "not_applicable" }), event(1, "CHECKLIST_MARKED", { item: "reference", mark: "asked_for" })] });
  const h = await region("History");
  await waitFor(() => expect(h.getAllByRole("listitem").map((li) => textOf(li).split(" · ")[0])).toEqual(["Verified with exceptions: the number PBC-00007 was issued", "The request for an exception was closed", "No longer asked for: Local reference contact",
    "Marked as not applicable: Signing authority", "Asked for: Local reference contact"]));
});
