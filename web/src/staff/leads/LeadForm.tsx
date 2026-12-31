import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Button, ErrorNote, Field, Input, Pills, Select, Sheet, Textarea, Toggle, cx } from "../../shared/ui";
import { LocationPicker } from "../../shared/LocationPicker";
import { addDays, toPaise, todayIST } from "../../shared/format";
import { useAction, useAggregators, useLocations, useRefItems, useServices } from "../settings/data";
import { useMe } from "../auth/AuthContext";
import { CustomerPicker, MatchLines, type Picked } from "../customers/CustomerPicker";
import { useCustomerMatches, useLeadCustomer } from "../customers/data";
import { STAGE_LABEL, owners, usePeople, type Duplicate, type Lead } from "./data";

type Form = {
  kind: "new" | "expansion"; existing_client: string; contact_name: string; designation: string; company: string;
  mobile: string; whatsapp_same: boolean; whatsapp: string; email: string;
  source: string; source_detail: string; aggregator_id: string; aggregator_ref: string;
  service_codes: string[]; seats: string; location_ids: string[]; move_in: string; duration_months: string; budget: string; notes: string;
  owner_id: string; next_followup: string;
};

function fromLead(l: Lead | null, me: string): Form {
  return {
    kind: l?.kind ?? "new", existing_client: l?.existing_client ?? "", contact_name: l?.contact_name ?? "", designation: l?.designation ?? "",
    company: l?.company ?? "", mobile: l?.mobile ?? "", whatsapp_same: !l || !l.whatsapp || l.whatsapp === l.mobile, whatsapp: l?.whatsapp ?? "",
    email: l?.email ?? "", source: l?.source ?? "", source_detail: l?.source_detail ?? "", aggregator_id: l?.aggregator_id ?? "",
    aggregator_ref: l?.aggregator_ref ?? "", service_codes: l?.service_codes ?? [], seats: l?.seats ? String(l.seats) : "",
    location_ids: l?.location_ids ?? [], move_in: l?.move_in ?? "", duration_months: l?.duration_months ? String(l.duration_months) : "",
    budget: l?.budget_paise ? String(l.budget_paise / 100) : "", notes: l?.notes ?? "",
    owner_id: me, next_followup: addDays(todayIST(), 1),
  };
}

/** `customer`: the client's record, null when their name is typed in, undefined when it isn't known (the link is then left alone) */
function payload(f: Form, customer: Picked | null | undefined) {
  return {
    ...(f.kind === "expansion" && customer !== undefined ? { customer_id: customer?.id ?? null } : {}),
    kind: f.kind, existing_client: f.kind === "expansion" ? customer?.name ?? f.existing_client : "", contact_name: f.contact_name, designation: f.designation,
    company: f.company, mobile: f.mobile, whatsapp_same: f.whatsapp_same, whatsapp: f.whatsapp_same ? f.mobile : f.whatsapp, email: f.email,
    source: f.source, source_detail: f.source_detail, aggregator_id: f.aggregator_id, aggregator_ref: f.aggregator_ref,
    service_codes: f.service_codes, seats: f.seats, location_ids: f.location_ids, move_in: f.move_in, duration_months: f.duration_months,
    budget_paise: f.budget ? toPaise(f.budget) : null, notes: f.notes, owner_id: f.owner_id, next_followup: f.next_followup,
  };
}

/** Same mobile, email or company as an open or won lead — checked as you type */
function useDuplicates(f: Form, exclude?: string) {
  const [dups, setDups] = useState<Duplicate[]>([]);
  useEffect(() => {
    const digits = f.mobile.replace(/\D/g, "");
    if (digits.length < 10 && !f.email.includes("@") && f.company.trim().length < 3) { setDups([]); return; }
    const t = setTimeout(async () => {
      try { setDups(await rpc<Duplicate[]>("find_duplicate_leads", { p_mobile: f.mobile, p_email: f.email, p_company: f.company, p_exclude: exclude ?? null })); }
      catch { setDups([]); }
    }, 400);
    return () => clearTimeout(t);
  }, [f.mobile, f.email, f.company, exclude]);
  return dups;
}

function DifferentEnquiry({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm cursor-pointer">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>I've checked these. This is a different enquiry, so add it anyway.</span>
    </label>
  );
}

export function LeadForm({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const me = useMe();
  const nav = useNavigate();
  const [f, setF] = useState<Form>(() => fromLead(lead, me.user_id));
  const [checked, setChecked] = useState(false);
  // Which customer an expansion is for: what was picked here, else the link the lead already has
  const link = useLeadCustomer(lead?.id, lead?.kind === "expansion");
  const linked: Picked | null | undefined = lead?.kind === "expansion" ? (link.isSuccess ? link.data?.customer ?? null : undefined) : null;
  const [picked, setPicked] = useState<Picked | null | undefined>(undefined);
  const customer = picked === undefined ? linked : picked;
  const [byName, setByName] = useState<boolean | null>(null);
  const typedIn = byName ?? (!!lead && lead.kind === "expansion" && link.isSuccess && !link.data);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const sources = useRefItems();
  const aggs = useAggregators();
  const services = useServices();
  const locations = useLocations();
  const people = usePeople();
  const dups = useDuplicates(f, lead?.id);
  const src = sources.data?.find((s) => s.list === "lead_source" && s.code === f.source);
  const needsAgg = f.source === "aggregator" || f.source === "consultant";
  const identifiable = !!(f.contact_name.trim() || f.mobile.trim() || f.email.trim() || f.aggregator_ref.trim());
  const matches = useCustomerMatches({ mobile: f.mobile, whatsapp: f.whatsapp_same ? "" : f.whatsapp, email: f.email, companies: [f.company], exclude: customer?.id }, !lead).matches.filter((m) => m.id !== customer?.id);
  useEffect(() => setChecked(false), [dups.length, matches.length]);

  const save = useAction(async () => {
    if (lead) { await rpc("update_lead", { p_id: lead.id, p: payload(f, customer) }); return lead.id; }
    return rpc<string>("create_lead", { p: payload(f, customer), p_duplicates_checked: checked });
  }, {
    refresh: ["leads", "lead_activities", "customers"], done: lead ? "Lead saved" : "Lead added",
  });
  const submit = () => save.mutate(undefined, { onSuccess: (id) => { onClose(); if (!lead && typeof id === "string") nav(`/leads/${id}`); } });
  const blocked = !identifiable || !f.source || (needsAgg && !f.aggregator_id) || (f.kind === "expansion" && customer === null && (!typedIn || f.existing_client.trim().length < 2))
    || (!lead && (!f.next_followup || !f.owner_id)) || (!lead && dups.length + matches.length > 0 && !checked);

  const longServices = useMemo(() => (services.data ?? []).filter((s) => s.term === "long" && s.active), [services.data]);

  return (
    <Sheet open onClose={onClose} title={lead ? `Edit ${lead.ref}` : "New lead"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={blocked} onClick={submit}>{lead ? "Save" : "Add lead"}</Button></>}>
      <div className="space-y-4">
        <Field label="Type">
          <Pills options={[{ value: "new", label: "New enquiry" }, { value: "expansion", label: "Existing client wants more" }]} value={f.kind} onChange={(v) => set("kind", v)} />
        </Field>
        {f.kind === "new" && linked && lead?.stage !== "won" && <p className="text-sm text-ink-3">This lead will no longer be linked to {linked.name}.</p>}
        {f.kind === "expansion" && (customer === undefined
          ? <p className="text-sm text-ink-3">{link.isError ? "Couldn't load which customer this is for. Saving won't change it." : "Checking the customer…"}</p>
          : typedIn && !customer ? <div>
            <Field label="Which client" hint="Only for a client who isn't in Command Centre yet."><Input value={f.existing_client} onChange={(e) => set("existing_client", e.target.value)} /></Field>
            <Button type="button" variant="quiet" className="h-9" onClick={() => setByName(false)}>Pick from the list</Button>
          </div> : <div>
            <Field label="Which client"><CustomerPicker value={customer} onChange={setPicked} /></Field>
            {!customer && <Button type="button" variant="quiet" className="h-9" onClick={() => { setPicked(null); setByName(true); }}>They aren't in the list</Button>}
          </div>)}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><Input value={f.contact_name} onChange={(e) => set("contact_name", e.target.value)} autoFocus={!lead} /></Field>
          <Field label="Designation"><Input value={f.designation} onChange={(e) => set("designation", e.target.value)} /></Field>
        </div>
        <Field label="Company" hint="Optional. Leave blank if they haven't registered yet."><Input value={f.company} onChange={(e) => set("company", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mobile"><Input inputMode="tel" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} placeholder="98400 12345" /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        </div>
        <Toggle checked={f.whatsapp_same} onChange={(v) => set("whatsapp_same", v)} label="WhatsApp is the same as the mobile" />
        {!f.whatsapp_same && <Field label="WhatsApp number"><Input inputMode="tel" value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></Field>}

        {matches.length > 0 && (
          <div className="rounded-xl border border-amber/40 bg-[#FBF1DC] p-3 space-y-2">
            <p className="text-sm font-medium text-ink flex items-center gap-2"><AlertTriangle className="size-4 text-amber" /> They may already be a customer</p>
            <MatchLines matches={matches} action={(m) => <Button type="button" variant="outline" className="h-9" onClick={() => { setPicked({ id: m.id, name: m.name }); set("kind", "expansion"); }}>It's for {m.name}</Button>} />
            {dups.length === 0 && <DifferentEnquiry checked={checked} onChange={setChecked} />}
          </div>
        )}
        {dups.length > 0 && (
          <div className="rounded-xl border border-amber/40 bg-[#FBF1DC] p-3 space-y-2">
            <p className="text-sm font-medium text-ink flex items-center gap-2"><AlertTriangle className="size-4 text-amber" /> {lead ? "Other leads look similar" : "We may already have this lead"}</p>
            <ul className="text-sm space-y-1">
              {dups.map((d) => (
                <li key={d.id}>
                  <Link to={`/leads/${d.id}`} target="_blank" className="text-pulse font-medium">{d.ref}</Link>{" "}
                  {[d.contact_name, d.company].filter(Boolean).join(", ")} · {STAGE_LABEL[d.stage]} · {d.owner_name} <span className="text-ink-3">(same {d.matched_on})</span>
                </li>
              ))}
            </ul>
            {!lead && <DifferentEnquiry checked={checked} onChange={setChecked} />}
          </div>
        )}

        <Field label="Where did it come from?">
          <Select value={f.source} onChange={(e) => set("source", e.target.value)}>
            <option value="" disabled>Pick a source</option>
            {(sources.data ?? []).filter((s) => s.list === "lead_source" && (s.active || s.code === f.source)).map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
          </Select>
        </Field>
        {needsAgg && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.source === "consultant" ? "Consultant" : "Aggregator"}>
              <Select value={f.aggregator_id} onChange={(e) => set("aggregator_id", e.target.value)}>
                <option value="" disabled>Pick one</option>
                {(aggs.data ?? []).filter((a) => a.kind === (f.source === "consultant" ? "consultant" : "aggregator") && (a.active || a.id === f.aggregator_id))
                  .map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </Field>
            <Field label="Their reference ID"><Input value={f.aggregator_ref} onChange={(e) => set("aggregator_ref", e.target.value)} /></Field>
          </div>
        )}
        {src?.needs_detail && !needsAgg && <Field label={src.detail_hint}><Input value={f.source_detail} onChange={(e) => set("source_detail", e.target.value)} /></Field>}

        <p className="text-sm font-medium text-ink-2 pt-1">What they need</p>
        <Field label="Services">
          <div className="flex flex-wrap gap-2">
            {longServices.map((s) => {
              const on = f.service_codes.includes(s.code);
              return <button key={s.code} type="button" aria-pressed={on}
                onClick={() => set("service_codes", on ? f.service_codes.filter((c) => c !== s.code) : [...f.service_codes, s.code])}
                className={cx("h-9 px-3.5 rounded-full text-sm font-medium border", on ? "bg-ink text-white border-ink" : "bg-white text-ink-2 border-line")}>{s.name}</button>;
            })}
          </div>
        </Field>
        <Field label="Preferred locations"><LocationPicker locations={locations.data ?? []} value={f.location_ids} onChange={(v) => set("location_ids", v)} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Seats"><Input inputMode="numeric" value={f.seats} onChange={(e) => set("seats", e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Move-in"><Input type="date" value={f.move_in} onChange={(e) => set("move_in", e.target.value)} /></Field>
          <Field label="For (months)"><Input inputMode="numeric" value={f.duration_months} onChange={(e) => set("duration_months", e.target.value.replace(/\D/g, ""))} /></Field>
        </div>
        <Field label="Budget a month (₹)" hint="Optional."><Input inputMode="decimal" value={f.budget} onChange={(e) => set("budget", e.target.value)} /></Field>
        <Field label="Notes"><Textarea rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>

        {!lead && (
          <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
            <Field label="Owner">
              <Select value={f.owner_id} onChange={(e) => set("owner_id", e.target.value)}>
                {owners(people.data).map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email}{p.user_id === me.user_id ? " (me)" : ""}</option>)}
              </Select>
            </Field>
            <Field label="Next follow-up" hint="Required for every open lead.">
              <Input type="date" min={todayIST()} value={f.next_followup} onChange={(e) => set("next_followup", e.target.value)} />
            </Field>
          </div>
        )}
        {!identifiable && <p className="text-xs text-ink-3">Enter at least a name, mobile, email or aggregator reference.</p>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
