import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Sheet, Spinner, Textarea, Toggle, cx } from "../../shared/ui";
import { LocationPicker } from "../../shared/LocationPicker";
import { useAction, useLandlords, useLocations, type Landlord, type Location } from "./data";

export function LandlordsTab({ canEdit }: { canEdit: boolean }) {
  const landlords = useLandlords();
  const locations = useLocations();
  const [editing, setEditing] = useState<Landlord | "new" | null>(null);
  if (landlords.isLoading || locations.isLoading) return <Spinner />;
  const err = landlords.error ?? locations.error;
  if (err) return <ErrorNote error={err} />;
  const locs = locations.data!;
  const names = (ids: string[]) => ids.map((id) => locs.find((l) => l.id === id)?.name ?? "?").join(", ");

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <p className="text-sm text-ink-3">The building owners and partners behind each location. Their Command Centre logins are invited from Team.</p>
        {canEdit && <Button variant="outline" onClick={() => setEditing("new")}><Plus className="size-4" /> Add landlord</Button>}
      </div>
      {landlords.data!.length === 0 ? <Card><Empty title="No landlords added yet" /></Card> : (
        <Card>
          <ul className="divide-y divide-line">
            {landlords.data!.map((d) => (
              <li key={d.id} className={cx("px-4 py-3 flex items-center gap-3", !d.active && "opacity-60")}>
                <div className="flex-1 min-w-0">
                  <p className="font-medium">{d.name}{d.firm_name && <span className="text-ink-3 font-normal"> · {d.firm_name}</span>}</p>
                  <p className="text-sm text-ink-3">{[d.phone, d.email].filter(Boolean).join(" · ") || "No contact details"}</p>
                </div>
                <div className="hidden sm:block">{d.location_ids.length ? <Badge tone="blue">{names(d.location_ids)}</Badge> : <Badge tone="amber">No location</Badge>}</div>
                {canEdit && <button className="p-2 rounded-lg hover:bg-mist text-ink-2" aria-label={`Edit ${d.name}`} onClick={() => setEditing(d)}><Pencil className="size-4" /></button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {editing && <LandlordSheet landlord={editing === "new" ? null : editing} locations={locs} onClose={() => setEditing(null)} />}
    </div>
  );
}

function LandlordSheet({ landlord, locations, onClose }: { landlord: Landlord | null; locations: Location[]; onClose: () => void }) {
  const [f, setF] = useState({ name: landlord?.name ?? "", firm_name: landlord?.firm_name ?? "", phone: landlord?.phone ?? "",
    email: landlord?.email ?? "", notes: landlord?.notes ?? "", active: landlord?.active ?? true });
  const [locs, setLocs] = useState<string[]>(landlord?.location_ids ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = useAction(() => rpc("save_landlord", { p_id: landlord?.id ?? null, p_name: f.name, p_firm_name: f.firm_name, p_phone: f.phone,
    p_email: f.email, p_notes: f.notes, p_location_ids: locs, p_active: f.active }), { refresh: ["landlords"], done: "Landlord saved", onDone: onClose });
  return (
    <Sheet open onClose={onClose} title={landlord ? landlord.name : "Add a landlord"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button busy={save.isPending} disabled={f.name.trim().length < 2} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={f.name} onChange={set("name")} autoFocus /></Field>
        <Field label="Firm or company"><Input value={f.firm_name} onChange={set("firm_name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone"><Input inputMode="tel" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        </div>
        <Field label="Locations"><LocationPicker locations={locations} value={locs} onChange={setLocs} /></Field>
        <Field label="Notes" hint="For example the revenue share or what they may see. Their financial view settings come in release 1d.">
          <Textarea rows={3} value={f.notes} onChange={set("notes")} />
        </Field>
        {landlord && <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Active" />}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
