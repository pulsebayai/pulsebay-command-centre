import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, ErrorNote, Field, Sheet, Textarea } from "../../shared/ui";
import { RpcError } from "../../shared/supabase";
import { fmtDate } from "../../shared/format";
import { useProposalRefs } from "../proposals/data";
import { useWithdraw, type ApprovalRow } from "./data";

/** Refusals shown as the database's own message, in place of the field (S-WD-ALREADY-DECIDED) */
const FINAL = new Set(["approval_already_decided", "approval_already_closed"]);

/**
 * A4 "Withdraw request": shared by the lead page and the queue. On success `onDone` runs (it closes the
 * sheet and moves focus, D8); without one, `onClose`.
 */
export function WithdrawSheet({ request, onClose, onDone }: { request: ApprovalRow; onClose: () => void; onDone?: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  // Price exception, deposit change and notice period are proposal requests (05 ux §7.6, N7)
  const customer = request.target_type === "customer", proposal = request.target_type === "proposal_version";
  const refs = useProposalRefs(proposal ? [request.target_id] : []);
  const ref = refs.data?.find((r) => r.id === request.target_id)?.ref;
  const save = useWithdraw({ done: "Request withdrawn", onDone: onDone ?? onClose });
  const err = save.error;
  const final = err instanceof RpcError && !!err.hint && FINAL.has(err.hint);
  const closeFinal = () => { qc.invalidateQueries({ queryKey: ["approvals"] }); onClose(); };
  return (
    <Sheet open onClose={final ? closeFinal : onClose} title="Withdraw request" busy={save.isPending}
      footer={final
        ? <Button variant="outline" onClick={closeFinal}>Close</Button>
        : <><Button variant="outline" onClick={onClose}>Keep it</Button>
          <Button variant="danger" busy={save.isPending} disabled={reason.trim().length < 3}
            onClick={() => save.mutate({ p_request: request.id, p_reason: reason })}>Withdraw request</Button></>}>
      <div className="space-y-4">
        {customer
          ? <p className="text-sm text-ink-2">The request to give this customer its number closes without a decision. You can ask again later.</p>
          : proposal
          ? <p className="text-sm text-ink-2">The request to approve {ref ? `proposal ${ref}, version ${request.target_version}` : `version ${request.target_version} of this proposal`} closes without a decision. This version can't be sent unless you ask again or make changes.</p>
          : <p className="text-sm text-ink-2">The request for more time until {fmtDate(request.extend_until)} closes without a decision. You can ask again later.</p>}
        {final
          ? <div role="alert"><ErrorNote error={err} /></div>
          : <>
            <Field label="Why you're withdrawing">
              <Textarea rows={3} value={reason} readOnly={save.isPending} onChange={(e) => setReason(e.target.value)}
                placeholder={customer ? "e.g. The missing papers came in" : proposal ? "e.g. The client now wants 8 seats, so I'm changing the proposal" : "e.g. They replied, so the lead isn't silent any more"} />
            </Field>
            {err && <ErrorNote error="Couldn't withdraw the request. Try again." />}
          </>}
      </div>
    </Sheet>
  );
}
