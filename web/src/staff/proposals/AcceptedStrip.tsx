import { ThumbsUp } from "lucide-react";
import { fmtDate } from "../../shared/format";
import { Button } from "../../shared/ui";
import type { Lead } from "../leads/data";
import { useLeadProposals } from "./data";

/**
 * S-L-ACCEPTED (ux §3; 05b B1): on an open lead, the most recently accepted proposal, whatever happens to the lead's
 * others. Nothing while the proposals load or if they fail: the Proposals card shows those states.
 */
export function AcceptedStrip({ lead, onMarkWon }: { lead: Lead; onMarkWon: () => void }) {
  const versions = useLeadProposals(lead.id);
  if (!lead.is_open || versions.isError) return null;
  const [v] = (versions.data ?? []).filter((x) => x.status === "accepted" && x.outcome_at)
    .sort((a, b) => Date.parse(b.outcome_at!) - Date.parse(a.outcome_at!));
  if (!v) return null;
  return (
    <div className="mt-4 rounded-xl border border-line bg-white p-3 flex gap-3 items-start">
      <ThumbsUp className="size-5 text-leaf-dark shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0 text-sm">
        <h2 className="font-medium text-ink">Proposal {v.ref} accepted</h2>
        <p className="text-ink-2">
          {lead.contact_name || lead.company} agreed to the prices and terms in version {v.version_no} on {fmtDate(v.outcome_at)}.
          {" "}Space isn't reserved until the security deposit is received. Mark the lead won when they sign up.
        </p>
        <Button variant="go" className="mt-2 h-11 md:h-9" onClick={onMarkWon}>Mark won</Button>
      </div>
    </div>
  );
}
