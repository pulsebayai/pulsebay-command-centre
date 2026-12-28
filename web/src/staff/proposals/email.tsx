import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { fmtDate, todayIST } from "../../shared/format";
import { Button, ErrorNote, Field, Sheet, Spinner, Textarea } from "../../shared/ui";
import { TimeText } from "../approvals/status";
import { useLead } from "../leads/data";
import { useSettings } from "../settings/data";
import { resultText } from "../settings/emails-data";
import {
  onItsWay, useEmailProposal, useEmailProposalAgain, useProposalEmailState, useProposalLines, useProposalLocations,
  type ProposalEmailState, type ProposalLineRow, type ProposalVersionRow, type SentHow,
} from "./data";
import { Refusal, WhatHappensNext, codedOf, summaryCls, useFollowupPlan, useRereadClose } from "./sheets";
import { emailText, noFirmText, proposalText } from "./text";

/** The India calendar date of a timestamp (YYYY-MM-DD) */
const istDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(iso));

/** The client text for this version (ux §10.1): the saved version and lines, and the dates it is shown with */
export function useClientText(v: ProposalVersionRow, lines: ProposalLineRow[]) {
  const ids = [...new Set(lines.map((l) => l.location_id))].sort();
  const locations = useProposalLocations(ids);
  const ready = ids.length === 0 || !!locations.data;
  const text = (validUntil: string, datePrepared = istDate(v.created_at)) => proposalText({
    version: v, lines, contactName: v.lead_contact_name, company: v.lead_company, locations: locations.data ?? [],
    preparerName: v.prepared_by_name ?? "", validUntil, datePrepared, billingDay: todayIST(),
  });
  /** Why nothing may go to the client yet, or null */
  const noFirm = ready ? noFirmText(lines, locations.data ?? [], v.sent_on ?? todayIST()) : null;
  return { ready, text, noFirm };
}

/** The proposal switch in Settings, Emails. Off until it is read */
export function useProposalEmailsOn(): boolean {
  const mode = useSettings().data?.proposal_emails;
  return mode === "team" || mode === "clients";
}

/** The lead's address as the database reads it */
const addressOf = (email?: string) => (email ?? "").trim().toLowerCase();

/** The button that opens the sheet, or what to do first when the lead has no email address */
export function EmailButton({ version: v, label, primary, disabled, onOpen }: {
  version: ProposalVersionRow; label: string; primary?: boolean; disabled?: boolean; onOpen: () => void;
}) {
  const lead = useLead(v.lead_id);
  if (!lead.data) return null;
  if (!addressOf(lead.data.email)) return (
    <p className="text-sm text-ink-2">
      <Link to={`/leads/${v.lead_id}`} className="inline-flex items-center min-h-11 text-pulse underline">Add the client's email</Link> to the lead to send it from here.
    </p>
  );
  return <Button variant={primary ? "primary" : "outline"} disabled={disabled} onClick={onOpen}>{label}</Button>;
}

// ── The sheet ───────────────────────────────────────────────────────────────

/**
 * "Send by email" (`validUntil` is the send panel's date) or, without a date, emailing a version that was already sent.
 * The database builds the email from the saved version. This sheet shows the same text, and only the note goes with the request.
 */
export function SendByEmailSheet({ version: v, validUntil, title, onClose, onDone, onDateReset }: {
  version: ProposalVersionRow; validUntil?: string; title: string; onClose: () => void; onDone: () => void; onDateReset?: () => void;
}) {
  const lead = useLead(v.lead_id);
  const lines = useProposalLines(v.id);
  const state = useProposalEmailState(v);
  const plan = useFollowupPlan();
  const [note, setNote] = useState("");
  const to = addressOf(lead.data?.email);
  const [sentTo, setSentTo] = useState("");
  const first = useEmailProposal({ done: `On its way to ${sentTo}. Next follow-up ${fmtDate(plan[0])}.`, onDone });
  const again = useEmailProposalAgain({ done: `On its way to ${sentTo}.`, onDone });
  const send = validUntil ? first : again;
  const coded = codedOf(send.error);
  // The lead's address changed after this opened: the sheet reads it again, and sending needs a second press
  const moved = coded?.hint === "client_email_changed";
  const over = !!send.error && !moved;
  const reread = useRereadClose(onClose, coded?.hint === "date_out_of_range" ? onDateReset : undefined);
  const close = send.error ? reread : onClose;
  const until = validUntil ?? v.valid_until ?? todayIST();
  const twice = !validUntil && (state.data?.status === "sent" || state.data?.status === "unsure");

  function onSend() {
    setSentTo(to);
    const failed = { onError: () => { void lead.refetch(); } };
    if (validUntil) first.mutate({ p_version: v.id, p_valid_until: validUntil, p_to_seen: to, p_note: note.trim() }, failed);
    else again.mutate({ p_version: v.id, p_to_seen: to, p_note: note.trim() }, failed);
  }

  let footer: ReactNode = <Button variant="outline" onClick={close}>Close</Button>;
  if (!over && lines.data && to) footer = (
    <>
      <Button variant="outline" disabled={send.isPending} onClick={close}>Cancel</Button>
      <Button busy={send.isPending} disabled={moved && (lead.isFetching || to === sentTo)} onClick={onSend} className="min-w-0">
        <span className="truncate">Send to {to}</span>
      </Button>
    </>
  );
  return (
    <Sheet open onClose={close} title={title} busy={send.isPending} footer={footer}>
      <div className="space-y-4">
        <div className={summaryCls}>
          <p className="font-medium text-ink">Proposal {v.ref}, version {v.version_no}</p>
          <p className="break-words">To {to || "nobody yet: the lead has no email address"} · <Link to={`/leads/${v.lead_id}`} className="inline-flex items-center min-h-11 text-pulse underline">Change it on the lead</Link></p>
          <p>Prices valid until <TimeText iso={until} /></p>
        </div>
        {coded && <Refusal error={coded} />}
        {send.error && !coded && <ErrorNote error="Couldn't tell whether it was sent. Close this and check the proposal before trying again." />}
        {!over && (
          <>
            {twice && <p className="text-sm text-ink-2">The client may get it twice.</p>}
            <Field label="Note to the client (optional)" hint="Goes above the proposal, after the greeting. Up to 500 characters.">
              <Textarea rows={3} maxLength={500} value={note} readOnly={send.isPending} onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Good to meet you today. The desks by the window are free from January." />
            </Field>
            {lines.isError
              ? <ErrorNote error="Couldn't load the proposal. Close this and try again." />
              : lines.data ? <Preview version={v} lines={lines.data} validUntil={until} note={note} /> : <Spinner label="Loading the email…" />}
            {validUntil
              ? <WhatHappensNext version={v} />
              : <p className="text-sm text-ink-2">The sent date and the follow-ups stay as they are.</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** The words of the email. An unsent version is dated today, because it is sent today */
function Preview({ version, lines, validUntil, note }: { version: ProposalVersionRow; lines: ProposalLineRow[]; validUntil: string; note: string }) {
  const client = useClientText(version, lines);
  if (!client.ready) return <Spinner label="Loading the email…" />;
  if (client.noFirm) return <p className="text-sm text-ink-2">{client.noFirm}</p>;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink-2">What the client gets</p>
      <div role="region" aria-label="What the client gets" tabIndex={0}
        className="max-h-64 overflow-y-auto rounded-xl border border-line p-3 text-sm whitespace-pre-line break-words">{emailText(client.text(validUntil, todayIST()), note)}</div>
      <p className="text-xs text-ink-3">Subject: "Proposal {version.ref} from Pulsebay". Replies come to you and to hello@pulsebay.in.</p>
    </div>
  );
}

// ── On a sent version ───────────────────────────────────────────────────────

const SENT_HOW: Record<SentHow, string> = {
  email: "Sent by email", whatsapp: "Sent by WhatsApp", paper: "Sent on paper", other: "Sent another way",
};

/** Under a sent version's status: how it went out, what became of its last email, and emailing it again.
 *  Versions sent before 06c have no record of how, so they show nothing about it */
export function EmailStatus({ version: v, onAgain }: { version: ProposalVersionRow; onAgain: (title: string) => void }) {
  const on = useProposalEmailsOn();
  const state = useProposalEmailState(v);
  const s = state.data;
  if (!s) return state.isError && on ? (
    <div className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
      <span>Couldn't check whether this was emailed.</span>
      <Button variant="quiet" className="h-11" onClick={() => { void state.refetch(); }}>Try again</Button>
    </div>
  ) : null;
  const label = s.emails > 0 ? "Email it again" : "Email it to the client";
  const waiting = onItsWay(s);
  return (
    <>
      {s.sent_how && s.sent_how !== "app" && <p className="text-sm text-ink-2">{SENT_HOW[s.sent_how]}</p>}
      <div role="status" className="text-sm text-ink-2 break-words">
        {s.status && <>Emailed to {s.to_email}: <Result state={s} now={state.dataUpdatedAt} /></>}
      </div>
      {on && v.status === "sent" && (s.can_email_again || waiting) && (
        <EmailButton version={v} label={label} disabled={waiting} onOpen={() => onAgain(label)} />
      )}
    </>
  );
}

/** "Accepted" is Amazon's word for it: an address that doesn't exist can still bounce later, to the mailbox in the proposal_bounce_to setting */
function Result({ state: s, now }: { state: ProposalEmailState; now: number }) {
  if (onItsWay(s)) return "Sending…";
  if (s.status === "sent") return <>Accepted <TimeText iso={s.finished_at!} withTime /></>;
  const [text] = resultText({ kind: "proposal", status: s.status!, reason: s.reason, attempts: 0, created_at: s.queued_at! }, now);
  return <strong className="font-semibold text-ink">{text}</strong>;
}
