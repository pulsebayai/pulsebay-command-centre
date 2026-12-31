import { useEffect, useState } from "react";
import { Button, Card, ErrorNote, Field, Input, Pills, Spinner } from "../../shared/ui";
import { fmtDateTime } from "../../shared/format";
import { rpc } from "../../shared/supabase";
import { usePolicies, type PolicyRow, type PolicyWhen } from "../customers/onboarding-data";
import { personName, usePeople } from "../leads/data";
import { useAction } from "./data";

const WHEN: { value: PolicyWhen; label: string }[] = [{ value: "registration_desk", label: "Registration desk only" }, { value: "always", label: "Always" }, { value: "never", label: "Never" }];
const whenLabel = (w: PolicyWhen) => WHEN.find((x) => x.value === w)!.label.toLowerCase();

/** Super admins only (17 FR-3) */
export function OnboardingTab() {
  const policies = usePolicies();
  if (policies.isPending) return <Spinner />;
  if (policies.error || !policies.data.length) return <Card className="p-4 space-y-3 max-w-xl"><p className="text-sm font-medium">Couldn't load the onboarding policy.</p>
    <Button variant="outline" onClick={() => { void policies.refetch(); }}>Try again</Button></Card>;
  return <div className="space-y-4 max-w-2xl"><Policy now={policies.data[0]} /><Versions rows={policies.data} /></div>;
}

function Policy({ now }: { now: PolicyRow }) {
  const [address, setAddress] = useState(now.address_proof);
  const [reference, setReference] = useState(now.reference);
  const [reason, setReason] = useState("");
  const reset = () => { setAddress(now.address_proof); setReference(now.reference); setReason(""); };
  useEffect(reset, [now]);
  const save = useAction(() => rpc("set_onboarding_policy", { p_address_proof: address, p_reference: reference, p_reason: reason.trim() }), { fresh: true, refresh: ["onboarding_policies", "customers"], done: "Onboarding policy saved" });
  const changed = address !== now.address_proof || reference !== now.reference;
  return (
    <Card className="p-4 space-y-4">
      <div><h2 className="font-semibold">Onboarding policy</h2>
        <p className="text-sm text-ink-2 mt-1">When two extra items are asked for. A change applies to customers who have no number yet; the others keep the policy they were verified under.</p></div>
      <Field label="Extra address proof" hint="Asked of LLPs, partnerships, proprietorships and people whose company is still to be registered."><Pills options={WHEN} value={address} onChange={setAddress} /></Field>
      <Field label="Local reference contact" hint="Asked of proprietorships and people whose company is still to be registered."><Pills options={WHEN} value={reference} onChange={setReference} /></Field>
      {changed && <>
        <Field label="Reason for the change"><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
        <div className="flex gap-2 justify-end"><Button variant="outline" onClick={reset}>Undo</Button><Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </>}
    </Card>
  );
}

function Versions({ rows }: { rows: PolicyRow[] }) {
  const people = usePeople();
  return (
    <Card>
      <h2 className="font-semibold px-4 pt-4 pb-3">Changes so far</h2>
      <ul className="divide-y divide-line border-t border-line text-sm">{rows.map((p) => (
        <li key={p.version} className="px-4 py-3">
          <p>Address proof: {whenLabel(p.address_proof)}. Local reference: {whenLabel(p.reference)}.</p>
          <p className="text-ink-3 break-words">{[p.created_by && personName(people.data, p.created_by), fmtDateTime(p.created_at), p.reason].filter(Boolean).join(" · ")}</p>
        </li>
      ))}</ul>
    </Card>
  );
}
