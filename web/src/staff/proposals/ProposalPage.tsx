import { Fragment, createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, Copy, Printer } from "lucide-react";
import { addDays, fmtDate, plural, rupees, todayIST } from "../../shared/format";
import { Button, Card, Empty, ErrorNote, PageTitle, Pills, Sheet, Spinner, cx, useToast } from "../../shared/ui";
import { useMe } from "../auth/AuthContext";
import { deciders, useLeadApprovals, type ApprovalRow } from "../approvals/data";
import { OverdueBadge, TimeText, waitingText } from "../approvals/status";
import { WithdrawSheet } from "../approvals/WithdrawSheet";
import { useLead, useLeadExtension, usePeople, type Stage } from "../leads/data";
import { WonSheet, waitingProposalRequests } from "../leads/LeadDetail";
import { useRefItems, useSettings } from "../settings/data";
import {
  usePriceList, useProposal, useProposalLines, useProposalTariffs,
  type PriceListRow, type ProposalLineRow, type ProposalStatus, type ProposalVersionRow,
} from "./data";
import { Labelled, NoProposalAccess, ProposalEditor, ProposalHeader, useLeaveGuard } from "./ProposalEditor";
import { AcceptSheet, DeclineSheet, DiscardSheet } from "./outcomes";
import { EmailButton, EmailStatus, SendByEmailSheet, useClientText, useProposalEmailsOn } from "./email";
import { AskProposalSheet, CopyFallbackSheet, MakeChangesSheet, MarkSentSheet } from "./sheets";
import { LineResult } from "./status";

/** The status words of ux §0.1, for the version pills */
const WORD: Record<ProposalStatus, string> = {
  draft: "Draft", waiting: "Waiting for approval", approved: "Approved", rejected: "Rejected", withdrawn: "Request withdrawn",
  closed: "Request closed", voided: "Approval cancelled", sent: "Sent", accepted: "Accepted", declined: "Declined",
  expired: "Expired", replaced: "Replaced", discarded: "Discarded",
};

/** A draft, or a draft that carries an earlier version's approval (still unfrozen, D-B), shows the builder */
const editable = (v: ProposalVersionRow) => v.status === "draft" || (v.status === "approved" && !v.frozen_at);
const leadClosed = (stage: Stage) => stage === "won" || stage === "lost";
/** The send blockers S-SEND-BLOCKED explains (ux §6.3) */
const LINE_BLOCKERS = ["tariff_changed", "line_not_offered", "below_min_quantity", "below_min_term"];
const CLOSED_LINE = "This lead is closed. Reopen it to work on this proposal.";
const VALIDITY_CEILING = 120;

const num = (v: unknown, fallback: number) => { const n = Number(v); return v !== null && v !== "" && Number.isFinite(n) ? n : fallback; };
const days = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
const findRow = (prices: PriceListRow[], l: { location_id: string; service_code: string }) =>
  prices.find((r) => r.location_id === l.location_id && r.service_code === l.service_code);
const upperFirst = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "a", "a and b", "a, b and c" */
function joinWords(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
function joinNodes(items: ReactNode[]): ReactNode {
  return items.map((n, i) => (
    <Fragment key={i}>{i === 0 ? "" : i === items.length - 1 ? " and " : ", "}{n}</Fragment>
  ));
}

/** A sheet the page has open (ux §5, §7.1, §7.5, §7.6). It lives above the panels and the builder, so it survives a
 *  panel change and the builder starting again after a save. */
type OpenSheet =
  | { kind: "ask" | "changes" | "accept" | "decline" | "discard" | "won"; versionId: string }
  | { kind: "mark" | "email"; versionId: string; validUntil: string }
  | { kind: "again"; versionId: string; title: string }
  | { kind: "withdraw"; versionId: string; request: ApprovalRow };

type PageActions = {
  open: (s: OpenSheet) => void;
  /** After mark sent, withdraw, an outcome or a discard, focus moves to the status panel heading once the version's status has changed (AC-U3) */
  focusAfter: { versionId: string; from: ProposalStatus | null } | null;
  clearFocus: () => void;
  /** The send panel's picked valid-until date (null = the default) */
  picked: { versionId: string; date: string } | null;
  setPicked: (p: { versionId: string; date: string } | null) => void;
};
const PageContext = createContext<PageActions>({
  open: () => {}, focusAfter: null, clearFocus: () => {}, picked: null, setPicked: () => {},
});

/** `/proposals/:id` and `/proposals/:id/versions/:n` (ux §6). Landlords are refused from the role, before any read. */
export default function ProposalPage() {
  const me = useMe();
  if (me.isLandlord) return <NoProposalAccess />;
  return <ProposalView />;
}

function ProposalView() {
  const { id, n } = useParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const versions = useProposal(id);
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [focusAfter, setFocusAfter] = useState<PageActions["focusAfter"]>(null);
  const [picked, setPicked] = useState<PageActions["picked"]>(null);
  const asked = useRef<string | null>(null);
  const rowsNow = versions.data;
  // A new proposal saved with "Save and ask for approval" arrives here asking for the sheet (ux §4.6).
  // The request is taken off the history entry (replace, other state kept), so the sheet opens once per arrival:
  // not again after Back, a reload or the same URL opened again.
  useEffect(() => {
    const st = loc.state as { ask?: boolean } | null;
    if (!st?.ask || asked.current === loc.key || !rowsNow?.length) return;
    asked.current = loc.key;
    const v = rowsNow.find((r) => r.is_current) ?? rowsNow[rowsNow.length - 1];
    const opening = v.status === "draft" && v.needs_approval;
    if (opening) setSheet({ kind: "ask", versionId: v.id });
    // When the sheet opens it takes focus, so the h1 focus request goes too: a header that mounts or
    // runs its focus effect after the sheet (e.g. once the lead loads) must not pull focus out of it.
    const { ask: _ask, ...kept } = st as { ask?: boolean; focus?: string };
    const { focus: _focus, ...rest } = kept;
    navigate({ pathname: loc.pathname, search: loc.search, hash: loc.hash }, { replace: true, state: opening ? rest : kept });
  }, [loc.key, loc.state, loc.pathname, loc.search, loc.hash, rowsNow, navigate]);

  if (versions.isPending) return <Spinner label="Loading proposal…" />;
  if (versions.isError) return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={() => { void versions.refetch(); }}>Try again</Button>
    </div>
  );
  const rows = versions.data;
  if (!rows.length) return (
    <div>
      <PageTitle title="Proposal" />
      <Card><Empty title="Proposal not found" action={<Link to="/leads" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to leads</Link>} /></Card>
    </div>
  );
  const latest = rows.find((v) => v.is_current) ?? rows.reduce((a, b) => (b.version_no > a.version_no ? b : a));
  const chosen = n === undefined ? latest : rows.find((v) => String(v.version_no) === n);
  if (!chosen) return (
    <div>
      <PageTitle title="Proposal" />
      <Card>
        <Empty title="Proposal not found"
          action={<Link to={`/proposals/${id}`} state={{ focus: "h1" }} className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Open the latest version</Link>}>
          Version {n} of {latest.ref} doesn't exist.
        </Empty>
      </Card>
    </div>
  );

  const picker = rows.length > 1 ? (
    <VersionPicker rows={rows} chosen={chosen.version_no}
      onPick={(no) => navigate(`/proposals/${chosen.proposal_id}/versions/${no}`, { state: { focus: "h1" } })} />
  ) : undefined;

  const page: PageActions = {
    open: setSheet, focusAfter, clearFocus: () => setFocusAfter(null), picked, setPicked,
  };
  // A never-sent version on a closed lead shows the read-only view (S-P-UNSENT-LEAD-CLOSED), not the builder
  // nor does a later version of an accepted proposal: every save would be refused (S-P-ACCEPTED-LATER)
  const content = editable(chosen) && !leadClosed(chosen.lead_stage) && chosen.send_blocker !== "accepted"
    ? <DraftVersion version={chosen} rows={rows} picker={picker} />
    : <ReadOnlyVersion version={chosen} rows={rows} picker={picker} />;
  const sv = sheet ? rows.find((r) => r.id === sheet.versionId) : undefined;
  const close = () => setSheet(null);
  const doneAndFocus = () => { if (sv) setFocusAfter({ versionId: sv.id, from: sv.status }); close(); };
  return (
    <PageContext.Provider value={page}>
      {content}
      {sheet && sv && sheet.kind === "ask" && <AskProposalSheet version={sv} onClose={close} />}
      {sheet && sv && sheet.kind === "mark" && (
        <MarkSentSheet version={sv} validUntil={sheet.validUntil} onClose={close} onDone={doneAndFocus}
          onDateReset={() => setPicked(null)} />
      )}
      {sheet && sv && sheet.kind === "email" && (
        <SendByEmailSheet version={sv} validUntil={sheet.validUntil} title="Send by email" onClose={close} onDone={doneAndFocus}
          onDateReset={() => setPicked(null)} />
      )}
      {sheet && sv && sheet.kind === "again" && (
        // Emailing a sent version again leaves its status as it is, so the heading takes focus without waiting for a change
        <SendByEmailSheet version={sv} title={sheet.title} onClose={close}
          onDone={() => { setFocusAfter({ versionId: sv.id, from: null }); close(); }} />
      )}
      {sheet && sv && sheet.kind === "changes" && <MakeChangesSheet version={sv} onClose={close} />}
      {sheet && sv && sheet.kind === "withdraw" && <WithdrawSheet request={sheet.request} onClose={close} onDone={doneAndFocus} />}
      {sheet && sv && sheet.kind === "accept" && <AcceptSheet version={sv} onClose={close} onDone={doneAndFocus} />}
      {sheet && sv && sheet.kind === "decline" && <DeclineSheet version={sv} onClose={close} onDone={doneAndFocus} />}
      {sheet && sv && sheet.kind === "discard" && <DiscardSheet version={sv} versions={rows} onClose={close} onDone={doneAndFocus} />}
      {sheet && sv && sheet.kind === "won" && <ProposalWonSheet version={sv} onClose={close} />}
    </PageContext.Provider>
  );
}

/** "Mark won" on an accepted version: the lead page's own sheet, with its waiting-request lines */
function ProposalWonSheet({ version: v, onClose }: { version: ProposalVersionRow; onClose: () => void }) {
  const lead = useLead(v.lead_id);
  const ext = useLeadExtension(v.lead_id);
  const reqs = useLeadApprovals(v.lead_id);
  if (lead.isError) return (
    <Sheet open onClose={onClose} title="Mark as won" footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      <ErrorNote error="Couldn't load the lead. Try again." />
    </Sheet>
  );
  if (!lead.data) return null;
  return <WonSheet lead={lead.data} onClose={onClose} requestWaiting={!!ext.data?.extension_waiting}
    proposalRequests={waitingProposalRequests(reqs.data)} approvalsFailed={reqs.isError} />;
}

/** The pills ask first when the builder has unsaved changes (S-ED-LEAVE); the picker renders inside the builder's header */
function VersionPicker({ rows, chosen, onPick }: { rows: ProposalVersionRow[]; chosen: number; onPick: (n: number) => void }) {
  const id = useId();
  const guard = useLeaveGuard();
  const proposalId = rows[0].proposal_id;
  const options = [...rows].sort((a, b) => b.version_no - a.version_no)
    .map((v) => ({ value: String(v.version_no), label: `Version ${v.version_no} · ${WORD[v.status]}` }));
  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} className="block text-sm font-medium text-ink-2 mb-1.5">Version</span>
      <Pills options={options} value={String(chosen)}
        onChange={(v) => { if (guard(`/proposals/${proposalId}/versions/${v}`, { focus: "h1" })) onPick(Number(v)); }} />
    </div>
  );
}

/** A draft version: its lead and lines, then the builder with the status and send panels under its header */
function DraftVersion({ version, rows, picker }: { version: ProposalVersionRow; rows: ProposalVersionRow[]; picker?: ReactNode }) {
  const lead = useLead(version.lead_id);
  const lines = useProposalLines(version.id);
  const page = useContext(PageContext);
  const [unsaved, setUnsaved] = useState(false);
  if (lead.isPending || lines.isPending) {
    if ((lead.isError && !lead.data) || (lines.isError && !lines.data)) return <LoadError retry={() => { void lead.refetch(); void lines.refetch(); }} />;
    return <Spinner label="Loading proposal…" />;
  }
  if (lead.isError || lines.isError) return <LoadError retry={() => { void lead.refetch(); void lines.refetch(); }} />;
  if (!lead.data) return (
    <div>
      <PageTitle title="Proposal" />
      <Card><Empty title="Proposal not found" action={<Link to="/leads" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to leads</Link>} /></Card>
    </div>
  );
  // On a closed lead the builder shows S-ED-LEAD-CLOSED on its own: nothing on a draft can be sent or changed there
  const panels = lead.data.is_open
    ? <VersionPanels version={version} rows={rows} lines={lines.data} unsaved={unsaved} /> : undefined;
  // A newer save or a reread starts the builder again from what is saved
  return <ProposalEditor key={`${version.id}:${version.updated_at}:${lines.dataUpdatedAt}`}
    lead={lead.data} version={version} lines={lines.data} source={copiedFrom(version, rows)} picker={picker} panels={panels} onUnsaved={setUnsaved}
    onAsk={() => page.open({ kind: "ask", versionId: version.id })}
    onDiscard={() => page.open({ kind: "discard", versionId: version.id })} />;
}

/** The version "Make changes" copied this one from: the highest lower one that wasn't discarded */
const copiedFrom = (v: ProposalVersionRow, rows: ProposalVersionRow[]) =>
  rows.filter((r) => r.version_no < v.version_no && r.status !== "discarded").sort((a, b) => b.version_no - a.version_no)[0];

function LoadError({ retry }: { retry: () => void }) {
  return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={retry}>Try again</Button>
    </div>
  );
}

// ── Read-only view (ux §6.1) ─────────────────────────────────────────────────

function ReadOnlyVersion({ version: v, rows, picker }: { version: ProposalVersionRow; rows: ProposalVersionRow[]; picker?: ReactNode }) {
  const lines = useProposalLines(v.id);
  let body: ReactNode;
  if (lines.isError && !lines.data) body = <LoadError retry={() => { void lines.refetch(); }} />;
  else if (!lines.data) body = <Spinner label="Loading proposal…" />;
  else body = (
    <>
      <VersionPanels version={v} rows={rows} lines={lines.data} unsaved={false} />
      <ReadOnlySections version={v} lines={lines.data} />
    </>
  );
  return (
    <div className="space-y-4">
      <ProposalHeader leadId={v.lead_id} backText={v.lead_contact_name || v.lead_company || v.lead_ref}
        title={`Proposal ${v.ref}`} contact={v.lead_contact_name} company={v.lead_company} leadRef={v.lead_ref}
        version={v} picker={picker} />
      {body}
    </div>
  );
}

function ReadOnlySections({ version: v, lines }: { version: ProposalVersionRow; lines: ProposalLineRow[] }) {
  const sorted = [...lines].sort((a, b) => a.position - b.position);
  const ids = [...new Set(sorted.map((l) => l.tariff_id))].sort();
  // One read for every line's tariff version (A-R1)
  const tariffs = useProposalTariffs(ids);
  const rates = new Set(sorted.map((l) => Number(l.gst_percent)));
  return (
    <>
      <Card className="p-4 space-y-3">
        <h2 className="text-lg font-semibold">What you're offering</h2>
        <ul className="space-y-3">
          {sorted.map((l) => {
            const from = tariffs.data?.find((t) => t.id === l.tariff_id)?.effective_from;
            return (
              <li key={l.id} className="rounded-xl border border-line p-3 space-y-1 text-sm">
                <p className="text-ink">
                  {l.service_name} at {l.location_name}: {plural(l.quantity, l.per)} at {rupees(l.price_paise)} per {l.per} a month = {rupees(Number(l.price_paise) * l.quantity)} a month
                </p>
                <p className="text-ink-2"><LineResult tariff={Number(l.tariff_paise)} price={Number(l.price_paise)} per={l.per} /></p>
                {from && <p className="text-xs text-ink-3">Priced on the tariff from <time dateTime={from}>{fmtDate(from)}</time></p>}
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="p-4 space-y-1 text-sm">
        <h2 className="text-lg font-semibold mb-2">Deposit, notice and term</h2>
        <p>Security deposit: {Number(v.deposit_paise) === 0 ? "None" : rupees(Number(v.deposit_paise))}</p>
        <p>Notice period: {plural(Number(v.notice_months), "month")}</p>
        {v.term_months != null && <p>Minimum term: {plural(v.term_months, "month")}</p>}
      </Card>

      <Card className="p-4 space-y-2 text-sm">
        <h2 className="text-lg font-semibold">Availability note and terms</h2>
        <p className="whitespace-pre-line">{v.availability_note.trim() ? <>Availability note: {v.availability_note}</> : "No availability note."}</p>
        <p className="whitespace-pre-line">{v.terms_text.trim()
          ? <>Standard terms ({v.sent_at ? "as sent to the client" : "saved with this version"}): {v.terms_text}</>
          : "No standard terms."}</p>
      </Card>

      <Card className="p-4 space-y-2">
        <h2 className="text-lg font-semibold">Summary</h2>
        <p>Monthly total: {rupees(Number(v.monthly_paise))} + GST {rupees(Number(v.gst_paise))}{rates.size === 1 ? ` (${[...rates][0]}%)` : ""} = {rupees(Number(v.total_paise))} a month</p>
      </Card>

      <p className="text-sm text-ink-3">Prepared by {v.prepared_by_name ?? ""} on <TimeText iso={v.created_at} /></p>
    </>
  );
}

// ── Status panel (ux §6.2) and send panel (ux §6.3) ─────────────────────────

function VersionPanels({ version, rows, lines, unsaved }: {
  version: ProposalVersionRow; rows: ProposalVersionRow[]; lines: ProposalLineRow[]; unsaved: boolean;
}) {
  return (
    <>
      <StatusPanel version={version} rows={rows} lines={lines} unsaved={unsaved} />
      <SendArea version={version} lines={lines} unsaved={unsaved} />
    </>
  );
}

type Panel = { heading: string; body: ReactNode; actions?: ReactNode[]; note?: ReactNode; badge?: ReactNode };

function StatusPanel({ version: v, rows, lines, unsaved }: {
  version: ProposalVersionRow; rows: ProposalVersionRow[]; lines: ProposalLineRow[]; unsaved: boolean;
}) {
  const me = useMe();
  const people = usePeople();
  const settings = useSettings();
  const approvals = useLeadApprovals(v.lead_id);
  const refItems = useRefItems();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const page = useContext(PageContext);
  const closed = leadClosed(v.lead_stage);
  const latest = v.is_current;
  const next = v.current_version_no + 1;
  const req = (id: string | null): ApprovalRow | undefined => (id ? approvals.data?.find((r) => r.id === id) : undefined);
  const own = req(v.request_id);
  const quote = (s: string | null | undefined) => (s ? `"${s}"` : "");
  // Buttons that change something open their sheets. A closed lead hides them all (links stay).
  const act = (show: boolean, label: string, variant: "primary" | "outline" | "quiet" | "go", onClick: () => void) =>
    show && !closed
      ? <Button key={label} variant={variant} className={variant === "quiet" ? "h-11" : undefined} onClick={onClick}>{label}</Button>
      : null;
  const openAsk = () => page.open({ kind: "ask", versionId: v.id });
  const makeChanges = (variant: "primary" | "outline" | "quiet") =>
    act(latest, "Make changes", variant, () => page.open({ kind: "changes", versionId: v.id }));
  const askAgain = (variant: "primary" | "outline") => act(latest, "Ask again", variant, openAsk);
  const discard = (variant: "outline" | "quiet") =>
    act(latest, "Discard", variant, () => page.open({ kind: "discard", versionId: v.id }));
  const withdraw = () => act(!!own && (own.requested_by === me.user_id || me.isSuper), "Withdraw request", "outline",
    () => { if (own) page.open({ kind: "withdraw", versionId: v.id, request: own }); });

  // AC-U3: after an action that changes the status, the new status panel's heading takes focus
  useEffect(() => {
    const f = page.focusAfter;
    if (!f || f.versionId !== v.id || f.from === v.status || !headingRef.current) return;
    page.clearFocus();
    headingRef.current.focus();
  });

  let p: Panel;
  switch (v.status) {
    case "draft": {
      if (!v.needs_approval) {
        p = { heading: "Draft", body: "No approval needed. Save any changes, then copy or print it below and mark it sent." };
        break;
      }
      p = {
        heading: "Draft: needs approval",
        body: `${upperFirst(joinWords(draftReasons(v, lines)))}. ${deciders(people.data, me.user_id)} must approve it before it can be sent.`,
        actions: [act(!unsaved, "Ask for approval", "primary", openAsk)],
      };
      break;
    }
    case "approved": {
      if (!v.frozen_at) {
        const c = req(v.carried_approval_id);
        p = {
          heading: "Draft: approved",
          body: <>Version {c?.target_version ?? v.version_no - 1}'s approval by {c?.decider_name ?? ""} on {c?.decided_at ? <TimeText iso={c.decided_at} /> : ""} still applies, because the prices, deposit, notice and term are the same. You can still edit this draft. Changing any of those means asking for approval again. Save any changes, then copy or print it below and mark it sent.</>,
        };
        break;
      }
      const a = req(v.applicable_approval_id) ?? own;
      p = {
        heading: "Approved: ready to send",
        body: <>Approved by {a?.decider_name ?? ""} on {a?.decided_at ? <TimeText iso={a.decided_at} withTime /> : ""}: {quote(a?.decision_reason)}. Copy or print it below, send it yourself, then mark it sent.</>,
        actions: [makeChanges("quiet"), discard("quiet")],
      };
      break;
    }
    case "waiting": {
      const mine = own?.requested_by === me.user_id;
      const escalation = num(settings.data?.escalation_working_days, 3);
      p = {
        heading: "Waiting for approval",
        badge: own?.overdue ? <OverdueBadge /> : undefined,
        body: own ? (
          <>
            <span>{own.requester_name} asked {deciders(people.data, own.requested_by)} on <TimeText iso={own.requested_at} withTime />. {waitingText(own.waiting_working_days)}.</span>
            {own.overdue && <> It has waited longer than {plural(escalation, "working day")}.</>}
            {" "}Reason: {quote(own.reason)}
          </>
        ) : "",
        actions: [
          withdraw(),
          me.isSuper && own && !mine
            ? <Link key="decide" to="/approvals" className="inline-flex items-center h-11 text-pulse hover:underline">Decide in Approvals</Link> : null,
        ],
        note: "To change it, withdraw the request first.",
      };
      break;
    }
    case "rejected":
      p = {
        heading: "Rejected",
        body: <>{own?.decider_name ?? ""} rejected it on {own?.decided_at ? <TimeText iso={own.decided_at} withTime /> : ""}: {quote(own?.decision_reason)}. This version can't be sent. Make changes to start version {next}, or ask again with more detail.</>,
        actions: [makeChanges("primary"), askAgain("outline"), discard("quiet")],
      };
      break;
    case "withdrawn":
      p = {
        heading: "Approval request withdrawn",
        body: <>{own?.decider_name ?? own?.requester_name ?? ""} withdrew the request on {own?.decided_at ? <TimeText iso={own.decided_at} withTime /> : ""}: {quote(own?.decision_reason)}. This version can't be sent unless you ask again.</>,
        actions: [askAgain("outline"), makeChanges("outline"), discard("quiet")],
      };
      break;
    case "closed": {
      const when = own?.decided_at ?? null;
      p = {
        heading: "Request closed",
        body: <>The approval request closed without a decision because the lead was {own?.closed_because ?? (v.lead_stage === "won" ? "won" : "lost")} on {when ? <TimeText iso={when} /> : ""}.{!closed && " To send this version, ask for approval again or make changes."}</>,
        actions: [askAgain("primary"), makeChanges("outline"), discard("quiet")],
      };
      break;
    }
    case "voided":
      p = {
        heading: "Approval cancelled",
        body: <>{own?.decider_name ?? ""} approved it on {own?.decided_at ? <TimeText iso={own.decided_at} withTime /> : ""}, but the approval was cancelled on {own?.voided_at ? <TimeText iso={own.voided_at} withTime /> : ""}: {own?.void_reason ?? ""}. (Approvals shows it as Voided.) This version can't be sent. Ask again, or make changes to start version {next}.</>,
        actions: [askAgain("outline"), makeChanges("primary"), discard("quiet")],
      };
      break;
    case "sent": {
      const left = v.valid_until ? days(todayIST(), v.valid_until) : 0;
      const plan = v.sent_on ? (v.followup_days ?? []).map((d) => addDays(v.sent_on!, d)) : [];
      p = {
        heading: "Sent",
        body: (
          <>
            <span className="block">{v.sent_by_name ?? ""} marked it sent on {v.sent_on ? <TimeText iso={v.sent_on} /> : ""}. Prices are valid until {v.valid_until ? <TimeText iso={v.valid_until} /> : ""} ({plural(left, "day")} left). Space isn't reserved: it stays subject to availability until the security deposit is received.</span>
            {plan.length > 0 && <span className="block mt-1">Planned follow-ups: {joinNodes(plan.map((d) => <TimeText key={d} iso={d} />))}.</span>}
          </>
        ),
        // The latest sent version takes the outcome, also while a later draft is the current version (05b AC-1)
        actions: [
          act(v.version_no === v.latest_sent_version_no, "Accepted", "go", () => page.open({ kind: "accept", versionId: v.id })),
          act(v.version_no === v.latest_sent_version_no, "Declined", "outline", () => page.open({ kind: "decline", versionId: v.id })),
          makeChanges("quiet"),
        ],
      };
      break;
    }
    case "expired":
      p = {
        heading: "Expired",
        body: <>The prices were valid until {v.valid_until ? <TimeText iso={v.valid_until} /> : ""}, and no outcome was recorded. To offer again, make changes: version {next} is checked against today's tariff.</>,
        actions: [makeChanges("primary")],
      };
      break;
    case "accepted":
      p = {
        heading: "Accepted",
        body: <>{v.outcome_by_name ?? ""} recorded on {v.outcome_at ? <TimeText iso={v.outcome_at} /> : ""}{v.outcome_note ? <>: {quote(v.outcome_note)}</> : ""}. {v.lead_contact_name || v.lead_company || "The client"} agreed to the prices and terms in this version. Space isn't reserved until the security deposit is received.{!closed && " Mark the lead won when they sign up."}</>,
        actions: [act(true, "Mark won", "go", () => page.open({ kind: "won", versionId: v.id }))],
      };
      break;
    case "declined": {
      const label = refItems.data?.find((r) => r.list === "lost_reason" && r.code === v.outcome_reason)?.label ?? v.outcome_reason ?? "";
      p = {
        heading: "Declined",
        body: <>{v.outcome_by_name ?? ""} recorded on {v.outcome_at ? <TimeText iso={v.outcome_at} /> : ""}: {label}{v.outcome_detail ? ` (${v.outcome_detail})` : ""}.{v.outcome_note ? ` ${quote(v.outcome_note)}` : ""}</>,
        actions: [makeChanges("outline")],
      };
      break;
    }
    case "replaced": {
      const m = v.current_version_no;
      const carried = !!v.request_id && rows.some((r) => r.version_no > v.version_no && r.carried_approval_id === v.request_id);
      const cancelled = !carried && own?.voided_at ? own : undefined;
      p = {
        heading: `Replaced by version ${m}`,
        body: <>This is an earlier version, kept as it was.{v.sent_on && <> It was sent on <TimeText iso={v.sent_on} />.</>}{carried && ` Its approval carried over to version ${m}.`}{cancelled && <> Its approval was cancelled on <TimeText iso={cancelled.voided_at!} />: {cancelled.void_reason ?? ""}.</>}</>,
        actions: [<Link key="open" to={`/proposals/${v.proposal_id}/versions/${m}`} state={{ focus: "h1" }} className="inline-flex items-center h-11 text-pulse hover:underline">Open version {m}</Link>],
      };
      break;
    }
    case "discarded": {
      const who = people.data?.find((x) => x.user_id === v.discarded_by);
      p = {
        heading: "Discarded",
        body: <>{who ? who.full_name || who.email : ""} discarded it on {v.discarded_at ? <TimeText iso={v.discarded_at} /> : ""}{v.discard_reason ? <>: {quote(v.discard_reason)}</> : ""}. It was never sent.</>,
      };
      break;
    }
  }

  // S-P-UNSENT-LEAD-CLOSED (designer 2026-12-22): a never-sent draft or approved version on a closed lead
  const unsentClosed = closed && !v.sent_at && (v.status === "draft" || v.status === "approved");
  if (unsentClosed) {
    p = { heading: "This lead is closed",
      body: `Version ${v.version_no} was never sent, so it can't be sent or changed while the lead is closed. Reopen the lead to work on this proposal.` };
  }

  // S-P-ACCEPTED-LATER (05b B4): an unsent version of a proposal the client has accepted. The database refuses to
  // save, ask for or send it, so the only way on is to discard it (or withdraw its waiting request first).
  if (v.send_blocker === "accepted") {
    const waiting = v.status === "waiting";
    p = {
      heading: `Version ${v.latest_sent_version_no} was accepted`,
      body: `Accepted is final for this proposal, so version ${v.version_no} can't be changed or sent. For a changed deal, start a new proposal from the lead.`,
      actions: [waiting ? withdraw() : discard("outline")],
      note: waiting ? "To discard it, withdraw the request first." : undefined,
    };
  }

  // The panel shows once its facts are read, so its heading, body and actions arrive together
  const needsRequest = !!(v.request_id || v.carried_approval_id);
  if (people.isPending || settings.isPending || (needsRequest && approvals.isPending)
    || (v.status === "declined" && refItems.isPending)) return null;
  const actions = (p.actions ?? []).filter(Boolean);
  return (
    <Card className="p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">{p.heading}</h2>
        {p.badge}
      </div>
      <p className="text-sm text-ink-2">{p.body}</p>
      {v.sent_at && <EmailStatus version={v} onAgain={(title) => page.open({ kind: "again", versionId: v.id, title })} />}
      {closed && !unsentClosed && <p className="text-sm text-ink-2">{CLOSED_LINE}</p>}
      {actions.length > 0 && (
        <div role="group" aria-labelledby={headingId} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">{actions}</div>
      )}
      {p.note && !closed && <p className="text-xs text-ink-3">{p.note}</p>}
    </Card>
  );
}

/** The reasons a saved draft needs approval, in words (ux §4.5), from its saved lines and terms */
function draftReasons(v: ProposalVersionRow, lines: ProposalLineRow[]): string[] {
  const below = lines.filter((l) => Number(l.price_paise) < Number(l.tariff_paise));
  const out: string[] = [];
  if (below.length === 1) out.push(`${below[0].service_name} at ${below[0].location_name} is below tariff`);
  else if (below.length > 1) out.push(`${below.length} lines below tariff`);
  if (Number(v.deposit_paise) < Number(v.tariff_deposit_paise)) out.push("a lower deposit");
  if (Number(v.deposit_paise) > Number(v.tariff_deposit_paise)) out.push("a higher deposit");
  if (Number(v.notice_months) < Number(v.tariff_notice_months)) out.push("a shorter notice period");
  return out.length ? out : ["it differs from the tariff"];
}

/** Which send area a version gets (ux §6.3): the full panel, S-SEND-BLOCKED, the reduced panel, or none */
function SendArea({ version: v, lines, unsaved }: { version: ProposalVersionRow; lines: ProposalLineRow[]; unsaved: boolean }) {
  // Copying and printing change nothing, so a version the client has keeps them on a closed lead too (2026-12-22)
  if (v.status === "sent" || v.status === "expired" || v.status === "accepted" || v.status === "declined") return <ReducedPanel version={v} lines={lines} />;
  // Replaced after it was sent (designer 2026-12-22): the reduced panel, with the earlier-version line
  if (v.status === "replaced" && v.sent_at) return <ReducedPanel version={v} lines={lines} replacedBy={v.current_version_no} />;
  if (leadClosed(v.lead_stage)) return null;
  const sendable = (v.status === "draft" && !v.needs_approval) || v.status === "approved";
  if (!sendable) return null;
  if (v.send_blocker === null) return <SendPanel version={v} lines={lines} unsaved={unsaved} />;
  if (LINE_BLOCKERS.includes(v.send_blocker)) return <BlockedNote version={v} lines={lines} />;
  return null;
}

/** "Copy text": the clipboard, else S-CT-FALLBACK. Records nothing (ux §6.3). */
function CopyButton({ text, disabled }: { text: () => string; disabled?: boolean }) {
  const toast = useToast();
  const [fallback, setFallback] = useState<string | null>(null);
  async function copy() {
    const t = text();
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) throw new Error("No clipboard");
      await navigator.clipboard.writeText(t);
      toast("Copied. Paste it into your email or WhatsApp, then mark it sent.");
    } catch {
      setFallback(t);
    }
  }
  return (
    <>
      <Button variant="outline" disabled={disabled} onClick={() => { void copy(); }}>
        <Copy className="size-4" aria-hidden="true" />Copy text
      </Button>
      <CopyFallbackSheet open={fallback !== null} text={fallback ?? ""} onClose={() => setFallback(null)} />
    </>
  );
}

const linkButton = "inline-flex items-center justify-center gap-2 rounded-xl px-4 h-11 text-[15px] font-semibold border border-line bg-white text-ink hover:bg-mist whitespace-nowrap";

function PrintLink({ href, label, disabled }: { href: string; label: string; disabled?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-disabled={disabled ? "true" : undefined} tabIndex={disabled ? -1 : undefined}
      onClick={(e) => { if (disabled) e.preventDefault(); }}
      className={cx(linkButton, disabled && "opacity-50 cursor-not-allowed pointer-events-none")}>
      <Printer className="size-4" aria-hidden="true" />{label}
    </a>
  );
}

/** "Send this version" (ux §6.3): the valid-until date, copy and print, then "Mark as sent" */
function SendPanel({ version: v, lines, unsaved }: { version: ProposalVersionRow; lines: ProposalLineRow[]; unsaved: boolean }) {
  const settings = useSettings();
  const client = useClientText(v, lines);
  const base = useId();
  const page = useContext(PageContext);
  const emails = useProposalEmailsOn();
  const picked = page.picked?.versionId === v.id ? page.picked.date : null;
  if (!settings.data || !client.ready) return null;
  const validity = num(settings.data.proposal_validity_days, 30);
  const today = todayIST();
  const min = addDays(today, 1);
  const max = addDays(today, VALIDITY_CEILING);
  const date = picked ?? addDays(today, validity);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= min && date <= max;
  const off = unsaved || !valid || client.noFirm !== null;
  return (
    <Card className="p-4 space-y-3">
      <h2 className="text-lg font-semibold">Send this version</h2>
      {unsaved && <p className="text-sm text-ink-2">Save your changes first, so the client gets what's saved.</p>}
      {client.noFirm && <p className="text-sm text-ink-2">{client.noFirm}</p>}
      <ol className="list-decimal pl-5 space-y-4">
        <li>
          <Labelled id={`${base}-until`} caption="Prices valid until"
            hint={`${plural(validity, "day")} from today by default. The client text uses this date.`}
            error={valid ? undefined : `Pick a date between ${fmtDate(min)} and ${fmtDate(max)}.`}>
            {(a) => <input {...a} type="date" min={min} max={max} value={date} disabled={unsaved}
              onChange={(e) => page.setPicked({ versionId: v.id, date: e.target.value })}
              className="w-full sm:w-60 h-11 rounded-xl border border-line bg-white px-3 focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20 aria-[invalid=true]:border-alert disabled:bg-mist" />}
          </Labelled>
        </li>
        <li>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {emails && <EmailButton version={v} label="Send by email" primary disabled={off}
              onOpen={() => page.open({ kind: "email", versionId: v.id, validUntil: date })} />}
            <CopyButton text={() => client.text(date)} disabled={off} />
            <PrintLink href={`/proposals/${v.proposal_id}/versions/${v.version_no}/print?valid_until=${date}`} label="Print or save as PDF" disabled={off} />
          </div>
        </li>
        <li>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button variant={emails ? "outline" : "primary"} disabled={off} onClick={() => page.open({ kind: "mark", versionId: v.id, validUntil: date })}>Mark as sent</Button>
            <span className="text-sm text-ink-2">Do this after you've sent it yourself.</span>
          </div>
        </li>
      </ol>
    </Card>
  );
}

/** "Copy or print again" (ux §6.3): sent, accepted, declined and expired versions, with the stored valid-until date */
function ReducedPanel({ version: v, lines, replacedBy }: { version: ProposalVersionRow; lines: ProposalLineRow[]; replacedBy?: number }) {
  const client = useClientText(v, lines);
  if (!client.ready) return null;
  return (
    <Card className="p-4 space-y-3">
      <h2 className="text-lg font-semibold">Copy or print again</h2>
      {replacedBy !== undefined && (
        <p className="text-sm text-ink-2">This is an earlier version. Version {replacedBy} replaced it, so check this is the one the client needs.</p>
      )}
      {client.noFirm ? <p className="text-sm text-ink-2">{client.noFirm}</p> : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <CopyButton text={() => client.text(v.valid_until ?? todayIST())} />
          <PrintLink href={`/proposals/${v.proposal_id}/versions/${v.version_no}/print`} label="Print" />
        </div>
      )}
    </Card>
  );
}

/** S-SEND-BLOCKED (ux §6.3): why a version that would otherwise be sendable can't be sent yet */
function BlockedNote({ version: v, lines }: { version: ProposalVersionRow; lines: ProposalLineRow[] }) {
  const prices = usePriceList(v.send_blocker === "tariff_changed" || v.send_blocker === "line_not_offered");
  let why = "";
  if (v.send_blocker === "tariff_changed" && prices.data) {
    for (const l of lines) {
      const r = findRow(prices.data, l);
      if (r && r.tariff_id !== l.tariff_id) { why = `The tariff for ${l.service_name} at ${l.location_name} changed on ${fmtDate(r.effective_from)}.`; break; }
    }
  } else if (v.send_blocker === "line_not_offered" && prices.data) {
    const l = lines.find((x) => !findRow(prices.data!, x));
    if (l) why = `${l.service_name} at ${l.location_name} isn't offered any more.`;
  } else if (v.send_blocker === "below_min_quantity") {
    const l = lines.find((x) => x.quantity < x.min_quantity);
    if (l) why = `The minimum for ${l.service_name} is ${plural(l.min_quantity, l.per)}.`;
  } else if (v.send_blocker === "below_min_term") {
    const l = [...lines].sort((a, b) => b.min_commitment_months - a.min_commitment_months)[0];
    if (l && (v.term_months == null || v.term_months < l.min_commitment_months)) {
      why = `The minimum term for ${l.service_name} is ${plural(l.min_commitment_months, "month")}.`;
    }
  }
  const then = editable(v)
    ? "Save the draft again to use today's tariff, or change the line."
    : `Make changes to start version ${v.current_version_no + 1} on today's tariff.`;
  return (
    <Card className="p-4 space-y-2">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-5 shrink-0 text-amber" aria-hidden="true" />
        <h2 className="text-lg font-semibold">Can't be sent yet</h2>
      </div>
      <p className="text-sm text-ink-2">{why ? `${why} ${then}` : then}</p>
    </Card>
  );
}
