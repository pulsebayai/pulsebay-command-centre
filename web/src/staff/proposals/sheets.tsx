import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, fmtDate, rupees, todayIST } from "../../shared/format";
import { RpcError } from "../../shared/supabase";
import { Button, ErrorNote, Field, Input, Pills, Sheet, Textarea } from "../../shared/ui";
import { CommercialEffect } from "../approvals/CommercialEffect";
import { SENT_OWN, approvers } from "../approvals/data";
import { TimeText } from "../approvals/status";
import { useMe } from "../auth/AuthContext";
import { useLead, usePeople } from "../leads/data";
import { useSettings } from "../settings/data";
import {
  PROPOSAL_REFRESH, useMarkProposalSent, useRequestProposalApproval, useStartProposalVersion, type ProposalVersionRow, type SentHow,
} from "./data";

/**
 * S-CT-FALLBACK (ux §6.3, AC-U13): the clipboard is missing or refused, so the client text is shown in a read-only box,
 * already selected, to copy by hand. Copying records nothing, so there is no error toast.
 */
export function CopyFallbackSheet({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Runs after the sheet has moved focus in, so the whole text stays selected
  useEffect(() => {
    if (!open) return;
    const el = box.current;
    if (el) { el.focus(); el.setSelectionRange(0, el.value.length); }
  }, [open, text]);
  return (
    <Sheet open={open} onClose={onClose} title="Copy the text" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-3">
        <Field label="Proposal text">
          <textarea ref={box} readOnly rows={14} value={text}
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 font-mono text-sm focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20" />
        </Field>
        <p className="text-sm text-ink-2">Select all and copy it (Ctrl+C, or press and hold on a phone).</p>
      </div>
    </Sheet>
  );
}

// ── Shared by the action sheets ─────────────────────────────────────────────

/** A refusal the screens tell apart: the database's own text, picked by its hint, never by parsing the message (AC-16) */
export const codedOf = (e: unknown): RpcError | null => (e instanceof RpcError && e.hint ? e : null);

/** Coded refusals (AC-U5): the database text in role="alert", with anything the sheet adds under it */
export function Refusal({ error, extra }: { error: RpcError; extra?: string }) {
  return (
    <div role="alert" className="space-y-2">
      <ErrorNote error={error.message} />
      {extra && <p className="text-sm text-ink-2">{extra}</p>}
    </div>
  );
}

/** After a coded refusal "Close" reads the proposal again, so the page shows what changed */
export function useRereadClose(onClose: () => void, before?: () => void) {
  const qc = useQueryClient();
  return () => {
    before?.();
    PROPOSAL_REFRESH.forEach((k) => { void qc.invalidateQueries({ queryKey: [k] }); });
    onClose();
  };
}

export const summaryCls = "rounded-xl bg-mist p-3 space-y-2 text-sm";

/** "a", "a and b", "a, b and c" for nodes */
function joinNodes(items: ReactNode[]): ReactNode {
  return items.map((n, i) => <Fragment key={i}>{i === 0 ? "" : i === items.length - 1 ? " and " : ", "}{n}</Fragment>);
}

// ── §5 Ask for approval ─────────────────────────────────────────────────────

/** ux §5: opened by "Ask for approval", "Ask again" or "Save and ask for approval". Mounted only while open. */
export function AskProposalSheet({ version: v, onClose, onDone }: {
  version: ProposalVersionRow; onClose: () => void; onDone?: () => void;
}) {
  const me = useMe();
  const people = usePeople();
  const [reason, setReason] = useState("");
  const who = approvers(people.data, me, "You");
  const ask = useRequestProposalApproval({ done: me.isSuper ? SENT_OWN : `Sent to ${who} for approval`, onDone: onDone ?? onClose });
  const coded = codedOf(ask.error);
  const close = useRereadClose(onClose);
  const short = reason.trim().length < 10;
  return (
    <Sheet open onClose={coded ? close : onClose} title="Ask for approval" busy={ask.isPending}
      footer={coded
        ? <Button variant="outline" onClick={close}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button busy={ask.isPending} disabled={short}
            onClick={() => ask.mutate({ p_version: v.id, p_reason: reason })}>Send for approval</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{who} {me.isSuper ? "can decide it in Approvals" : "will decide"}. Until then this version can't be changed or sent. You can keep working the lead as normal.</p>
        <div className={summaryCls}>
          <p className="font-medium text-ink">Proposal {v.ref}, version {v.version_no}</p>
          <CommercialEffect terms={v.approval_terms} />
          <p className="text-ink-2">This is what {me.isSuper ? "the request will show" : `${who} will see`}.</p>
        </div>
        {coded
          ? <Refusal error={coded} />
          : <>
            <Field label="Why it's worth it" hint={me.isSuper ? "Required. It is kept with the request." : `Required. ${who} see this when they decide.`}>
              <Textarea rows={3} value={reason} readOnly={ask.isPending} onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. 12 seats for 11 months; they have an offer from another space at ₹3,400 a seat" />
            </Field>
            {short && <p className="text-sm text-ink-2">Add a reason of at least 10 characters to send.</p>}
            {ask.error && <ErrorNote error="Couldn't send the request. Check your connection and try again." />}
          </>}
      </div>
    </Sheet>
  );
}

// ── §7.1 Mark as sent ───────────────────────────────────────────────────────

const DEFAULT_PLAN = [2, 5, 10, 20];

/** The follow-up plan days from Settings (never fixed in code) */
function planDays(value: unknown): number[] {
  if (!Array.isArray(value)) return DEFAULT_PLAN;
  const days = value.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return days.length ? days : DEFAULT_PLAN;
}

/** The follow-up dates that sending today would plan */
export function useFollowupPlan(): string[] {
  const settings = useSettings();
  return planDays(settings.data?.followup_days_after_proposal).map((d) => addDays(todayIST(), d));
}

/** What sending this version changes, whether staff sent it themselves or Command Centre emails it */
export function WhatHappensNext({ version: v }: { version: ProposalVersionRow }) {
  const settings = useSettings();
  const lead = useLead(v.lead_id);
  const plan = useFollowupPlan();
  const n = v.version_no;
  const earlier = v.latest_sent_version_no !== null && v.latest_sent_version_no !== n ? v.latest_sent_version_no : null;
  const current = lead.data?.next_followup ?? null;
  if (!settings.data || lead.isPending) return null;
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium text-ink">What happens next</p>
      <ul className="list-disc pl-5 space-y-1 text-ink-2">
        <li>The lead moves to Proposal sent.</li>
        <li>Follow-ups are planned for {joinNodes(plan.map((d) => <TimeText key={d} iso={d} />))}. The next follow-up changes{current ? <> from <TimeText iso={current} /></> : ""} to <TimeText iso={plan[0]} />.</li>
        <li>Version {n} can't be changed after this. Any change starts version {n + 1}.</li>
        {earlier !== null && <li>Version {earlier} is replaced, and its follow-up plan stops.</li>}
      </ul>
    </div>
  );
}

const HOW: { value: SentHow; label: string }[] = [
  { value: "email", label: "Email" }, { value: "whatsapp", label: "WhatsApp" }, { value: "paper", label: "On paper" }, { value: "other", label: "Other" },
];

/**
 * ux §7.1: `validUntil` is the send panel's date (read-only here). `onDateReset` runs when the database refused the
 * date (`date_out_of_range`), as the sheet closes, so the panel goes back to its default.
 */
export function MarkSentSheet({ version: v, validUntil, onClose, onDone, onDateReset }: {
  version: ProposalVersionRow; validUntil: string; onClose: () => void; onDone?: () => void; onDateReset?: () => void;
}) {
  const plan = useFollowupPlan();
  const [note, setNote] = useState("");
  const [how, setHow] = useState<SentHow | null>(null);
  const send = useMarkProposalSent({ done: `Marked as sent. Next follow-up ${fmtDate(plan[0])}.`, onDone: onDone ?? onClose });
  const coded = codedOf(send.error);
  const close = useRereadClose(onClose, coded?.hint === "date_out_of_range" ? onDateReset : undefined);
  const n = v.version_no;
  return (
    <Sheet open onClose={coded ? close : onClose} title="Mark as sent" busy={send.isPending}
      footer={coded
        ? <Button variant="outline" onClick={close}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button busy={send.isPending} disabled={!how}
            onClick={() => { if (how) send.mutate({ p_version: v.id, p_valid_until: validUntil, p_how: how, p_note: note }); }}>Mark as sent</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Do this once you've sent version {n} to {v.lead_contact_name || v.lead_company || "the client"} yourself, by email, WhatsApp or on paper.</p>
        <div className={summaryCls}>
          <p className="font-medium text-ink">Proposal {v.ref}, version {n}</p>
          <p>{rupees(Number(v.monthly_paise))} a month + GST</p>
          <p>Prices valid until <TimeText iso={validUntil} /></p>
        </div>
        <WhatHappensNext version={v} />
        {coded
          ? <Refusal error={coded} />
          : <>
            <Field label="How did you send it?">
              <Pills options={HOW} value={how} onChange={(h) => { if (!send.isPending) setHow(h); }} />
            </Field>
            <Field label="Note (optional)">
              <Input value={note} readOnly={send.isPending} onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Sent by email to the founder; they'll reply after Monday's meeting" />
            </Field>
            {!how && <p className="text-sm text-ink-2">Choose how you sent it to mark it sent.</p>}
            {send.error && <ErrorNote error="Couldn't mark it sent. Check your connection and try again." />}
          </>}
      </div>
    </Sheet>
  );
}

// ── §7.5 Make changes ───────────────────────────────────────────────────────

/** The sheet's text by the current version's state (ux §7.5), with the carry sentences (D-2 as built, T2) */
function makeChangesText(v: ProposalVersionRow): string {
  const n = v.version_no;
  const m = v.current_version_no + 1;
  let text: string;
  if (v.status === "sent" || v.status === "expired") {
    text = `Version ${n} stays exactly as sent. Version ${m} starts as a draft copy, checked against today's tariff. When you mark it sent, the lead's follow-up plan starts again.`;
  } else if (v.status === "approved") {
    text = `Version ${n} won't be sent. Version ${m} starts as a draft copy, checked against today's tariff.`;
  } else if (v.status === "declined") {
    text = `Version ${n} stays declined. Version ${m} starts as a draft copy for a revised offer, checked against today's tariff.`;
  } else {
    text = `Version ${n} stays as it was. Version ${m} starts as a draft copy, checked against today's tariff.`;
  }
  if (v.applicable_approval_id) {
    text += " Its approval carries over while the prices, deposit, notice and term stay the same. Change any of them and it needs approval again.";
    if (v.status === "approved") text += ` If it needs approval again, version ${n}'s approval is cancelled.`;
  }
  return text;
}

/** ux §7.5 "Start version {n+1}": on success the page opens the new draft and focus goes to its h1 */
export function MakeChangesSheet({ version: v, onClose }: { version: ProposalVersionRow; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const next = v.current_version_no + 1;
  const start = useStartProposalVersion({ done: `Version ${next} started as a draft` });
  const coded = codedOf(start.error);
  const close = useRereadClose(onClose);
  const exists = coded?.hint === "draft_exists";
  const go = () => navigate(`/proposals/${v.proposal_id}/versions/${next}`, { state: { focus: "h1" } });

  async function onStart() {
    try {
      await start.mutateAsync({ p_proposal: v.proposal_id });
    } catch {
      return; // shown from start.error
    }
    // The new version is read before the page moves to it, so it never shows as missing
    await qc.refetchQueries({ queryKey: ["proposals", "versions", v.proposal_id] }).catch(() => {});
    onClose();
    go();
  }

  return (
    <Sheet open onClose={coded ? close : onClose} title={`Start version ${next}`} busy={start.isPending}
      footer={exists
        ? <><Button onClick={() => { close(); go(); }}>Open version {next}</Button>
          <Button variant="outline" onClick={close}>Close</Button></>
        : coded
          ? <Button variant="outline" onClick={close}>Close</Button>
          : <><Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button busy={start.isPending} onClick={() => { void onStart(); }}>Start version {next}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{makeChangesText(v)}</p>
        {coded
          ? <Refusal error={coded} extra={coded.hint === "line_not_offered" ? "Start a new proposal from the lead instead." : undefined} />
          : start.error && <ErrorNote error="Couldn't start a new version. Try again." />}
      </div>
    </Sheet>
  );
}
