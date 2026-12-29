import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button, ErrorNote, Field, Input, Select, Sheet, Textarea } from "../../shared/ui";
import { RpcError, rpc } from "../../shared/supabase";
import { useAction } from "../settings/data";
import { MatchLines } from "./CustomerPicker";
import { COMPANY_TYPES, CUSTOMER_REFRESH, useCustomerMatches, type CompanyType, type EntityRow } from "./data";

/** What the registration number is called for each kind of company */
export const regNoLabel = (t: CompanyType | null) => t === "llp" ? "LLPIN" : t === "partnership" || t === "proprietorship" ? "Registration number" : "CIN";

/** Add or change one of a customer's companies (14 FR-7). The database checks each number's format */
export function EntitySheet({ customerId, entity, onClose }: { customerId: string; entity: EntityRow | null; onClose: () => void }) {
  const [f, setF] = useState({
    company_type: entity?.company_type ?? null, legal_name: entity?.legal_name ?? "", trade_name: entity?.trade_name ?? "", intended_form: entity?.intended_form ?? null,
    proposed_name: entity?.proposed_name ?? "", registration_no: entity?.registration_no ?? "", pan: entity?.pan ?? "", gstin: entity?.gstin ?? "", udyam: entity?.udyam ?? "",
    registered_address: entity?.registered_address ?? "", billing_same: entity?.billing_same ?? true, billing_address: entity?.billing_address ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const [reason, setReason] = useState("");
  const [ticked, setTicked] = useState(false);
  const [refused, setRefused] = useState(false);

  const future = f.company_type === "to_be_registered";
  const personalPan = f.company_type === "proprietorship";
  // Only what the form shows is sent: a number typed before the type was changed isn't saved out of sight
  const p = { ...f, intended_form: future ? f.intended_form : null, proposed_name: future ? f.proposed_name : "", registration_no: future ? "" : f.registration_no,
    pan: future || personalPan ? "" : f.pan, gstin: future ? "" : f.gstin, billing_address: f.billing_same ? "" : f.billing_address };
  const changed = (typed: string, saved?: string | null) => typed.trim().toUpperCase() !== (saved ?? "").toUpperCase();
  const needsReason = !!entity && ((!!entity.legal_name && p.legal_name.trim() !== entity.legal_name)
    || (["registration_no", "pan", "gstin"] as const).some((k) => !!entity[k] && changed(p[k], entity[k])));
  const asked = (k: "registration_no" | "pan" | "gstin") => (changed(p[k], entity?.[k]) ? p[k].trim().toUpperCase() : "");
  const { matches } = useCustomerMatches({ pan: asked("pan"), gstin: asked("gstin"), registration_no: asked("registration_no"), exclude: customerId });

  const save = useAction(() => rpc("save_legal_entity", { p_id: entity?.id ?? null, p_customer: customerId, p, p_reason: needsReason ? reason : "", p_duplicates_checked: ticked }),
    { refresh: CUSTOMER_REFRESH, done: entity ? "Company saved" : "Company added", onDone: onClose });
  useEffect(() => { if (save.error instanceof RpcError && save.error.hint === "customer_duplicate") setRefused(true); }, [save.error]);
  const who = matches.map((m) => m.id).join();
  useEffect(() => setTicked(false), [who]);
  const mustTick = matches.length > 0 || refused;
  const missing = !(p.legal_name.trim() || p.trade_name.trim() || p.proposed_name.trim()) || (future && !f.intended_form) || (needsReason && reason.trim().length < 3) || (mustTick && !ticked);

  return (
    <Sheet open onClose={onClose} title={entity ? "Edit company" : "Add a company"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={missing} onClick={() => save.mutate(undefined)}>{entity ? "Save" : "Add"}</Button></>}>
      <div className="space-y-4">
        <Field label="Company type">
          <Select value={f.company_type ?? ""} onChange={(e) => set("company_type", (e.target.value || null) as CompanyType | null)}>
            <option value="">Not known yet</option>
            {COMPANY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </Field>
        {future && <>
          <Field label="What it will be">
            <Select value={f.intended_form ?? ""} onChange={(e) => set("intended_form", (e.target.value || null) as CompanyType | null)}>
              <option value="">Pick one</option>
              {COMPANY_TYPES.filter((t) => t.value !== "to_be_registered").map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </Field>
          <Field label="Proposed name"><Input value={f.proposed_name} maxLength={200} onChange={(e) => set("proposed_name", e.target.value)} /></Field>
          <p className="text-sm text-ink-3">The registration number, PAN and GSTIN are added after registration.</p>
        </>}
        <Field label="Legal name"><Input value={f.legal_name} maxLength={200} onChange={(e) => set("legal_name", e.target.value)} /></Field>
        <Field label="Trade name"><Input value={f.trade_name} maxLength={200} onChange={(e) => set("trade_name", e.target.value)} /></Field>
        {!future && <>
          <Field label={regNoLabel(f.company_type)}><Input value={f.registration_no} maxLength={60} onChange={(e) => set("registration_no", e.target.value)} /></Field>
          {personalPan ? <p className="text-sm text-ink-3">A proprietor's PAN is their own number, so it is collected with their documents, not here.</p>
            : <Field label="PAN"><Input value={f.pan} maxLength={20} onChange={(e) => set("pan", e.target.value)} /></Field>}
          <Field label="GSTIN"><Input value={f.gstin} maxLength={30} onChange={(e) => set("gstin", e.target.value)} /></Field>
        </>}
        <Field label="Udyam number"><Input value={f.udyam} maxLength={30} placeholder="UDYAM-" onChange={(e) => set("udyam", e.target.value)} /></Field>
        <Field label="Registered address"><Textarea rows={2} maxLength={1000} value={f.registered_address} onChange={(e) => set("registered_address", e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={f.billing_same} onChange={(e) => set("billing_same", e.target.checked)} /> Billing address is the same
        </label>
        {!f.billing_same && <Field label="Billing address"><Textarea rows={2} maxLength={1000} value={f.billing_address} onChange={(e) => set("billing_address", e.target.value)} /></Field>}
        {mustTick && (
          <div className="rounded-xl border border-amber/40 bg-[#FBF1DC] p-3 space-y-2">
            <p className="text-sm font-medium text-ink flex items-center gap-2"><AlertTriangle className="size-4 text-amber" /> Another customer has the same number</p>
            <MatchLines matches={matches} />
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
              <span>I've checked. This is a different customer.</span>
            </label>
          </div>
        )}
        {needsReason && <Field label="Reason for the change" hint="Kept in the audit log with the old value."><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
