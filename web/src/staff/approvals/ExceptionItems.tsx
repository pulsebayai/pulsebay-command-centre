import { useQuery } from "@tanstack/react-query";
import { fmtDate } from "../../shared/format";
import { must, supabase } from "../../shared/supabase";
import { entityName, type EntityRow } from "../customers/data";
import { ITEM_LABEL } from "../customers/items";
import { personName, usePeople } from "../leads/data";
import type { ApprovalRow, ExceptionItem } from "./data";

/** Names of the customers that requests are about; the approvals view itself knows only leads (17, T4) */
export const useCustomerNames = (rows: ApprovalRow[]) => {
  const ids = [...new Set(rows.filter((r) => r.target_type === "customer").map((r) => r.target_id))].sort();
  return useQuery({
    queryKey: ["customers", "names", ids], enabled: ids.length > 0,
    queryFn: async () => new Map((must(await supabase.from("customers").select("id,name").in("id", ids)) as { id: string; name: string }[]).map((c) => [c.id, c.name])),
  });
};

/** An onboarding exception, item by item: what, why, who gets it and by when (17 FR-6) */
export function ExceptionItems({ items }: { items: ExceptionItem[] }) {
  const people = usePeople();
  const contacts = [...new Set(items.map((i) => i.contact_id).filter((x): x is string => !!x))].sort(), entities = [...new Set(items.map((i) => i.entity_id))].sort();
  const who = useQuery({
    queryKey: ["customers", "contact-names", contacts], enabled: contacts.length > 0,
    queryFn: async () => must(await supabase.from("customer_contacts").select("id,name").in("id", contacts)) as { id: string; name: string }[],
  });
  const companies = useQuery({
    queryKey: ["customers", "entity-names", entities], enabled: entities.length > 1,
    queryFn: async () => must(await supabase.from("legal_entities").select("id,legal_name,trade_name,proposed_name").in("id", entities)) as Pick<EntityRow, "id" | "legal_name" | "trade_name" | "proposed_name">[],
  });
  return (
    <div className="text-sm space-y-2">
      <p className="text-ink">Approving gives this customer its number before these are checked.</p>
      <ul className="space-y-2">{items.map((i) => {
        const person = who.data?.find((c) => c.id === i.contact_id)?.name, company = companies.data?.find((e) => e.id === i.entity_id);
        return (
          <li key={`${i.entity_id}/${i.item}/${i.contact_id}`} className="border-l-2 border-line pl-3 break-words">
            <p className="font-medium text-ink">{ITEM_LABEL[i.item]}{person && ` of ${person}`}{company && `, ${entityName(company)}`}</p>
            <p className="text-ink-2">{i.reason}</p>
            <p className="text-ink-3">{personName(people.data, i.responsible_id)}, by {fmtDate(i.due_on)}</p>
          </li>
        );
      })}</ul>
    </div>
  );
}
