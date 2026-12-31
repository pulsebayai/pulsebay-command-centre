import type React from "react";
import { useState } from "react";
import { Button, ErrorNote, Input } from "../../shared/ui";
import { useCustomers, type CustomerMatch, type CustomerRow } from "./data";

export type Picked = Pick<CustomerRow, "id" | "name">;

/** One open customer, found by typing. Shows the picked one with "Change customer" */
export function CustomerPicker({ value, onChange }: { value: Picked | null; onChange: (c: Picked | null) => void }) {
  const [q, setQ] = useState("");
  const customers = useCustomers(!value);
  if (value) return (
    <div className="flex items-center gap-3 rounded-xl border border-line px-3 min-h-11">
      <span className="flex-1 font-medium">{value.name}</span>
      <Button type="button" variant="quiet" className="h-9 px-0" onClick={() => onChange(null)}>Change customer</Button>
    </div>
  );
  const term = q.trim().toLowerCase();
  const found = (customers.data ?? []).filter((c) => c.state !== "closed" && `${c.name} ${c.customer_no ?? ""} ${c.search_text}`.toLowerCase().includes(term));
  const shown = term ? found.slice(0, 8) : [];
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find the customer" placeholder="Type a name, contact or number" />
      {customers.error && <div className="mt-2"><ErrorNote error={customers.error} /></div>}
      {term && !customers.isLoading && !customers.error && found.length === 0 && <p className="text-sm text-ink-3 mt-2">No customer matches.</p>}
      {shown.length > 0 && (
        <ul className="mt-2 rounded-xl border border-line divide-y divide-line overflow-hidden">
          {shown.map((c) => (
            <li key={c.id}><button type="button" className="w-full text-left px-3 py-2.5 hover:bg-mist" onClick={() => { onChange({ id: c.id, name: c.name }); setQ(""); }}>
              <span className="font-medium">{c.name}</span>
              <span className="block text-xs text-ink-3">{[c.customer_no ?? "Provisional", c.contact_name, c.location_names.join(", ")].filter(Boolean).join(" · ")}</span>
            </button></li>
          ))}
        </ul>
      )}
      {found.length > shown.length && term && <p className="text-xs text-ink-3 mt-1">{found.length - shown.length} more. Keep typing to narrow it down.</p>}
    </div>
  );
}

/** Who matched, as list items: name, number, owner and what is the same */
export function MatchLines({ matches, action }: { matches: CustomerMatch[]; action?: (m: CustomerMatch) => React.ReactNode }) {
  return (
    <ul className="text-sm space-y-2">
      {matches.map((m) => (
        <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex-1 min-w-48">
            <a href={`/customers/${m.id}`} target="_blank" rel="noopener" className="text-pulse font-medium">{m.name}</a>{" "}
            {m.customer_no ?? "Provisional"} · {m.owner_name} <span className="text-ink-3">(same {m.matched_on})</span>
          </span>
          {action?.(m)}
        </li>
      ))}
    </ul>
  );
}
