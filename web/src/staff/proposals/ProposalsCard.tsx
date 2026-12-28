import { Link } from "react-router-dom";
import { FilePlus } from "lucide-react";
import { Button, Card, Spinner } from "../../shared/ui";
import { fmtDate, fmtDateTime, plural, rupees, todayIST } from "../../shared/format";
import { approvers, deciders, useLeadApprovals, type ApprovalRow } from "../approvals/data";
import { OverdueBadge, waitingText } from "../approvals/status";
import { useMe } from "../auth/AuthContext";
import { usePeople, type Lead } from "../leads/data";
import { useRefItems } from "../settings/data";
import { useLeadProposals, useProposalLines, type ProposalVersionRow } from "./data";
import { VersionBadge } from "./status";

/** Statuses under which an earlier sent version is still what the client holds (ux §3) */
const UNSENT_LATEST = new Set(["draft", "waiting", "approved", "rejected", "withdrawn", "closed", "voided"]);
const SPACE_REMINDER = "Space isn't reserved until the security deposit is received.";

/** Calendar days from today (India) to an ISO date */
const daysLeft = (iso: string) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(todayIST() + "T00:00:00Z")) / 86_400_000);

/** The latest activity on any version of a proposal (for newest-first rows) */
const activity = (vs: ProposalVersionRow[]) =>
  vs.flatMap((v) => [v.created_at, v.updated_at, v.sent_at, v.outcome_at, v.discarded_at]).filter((x): x is string => !!x)
    .reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a), "1970-01-01T00:00:00Z");

/** ux §3: the lead page's "Proposals" card */
export function ProposalsCard({ lead }: { lead: Lead }) {
  const me = useMe();
  const people = usePeople();
  const versions = useLeadProposals(lead.id);
  const reqs = useLeadApprovals(lead.id);
  const open = lead.is_open;

  // One row per proposal: its current version (else its highest), plus its versions for the "Client has" line
  const byProposal = new Map<string, ProposalVersionRow[]>();
  for (const v of versions.data ?? []) byProposal.set(v.proposal_id, [...(byProposal.get(v.proposal_id) ?? []), v]);
  const proposals = [...byProposal.values()]
    .map((vs) => ({ vs, latest: vs.find((v) => v.is_current) ?? vs.reduce((a, b) => (b.version_no > a.version_no ? b : a)) }))
    .sort((a, b) => Date.parse(activity(b.vs)) - Date.parse(activity(a.vs)));
  const count = proposals.length;
  const sub = count === 0 ? "No proposals yet" : plural(count, "proposal");

  let content;
  if (versions.isLoading) content = <Spinner label="Loading proposals…" />;
  else if (versions.error) content = (
    <div className="px-4 pb-4 text-sm">
      <p className="text-ink-2">Couldn't load proposals.</p>
      <Button variant="quiet" className="h-11 md:h-8" onClick={() => { void versions.refetch(); }}>Try again</Button>
    </div>
  );
  else if (!count) content = (
    <div className="px-4 pb-4 text-sm">
      <p className="text-ink-2">No proposals yet.</p>
      <p className="text-ink-3">{open
        ? `Build one from today's tariff with New proposal. Anything below tariff ${me.isSuper ? `needs approval from ${approvers(people.data, me)}` : `goes to ${approvers(people.data, me)} for approval`} first.`
        : "Proposals can be made while a lead is open."}</p>
    </div>
  );
  else content = (
    <>
      {!open && <p className="px-4 pb-2 text-sm text-ink-3">This lead is closed. Reopen it to work on proposals.</p>}
      <ul className="divide-y divide-line border-t border-line">
        {proposals.map(({ vs, latest }) => (
          <ProposalRow key={latest.proposal_id} latest={latest} versions={vs} requests={reqs.data ?? []} />
        ))}
      </ul>
    </>
  );

  return (
    <Card>
      <div className="px-4 pt-3 pb-2 flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="flex-1">
          <h2 className="font-semibold">Proposals</h2>
          <p className="text-xs text-ink-3">{sub}</p>
        </div>
        {open && (
          <Link to={`/leads/${lead.id}/proposals/new`}
            className="inline-flex items-center justify-center gap-1.5 h-11 sm:h-9 px-3 rounded-xl border border-line text-sm font-medium hover:bg-mist w-full sm:w-auto">
            <FilePlus className="size-4" aria-hidden="true" /> New proposal
          </Link>
        )}
      </div>
      {content}
    </Card>
  );
}

function ProposalRow({ latest: v, versions, requests }: { latest: ProposalVersionRow; versions: ProposalVersionRow[]; requests: ApprovalRow[] }) {
  const lines = useProposalLines(v.id);
  const names = [...new Set([...(lines.data ?? [])].sort((a, b) => a.position - b.position).map((l) => l.location_name))];
  const sentNo = v.latest_sent_version_no;
  const clientHas = UNSENT_LATEST.has(v.status) && sentNo !== null && sentNo !== v.version_no
    ? versions.find((x) => x.version_no === sentNo) : undefined;
  return (
    <li className="px-4 py-3 text-sm space-y-1">
      <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
        <VersionBadge status={v.status} ready={v.send_blocker !== "accepted"} />
        <Link to={`/proposals/${v.proposal_id}`} className="font-medium text-pulse hover:underline">{v.ref} · Version {v.version_no}</Link>
      </div>
      {/* Lines 2 and 3 appear together once the location names are read (or the read failed: no names then) */}
      {!lines.isLoading && <>
        <p className="text-ink-2">{names.length ? `${names.join(", ")} · ` : ""}{rupees(v.monthly_paise)} a month + GST</p>
        <Line3 v={v} requests={requests} />
        {clientHas && <ClientHas v={clientHas} />}
      </>}
    </li>
  );
}

/** Line 3 by status (ux §3). Who decided, when and why come from the lead's requests. */
function Line3({ v, requests }: { v: ProposalVersionRow; requests: ApprovalRow[] }) {
  const people = usePeople();
  const items = useRefItems();
  const req = requests.find((r) => r.id === v.request_id);
  const draftLine = `Draft by ${v.prepared_by_name ?? ""} · last saved ${fmtDateTime(v.updated_at)}`;
  // Accepted is final for the proposal: whatever stage this later version reached, it can never be sent (05b AC-10)
  if (v.send_blocker === "accepted") return (
    <p className="text-ink-3">Version {v.latest_sent_version_no} was accepted, so version {v.version_no} can't be sent.</p>
  );
  let text: string | null = null;
  switch (v.status) {
    case "draft":
      text = draftLine + (v.needs_approval ? " · Needs approval before sending" : "");
      break;
    case "waiting":
      if (!req) return null;
      return (
        <p className="text-ink-3 flex flex-wrap items-center gap-2">
          <span>Asked {deciders(people.data, req.requested_by)} on {fmtDate(req.requested_at)} · {waitingText(req.waiting_working_days)}</span>
          {req.overdue && <OverdueBadge />}
        </p>
      );
    case "approved":
      if (v.carried_approval_id && !v.frozen_at) {
        const carried = requests.find((r) => r.id === v.carried_approval_id);
        text = `${draftLine}${carried?.target_version ? ` · Version ${carried.target_version}'s approval still applies` : ""} · Ready to send`;
      } else {
        const app = requests.find((r) => r.id === (v.applicable_approval_id ?? v.request_id));
        text = app ? `Approved by ${app.decider_name ?? ""} on ${fmtDate(app.decided_at)} · Ready to send` : "Ready to send";
      }
      break;
    case "rejected":
      if (req) text = `Rejected by ${req.decider_name ?? ""} on ${fmtDate(req.decided_at)}: "${req.decision_reason ?? ""}"`;
      break;
    case "withdrawn":
      if (req) text = `Request withdrawn on ${fmtDate(req.decided_at)}`;
      break;
    case "closed":
      if (req) text = `Request closed on ${fmtDate(req.decided_at)}: the lead was ${req.closed_because === "won" ? "won" : "lost"}`;
      break;
    case "voided":
      if (req) text = `Approval cancelled on ${fmtDate(req.voided_at)}: ${req.void_reason ?? ""}`;
      break;
    case "sent": {
      const n = v.valid_until ? daysLeft(v.valid_until) : 0;
      text = `Sent ${fmtDate(v.sent_on)} by ${v.sent_by_name ?? ""} · Valid until ${n <= 0 ? "today" : `${fmtDate(v.valid_until)} (${plural(n, "day")} left)`}`;
      break;
    }
    case "accepted":
      text = `Accepted on ${fmtDate(v.outcome_at)}. ${SPACE_REMINDER}`;
      break;
    case "declined": {
      const label = items.data?.find((i) => i.list === "lost_reason" && i.code === v.outcome_reason)?.label ?? v.outcome_reason ?? "";
      text = `Declined on ${fmtDate(v.outcome_at)}: ${label}`;
      break;
    }
    case "expired":
      text = `Expired on ${fmtDate(v.valid_until)}. Make changes to send a new version.`;
      break;
    case "discarded":
      text = `Discarded on ${fmtDate(v.discarded_at)}`;
      break;
    case "replaced":
      text = null;
      break;
  }
  return text ? <p className="text-ink-3">{text}</p> : null;
}

/** "Client has version {m}: sent {date}, valid until {date}" (or expired on, or accepted on) */
function ClientHas({ v }: { v: ProposalVersionRow }) {
  const tail = v.status === "expired" ? `expired on ${fmtDate(v.valid_until)}`
    : v.status === "accepted" ? `accepted on ${fmtDate(v.outcome_at)}`
    : v.status === "declined" ? `declined on ${fmtDate(v.outcome_at)}`
    : `valid until ${fmtDate(v.valid_until)}`;
  return <p className="text-ink-2">Client has version {v.version_no}: sent {fmtDate(v.sent_on)}, {tail}</p>;
}
