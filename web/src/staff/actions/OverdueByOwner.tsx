import { Button, Card, ErrorNote, Spinner } from "../../shared/ui";
import { fmtDate, plural } from "../../shared/format";
import { useSettings } from "../settings/data";
import { ownerLabel, useActionSummary, type ActionCounts } from "./data";

/** Super admins: who has work that is late by more than the escalation setting. Choosing someone opens their list */
export function OverdueByOwner({ onPick }: { onPick: (o: ActionCounts) => void }) {
  const summary = useActionSummary(true);
  const days = Number(useSettings().data?.escalation_working_days ?? 3);
  const late = (summary.data ?? []).filter((o) => o.escalated > 0)
    .sort((a, b) => b.escalated - a.escalated || a.oldest_due_on.localeCompare(b.oldest_due_on) || a.owner_name.localeCompare(b.owner_name));
  let body;
  if (summary.isPending) body = <Spinner label="Loading overdue work…" />;
  else if (summary.isError) body = (
    <div className="space-y-2">
      <ErrorNote error="Couldn't load overdue work." />
      <Button variant="quiet" className="h-11 md:h-9" onClick={() => void summary.refetch()}>Try again</Button>
    </div>
  );
  else if (!late.length) body = <p className="text-sm text-ink-3">Nothing is more than {plural(days, "working day")} late.</p>;
  else body = (
    <>
      <p className="text-xs text-ink-3 mb-1">Actions more than {plural(days, "working day")} late. Choose a name to see that person's overdue actions.</p>
      <ul className="divide-y divide-line">
        {late.map((o) => (
          <li key={o.owner_id}>
            <button type="button" onClick={() => onPick(o)} className="w-full min-h-11 py-2 flex flex-wrap items-center gap-x-3 text-sm text-left rounded-lg hover:bg-mist md:px-2">
              <span className="flex-1 font-medium text-pulse">{ownerLabel(o)}</span>{" "}
              <span className="text-alert font-medium">{o.escalated} late</span>{" "}
              <span className="text-ink-3">Oldest {fmtDate(o.oldest_due_on)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
  return <Card className="p-4 mt-4"><h2 className="font-semibold mb-2">Overdue by owner</h2>{body}</Card>;
}
