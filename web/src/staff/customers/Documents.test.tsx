// 16: the Documents card on the customer page (FR-1 to FR-4, FR-6, FR-7; AC-13, AC-17). Every row and file is made up.
// The files function and S3 are faked at the network; what they do is proven in tests/tools/files-*.test.mjs.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const SUPABASE_URL = "https://documents-fake.example.test", S3 = "https://s3-fake.example.test/";
vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://documents-fake.example.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "dummy-anon-key-for-test");
});

import CustomerPage from "./CustomerPage";
import { CUST, ENT, LOCATIONS, NO_ONBOARDING, contactRow, customerRow, documentRow, entityRow } from "../../fixtures/customers";
import { fakePostgrest, type FakeAnswer, type FakeRow } from "../../fixtures/postgrest";
import { PEOPLE, STAFF, SUPER_A, renderSignedIn, textOf, uid } from "../../fixtures/signed-in";

configure({ asyncUtilTimeout: 4000 });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const ENT2 = uid(14102);
type Asked = Record<string, unknown> & { action: string };
type Opts = { mode?: string; docs?: FakeRow[]; access?: FakeRow[]; entities?: FakeRow[]; customer?: FakeRow; who?: "staff" | "verifier" | "super"; available?: boolean; fail?: string;
  files?: (a: Asked) => FakeAnswer; upload?: () => Response };
function page(o: Opts = {}) {
  const docs = o.docs ?? [], down = { broken: o.fail };
  const fake = fakePostgrest({
    url: SUPABASE_URL,
    tables: { customer_overview: [o.customer ?? customerRow()], legal_entities: o.entities ?? [entityRow()], customer_contacts: [contactRow()], lead_customers: [], leads: [], business_events: [],
      staff_users: PEOPLE as unknown as FakeRow[], locations: LOCATIONS, document_overview: docs, document_access: o.access ?? [], settings: [{ key: "files_mode", value: o.mode ?? "test" }], ...NO_ONBOARDING },
    fail: (r) => (r.path === `/rest/v1/${down.broken}` ? { status: 500, body: { message: "E2E down" } } : undefined),
    rpc: (fn): FakeAnswer => (fn === "files_available" ? { status: 200, body: o.available ?? true } : { status: 404, body: { message: fn } }),
  });
  const asked: Asked[] = [], uploads: { url: string; fields: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(S3)) {
      uploads.push({ url, fields: Object.fromEntries(init!.body as FormData) });
      return (o.upload ?? (() => new Response(null, { status: 204 })))();
    }
    if (url === `${SUPABASE_URL}/functions/v1/files`) {
      const a = JSON.parse(String(init?.body)) as Asked;
      asked.push(a);
      const r = o.files?.(a) ?? { status: 200, body: a.action === "start" ? { id: uid(16099), url: S3, fields: { key: "incoming/x", policy: "p" } } : { state: "review", url: "https://link.example.test/x" } };
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    }
    return fake.fetch(input, init);
  });
  renderSignedIn(<CustomerPage />, { me: o.who === "super" ? SUPER_A : STAFF, verifier: o.who === "verifier", route: "/customers/:id", path: `/customers/${CUST}` });
  return { down, docs, uploads, fake, asked: (action: string) => asked.filter((a) => a.action === action) };
}
const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const type = (el: HTMLElement, value: string) => act(async () => { fireEvent.change(el, { target: { value } }); });
const card = async () => within(await screen.findByRole("region", { name: "Documents" }));
const dialog = () => within(screen.getByRole("dialog"));
const PDF = new File(["%PDF-1.7 SPECIMEN"], "E2E made up.pdf", { type: "application/pdf" });
const choose = (file: File) => act(async () => { fireEvent.change(dialog().getByLabelText(/^File/), { target: { files: [file] } }); });

describe("the list", () => {
  it("switched off: it says so, and offers nothing (AC-13)", async () => {
    const { fake } = page({ mode: "off", who: "super" });
    const c = await card();
    await c.findByText("Documents can't be added yet.");
    expect(c.queryByRole("button")).toBeNull();
    expect(fake.requests.some((r) => r.path.endsWith("files_available"))).toBe(false);
  });
  it("empty", async () => {
    page();
    const c = await card();
    await c.findByText("No documents yet.");
    c.getByRole("button", { name: "Add a document" });
  });
  it("a failed read says so, and can be tried again", async () => {
    const { down } = page({ fail: "document_overview" });
    const c = await card();
    await c.findByText("Couldn't load the documents.");
    down.broken = undefined;
    await click(c.getByRole("button", { name: "Try again" }));
    await c.findByText("No documents yet.");
  });
  it("says what each one is, its version, who added it and when", async () => {
    page({ docs: [documentRow(1)] });
    const c = await card();
    await c.findByText("GST certificate");
    const text = textOf(c.getByRole("listitem"));
    for (const t of ["Waiting for review", "E2E file 1.pdf", "1.2 MB", `Added by ${STAFF.full_name}`, "29 Dec 2026"]) expect(text).toContain(t);
    expect(text).not.toContain("E2E Zeta Works");
  });
  it("names the company only when there is more than one", async () => {
    page({ docs: [documentRow(1, { entity_id: ENT2 })], entities: [entityRow(), entityRow({ id: ENT2, is_main: false, trade_name: "E2E Second" })] });
    const c = await card();
    await c.findByText("GST certificate");
    expect(textOf(c.getByRole("listitem"))).toContain("E2E Second");
  });
  it.each([["uploading", "Uploading"], ["scanning", "Being scanned"], ["review", "Waiting for review"], ["accepting", "Accepted, being filed"], ["accepted", "Accepted"], ["rejected", "Rejected"],
    ["infected", "Not accepted: a virus was found"], ["unreadable", "Couldn't be read"], ["unfinished", "The upload didn't finish"]])("%s reads: %s", async (state, words) => {
    page({ docs: [documentRow(1, { state })] });
    await (await card()).findByText(words);
  });
  it("a rejected one says why and by whom", async () => {
    page({ docs: [documentRow(1, { state: "rejected", is_latest: false, reject_reason: "E2E page 2 is missing", decided_by_name: SUPER_A.full_name, decided_at: "2026-12-29T06:00:00+00:00" })] });
    await (await card()).findByText(new RegExp(`E2E page 2 is missing.*${SUPER_A.full_name}`));
  });
  it("versions of one document are kept together: the one in use first, the others under it", async () => {
    const one = uid(16001);
    page({ docs: [documentRow(1, { state: "accepted" }), documentRow(2, { series_id: one, version_no: 2, replaces: one, state: "rejected", is_latest: false, reject_reason: "E2E blurred" })] });
    const c = await card();
    await c.findByText("GST certificate");
    c.getByText("Accepted");
    await click(c.getByText("Other versions (1)"));
    expect(textOf(c.getByRole("list"))).toContain("Version 2");
    c.getByText(/E2E blurred/);
  });
  it("asks how a moving one is doing, and shows the answer", async () => {
    const { docs, asked } = page({ docs: [documentRow(1, { state: "scanning" })], files: () => { docs[0] = documentRow(1); return { status: 200, body: { state: "review" } }; } });
    await (await card()).findByText("Waiting for review");
    expect(asked("status")).toEqual([{ action: "status", id: uid(16001) }]);
  });
  it("files missing from the store: says so, and nothing can be opened or decided (AC-10)", async () => {
    page({ docs: [documentRow(1)], who: "super", available: false });
    const c = await card();
    await c.findByText(/Some files are missing from the store/);
    expect(c.queryByRole("button", { name: /^Open/ })).toBeNull();
  });
  it("a closed customer keeps its list, without changes", async () => {
    page({ docs: [documentRow(1)], customer: customerRow({ state: "closed", closed_at: "2026-12-22T05:00:00+00:00", closed_reason: "E2E" }) });
    const c = await card();
    await c.findByText("GST certificate");
    expect(c.queryByRole("button", { name: /^Add/ })).toBeNull();
  });
});

describe("adding one (FR-2)", () => {
  const open = async () => { await click(await (await card()).findByRole("button", { name: "Add a document" })); };
  it("the file goes straight to the store with the form it was given, the file last", async () => {
    const { asked, uploads } = page();
    await open();
    expect((dialog().getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    await type(dialog().getByRole("combobox", { name: /^What is it/ }), "incorporation");
    await choose(PDF);
    await click(dialog().getByRole("button", { name: "Add" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(asked("start")).toEqual([{ action: "start", customer: CUST, entity: ENT, kind: "incorporation", replaces: null, file_name: "E2E made up.pdf", type: "application/pdf", size: PDF.size }]);
    expect(uploads.map((u) => [u.url, Object.keys(u.fields)])).toEqual([[S3, ["key", "policy", "file"]]]);
  });
  it.each([["another type", new File(["x"], "e2e.docx", { type: "application/msword" }), "Choose a PDF, JPG or PNG file."], ["empty", new File([], "e2e.pdf", { type: "application/pdf" }), "This file is empty."],
    ["over 10 MB", Object.defineProperty(new File(["x"], "e2e.pdf", { type: "application/pdf" }), "size", { value: 10 * 1024 * 1024 + 1 }), "This file is larger than 10 MB."]])("%s is refused before anything is sent", async (_, file, words) => {
    const { asked } = page();
    await open();
    await type(dialog().getByRole("combobox", { name: /^What is it/ }), "gst");
    await choose(file);
    dialog().getByText(words);
    expect((dialog().getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    expect(asked("start")).toEqual([]);
  });
  it("with two companies it asks which; people's papers aren't offered", async () => {
    const { asked } = page({ entities: [entityRow(), entityRow({ id: ENT2, is_main: false, trade_name: "E2E Second" })] });
    await open();
    await type(dialog().getByRole("combobox", { name: /^Company/ }), ENT2);
    const kinds = within(dialog().getByRole("combobox", { name: /^What is it/ })).getAllByRole("option").map(textOf);
    expect(kinds).toEqual(["Choose", "Incorporation certificate", "Company PAN", "GST certificate", "Udyam certificate", "Signing authority", "Other company paper"]);
    await type(dialog().getByRole("combobox", { name: /^What is it/ }), "gst");
    await choose(PDF);
    await click(dialog().getByRole("button", { name: "Add" }));
    await waitFor(() => expect(asked("start")[0]?.entity).toBe(ENT2));
  });
  it("a refusal by the database is shown, and the sheet stays", async () => {
    page({ files: () => ({ status: 403, body: { error: "A proprietor's PAN is a person's number. It can't be added yet.", code: "proprietor_pan" } }) });
    await open();
    await type(dialog().getByRole("combobox", { name: /^What is it/ }), "entity_pan");
    await choose(PDF);
    await click(dialog().getByRole("button", { name: "Add" }));
    await dialog().findByText(/A proprietor's PAN is a person's number/);
  });
  it.each([["the store refuses it", () => new Response("<Error/>", { status: 403 })], ["the connection drops", () => { throw new TypeError("Failed to fetch"); }]])("%s: it says so and can be tried again", async (_, upload) => {
    const { asked } = page({ upload });
    await open();
    await type(dialog().getByRole("combobox", { name: /^What is it/ }), "gst");
    await choose(PDF);
    await click(dialog().getByRole("button", { name: "Add" }));
    await dialog().findByText("The upload didn't go through. Check your internet and try again.");
    await click(dialog().getByRole("button", { name: "Add" }));
    await waitFor(() => expect(asked("start")).toHaveLength(2));
  });
  it("a new version keeps the kind and the company", async () => {
    const { asked } = page({ docs: [documentRow(1, { state: "accepted" })] });
    await click(await (await card()).findByRole("button", { name: "Add a new version of GST certificate" }));
    expect(dialog().queryByRole("combobox")).toBeNull();
    await choose(PDF);
    await click(dialog().getByRole("button", { name: "Add" }));
    await waitFor(() => expect(asked("start")[0]).toMatchObject({ kind: "gst", entity: ENT, replaces: uid(16001) }));
  });
});

describe("opening, accepting and rejecting (FR-3, FR-4)", () => {
  it("staff who aren't verifiers are offered none of it, and are told who can", async () => {
    page({ docs: [documentRow(1)] });
    const c = await card();
    await c.findByText("GST certificate");
    for (const n of [/^Open/, /^Accept/, /^Reject/, /^Who/]) expect(c.queryByRole("button", { name: n })).toBeNull();
    c.getByText("Only a KYC verifier or a super admin can open and review documents.");
  });
  it("opening needs a purpose, and words for Other; the link opens in a new tab", async () => {
    const tab = { opener: {} as unknown };
    const opened = vi.spyOn(window, "open").mockReturnValue(tab as Window);
    const { asked } = page({ docs: [documentRow(1)], who: "verifier" });
    await click(await (await card()).findByRole("button", { name: "Open GST certificate" }));
    const go = () => dialog().getByRole("button", { name: "Open" }) as HTMLButtonElement;
    expect(go().disabled).toBe(true);
    await click(dialog().getByRole("button", { name: "Other" }));
    expect(go().disabled).toBe(true);
    await type(dialog().getByRole("textbox", { name: /^Say why/ }), "E2E asked by phone");
    await click(go());
    await waitFor(() => expect(opened).toHaveBeenCalledWith("https://link.example.test/x", "_blank"));
    expect(tab.opener).toBeNull();
    expect(asked("open")).toEqual([{ action: "open", id: uid(16001), purpose: "other", words: "E2E asked by phone" }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("when the browser blocks the new tab, there is a link to press", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    page({ docs: [documentRow(1)], who: "verifier" });
    await click(await (await card()).findByRole("button", { name: "Open GST certificate" }));
    await click(dialog().getByRole("button", { name: "Verification" }));
    await click(dialog().getByRole("button", { name: "Open" }));
    const link = await dialog().findByRole("link", { name: /Open the document/ });
    expect([link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["https://link.example.test/x", "_blank", "noopener noreferrer"]);
  });
  it("too many in an hour: the refusal is shown", async () => {
    page({ docs: [documentRow(1)], who: "verifier", files: () => ({ status: 403, body: { error: "You have opened 20 documents in the last hour. Try again later.", code: "too_many_opened" } }) });
    await click(await (await card()).findByRole("button", { name: "Open GST certificate" }));
    await click(dialog().getByRole("button", { name: "Verification" }));
    await click(dialog().getByRole("button", { name: "Open" }));
    await dialog().findByText(/You have opened 20 documents/);
  });
  it("accepting asks once more", async () => {
    const { asked } = page({ docs: [documentRow(1)], who: "verifier" });
    await click(await (await card()).findByRole("button", { name: "Accept GST certificate" }));
    await click(dialog().getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(asked("accept")).toEqual([{ action: "accept", id: uid(16001) }]));
  });
  it("rejecting needs a reason, and says that the file is deleted", async () => {
    const { asked } = page({ docs: [documentRow(1)], who: "super" });
    await click(await (await card()).findByRole("button", { name: "Reject GST certificate" }));
    dialog().getByText(/The file is deleted at once/);
    expect((dialog().getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled).toBe(true);
    await type(dialog().getByRole("textbox", { name: /^Reason/ }), "E2E blurred");
    await click(dialog().getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(asked("reject")).toEqual([{ action: "reject", id: uid(16001), reason: "E2E blurred" }]));
  });
  it("a finished one can be opened but not decided again; one still moving can't be opened", async () => {
    page({ docs: [documentRow(1, { state: "accepted" }), documentRow(2, { kind: "udyam", state: "scanning" }), documentRow(3, { kind: "entity_pan", state: "infected", is_latest: false })], who: "verifier" });
    const c = await card();
    await c.findByRole("button", { name: "Open GST certificate" });
    expect(c.queryAllByRole("button", { name: /^(Accept|Reject)/ })).toEqual([]);
    expect(c.getAllByRole("button", { name: /^Open/ })).toHaveLength(1);
  });
  it("an accepted one that shows a full Aadhaar number can be removed: a tick, a reason, and what stays in the backup (17 FR-4b)", async () => {
    const { asked } = page({ who: "verifier", docs: [documentRow(1, { state: "accepted", decided_by_name: "E2E Super", decided_at: "2026-12-30T05:00:00+00:00" })] });
    await click(await (await card()).findByRole("button", { name: "Remove GST certificate" }));
    const go = () => dialog().getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    dialog().getByText(/deleted at once/); dialog().getByText(/backup.*90 days/);
    expect(go().disabled).toBe(true);
    await type(dialog().getByLabelText(/^Reason/), "E2E seen today");
    expect(go().disabled, "only for this").toBe(true);
    await click(dialog().getByRole("checkbox", { name: "It shows a full Aadhaar number." }));
    await click(go());
    await waitFor(() => expect(asked("undo")).toEqual([{ action: "undo", id: uid(16001), full_aadhaar: true, reason: "E2E seen today" }]));
  });
  it("staff who aren't verifiers can't remove one, and nothing else offers it (17 FR-4b)", async () => {
    page({ who: "staff", docs: [documentRow(1, { state: "accepted" })] });
    await (await card()).findByText("GST certificate");
    expect((await card()).queryByRole("button", { name: /^Remove/ })).toBeNull();
    cleanup();
    page({ who: "super", docs: [documentRow(1, { state: "review" })] });
    await (await card()).findByRole("button", { name: /^Accept/ });
    expect((await card()).queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
  it("a super admin sees who opened it, the refused tries too", async () => {
    page({ docs: [documentRow(1)], who: "super", access: [
      { id: 2, document_id: uid(16001), person_id: STAFF.user_id, purpose: "other", words: "E2E by phone", result: "allowed", at: "2026-12-29T07:00:00+00:00" },
      { id: 1, document_id: uid(16001), person_id: STAFF.user_id, purpose: "audit", words: null, result: "code_not_fresh", at: "2026-12-29T06:00:00+00:00" }] });
    await click(await (await card()).findByRole("button", { name: "Who opened GST certificate" }));
    await waitFor(() => expect(dialog().getAllByRole("listitem")).toHaveLength(2));
    const [first, second] = dialog().getAllByRole("listitem").map(textOf);
    expect(first).toContain(`${STAFF.full_name} opened it`); expect(first).toContain("Other: E2E by phone");
    expect(second).toContain("was refused"); expect(second).toContain("Audit or legal");
  });
});
