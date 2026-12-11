import { useState } from "react";
import { Button, Card, Spinner } from "../../shared/ui";
import { fmtDate } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import type { ApprovalRow } from "../approvals/data";
import { OverdueBadge, StatusBadge, TimeText, TYPE_LABEL, waitingText } from "../approvals/status";
import { WithdrawSheet } from "../approvals/WithdrawSheet";
import { FOCUS_EXTENSIONS, useFocusAfterLeadAction } from "./LeadFlag";
import type { Lead } from "./data";

/** §3 "Extensions" card: every request for the lead, newest first, on every lead */
export function Extensions({ lead, extensionCount, requests, loading, error, onRetry }: {
  lead: Lead; extensionCount: number; requests: ApprovalRow[] | undefined; loading: boolean; error: unknown; onRetry: () => void;
}) {
  const me = useMe();
  const focusAfter = useFocusAfterLeadAction(lead.id);
  const [withdrawing, setWithdrawing] = useState<ApprovalRow | null>(null);
  const sub = extensionCount === 0 ? "No extensions yet" : extensionCount === 1 ? "Extended once" : `Extended ${extensionCount} times`;
  const rows = [...(requests ?? [])].sort((a, b) => (a.requested_at < b.requested_at ? 1 : a.requested_at > b.requested_at ? -1 : 0));

  let content;
  if (loading) content = <Spinner label="Loading requests…" />;
  else if (error) content = (
    <div className="px-4 pb-4 text-sm">
      <p className="text-ink-2">Couldn't load extension requests.</p>
      <Button variant="quiet" className="h-8" onClick={onRetry}>Try again</Button>
    </div>
  );
  else if (!rows.length) content = (
    <div className="px-4 pb-4 text-sm">
      <p className="text-ink-2">No extension requests yet.</p>
      <p className="text-ink-3">{lead.is_open && lead.close_or_extend
        ? "Ask for more time from the Close or extend note above."
        : "You can ask for more time when a lead is flagged Close or extend."}</p>
    </div>
  );
  else content = (
    <ul className="divide-y divide-line border-t border-line">
      {rows.map((r) => (
        <li key={r.id} className="px-4 py-3 text-sm space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <StatusBadge status={r.status} />
            {r.status === "waiting" && r.overdue && <OverdueBadge />}
            <span className="text-ink-2">{TYPE_LABEL[r.type]}</span>
          </p>
          {r.extend_until && <p>More time until {fmtDate(r.extend_until)}</p>}
          <p className="text-ink-3">Asked by {r.requester_name} · <TimeText iso={r.requested_at} withTime /></p>
          <p className="text-ink-2 whitespace-pre-wrap">"{r.reason}"</p>
          {(r.status === "approved" || r.status === "rejected") && r.decided_at && <>
            <p className="text-ink-3">{r.status === "approved" ? "Approved" : "Rejected"} by {r.decider_name} · <TimeText iso={r.decided_at} withTime /></p>
            <p className="text-ink-2 whitespace-pre-wrap">"{r.decision_reason}"</p>
          </>}
          {r.status === "withdrawn" && r.decided_at && <>
            <p className="text-ink-3">Withdrawn by {r.decider_name} · <TimeText iso={r.decided_at} withTime /></p>
            <p className="text-ink-2 whitespace-pre-wrap">{r.decision_reason}</p>
          </>}
          {r.status === "no_longer_needed" && (
            <p className="text-ink-3">Closed without a decision: the lead was {r.closed_because === "won" ? "won" : "closed as lost"} on {fmtDate(r.decided_at)}.</p>
          )}
          {r.status === "waiting" && (
            <p className="flex flex-wrap items-center gap-3">
              <span className="text-ink-3">{waitingText(r.waiting_working_days)}</span>
              {(r.requested_by === me.user_id || me.isSuper) && (
                <Button variant="quiet" className="h-8" onClick={() => setWithdrawing(r)}>Withdraw</Button>
              )}
            </p>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <Card>
      <div className="px-4 pt-3 pb-2">
        <h2 tabIndex={-1} data-focus-target={FOCUS_EXTENSIONS} className="font-semibold focus:outline-none">Extensions</h2>
        <p className="text-xs text-ink-3">{sub}</p>
      </div>
      {content}
      {withdrawing && <WithdrawSheet request={withdrawing} onClose={() => setWithdrawing(null)}
        onDone={() => { setWithdrawing(null); void focusAfter(); }} />}
    </Card>
  );
}
