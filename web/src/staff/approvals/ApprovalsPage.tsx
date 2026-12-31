import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { Button, Card, Empty, ErrorNote, Field, PageTitle, Pills, Sheet, Spinner, Textarea, useToast } from "../../shared/ui";
import { RpcError } from "../../shared/supabase";
import { fmtDate, fmtDateTime, plural, todayIST } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import { useProposalRefs } from "../proposals/data";
import { CommercialEffect } from "./CommercialEffect";
import { ExceptionItems, useCustomerNames } from "./ExceptionItems";
import { WithdrawSheet } from "./WithdrawSheet";
import { useApprovalHistory, useApprovalQueue, useDecide, closedText, type ApprovalRow } from "./data";
import { OverdueBadge, StatusBadge, TimeText, TYPE_LABEL, decidedAfterText, waitingText } from "./status";

const SUB = "Requests that need a super admin's decision. Either of you can decide, your own requests included.";

/** Refusals shown as the server's message in place of the field, with "Close" (C3 S-DEC-ALREADY-*) */
const FINAL = new Set(["approval_already_decided", "approval_already_closed"]);

type Filter = "waiting" | "decided";
type Decision = "approved" | "rejected";
type Open = { kind: "decide"; row: ApprovalRow; decision: Decision; index: number } | { kind: "withdraw"; row: ApprovalRow; index: number };

/** "Priya Raman · Acme Labs" (the card heading's lead title) */
const headingTitle = (r: ApprovalRow) => [r.lead_contact_name, r.lead_company].filter(Boolean).join(" · ");
/** The lead's short title, as leadTitle() gives it elsewhere */
const shortTitle = (r: ApprovalRow) => r.lead_contact_name || r.lead_company || r.lead_ref || "";
/** Calendar days from today (India) to `iso` */
const daysFromToday = (iso: string) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(todayIST() + "T00:00:00Z")) / 86_400_000);
/** Customers' names by id, for requests about a customer (17) */
type CustomerNames = Map<string, string> | undefined;
const CustomerLink = ({ row, names }: { row: ApprovalRow; names: CustomerNames }) => (
  <Link to={`/customers/${row.target_id}`} className="text-pulse hover:underline">{names?.get(row.target_id) ?? "Open the customer"}</Link>
);
/** What the request would change */
const Effect = ({ row }: { row: ApprovalRow }) => row.type === "kyc_exception" ? <ExceptionItems items={row.terms.items ?? []} /> : <CommercialEffect terms={row.terms} />;
/** Proposal refs by proposal id (empty while loading or if the read fails) */
type Refs = Map<string, string>;
const isProposal = (r: ApprovalRow) => r.target_type === "proposal_version";

/** "Proposal {ref}, version {n}", linked to the version (05 ux §9.1); nothing until the ref is known */
function ProposalLine({ row, refs }: { row: ApprovalRow; refs: Refs }) {
  const ref = isProposal(row) ? refs.get(row.target_id) : undefined;
  if (!ref) return null;
  return (
    <p><Link to={`/proposals/${row.target_id}/versions/${row.target_version}`} className="text-pulse hover:underline">
      Proposal {ref}, version {row.target_version}</Link></p>
  );
}

const datePassed = (r: ApprovalRow) => r.type === "lead_extension" && !!r.extend_until && r.extend_until <= todayIST();

/** `/approvals`: the super admins' queue (spec UX §4 C1–C3) */
export default function ApprovalsPage() {
  const me = useMe();
  const [filter, setFilter] = useState<Filter>("waiting");
  const queue = useApprovalQueue(me.isSuper);
  const history = useApprovalHistory(me.isSuper && filter === "decided");

  if (me.isLandlord) return (
    <>
      <PageTitle title="Approvals" />
      <Card><Empty title="Approvals are for the Pulsebay team" action={<HomeLink />} /></Card>
    </>
  );
  if (!me.isSuper) return (
    <>
      <PageTitle title="Approvals" />
      <Card>
        <Empty title="Only super admins decide approvals" action={<HomeLink />}>
          You can ask for more time on a flagged lead, or for approval of a proposal, from the lead's page. Follow your requests under My requests on Home.
        </Empty>
      </Card>
    </>
  );
  return <Queue userId={me.user_id} filter={filter} setFilter={setFilter} queue={queue} history={history} />;
}

function HomeLink() {
  return <Link to="/" className="text-sm font-semibold text-pulse hover:underline">Go to Home</Link>;
}

type QueryState = { data?: ApprovalRow[]; isLoading: boolean; error: unknown; refetch: () => unknown };

function Queue({ userId, filter, setFilter, queue, history }: {
  userId: string; filter: Filter; setFilter: (f: Filter) => void; queue: QueryState; history: QueryState;
}) {
  const pageRef = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState<Set<string>>(() => new Set());
  const [open, setOpen] = useState<Open | null>(null);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const hide = (id: string) => setGone((g) => new Set(g).add(id));
  const proposalIds = [...new Set([...(queue.data ?? []), ...(filter === "decided" ? history.data ?? [] : [])]
    .filter(isProposal).map((r) => r.target_id))].sort();
  const refRows = useProposalRefs(proposalIds);
  const refs: Refs = new Map((refRows.data ?? []).map((r) => [r.id, r.ref]));

  const names = useCustomerNames([...(queue.data ?? []), ...(filter === "decided" ? history.data ?? [] : [])]).data;

  const waiting = [...(queue.data ?? [])]
    .filter((r) => !gone.has(r.id))
    .sort((a, b) => (a.requested_at < b.requested_at ? -1 : a.requested_at > b.requested_at ? 1 : 0));

  /** D8: the heading of the card now at `index`, else the last card's, else the page's h1 */
  const focusAfterDecision = useCallback((index: number) => {
    const page = pageRef.current;
    if (!page) return;
    const headings = Array.from(page.querySelectorAll<HTMLElement>("[data-approval-card]"));
    const target = headings[index] ?? headings[headings.length - 1];
    if (target) { target.focus(); return; }
    const h1 = page.querySelector<HTMLElement>("h1");
    if (h1) { h1.tabIndex = -1; h1.focus(); }
  }, []);

  // After a withdraw from a card, once the card has left the list (WithdrawSheet has no returnFocus)
  useEffect(() => {
    if (focusAt === null) return;
    focusAfterDecision(focusAt);
    setFocusAt(null);
  }, [focusAt, focusAfterDecision]);

  let body;
  if (filter === "waiting") {
    if (queue.isLoading) body = <Spinner label="Loading approvals…" />;
    else if (queue.error) body = <LoadError onRetry={() => queue.refetch()} />;
    else if (!waiting.length) body = (
      <Card><Empty title="Nothing waiting for a decision">New requests from the team show up here, oldest first.</Empty></Card>
    );
    else body = (
      <div className="space-y-3">
        {waiting.map((r, i) => (
          <WaitingCard key={r.id} row={r} refs={refs} names={names} own={r.requested_by === userId}
            onDecide={(decision) => setOpen({ kind: "decide", row: r, decision, index: i })}
            onWithdraw={() => setOpen({ kind: "withdraw", row: r, index: i })} />
        ))}
      </div>
    );
  } else {
    // Decided rows wait for the proposal refs (one read), so each row shows its proposal line from the start
    if (history.isLoading || refRows.isLoading) body = <Spinner label="Loading approvals…" />;
    else if (history.error) body = <LoadError onRetry={() => history.refetch()} />;
    else if (!history.data?.length) body = (
      <Card><Empty title="No decisions yet">Approved, rejected and withdrawn requests are kept here.</Empty></Card>
    );
    else body = (
      <Card>
        <ul className="divide-y divide-line">
          {history.data.map((r) => <DecidedRow key={r.id} row={r} refs={refs} names={names} />)}
        </ul>
      </Card>
    );
  }

  return (
    <div ref={pageRef}>
      <PageTitle title="Approvals" sub={SUB} />
      <Field label="Show" className="mb-4">
        <Pills<Filter> value={filter} onChange={setFilter}
          options={[{ value: "waiting", label: `Waiting (${waiting.length})` }, { value: "decided", label: "Decided" }]} />
      </Field>
      {body}
      {open?.kind === "decide" && (
        <DecisionSheet row={open.row} own={open.row.requested_by === userId} refs={refs} names={names} decision={open.decision}
          onClose={() => setOpen(null)}
          onGone={() => { hide(open.row.id); setOpen(null); }}
          returnFocus={() => focusAfterDecision(open.index)} />
      )}
      {open?.kind === "withdraw" && (
        <WithdrawSheet request={open.row} onClose={() => setOpen(null)}
          onDone={() => { hide(open.row.id); setOpen(null); setFocusAt(open.index); }} />
      )}
    </div>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load approvals." />
      <Button variant="outline" onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** "More time until {date} ({n} days from today)"; the bracket is left out once the date has come (D9) */
function MoreTime({ until, withDays }: { until: string; withDays: boolean }) {
  const n = daysFromToday(until);
  return <>More time until <TimeText iso={until} />{withDays && n > 0 ? ` (${plural(n, "day")} from today)` : ""}</>;
}

function WaitingCard({ row, refs, names, own, onDecide, onWithdraw }: {
  row: ApprovalRow; refs: Refs; names: CustomerNames; own: boolean; onDecide: (d: Decision) => void; onWithdraw: () => void;
}) {
  const headingId = useId();
  const passed = datePassed(row);
  const sameOwner = !!row.lead_owner_id && row.lead_owner_id === row.requested_by;
  return (
    <Card className="p-4">
      <h2 id={headingId} tabIndex={-1} data-approval-card="" className="font-semibold text-ink focus:outline-none">
        {TYPE_LABEL[row.type]}
        {(row.lead_id || row.lead_ref) && <>{" · "}
          {row.lead_id
            ? <Link to={`/leads/${row.lead_id}`} className="text-pulse hover:underline">{headingTitle(row)}</Link>
            : headingTitle(row)}
          {row.lead_ref && <span className="text-ink-3 font-normal"> {row.lead_ref}</span>}
        </>}
        {row.target_type === "customer" && <>{" · "}<CustomerLink row={row} names={names} /></>}
      </h2>
      <div className="mt-2 space-y-2 text-sm">
        <ProposalLine row={row} refs={refs} />
        {row.type === "lead_extension"
          ? <p className="text-ink">{row.extend_until && <MoreTime until={row.extend_until} withDays />}</p>
          : <Effect row={row} />}
        {/* Each item of an exception has its own reason above; the request's is all of them together */}
        {row.type !== "kyc_exception" && <div>
          <p className="text-xs font-medium text-ink-3">Reason</p>
          <p className="text-ink-2 whitespace-pre-line">{row.reason}</p>
        </div>}
        <p className="text-ink-2">
          Asked by {row.requester_name}
          {sameOwner ? " (lead owner)" : row.lead_owner_name ? ` · Lead owner ${row.lead_owner_name}` : ""}
        </p>
        <p className="text-ink-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Sent <TimeText iso={row.requested_at} withTime /> · {waitingText(row.waiting_working_days)}{row.overdue ? " — overdue" : ""}</span>
          {row.overdue && <OverdueBadge />}
        </p>
        {own && (
          <p className="text-ink-2 flex gap-2"><Info className="size-4 mt-0.5 shrink-0 text-pulse" aria-hidden="true" />
            This is your request. You can decide it yourself.</p>
        )}
        {passed && (
          <p className="text-ink-2">The date asked for ({fmtDate(row.extend_until)}) has passed, so approving it would change nothing. Reject it with a reason; {own ? "you" : row.requester_name} can ask again.</p>
        )}
      </div>
      <div role="group" aria-labelledby={headingId} className="mt-3 flex flex-col gap-1 md:flex-row md:items-center md:gap-2">
        <div className="grid grid-cols-2 gap-2 md:flex">
          <Button variant="go" disabled={passed} onClick={() => onDecide("approved")}>Approve</Button>
          <Button variant="outline" onClick={() => onDecide("rejected")}>Reject</Button>
        </div>
        <Button variant="quiet" className="self-start md:self-auto md:ml-auto" onClick={onWithdraw}>Withdraw</Button>
      </div>
    </Card>
  );
}

const ACTED: Partial<Record<ApprovalRow["status"], string>> = { approved: "Approved", rejected: "Rejected", withdrawn: "Withdrawn", voided: "Voided" };

function DecidedRow({ row, refs, names }: { row: ApprovalRow; refs: Refs; names: CustomerNames }) {
  return (
    <li className="px-4 py-3 text-sm space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={row.status} />
        <span className="text-ink-2">{TYPE_LABEL[row.type]}</span>
        {row.lead_id && (
          <Link to={`/leads/${row.lead_id}`} className="font-medium text-pulse hover:underline">
            {headingTitle(row)}{row.lead_ref ? ` ${row.lead_ref}` : ""}
          </Link>
        )}
        {row.target_type === "customer" && <CustomerLink row={row} names={names} />}
      </div>
      <ProposalLine row={row} refs={refs} />
      <p className="text-ink-3">Asked by {row.requester_name} · <TimeText iso={row.requested_at} /></p>
      <p className="text-ink-2">
        {row.status === "no_longer_needed"
          ? <>No longer needed: {closedText(row)}</>
          : <>{row.status === "voided" ? "Approved" : ACTED[row.status]}{row.decider_name ? ` by ${row.decider_name}` : ""}{row.decided_at && <> · <TimeText iso={row.decided_at} withTime /></>}</>}
      </p>
      {row.decision_reason && !(row.status === "no_longer_needed" && row.target_type === "customer") && <p className="text-ink-2 whitespace-pre-line">{row.decision_reason}</p>}
      {row.status === "voided" && row.voided_at && (
        <p className="text-ink-2"><time dateTime={row.voided_at}>{`Voided ${fmtDateTime(row.voided_at)}`}</time>{row.void_reason ? `: ${row.void_reason}` : ""}</p>
      )}
      {row.decision_working_days !== null && <p className="text-ink-3">{decidedAfterText(row.decision_working_days)}</p>}
    </li>
  );
}

/** C3: "Approve request" / "Reject request" */
function DecisionSheet({ row, own, refs, names, decision, onClose, onGone, returnFocus }: {
  row: ApprovalRow; own: boolean; refs: Refs; names: CustomerNames; decision: Decision; onClose: () => void; onGone: () => void; returnFocus: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const approve = decision === "approved";
  const word = approve ? "Approve" : "Reject";
  const customer = row.target_type === "customer", commercial = row.target_type === "proposal_version";
  const where = customer ? "customer" : commercial ? "proposal" : "lead";
  const ref = isProposal(row) ? refs.get(row.target_id) : undefined;
  const save = useDecide({
    onDone: () => {
      toast(approve
        ? (customer ? `Approved. ${names?.get(row.target_id) ?? "The customer"} has its customer number now.` : !commercial ? `Approved. ${shortTitle(row)} isn't flagged until ${fmtDate(row.extend_until)}.`
          : ref ? `Approved. ${own ? "You" : row.requester_name} can now send proposal ${ref}, version ${row.target_version}.` : "Approved.")
        : `Rejected. ${own ? "Your reason is kept" : `${row.requester_name} will see your reason`} on the ${where}.`);
      onGone();
    },
  });
  const err = save.error;
  const hint = err instanceof RpcError ? err.hint : undefined;
  const final = !!hint && FINAL.has(hint);
  const closeFinal = () => {
    void qc.invalidateQueries({ queryKey: ["approvals"] });
    onGone();
  };
  const ready = reason.trim().length >= 3;

  // CODE_NOT_FRESH_AGAIN and any other hint: the message itself; no hint: the generic text (C3)
  const error = err && !final
    ? <ErrorNote error={hint ? err : "Couldn't save the decision. Check your connection and try again."} />
    : null;

  return (
    <Sheet open onClose={final ? closeFinal : onClose} title={`${word} request`} busy={save.isPending} returnFocus={returnFocus}
      footer={final
        ? <Button variant="outline" onClick={closeFinal}>Close</Button>
        : <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant={approve ? "go" : "danger"} busy={save.isPending} disabled={!ready}
            onClick={() => save.mutate({ p_request: row.id, p_decision: decision, p_reason: reason })}>{word}</Button>
        </>}>
      <div className="space-y-4">
        <div className="rounded-xl bg-mist px-3 py-2.5 text-sm space-y-1">
          <p className="font-medium text-ink">{TYPE_LABEL[row.type]}</p>
          {row.lead_ref && <p className="text-ink-2">{headingTitle(row)} <span className="text-ink-3">{row.lead_ref}</span></p>}
          {customer && <p className="text-ink-2">{names?.get(row.target_id) ?? "A customer"}</p>}
          <ProposalLine row={row} refs={refs} />
          {row.type === "lead_extension"
            ? <p className="text-ink">{row.extend_until && <MoreTime until={row.extend_until} withDays={false} />}</p>
            : <Effect row={row} />}
          <p className="text-ink-2">Asked by {row.requester_name}</p>
          <p className="text-ink-2 whitespace-pre-line">"{row.reason}"</p>
        </div>
        {final
          ? (
            <div role="alert" className="flex gap-2 rounded-xl bg-mist px-3 py-2.5 text-sm text-ink">
              <Info className="size-4 mt-0.5 shrink-0 text-pulse" aria-hidden="true" /><span>{err?.message}</span>
            </div>
          )
          : <>
            <Field label={approve ? "Reason for approving" : "Reason for rejecting"}
              hint={customer ? "Shown with the request and kept in the audit log."
                : approve || own ? "Shown on the lead and kept in the audit log."
                : commercial ? `${row.requester_name} sees this on the proposal and the lead.` : `${row.requester_name} sees this on the lead page.`}>
              <Textarea rows={3} value={reason} readOnly={save.isPending} onChange={(e) => setReason(e.target.value)}
                placeholder={customer ? (approve ? "e.g. The PAN is applied for; the rest is fine" : "e.g. Get the signatory's ID first")
                  : commercial
                  ? (approve ? "e.g. 12 seats for 11 months is worth the discount" : "e.g. Too far below tariff; offer ₹3,800 a seat instead")
                  : (approve ? "e.g. Budget sign-off is real; worth two more weeks" : "e.g. No reply in 6 weeks; close it and set a check-back date")} />
            </Field>
            {!ready && <p className="text-xs text-ink-3">Add a reason to {approve ? "approve" : "reject"}.</p>}
            {error}
          </>}
      </div>
    </Sheet>
  );
}
