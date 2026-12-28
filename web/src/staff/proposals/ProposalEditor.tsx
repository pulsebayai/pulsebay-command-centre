import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CheckCircle2, Plus, Trash2 } from "lucide-react";
import { must, RpcError, supabase } from "../../shared/supabase";
import { fmtDate, plural, rupees, toPaise } from "../../shared/format";
import { Button, Card, Empty, ErrorNote, PageTitle, Sheet, Spinner, cx, useToast } from "../../shared/ui";
import { approvers, useLeadApprovals } from "../approvals/data";
import { useMe } from "../auth/AuthContext";
import { leadTitle, usePeople, type Lead } from "../leads/data";
import { useLocations, useSettings, type Location } from "../settings/data";
import {
  useCreateProposal, usePriceList, useProposalLines, useProposalTariffs, useSaveProposalDraft,
  type PriceListRow, type ProposalDraft, type ProposalLineRow, type ProposalVersionRow,
} from "./data";
import { OFFER_LINE, spaceLine } from "./text";
import { LineResult, VersionBadge } from "./status";

const MAX_LINES = 20;
const NOTE_MAX = 500;

/** S-P-NOPERM-LANDLORD / S-ED-NOPERM-LANDLORD (ux §6.4): decided from the role, before any read */
export function NoProposalAccess() {
  return (
    <div>
      <PageTitle title="Proposal" />
      <Card>
        <Empty title="Proposals are for the Pulsebay team"
          action={<Link to="/" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Go to Home</Link>} />
      </Card>
    </div>
  );
}

/**
 * S-ED-LEAVE (ux §4.6, §4.7): links that leave the builder ask this first. It returns true when it is fine to go now;
 * with unsaved changes it opens "Leave without saving?" for that destination and returns false. Outside the builder
 * nothing is unsaved, so it always says yes.
 */
type LeaveGuard = (to: string, state?: unknown) => boolean;
const LeaveGuardContext = createContext<LeaveGuard>(() => true);
export const useLeaveGuard = () => useContext(LeaveGuardContext);

// A route change that asks for it ({ focus: "h1" } in the navigation state) moves focus to the page h1 once (AC-U3).
let focusedKey: string | null = null;

/** The page header (ux §4.1): back link, h1, sub, then the version picker */
export function ProposalHeader({ leadId, backText, title, contact, company, leadRef, version, picker }: {
  leadId: string; backText: string; title: string; contact: string | null; company: string | null; leadRef: string;
  version?: ProposalVersionRow; picker?: ReactNode;
}) {
  const loc = useLocation();
  const guard = useLeaveGuard();
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const st = loc.state as { focus?: string } | null;
    if (st?.focus === "h1" && focusedKey !== loc.key) {
      focusedKey = loc.key;
      h1.current?.focus();
    }
  }, [loc.key, loc.state]);
  const who = [contact || backText, company].filter(Boolean).join(" · ");
  return (
    <div className="mb-4 space-y-2">
      <Link to={`/leads/${leadId}`} onClick={(e) => { if (!guard(`/leads/${leadId}`)) e.preventDefault(); }}
        className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" />{backText}
      </Link>
      <h1 ref={h1} tabIndex={-1} className="text-2xl font-semibold text-ink focus:outline-none">{title}</h1>
      <p className="text-sm text-ink-3">For {who} · {leadRef}</p>
      {version && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <VersionBadge status={version.status} ready={version.send_blocker !== "accepted"} /><span>Version {version.version_no}</span>
        </p>
      )}
      {picker}
    </div>
  );
}

/**
 * The builder (ux §4). No `version` = a new proposal. The totals, deviations and approval line are a preview only;
 * the server works them out again on save (FR-2 exceptions).
 */
export function ProposalEditor({ lead, version, lines, source, picker, panels, onUnsaved, onAsk, onDiscard }: {
  lead: Lead; version?: ProposalVersionRow; lines?: ProposalLineRow[]; picker?: ReactNode;
  /** The version this one was copied from, for the changed-tariff note (05b, ux §7.5) */
  source?: ProposalVersionRow;
  /** The proposal page's status and send panels (ux §6.2, §6.3), shown under the header */
  panels?: ReactNode;
  /** Told whenever the form gains or loses unsaved changes (the send panel is disabled meanwhile, ux §6.3) */
  onUnsaved?: (unsaved: boolean) => void;
  /** "Save and ask for approval" on a saved version: runs once the save succeeds, to open §5's sheet (ux §4.6) */
  onAsk?: () => void;
  /** Opens the page's Discard sheet (05b, ux §7.4); only a saved draft has the button */
  onDiscard?: () => void;
}) {
  const prices = usePriceList(lead.is_open);
  const locations = useLocations();
  // The form sets the guard for the back link, "Cancel" and the version pills (S-ED-LEAVE); the header stays mounted
  // through every state below
  const guardRef = useRef<LeaveGuard | null>(null);
  const guard: LeaveGuard = (to, state) => (guardRef.current ? guardRef.current(to, state) : true);
  const retry = () => { void prices.refetch(); void locations.refetch(); };

  let body: ReactNode;
  if (!lead.is_open) body = (
    <Card>
      <Empty title="This lead is closed"
        action={<Link to={`/leads/${lead.id}`} className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to the lead</Link>}>
        Reopen the lead to make or change a proposal.
      </Empty>
    </Card>
  );
  else if (prices.isError || locations.isError) body = <TariffError retry={retry} />;
  else if (!prices.data || !locations.data) body = <Card><Spinner label="Loading today's tariff…" /></Card>;
  else body = <EditorForm lead={lead} version={version} lines={lines ?? []} source={source} prices={prices.data}
    locations={locations.data.filter((l) => l.active)} guardRef={guardRef} onUnsaved={onUnsaved} onAsk={onAsk} onDiscard={onDiscard} />;

  return (
    <LeaveGuardContext.Provider value={guard}>
      <div className="space-y-4">
        <ProposalHeader leadId={lead.id} backText={leadTitle(lead)} title={version ? `Proposal ${version.ref}` : "New proposal"}
          contact={lead.contact_name} company={lead.company} leadRef={lead.ref} version={version} picker={picker} />
        {panels}
        {body}
      </div>
    </LeaveGuardContext.Provider>
  );
}

function TariffError({ retry }: { retry: () => void }) {
  return (
    <Card className="p-4 space-y-3">
      <ErrorNote error="Couldn't load today's tariff, so prices can't be filled in." />
      <Button variant="outline" onClick={retry}>Try again</Button>
    </Card>
  );
}

// ── Form state ──────────────────────────────────────────────────────────────
// atTariff: the price follows today's tariff for the line (filled from it, or saved at it) until the price box is typed in
type Ln = { key: string; location_id: string; service_code: string; quantity: string; price: string; atTariff: boolean;
  saved?: { service_name: string; location_name: string; per: string } };
type FieldName = "location" | "service" | "quantity" | "price";
type Refusal = { hint: string; message: string };

let lineSeq = 0;
const newKey = () => `l${++lineSeq}`;
const priceText = (paise: number) => String(paise / 100);
const unitsWord = (per: string) => (per ? per[0].toUpperCase() + per.slice(1) + "s" : "");
const monthsText = (n: number) => plural(n, "month");
const findRow = (prices: PriceListRow[], l: { location_id: string; service_code: string }) =>
  prices.find((r) => r.location_id === l.location_id && r.service_code === l.service_code);

/** A deposit of zero or more ("0" allowed, unlike a price); null if not an amount */
function depositPaise(text: string): number | null {
  const t = text.replace(/[₹,\s]/g, "");
  if (/^0+(\.0+)?$/.test(t)) return 0;
  return toPaise(text);
}
function noticeValue(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= 24 && Number.isInteger(n * 2) ? n : null;
}
const wholeIn = (text: string, lo: number, hi: number) => (/^\d+$/.test(text.trim()) && Number(text) >= lo && Number(text) <= hi ? Number(text) : null);

function defaultQuantity(lead: Lead, row: PriceListRow) {
  return String(row.per === "seat" && lead.seats ? lead.seats : row.min_quantity);
}

function initialLines(lead: Lead, version: ProposalVersionRow | undefined, saved: ProposalLineRow[], prices: PriceListRow[]): Ln[] {
  if (version) {
    const out = [...saved].sort((a, b) => a.position - b.position).map((l) => {
      // A line saved at tariff follows today's price when the tariff changed (ux §4.7); a typed price never moves
      const atTariff = !!findRow(prices, l) && Number(l.price_paise) === Number(l.tariff_paise);
      return { key: newKey(), location_id: l.location_id, service_code: l.service_code, quantity: String(l.quantity),
        price: priceText(Number(l.price_paise)), atTariff, saved: { service_name: l.service_name, location_name: l.location_name, per: l.per } };
    });
    if (out.length) return out;
  }
  const out: Ln[] = [];
  for (const loc of lead.location_ids) {
    for (const code of lead.service_codes) {
      const row = findRow(prices, { location_id: loc, service_code: code });
      if (row && out.length < MAX_LINES) {
        out.push({ key: newKey(), location_id: loc, service_code: code, quantity: defaultQuantity(lead, row), price: priceText(row.price_paise), atTariff: true });
      }
    }
  }
  return out.length ? out : [{ key: newKey(), location_id: "", service_code: "", quantity: "", price: "", atTariff: false }];
}

/**
 * S-ED-REPRICED (ux §7.5; 05b AC-13): a draft "Make changes" just made, never saved, where a line's tariff changed since
 * the version it was copied from. Information only, so nothing shows while the reads run or if one fails.
 */
function RepricedNote({ lines, sourceId }: { lines: ProposalLineRow[]; sourceId: string }) {
  const before = useProposalLines(sourceId);
  const moved = [...lines].sort((a, b) => a.position - b.position).filter((l) =>
    before.data?.some((o) => o.service_code === l.service_code && o.location_id === l.location_id && o.tariff_id !== l.tariff_id));
  const tariffs = useProposalTariffs([...new Set(moved.map((l) => l.tariff_id))].sort());
  if (!moved.length || !tariffs.data) return null;
  const from = (l: ProposalLineRow) => tariffs.data.find((t) => t.id === l.tariff_id)?.effective_from;
  if (moved.some((l) => !from(l))) return null;
  return (
    <p role="status" className="rounded-xl border border-line bg-mist px-3 py-2 text-sm text-ink-2">
      {moved.map((l) => `The tariff for ${l.service_name} at ${l.location_name} changed on ${fmtDate(from(l))}. `)}
      Lines that were at tariff now show today's price; check the others before saving.
    </p>
  );
}

/**
 * What the user has changed (S-ED-LEAVE, ux §4.7): a line at tariff counts as "at tariff", not as its price, and a
 * field that follows the tariff counts as following it. So the tariff re-read after a `tariff_changed` refusal, which
 * moves at-tariff lines and the following deposit to today's price, is not an unsaved change; anything typed still is.
 */
const snapshot = (ls: Ln[], deposit: string | null, notice: string | null, term: string | null, note: string) =>
  JSON.stringify([ls.map((l) => [l.location_id, l.service_code, l.quantity, l.atTariff ? null : l.price]), deposit, notice, term, note]);

function EditorForm({ lead, version, lines: savedLines, source, prices, locations, guardRef, onUnsaved, onAsk, onDiscard }: {
  lead: Lead; version?: ProposalVersionRow; lines: ProposalLineRow[]; source?: ProposalVersionRow; prices: PriceListRow[]; locations: Location[];
  guardRef: { current: LeaveGuard | null }; onUnsaved?: (unsaved: boolean) => void; onAsk?: () => void;
  onDiscard?: () => void;
}) {
  const me = useMe();
  const people = usePeople();
  const settings = useSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const base = useId();
  const carried = version?.status === "approved" && !!version.carried_approval_id && !version.frozen_at;
  const approvals = useLeadApprovals(carried ? lead.id : undefined);

  const [ls, setLs] = useState<Ln[]>(() => initialLines(lead, version, savedLines, prices));
  // null = follows the tariff (deposit: of the lines as they change; notice: the longest)
  const [depositText, setDepositText] = useState<string | null>(() =>
    version && Number(version.deposit_paise) !== Number(version.tariff_deposit_paise) ? priceText(Number(version.deposit_paise)) : null);
  const [noticeText, setNoticeText] = useState<string | null>(() =>
    version && Number(version.notice_months) !== Number(version.tariff_notice_months) ? String(Number(version.notice_months)) : null);
  const [termText, setTermText] = useState<string | null>(() => (version ? (version.term_months == null ? "" : String(version.term_months)) : null));
  const [note, setNote] = useState(version?.availability_note ?? "");
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState<"save" | "ask" | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [leaving, setLeaving] = useState<{ to: string; state?: unknown } | null>(null);
  const pendingFocus = useRef<string | null>(null);

  const create = useCreateProposal({});
  const saveDraft = useSaveProposalDraft({});

  const ctlId = (key: string, f: FieldName | "deposit" | "notice" | "term") => `${base}-${key}-${f}`;
  const headId = (key: string) => `${base}-${key}-h`;

  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    document.getElementById(id)?.focus();
  });

  // ── Derived preview (FR-2 exception: confirmed by the server on save) ──
  const priced = ls.map((l) => {
    const row = l.location_id && l.service_code ? findRow(prices, l) : undefined;
    const qty = wholeIn(l.quantity, 1, 2000);
    const text = l.atTariff && row ? priceText(row.price_paise) : l.price;
    const price = toPaise(text);
    return { l, row, qty, price, text };
  });
  const withRow = priced.filter((p) => p.row);
  let monthly = 0, gst = 0, tdep = 0, tnotice = 0, minterm = 0;
  let mintermService = "";
  for (const p of withRow) {
    const r = p.row!;
    const amount = (p.price ?? 0) * (p.qty ?? 0);
    monthly += amount;
    gst += Math.round((amount * Number(r.gst_percent)) / 100);
    tdep += r.deposit_kind === "months" ? Math.round(Number(r.deposit_months) * (p.price ?? 0) * (p.qty ?? 0))
      : r.deposit_kind === "fixed" ? Number(r.deposit_paise) * (p.qty ?? 0) : 0;
    tnotice = Math.max(tnotice, Number(r.notice_months ?? 0));
    if (r.min_commitment_months > minterm) { minterm = r.min_commitment_months; mintermService = r.service_name; }
  }
  const rates = new Set(withRow.map((p) => Number(p.row!.gst_percent)));
  const depMonths = new Set(withRow.map((p) => (p.row!.deposit_kind === "months" ? Number(p.row!.deposit_months) : null)));
  const sameMonths = withRow.length > 0 && depMonths.size === 1 && !depMonths.has(null) ? [...depMonths][0] : null;

  const defaultTerm = Math.max(lead.duration_months ?? 0, minterm, 1);
  const depositShown = depositText ?? priceText(tdep);
  const noticeShown = noticeText ?? String(tnotice);
  const termShown = termText ?? String(defaultTerm);
  const dep = depositPaise(depositShown);
  const notice = noticeValue(noticeShown);
  const busy = saving !== null;
  const dirty = snapshot(ls, depositText, noticeText, termText, note);
  const [baseline, setBaseline] = useState(dirty);
  const unsaved = dirty !== baseline;
  useEffect(() => { onUnsaved?.(unsaved); }, [unsaved, onUnsaved]);

  // ── Field errors ──
  const errors: { id: string; text: string }[] = [];
  const errorFor: Record<string, string> = {};
  const always = new Set<string>();
  const addError = (id: string, text: string) => { errors.push({ id, text }); errorFor[id] = text; };
  priced.forEach(({ l, row, qty, price }, i) => {
    if (!l.location_id || !l.service_code) {
      addError(ctlId(l.key, l.location_id ? "service" : "location"), "Pick a location and a service.");
      return;
    }
    if (!row) {
      const locName = l.saved?.location_name ?? locations.find((x) => x.id === l.location_id)?.name ?? "";
      addError(ctlId(l.key, "service"), `${l.saved?.service_name ?? l.service_code} at ${locName} isn't offered any more. Remove this line.`);
      always.add(ctlId(l.key, "service"));
      return;
    }
    const j = priced.findIndex((p) => p.l.location_id === l.location_id && p.l.service_code === l.service_code);
    if (j < i) addError(ctlId(l.key, "service"), `${row.service_name} at ${row.location_name} is already on line ${j + 1}. Change the quantity there instead.`);
    if (qty === null) addError(ctlId(l.key, "quantity"), "Enter a whole number from 1 to 2,000.");
    else if (qty < row.min_quantity) {
      addError(ctlId(l.key, "quantity"),
        `The minimum for ${row.service_name} is ${plural(row.min_quantity, row.per)}. A super admin can change the minimum in Settings → Tariffs.`);
    }
    if (price === null) addError(ctlId(l.key, "price"), "Enter a price above ₹0.");
  });
  if (dep === null) addError(ctlId("x", "deposit"), "Enter a deposit of ₹0 or more.");
  if (notice === null) addError(ctlId("x", "notice"), "Enter a notice period of 0 to 24 months, in whole or half months.");
  const term = termShown.trim() === "" ? null : wholeIn(termShown, 1, 120);
  // An empty term is allowed (term_months null)
  if (termShown.trim() !== "" && term === null) addError(ctlId("x", "term"), "Enter a minimum term of 1 to 120 whole months.");
  else if (minterm > 0 && term !== null && term < minterm) addError(ctlId("x", "term"), `The minimum term for ${mintermService} is ${monthsText(minterm)}.`);
  // A line that isn't offered any more shows at once; every other error after a save attempt
  const shown = (id: string) => (tried || always.has(id) ? errorFor[id] : undefined);

  // ── Approval preview ──
  const below = withRow.filter((p) => p.price !== null && p.price < p.row!.price_paise);
  const reasons: string[] = [];
  if (below.length === 1) reasons.push(`${below[0].row!.service_name} at ${below[0].row!.location_name} is below tariff`);
  else if (below.length > 1) reasons.push(`${below.length} lines below tariff`);
  if (dep !== null && dep < tdep) reasons.push("a lower deposit");
  if (dep !== null && dep > tdep) reasons.push("a higher deposit");
  if (notice !== null && notice < tnotice) reasons.push("a shorter notice period");
  const approversText = approvers(people.data, me);
  const again = me.isSuper ? "asking for approval again" : `asking ${approversText} again`;
  const carriedReq = carried ? approvals.data?.find((r) => r.id === version!.carried_approval_id) : undefined;

  // ── Actions ──
  const update = (key: string, patch: Partial<Ln>) => setLs((xs) => xs.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pickLocation = (l: Ln, location_id: string) => {
    const row = l.service_code ? findRow(prices, { location_id, service_code: l.service_code }) : undefined;
    update(l.key, row
      ? { location_id, price: priceText(row.price_paise), atTariff: true, quantity: l.quantity || defaultQuantity(lead, row), saved: undefined }
      : { location_id, service_code: "", saved: undefined });
  };
  const pickService = (l: Ln, service_code: string) => {
    const row = findRow(prices, { location_id: l.location_id, service_code });
    update(l.key, { service_code, saved: undefined,
      ...(row ? { price: priceText(row.price_paise), atTariff: true, quantity: l.quantity || defaultQuantity(lead, row) } : {}) });
  };
  const addLine = () => {
    const key = newKey();
    pendingFocus.current = ctlId(key, "location");
    setLs((xs) => [...xs, { key, location_id: "", service_code: "", quantity: "", price: "", atTariff: false }]);
  };
  const removeLine = (i: number) => {
    const next = ls[i + 1] ?? ls[i - 1];
    pendingFocus.current = next ? headId(next.key) : `${base}-add`;
    setLs((xs) => xs.filter((_, k) => k !== i));
    toast(`Line ${i + 1} removed`);
  };

  const draft = (): ProposalDraft => ({
    lines: priced.map(({ l, row, qty, price }) => ({
      service_code: l.service_code, location_id: l.location_id, quantity: qty!,
      price_paise: price === row!.price_paise ? null : price, tariff_id: row!.tariff_id,
    })),
    deposit_paise: depositText === null || dep === tdep ? null : dep,
    notice_months: noticeText === null || notice === tnotice ? null : notice,
    term_months: term,
    availability_note: note,
  });

  const reread = () => { setRefusal(null); void qc.invalidateQueries({ queryKey: ["proposals"] }); };

  /** `ask`: "Save and ask for approval" (ux §4.6), which opens the ask sheet only once the save succeeded */
  async function onSave(ask = false) {
    setTried(true);
    if (errors.length) {
      document.getElementById(errors[0].id)?.focus();
      return;
    }
    const p = draft();
    const snap = dirty;
    setRefusal(null);
    setSaveFailed(false);
    setSaving(ask ? "ask" : "save");
    try {
      if (!version) {
        const id = await create.mutateAsync({ p_lead: lead.id, p });
        let ref: string | null = null;
        try {
          const rows = must(await supabase.from("proposals").select("id,ref").eq("id", id)) as { id: string; ref: string }[];
          ref = rows[0]?.ref ?? null;
        } catch { /* the toast falls back to "Draft saved" */ }
        toast(ref ? `Draft saved as ${ref}` : "Draft saved");
        navigate(`/proposals/${id}`, { state: ask ? { focus: "h1", ask: true } : { focus: "h1" } });
        return;
      }
      await saveDraft.mutateAsync({ p_version: version.id, p, p_seen_at: version.updated_at });
      setBaseline(snap);
      if (!carried) {
        toast("Draft saved");
        if (ask) onAsk?.();
        return;
      }
      // S-ED-CARRY-LOST: compare the row before the save with the row read after it (no status maths)
      const key = ["proposals", "versions", version.proposal_id];
      await qc.refetchQueries({ queryKey: key });
      const after = qc.getQueryData<ProposalVersionRow[]>(key)?.find((r) => r.id === version.id);
      toast(after && after.status === "draft" && after.needs_approval
        ? `Draft saved. Version ${carriedReq?.target_version ?? version.version_no - 1}'s approval no longer applies, so this version needs approval before it can be sent.`
        : "Draft saved");
    } catch (e) {
      if (e instanceof RpcError && e.hint) {
        setRefusal({ hint: e.hint, message: e.message });
        // S-ED-TARIFF-CHANGED: read today's tariff again at once; at-tariff lines follow it, typed prices stay (ux §4.7)
        if (e.hint === "tariff_changed") void qc.refetchQueries({ queryKey: ["proposals", "price-list"] });
        // S-ED-NOT-CURRENT: the newer version's number comes from a reread, never from the message
        if (e.hint === "version_not_current" && version) void qc.refetchQueries({ queryKey: ["proposals", "versions", version.proposal_id] });
      } else setSaveFailed(true);
    } finally {
      setSaving(null);
    }
  }

  guardRef.current = (to, state) => {
    if (!unsaved) return true;
    setLeaving({ to, state });
    return false;
  };
  const leave = (to: string) => { if (guardRef.current?.(to) ?? true) navigate(to); };

  // A reload or tab close with unsaved changes gets the browser's own prompt
  useEffect(() => {
    if (!unsaved) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [unsaved]);

  const terms = settings.data ? String(settings.data.proposal_terms ?? "") : null;
  const newer = version && version.current_version_no > version.version_no ? version.current_version_no : null;

  return (
    <div className="space-y-4">

      <Card className="p-4 space-y-3">
        <h2 className="text-lg font-semibold">What you're offering</h2>
        {version && source && version.updated_at === version.created_at && <RepricedNote lines={savedLines} sourceId={source.id} />}
        <p className="text-xs text-ink-3">Each line starts at today's tariff for that location. Prices are per month and exclude GST.</p>
        {!version && <p className="text-sm text-ink-2">Lines are filled in from the lead's requirement. Change anything before saving.</p>}
        {refusal && <RefusalNote refusal={refusal} newer={newer} onReread={reread}
          onOpen={(m) => navigate(`/proposals/${version!.proposal_id}/versions/${m}`, { state: { focus: "h1" } })} />}
        {ls.map((l, i) => {
          const p = priced[i];
          const row = p.row;
          const per = row?.per ?? l.saved?.per ?? "";
          const services = l.location_id ? prices.filter((r) => r.location_id === l.location_id) : [];
          const locName = locations.find((x) => x.id === l.location_id)?.name ?? l.saved?.location_name ?? "";
          const hasLocOption = !l.location_id || locations.some((x) => x.id === l.location_id);
          const hasSvcOption = !l.service_code || services.some((r) => r.service_code === l.service_code);
          return (
            <div key={l.key} role="group" aria-labelledby={headId(l.key)} className="rounded-xl border border-line p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 id={headId(l.key)} tabIndex={-1} className="font-semibold focus:outline-none">Line {i + 1}</h3>
                {ls.length > 1 && (
                  <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => removeLine(i)} disabled={busy}
                    className="inline-flex items-center justify-center size-11 rounded-full hover:bg-mist disabled:opacity-50">
                    <Trash2 className="size-5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="grid gap-3 md:grid-cols-4">
                <Labelled id={ctlId(l.key, "location")} caption="Location" error={shown(ctlId(l.key, "location"))}>
                  {(a) => (
                    <select {...a} className={selectCls} value={l.location_id} disabled={busy}
                      onChange={(e) => pickLocation(l, e.target.value)}>
                      <option value="" disabled>Pick a location</option>
                      {locations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      {!hasLocOption && <option value={l.location_id} disabled>{locName}</option>}
                    </select>
                  )}
                </Labelled>
                <Labelled id={ctlId(l.key, "service")} caption="Service" error={shown(ctlId(l.key, "service"))}
                  hint={!l.location_id ? "Pick a location first."
                    : !services.length ? `${locName} has no long-term prices yet. Ask a super admin to add them under Settings → Tariffs.` : undefined}>
                  {(a) => (
                    <select {...a} className={selectCls} value={l.service_code} disabled={busy || !l.location_id}
                      onChange={(e) => pickService(l, e.target.value)}>
                      <option value="" disabled>Pick a service</option>
                      {services.map((r) => <option key={r.service_code} value={r.service_code}>{r.service_name}</option>)}
                      {!hasSvcOption && <option value={l.service_code} disabled>{l.saved?.service_name ?? l.service_code}</option>}
                    </select>
                  )}
                </Labelled>
                <Labelled id={ctlId(l.key, "quantity")} caption="Quantity" error={shown(ctlId(l.key, "quantity"))} hint={unitsWord(per) || undefined}>
                  {(a) => <input {...a} className={inputCls} inputMode="numeric" value={l.quantity} readOnly={busy}
                    onChange={(e) => update(l.key, { quantity: e.target.value })} />}
                </Labelled>
                <Labelled id={ctlId(l.key, "price")} caption={`Price per ${per || "unit"} a month (₹)`} error={shown(ctlId(l.key, "price"))}>
                  {(a) => <input {...a} className={inputCls} inputMode="decimal" value={p.text} readOnly={busy}
                    onChange={(e) => update(l.key, { price: e.target.value, atTariff: false })} />}
                </Labelled>
              </div>
              {row && (
                <p className="text-xs text-ink-3">
                  Tariff: {rupees(row.price_paise)} per {row.per} a month, from <time dateTime={row.effective_from}>{fmtDate(row.effective_from)}</time>
                  {row.min_quantity > 1 && ` · Minimum ${plural(row.min_quantity, row.per)}`}
                  {row.min_commitment_months > 0 && ` · Minimum term ${monthsText(row.min_commitment_months)}`}
                  {row.capacity_note && ` · ${row.capacity_note}`}
                </p>
              )}
              {row && p.price !== null && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-ink-2">
                    <LineResult tariff={row.price_paise} price={p.price} per={row.per} />
                    {p.price < row.price_paise && <span>. Needs approval.</span>}
                  </span>
                  <span className="font-medium">{rupees(p.price * (p.qty ?? 0))} a month</span>
                </div>
              )}
            </div>
          );
        })}
        <div className="space-y-1">
          <Button id={`${base}-add`} variant="outline" onClick={addLine} disabled={busy || ls.length >= MAX_LINES}>
            <Plus className="size-4" aria-hidden="true" /> Add a line
          </Button>
          {ls.length >= MAX_LINES && <p className="text-xs text-ink-3">A proposal can have up to 20 lines. Make a separate proposal for more.</p>}
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h2 className="text-lg font-semibold">Deposit, notice and term</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="space-y-1">
            <Labelled id={ctlId("x", "deposit")} caption="Security deposit (₹)" error={shown(ctlId("x", "deposit"))}
              hint={tdep === 0 ? "Tariff deposit: none"
                : `Tariff deposit: ${rupees(tdep)}${sameMonths !== null ? ` (${sameMonths === 1 ? "1 month's" : `${sameMonths} months'`} rent)` : ""}`}>
              {(a) => <input {...a} className={inputCls} inputMode="decimal" value={depositShown} readOnly={busy}
                onChange={(e) => setDepositText(e.target.value)} />}
            </Labelled>
            {dep !== null && dep !== tdep && (
              <>
                <p className="text-sm text-ink-2">{rupees(Math.abs(dep - tdep))} {dep < tdep ? "less" : "more"} than the tariff deposit. Needs approval.</p>
                <Button variant="quiet" className="h-11" onClick={() => setDepositText(null)} disabled={busy}>Use the tariff deposit</Button>
              </>
            )}
          </div>
          <div className="space-y-1">
            <Labelled id={ctlId("x", "notice")} caption="Notice period (months)" error={shown(ctlId("x", "notice"))} hint={`Tariff: ${monthsText(tnotice)}`}>
              {(a) => <input {...a} className={inputCls} inputMode="decimal" value={noticeShown} readOnly={busy}
                onChange={(e) => setNoticeText(e.target.value)} />}
            </Labelled>
            {notice !== null && notice < tnotice && <p className="text-sm text-ink-2">{monthsText(tnotice - notice)} shorter than the tariff. Needs approval.</p>}
            {notice !== null && notice > tnotice && <p className="text-sm text-ink-2">{monthsText(notice - tnotice)} longer than the tariff.</p>}
          </div>
          <Labelled id={ctlId("x", "term")} caption="Minimum term (months)" error={shown(ctlId("x", "term"))}
            hint={`The shortest commitment the client signs up for.${minterm > 0 ? ` The tariff minimum is ${monthsText(minterm)}.` : ""}`}>
            {(a) => <input {...a} className={inputCls} inputMode="numeric" value={termShown} readOnly={busy}
              onChange={(e) => setTermText(e.target.value)} />}
          </Labelled>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h2 className="text-lg font-semibold">Availability note and terms</h2>
        <Labelled id={`${base}-note`} caption="Availability note (optional)"
          hint="Shown to the client exactly as written. Don't promise to hold space here: the line about availability and the security deposit is added for you.">
          {(a) => <textarea {...a} rows={3} maxLength={NOTE_MAX} value={note} readOnly={busy}
            placeholder="e.g. 6 seats free on the first floor from 1 February" onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 placeholder:text-ink-3 focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20" />}
        </Labelled>
        <p className="text-xs text-ink-3">{note.length} of {NOTE_MAX}</p>
        <div className="text-sm text-ink-2 space-y-1">
          <p className="font-medium">What the client also sees</p>
          <p>{spaceLine("the valid-until date you pick when sending")}</p>
          <p>{OFFER_LINE}</p>
          {terms !== null && <p className="whitespace-pre-line">Standard terms (from Settings): {terms}</p>}
        </div>
      </Card>

      <Card className="p-4 space-y-2">
        <h2 className="text-lg font-semibold">Summary</h2>
        <p>Monthly total: {rupees(monthly)} + GST {rupees(gst)}{rates.size === 1 ? ` (${[...rates][0]}%)` : ""} = <strong>{rupees(monthly + gst)} a month</strong></p>
        <p className="text-sm text-ink-2">
          {dep !== null && <span>Security deposit: {dep === 0 ? "None" : rupees(dep)}</span>}
          {notice !== null && <span> · Notice: {monthsText(notice)}</span>}
          {term !== null && <span> · Minimum term: {monthsText(term)}</span>}
        </p>
        <div aria-live="polite" className="text-sm">
          {carried ? (
            <p className="flex gap-2"><CheckCircle2 className="size-4 mt-0.5 shrink-0" aria-hidden="true" />{carriedReq
              ? `Approved: version ${carriedReq.target_version}'s approval by ${carriedReq.decider_name ?? ""} still applies, because the prices, deposit, notice and term are the same. Changing any of them means ${again}.`
              : `Approved: an earlier version's approval still applies, because the prices, deposit, notice and term are the same. Changing any of them means ${again}.`}</p>
          ) : reasons.length ? (
            <div className="flex gap-2"><AlertTriangle className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p>Needs approval from {approversText} before it can be sent:</p>
                <ul className="list-disc pl-5">{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
            </div>
          ) : (
            <p className="flex gap-2"><CheckCircle2 className="size-4 mt-0.5 shrink-0" aria-hidden="true" />No approval needed. Everything is at tariff or above.</p>
          )}
        </div>
      </Card>

      {saveFailed && <ErrorNote error="Couldn't save the draft. Check your connection and try again." />}
      {tried && errors.length > 0 && <p className="text-sm text-alert">Fix the {errors.length} highlighted {errors.length === 1 ? "field" : "fields"} to save.</p>}
      <div role="group" aria-label="Draft actions" className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {!version && <Button variant="quiet" className="h-11" onClick={() => leave(`/leads/${lead.id}`)} disabled={busy}>Cancel</Button>}
        {version && onDiscard && <Button variant="quiet" className="h-11" onClick={onDiscard} disabled={busy}>Discard</Button>}
        <Button variant={reasons.length && !carried ? "outline" : "primary"} busy={saving === "save"} disabled={busy}
          onClick={() => { void onSave(); }}>Save draft</Button>
        {reasons.length > 0 && !carried && (
          <Button busy={saving === "ask"} disabled={busy} onClick={() => { void onSave(true); }}>Save and ask for approval</Button>
        )}
      </div>

      <Sheet open={leaving !== null} onClose={() => setLeaving(null)} title="Leave without saving?"
        footer={<>
          <Button variant="outline" onClick={() => setLeaving(null)}>Stay</Button>
          <Button variant="danger" onClick={() => { const to = leaving; setLeaving(null); if (to) navigate(to.to, { state: to.state }); }}>Leave</Button>
        </>}>
        <p className="text-sm text-ink-2">Your changes to this draft will be lost.</p>
      </Sheet>
    </div>
  );
}

/** Coded save refusals (AC-U5): the database text in role="alert", with the way forward */
function RefusalNote({ refusal, newer, onReread, onOpen }: {
  refusal: Refusal; newer: number | null; onReread: () => void; onOpen: (m: number) => void;
}) {
  const { hint, message } = refusal;
  const reread = ["draft_changed", "version_not_draft", "proposal_discarded", "tariff_changed"].includes(hint);
  return (
    <div role="alert" className="space-y-2">
      <ErrorNote error={hint === "proposal_discarded" ? `${message} Your changes weren't saved.` : message} />
      {reread && <Button variant="outline" onClick={onReread}>See the latest</Button>}
      {hint === "version_not_current" && newer !== null && <Button variant="outline" onClick={() => onOpen(newer)}>Open version {newer}</Button>}
    </div>
  );
}

const inputCls = "w-full h-11 rounded-xl border border-line bg-white px-3 placeholder:text-ink-3 focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20 aria-[invalid=true]:border-alert";
const selectCls = cx(inputCls, "pr-8 disabled:bg-mist");

type ControlProps = { id: string; "aria-labelledby": string; "aria-describedby"?: string; "aria-invalid"?: boolean };

/**
 * One control in its own <label> (AC-U1), with its hint and field error tied to it by id (AC-U5). shared/ui's
 * Field can't give the error an id, so the builder renders its own.
 */
export function Labelled({ id, caption, hint, error, children }: {
  id: string; caption: string; hint?: string; error?: string; children: (a: ControlProps) => ReactNode;
}) {
  const described = [hint ? `${id}-hint` : "", error ? `${id}-err` : ""].filter(Boolean).join(" ");
  return (
    <label className="block">
      <span id={`${id}-cap`} className="block text-sm font-medium text-ink-2 mb-1.5">{caption}</span>
      {children({ id, "aria-labelledby": `${id}-cap`, "aria-describedby": described || undefined, "aria-invalid": error ? true : undefined })}
      {hint && <span id={`${id}-hint`} className="block text-xs text-ink-3 mt-1">{hint}</span>}
      {error && <span id={`${id}-err`} className="flex items-start gap-1 text-xs text-alert mt-1">
        <AlertTriangle className="size-3 mt-0.5 shrink-0" aria-hidden="true" />{error}</span>}
    </label>
  );
}
