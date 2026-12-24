import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { Button, ErrorNote, Field, Input, Select, Sheet, Textarea } from "../../shared/ui";
import { useRefItems } from "../settings/data";
import { useDiscardProposalVersion, useRecordProposalOutcome, type ProposalVersionRow } from "./data";
import { Refusal, codedOf, useRereadClose } from "./sheets";

/** The database's limit on an outcome note and a discard reason */
const MAX_NOTE = 1000;
const SAVE_FAILED = "Couldn't save. Check your connection and try again.";
const clientName = (v: ProposalVersionRow) => v.lead_contact_name || v.lead_company || "the client";

type OutcomeProps = { version: ProposalVersionRow; onClose: () => void; onDone: () => void };

/** ux §7.2 "Mark as accepted". Accepting reserves no space, and the sheet always says so. */
export function AcceptSheet({ version: v, onClose, onDone }: OutcomeProps) {
  const [note, setNote] = useState("");
  const save = useRecordProposalOutcome({ done: "Marked as accepted. Mark the lead won when they sign up.", onDone });
  const coded = codedOf(save.error);
  const close = useRereadClose(onClose);
  const short = note.trim().length < 3;
  return (
    <Sheet open onClose={coded ? close : onClose} title="Mark as accepted" busy={save.isPending}
      footer={coded
        ? <Button variant="outline" onClick={close}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="go" busy={save.isPending} disabled={short}
            onClick={() => save.mutate({ p_version: v.id, p_outcome: "accepted", p_reason: null, p_detail: null, p_note: note })}>Mark as accepted</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Record that {clientName(v)} agreed to the prices and terms in version {v.version_no}.</p>
        <p className="flex gap-2 rounded-xl bg-mist p-3 text-sm text-ink">
          <Info className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>This doesn't reserve any space. Space is reserved only once the security deposit is received.</span>
        </p>
        {coded
          ? <Refusal error={coded} />
          : <>
            <Field label="What did they agree to?">
              <Textarea rows={3} maxLength={MAX_NOTE} value={note} readOnly={save.isPending} onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Agreed on a call; they'll pay the deposit next week" />
            </Field>
            {short && <p className="text-sm text-ink-2">Add a note to save.</p>}
            <div className="space-y-1 text-sm">
              <p className="font-medium text-ink">What happens next</p>
              <p className="text-ink-2">The lead moves to In discussion. Mark it won when they sign up.</p>
              {v.current_version_no > v.version_no && (
                <p className="text-ink-2">Version {v.current_version_no} can't be sent after this. You can discard it.</p>
              )}
            </div>
            {save.error && <ErrorNote error={SAVE_FAILED} />}
          </>}
      </div>
    </Sheet>
  );
}

/** ux §7.3 "Mark as declined": a lost reason (with its detail when it needs one) and a note. The lead stays open. */
export function DeclineSheet({ version: v, onClose, onDone }: OutcomeProps) {
  const items = useRefItems();
  const reasons = (items.data ?? []).filter((i) => i.list === "lost_reason" && i.active);
  const [reason, setReason] = useState("");
  const [detail, setDetail] = useState("");
  const [note, setNote] = useState("");
  const save = useRecordProposalOutcome({ done: "Marked as declined. The lead stays open.", onDone });
  const coded = codedOf(save.error);
  const close = useRereadClose(onClose);
  const picked = reasons.find((r) => r.code === reason);
  const missing = !picked ? "Pick a reason."
    : picked.needs_detail && detail.trim().length < 2 ? "Add the detail."
    : note.trim().length < 3 ? "Add a note." : null;
  return (
    <Sheet open onClose={coded ? close : onClose} title="Mark as declined" busy={save.isPending}
      footer={coded
        ? <Button variant="outline" onClick={close}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="danger" busy={save.isPending} disabled={missing !== null}
            onClick={() => save.mutate({ p_version: v.id, p_outcome: "declined", p_reason: reason,
              p_detail: picked?.needs_detail ? detail : null, p_note: note })}>Mark as declined</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">Record that {clientName(v)} said no to version {v.version_no}. The lead moves to In discussion and stays open; close it as lost if it's over.</p>
        {coded
          ? <Refusal error={coded} />
          : <>
            <Field label="Why">
              <Select value={reason} disabled={save.isPending} onChange={(e) => setReason(e.target.value)}>
                <option value="" disabled>Pick a reason</option>
                {reasons.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
              </Select>
            </Field>
            {items.isError && <ErrorNote error="Couldn't load the reasons. Close this and try again." />}
            {picked?.needs_detail && (
              <Field label={picked.detail_hint}>
                <Input value={detail} readOnly={save.isPending} onChange={(e) => setDetail(e.target.value)} />
              </Field>
            )}
            <Field label="Note">
              <Textarea rows={3} maxLength={MAX_NOTE} value={note} readOnly={save.isPending} onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Went with a space nearer their clients" />
            </Field>
            {missing && <p className="text-sm text-ink-2">{missing}</p>}
            {save.error && <ErrorNote error={SAVE_FAILED} />}
          </>}
      </div>
    </Sheet>
  );
}

/**
 * ux §7.4 "Discard": the whole proposal when nothing was ever sent, else every unsent version after the latest sent
 * one, and then the page opens that sent version (05b B5). `versions` are all the proposal's versions.
 */
export function DiscardSheet({ version: v, versions, onClose, onDone }: OutcomeProps & { versions: ProposalVersionRow[] }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const sentNo = v.latest_sent_version_no;
  const save = useDiscardProposalVersion({ done: sentNo === null ? "Proposal discarded" : `Version ${v.version_no} discarded` });
  const coded = codedOf(save.error);
  const close = useRereadClose(onClose);
  const unsentAfter = versions.filter((x) => x.version_no > (sentNo ?? 0) && !x.sent_at && !x.discarded_at).length;
  // An approval that was used to send the earlier version is never cancelled (05 AC-8)
  const usedToSend = versions.find((x) => x.version_no === sentNo)?.approval_id;
  const cancels = v.status === "approved" && v.applicable_approval_id !== usedToSend;

  async function onDiscard() {
    try {
      await save.mutateAsync({ p_version: v.id, p_reason: reason });
    } catch {
      return; // shown from save.error
    }
    if (sentNo === null) return onDone();
    // Read again before the page moves, so the sent version opens as the current one
    await qc.refetchQueries({ queryKey: ["proposals", "versions", v.proposal_id] }).catch(() => {});
    onClose();
    navigate(`/proposals/${v.proposal_id}/versions/${sentNo}`, { state: { focus: "h1" } });
  }

  return (
    <Sheet open onClose={coded ? close : onClose} title={sentNo === null ? "Discard proposal" : `Discard version ${v.version_no}`} busy={save.isPending}
      footer={coded
        ? <Button variant="outline" onClick={close}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Keep it</Button>
          <Button variant="danger" busy={save.isPending} onClick={() => { void onDiscard(); }}>Discard</Button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          {sentNo === null
            ? `Proposal ${v.ref} won't be sent. It stays on the lead as Discarded and can't be brought back.`
            : `Version ${v.version_no} won't be sent. Version ${sentNo} stays as the one the client has.`}
          {sentNo !== null && unsentAfter > 1 && ` Every unsent version after version ${sentNo} is discarded too.`}
          {cancels && " Its approval is cancelled."}
        </p>
        {coded
          ? <Refusal error={coded} />
          : <>
            <Field label="Why (optional)">
              <Input maxLength={MAX_NOTE} value={reason} readOnly={save.isPending} onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. They chose the other location, see the other proposal" />
            </Field>
            {save.error && <ErrorNote error="Couldn't discard it. Try again." />}
          </>}
      </div>
    </Sheet>
  );
}
