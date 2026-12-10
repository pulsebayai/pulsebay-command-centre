import { useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Flag } from "lucide-react";
import { Button, ErrorNote, Field, Input, Sheet, Textarea } from "../../shared/ui";
import { RpcError } from "../../shared/supabase";
import { addDays, fmtDate, plural, todayIST } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import { useSettings } from "../settings/data";
import { APPROVAL_REFRESH, deciders, useRequestExtension, type ApprovalRow } from "../approvals/data";
import { OverdueBadge, waitingText } from "../approvals/status";
import { WithdrawSheet } from "../approvals/WithdrawSheet";
import type { Lead, LeadExtension, Person } from "./data";

/** D8 focus targets on the lead page: the flag banner's heading, else the Extensions card's heading */
export const FOCUS_FLAG = "lead-flag";
export const FOCUS_EXTENSIONS = "lead-extensions";

/**
 * After a successful Ask or Withdraw (D8): wait for the refreshed data, then focus the banner heading
 * "Close or extend" if the lead is still flagged, else the Extensions heading. The refetched data reaches
 * the screen a turn after the refresh resolves, so the target is looked for on later turns.
 */
export function useFocusAfterLeadAction(leadId: string) {
  const qc = useQueryClient();
  return useCallback(async () => {
    await Promise.all(APPROVAL_REFRESH.map((k) => qc.invalidateQueries({ queryKey: [k] }, { cancelRefetch: false })));
    const lead = qc.getQueryData<Lead | null>(["leads", leadId]);
    const want = lead?.is_open && lead.close_or_extend ? FOCUS_FLAG : FOCUS_EXTENSIONS;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 0));
      const el = document.querySelector<HTMLElement>(`[data-focus-target="${want}"]`);
      if (el) { el.focus(); return; }
    }
  }, [qc, leadId]);
}

const num = (v: unknown, fallback: number) => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? fallback : n;
};

const byNewest = (a: ApprovalRow, b: ApprovalRow) => (a.requested_at < b.requested_at ? 1 : a.requested_at > b.requested_at ? -1 : 0);

type Open = "ask" | "withdraw" | null;

/** A1 flag banner, A2 extended strip, and the A3 "Ask for more time" and A4 "Withdraw request" sheets */
export function LeadFlag({ lead, ext, requests, people }: {
  lead: Lead; ext: LeadExtension | null | undefined; requests: ApprovalRow[] | undefined; people: Person[] | undefined;
}) {
  const me = useMe();
  const settings = useSettings();
  const focusAfter = useFocusAfterLeadAction(lead.id);
  const [sheet, setSheet] = useState<Open>(null);
  const attempts = num(settings.data?.close_or_extend_attempts, 4);
  const silentDays = num(settings.data?.close_or_extend_silent_days, 30);
  const escalation = num(settings.data?.escalation_working_days, 3);

  if (!lead.is_open) return null;
  const firstLine = `${lead.unanswered_attempts >= attempts ? `${lead.unanswered_attempts} attempts without a reply` : `No reply for ${lead.silent_days} days`}.`;
  const sorted = requests ? [...requests].sort(byNewest) : undefined;
  const waiting = sorted?.find((r) => r.status === "waiting");
  const lastDone = sorted?.find((r) => r.status !== "waiting");
  const done = () => { setSheet(null); void focusAfter(); };

  let body: ReactNode = null;
  if (lead.close_or_extend) {
    if (ext === undefined || sorted === undefined) {
      body = <Banner><p className="text-ink-2">{firstLine}</p></Banner>;
    } else if (waiting) {
      const own = waiting.requested_by === me.user_id;
      const canWithdraw = own || me.isSuper;
      body = (
        <Banner actions={(canWithdraw || (me.isSuper && !own)) && <>
          {canWithdraw && <Button variant="ghost" className="h-9" onClick={() => setSheet("withdraw")}>Withdraw request</Button>}
          {me.isSuper && !own && <Link to="/approvals" className="text-sm font-semibold text-pulse hover:underline">Decide in Approvals</Link>}
        </>}>
          <p className="text-ink-2">{firstLine} {waiting.requester_name} asked {deciders(people, waiting.requested_by)} for more time until {fmtDate(waiting.extend_until)} on {fmtDate(waiting.requested_at)}. {waitingText(waiting.waiting_working_days)}.</p>
          {waiting.overdue && <p className="text-ink-2 mt-1 flex flex-wrap items-center gap-2"><OverdueBadge /> It has waited longer than {plural(escalation, "working day")}.</p>}
        </Banner>
      );
    } else if (lastDone?.status === "rejected") {
      const who = lastDone.requested_by === me.user_id ? "Your last request was" : `The last request, from ${lastDone.requester_name}, was`;
      body = (
        <Banner actions={<Button variant="outline" className="h-9" onClick={() => setSheet("ask")}>Ask again</Button>}>
          <p className="text-ink-2">{firstLine} {who} rejected by {lastDone.decider_name} on {fmtDate(lastDone.decided_at)}: "{lastDone.decision_reason}"</p>
        </Banner>
      );
    } else if ((ext?.extension_count ?? 0) > 0) {
      body = (
        <Banner actions={<Button variant="outline" className="h-9" onClick={() => setSheet("ask")}>Ask for more time</Button>}>
          <p className="text-ink-2">{firstLine} The extension until {fmtDate(ext?.extended_until)} has ended and there's still no reply. Close it as lost, or ask for more time again.</p>
        </Banner>
      );
    } else {
      body = (
        <Banner actions={<Button variant="outline" className="h-9" onClick={() => setSheet("ask")}>Ask for more time</Button>}>
          <p className="text-ink-2">{firstLine} Close it as lost with a reason, or ask {deciders(people, me.user_id)} for more time if there's a real chance.</p>
        </Banner>
      );
    }
  } else if (ext?.extension_active && sorted !== undefined) {
    const approved = sorted.find((r) => r.status === "approved" && r.extend_until === ext.extended_until);
    body = (
      <div className="mt-4 rounded-xl border border-line bg-white p-3 flex gap-3 items-start">
        <CalendarCheck className="size-5 text-pulse shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-sm">
          <h2 className="font-medium text-ink">Extended until {fmtDate(ext.extended_until)}</h2>
          <p className="text-ink-2">{approved && <>Approved by {approved.decider_name} on {fmtDate(approved.decided_at)}: "{approved.decision_reason}". </>}The lead isn't flagged until then.{approved && <> Unanswered attempts are counted again from {fmtDate(approved.decided_at)}.</>}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {body}
      {sheet === "ask" && <AskSheet lead={lead} people={people} silentDays={silentDays} onClose={() => setSheet(null)} onDone={done} />}
      {sheet === "withdraw" && waiting && <WithdrawSheet request={waiting} onClose={() => setSheet(null)} onDone={done} />}
    </>
  );
}

/** Today's banner look: Flag icon and the heading "Close or extend" (a D8 focus target) */
function Banner({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mt-4 rounded-xl border border-alert/30 bg-[#FCECE8] p-3 flex gap-3 items-start">
      <Flag className="size-5 text-alert shrink-0 mt-0.5" aria-hidden="true" />
      <div className="text-sm flex-1 min-w-0">
        <h2 tabIndex={-1} data-focus-target={FOCUS_FLAG} className="font-medium text-ink focus:outline-none">Close or extend</h2>
        {children}
        {actions && <div className="flex flex-wrap items-center gap-3 mt-2">{actions}</div>}
      </div>
    </div>
  );
}

/** Refusals shown as the database's message in role="alert", entries kept (S-ASK-ERROR) */
const ASK_REFUSALS = new Set(["approval_waiting_exists", "lead_not_flagged", "lead_closed", "date_out_of_range"]);

function AskSheet({ lead, people, silentDays, onClose, onDone }: {
  lead: Lead; people: Person[] | undefined; silentDays: number; onClose: () => void; onDone: () => void;
}) {
  const me = useMe();
  const qc = useQueryClient();
  const who = deciders(people, me.user_id);
  const today = todayIST();
  const min = addDays(today, 1);
  const max = addDays(today, silentDays);
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? max;
  const [reason, setReason] = useState("");
  const save = useRequestExtension({ done: `Request sent to ${who}`, onDone });
  const err = save.error;
  const hint = err instanceof RpcError ? err.hint : undefined;
  const refused = !!hint && ASK_REFUSALS.has(hint);
  const closeOnly = hint === "approval_waiting_exists";
  const closeRefresh = () => { APPROVAL_REFRESH.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); };
  const dateOk = !!date && date >= min && date <= max;
  const reasonOk = reason.trim().length >= 10;
  return (
    <Sheet open onClose={closeOnly ? closeRefresh : onClose} title="Ask for more time" busy={save.isPending}
      footer={closeOnly
        ? <Button variant="outline" onClick={closeRefresh}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button busy={save.isPending} disabled={!dateOk || !reasonOk}
            onClick={() => save.mutate({ p_lead: lead.id, p_until: date, p_reason: reason })}>Send request</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{who} will decide. Until then the lead stays flagged, and you can keep working it as normal.</p>
        {me.isSuper && <p className="text-sm text-ink-2">You can't approve your own request, so {who} decides this one.</p>}
        <Field label="Keep it open until" hint={`Up to ${silentDays} days from today (latest ${fmtDate(max)}). Pick an earlier date if you expect an answer sooner.`}>
          <Input type="date" min={min} max={max} value={date} readOnly={save.isPending} onChange={(e) => setPicked(e.target.value)} />
        </Field>
        <Field label="Why it's worth keeping" hint={`Required. ${who} see this when they decide.`}>
          <Textarea rows={3} value={reason} readOnly={save.isPending} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. They're waiting for budget sign-off at their board meeting on 20 Dec" />
        </Field>
        {!reasonOk && <p className="text-xs text-ink-3">Add a reason of at least 10 characters to send.</p>}
        {err && (refused
          ? <div role="alert"><ErrorNote error={err} /></div>
          : <ErrorNote error={`Couldn't send the request. Check your connection and try again. ${err.message}`} />)}
      </div>
    </Sheet>
  );
}
