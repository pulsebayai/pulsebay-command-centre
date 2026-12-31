import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, ErrorNote, Field, Input, Pills, Select, Sheet } from "../../shared/ui";
import { LocationPicker } from "../../shared/LocationPicker";
import { RpcError, rpc } from "../../shared/supabase";
import { useAction, useLocations } from "../settings/data";
import type { Lead } from "../leads/data";
import { useLeadProposals, useProposalLines } from "../proposals/data";
import { CustomerPicker, MatchLines, type Picked } from "./CustomerPicker";
import { COMPANY_TYPES, CUSTOMER_REFRESH, useClosedRecord, useCustomerMatches, useLeadCustomer, type CompanyType } from "./data";

const isDuplicate = (e: unknown) => e instanceof RpcError && e.hint === "customer_duplicate";

/**
 * Who a won lead is for: the customer it is linked to, an existing one, or a new one (14 FR-1, FR-2, FR-5).
 * Returns what to send and the fields to show. `error` is the save's error, so that the database's own duplicate
 * refusal brings up the tick even when the check while typing failed.
 */
export function useCustomerChoice(lead: Lead, error: unknown) {
  const link = useLeadCustomer(lead.id, lead.kind === "expansion");
  const earlier = useClosedRecord(lead.id);
  const closed = earlier.data ?? null;
  const versions = useLeadProposals(lead.id);
  const [accepted] = (versions.data ?? []).filter((v) => v.outcome === "accepted" && v.outcome_at).sort((a, b) => Date.parse(b.outcome_at!) - Date.parse(a.outcome_at!));
  const lines = useProposalLines(accepted?.id);
  const locations = useLocations();

  const [mode, setMode] = useState<"new" | "existing">("new");
  const [picked, setPicked] = useState<Picked | null>(null);
  // What staff typed; until then each field shows what is already known, which can arrive a moment later
  const [typed, setTyped] = useState<{ name?: string; contact_name?: string; company_type?: CompanyType | null; location_ids?: string[] }>({});
  const agreed = [...new Set((lines.data ?? []).map((l) => l.location_id))];
  const known = {
    name: closed?.name ?? (lead.company || lead.contact_name),
    contact_name: closed?.contact_name ?? lead.contact_name,
    company_type: closed?.company_type ?? null,
    location_ids: agreed.length && (!closed || Date.parse(accepted.outcome_at!) > Date.parse(closed.closed_at!)) ? agreed : closed?.location_ids ?? lead.location_ids,
  };
  const f = { ...known, ...typed };

  const linked = link.data?.customer ?? null;
  const asksNew = !linked && mode === "new";
  const check = useCustomerMatches({ mobile: lead.mobile, whatsapp: lead.whatsapp, email: lead.email, companies: [f.name, lead.company] }, asksNew);
  const [ticked, setTicked] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => { if (isDuplicate(error)) setRefused(true); }, [error]);
  const who = check.matches.map((m) => m.id).join();
  useEffect(() => setTicked(false), [who]);
  const mustTick = check.matches.length > 0 || refused;

  const waiting = lead.kind === "expansion" && link.isLoading;
  // Saving before these arrive would save the lead's details over better ones
  const loading = earlier.isLoading || versions.isLoading || lines.isLoading;
  const ready = !waiting && !link.isError && (linked ? true : mode === "existing" ? !!picked
    : !loading && f.name.trim().length >= 2 && !!f.contact_name.trim() && f.location_ids.length > 0 && (!mustTick || ticked));
  const payload = linked ? { customer_id: linked.id } : mode === "existing" ? { customer_id: picked?.id }
    : { name: f.name.trim(), contact_name: f.contact_name.trim(), company_type: f.company_type, location_ids: f.location_ids };

  const fields = link.isError ? (
    <div className="space-y-2"><ErrorNote error="Couldn't check which customer this lead is for." /><Button variant="outline" onClick={() => { void link.refetch(); }}>Try again</Button></div>
  ) : waiting ? <p className="text-sm text-ink-3">Checking the customer…</p> : linked ? (
    <p className="text-sm">This is for <b>{linked.name}</b>. It shows on their customer page, and no new customer is made.</p>
  ) : (
    <>
      <Field label="Who is this for?">
        <Pills value={mode} onChange={setMode} options={[{ value: "new", label: "New customer" }, { value: "existing", label: "Existing customer" }]} />
      </Field>
      {mode === "existing" ? <Field label="Customer"><CustomerPicker value={picked} onChange={setPicked} /></Field> : (
        <>
          {closed && <p className="text-sm text-ink-3">This opens the earlier record again, with everything typed in before.</p>}
          <Field label="Customer name"><Input value={f.name} maxLength={200} onChange={(e) => setTyped((t) => ({ ...t, name: e.target.value }))} /></Field>
          <Field label="Main contact" hint={closed ? undefined : "Their mobile, WhatsApp and email come from the lead."}>
            <Input value={f.contact_name} maxLength={200} onChange={(e) => setTyped((t) => ({ ...t, contact_name: e.target.value }))} /></Field>
          <Field label="Locations"><LocationPicker locations={locations.data ?? []} value={f.location_ids} onChange={(v) => setTyped((t) => ({ ...t, location_ids: v }))} /></Field>
          <Field label="Company type">
            <Select value={f.company_type ?? ""} onChange={(e) => setTyped((t) => ({ ...t, company_type: (e.target.value || null) as CompanyType | null }))}>
              <option value="">Not known yet</option>
              {COMPANY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </Field>
          {mustTick && (
            <div className="rounded-xl border border-amber/40 bg-[#FBF1DC] p-3 space-y-2">
              <p className="text-sm font-medium text-ink flex items-center gap-2"><AlertTriangle className="size-4 text-amber" /> We may already have this customer</p>
              <MatchLines matches={check.matches} action={(m) => <Button type="button" variant="outline" className="h-9" onClick={() => { setPicked({ id: m.id, name: m.name }); setMode("existing"); }}>Use {m.name}</Button>} />
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input type="checkbox" className="mt-1" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
                <span>I've checked. This is a different customer.</span>
              </label>
            </div>
          )}
        </>
      )}
    </>
  );
  return { ready, payload, checked: asksNew && ticked, fields };
}

/** For a lead won before customer records existed (FR-4): the same form, without the note */
export function CreateCustomerSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const save = useAction((a: { payload: object; checked: boolean }) => rpc("create_customer_for_won_lead", { p_lead: lead.id, p_customer: a.payload, p_duplicates_checked: a.checked }),
    { refresh: CUSTOMER_REFRESH, done: "Customer record created", onDone: onClose });
  const choice = useCustomerChoice(lead, save.error);
  return (
    <Sheet open onClose={onClose} title="Create customer record"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={!choice.ready} onClick={() => save.mutate(choice)}>Create</Button></>}>
      <div className="space-y-4">{choice.fields}<ErrorNote error={save.error} /></div>
    </Sheet>
  );
}
