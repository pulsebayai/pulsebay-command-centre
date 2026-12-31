import { Button, ErrorNote, Sheet, useToast } from "../../shared/ui";
import { plural } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { useAction } from "../settings/data";
import { CUSTOMER_REFRESH, type CustomerRow } from "./data";
import type { ChecklistRow } from "./onboarding-data";

/** FR-5: every item is done, so the customer gets its number */
export function VerifySheet({ c, rows, onClose }: { c: CustomerRow; rows: ChecklistRow[]; onClose: () => void }) {
  const toast = useToast();
  const skipped = rows.filter((r) => r.status === "not_applicable").length;
  const save = useAction(async () => { const number = await rpc<string>("verify_customer", { p_customer: c.id }); toast(`Verified. The number is ${number}.`); }, { fresh: true, refresh: [...CUSTOMER_REFRESH, "documents"], onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`Verify ${c.name}`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button variant="go" busy={save.isPending} onClick={() => save.mutate(undefined)}>Verify and issue the number</Button>
    </>}>
      <div className="space-y-4 text-sm text-ink-2">
        <p>Everything on the checklist is done.{skipped > 0 && ` ${plural(skipped, "item is", "items are")} marked as not applicable.`}</p>
        <p>The customer gets the next PBC- number. The number can't be taken back, and the win can't be undone after this. Your name, the time and the checklist as it stands are kept.</p>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
