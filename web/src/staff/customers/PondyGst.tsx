import { useState } from "react";
import { Button, ErrorNote, Field, Input, Select, Sheet } from "../../shared/ui";
import { fmtDate } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { useAction } from "../settings/data";
import { CUSTOMER_REFRESH, entityName, type EntityRow, type PondyGstStatus } from "./data";

const HOW_FAR: { value: PondyGstStatus; label: string }[] = [
  { value: "not_needed", label: "Not needed" }, { value: "to_apply", label: "To apply" }, { value: "applied", label: "Applied" }, { value: "obtained", label: "Obtained" },
];

/** Under each company: its Pondicherry GST (FR-9), and whether it is registered yet (FR-8). Each reminder starts again when someone has checked */
export function Waiting({ e, many, open }: { e: EntityRow; many: boolean; open: boolean }) {
  const [editing, setEditing] = useState(false);
  const checked = useAction((what: "gst" | "registration") => rpc("onboarding_checked", { p_entity: e.id, p_what: what }), { refresh: CUSTOMER_REFRESH, done: "Noted. You will be reminded again" });
  const gst = e.pondy_gst ?? "not_needed", of = many ? ` for ${entityName(e)}` : "";
  const state = HOW_FAR.find((h) => h.value === gst)!.label + (e.pondy_gstin ? `, ${e.pondy_gstin}` : e.pondy_arn ? `, ARN ${e.pondy_arn}` : "");
  const last = (day: string | null | undefined) => (day ? <span className="text-ink-3"> Last checked on {fmtDate(day)}.</span> : null);
  return (
    <div className="mt-3 space-y-1">
      <p><span className="text-ink-3">Pondicherry GST: </span><span className="break-all">{state}.</span>{last(e.pondy_checked_on)}</p>
      {e.company_type === "to_be_registered" && <p><span className="text-ink-3">Registration: </span>Not registered yet.{last(e.registration_checked_on)}</p>}
      {open && <p className="flex flex-wrap gap-x-5">
        <Button variant="quiet" className="h-9" aria-label={`Change Pondicherry GST${of}`} onClick={() => setEditing(true)}>Change Pondicherry GST</Button>
        {(gst === "to_apply" || gst === "applied") && <Button variant="quiet" className="h-9" busy={checked.isPending} aria-label={`Pondicherry GST checked, still waiting${of}`} onClick={() => checked.mutate("gst")}>GST checked, still waiting</Button>}
        {e.company_type === "to_be_registered" && <Button variant="quiet" className="h-9" busy={checked.isPending} aria-label={`Registration checked, still waiting${of}`} onClick={() => checked.mutate("registration")}>Registration checked, still waiting</Button>}
      </p>}
      <ErrorNote error={checked.error} />
      {editing && <PondyGstSheet e={e} onClose={() => setEditing(false)} />}
    </div>
  );
}

function PondyGstSheet({ e, onClose }: { e: EntityRow; onClose: () => void }) {
  const [status, setStatus] = useState<PondyGstStatus>(e.pondy_gst ?? "not_needed");
  const [arn, setArn] = useState(e.pondy_arn ?? "");
  const [gstin, setGstin] = useState(e.pondy_gstin ?? "");
  // Only what the form shows is sent
  const p_arn = status === "applied" || status === "obtained" ? arn.trim() || null : null, p_gstin = status === "obtained" ? gstin.trim() || null : null;
  const save = useAction(() => rpc("set_pondy_gst", { p_entity: e.id, p_status: status, p_arn, p_gstin }), { refresh: CUSTOMER_REFRESH, done: "Pondicherry GST saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title="Pondicherry GST" footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={(status === "applied" && !p_arn) || (status === "obtained" && !p_gstin)} onClick={() => save.mutate(undefined)}>Save</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">For a company that needs a GST registration at our address. While it is still to come, the owner is reminded every month.</p>
        <Field label="How far is it?"><Select value={status} onChange={(x) => setStatus(x.target.value as PondyGstStatus)}>{HOW_FAR.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}</Select></Field>
        {(status === "applied" || status === "obtained") && <Field label={status === "obtained" ? "ARN (optional)" : "ARN"} hint="The application's number: 15 letters and digits."><Input value={arn} maxLength={30} onChange={(x) => setArn(x.target.value)} /></Field>}
        {status === "obtained" && <Field label="GSTIN" hint="A Pondicherry GSTIN starts with 34."><Input value={gstin} maxLength={30} onChange={(x) => setGstin(x.target.value)} /></Field>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
