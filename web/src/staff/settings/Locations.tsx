import { useState } from "react";
import { ExternalLink, MapPin, Pencil, Plus } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, ErrorNote, Field, Input, Sheet, Spinner, Textarea, Toggle, cx } from "../../shared/ui";
import { useAction, useLocations, useSettings, type Location } from "./data";

export function LocationsTab({ canEdit }: { canEdit: boolean }) {
  const locations = useLocations();
  const settings = useSettings();
  const [editing, setEditing] = useState<Location | "new" | null>(null);
  if (locations.isLoading || settings.isLoading) return <Spinner />;
  if (locations.error) return <ErrorNote error={locations.error} />;
  const options = (settings.data?.amenity_options as string[] | undefined) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <p className="text-sm text-ink-3">Address, amenities and the photo link fill in on proposals.</p>
        {canEdit && <Button variant="outline" onClick={() => setEditing("new")}><Plus className="size-4" /> Add location</Button>}
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {locations.data!.map((l) => (
          <Card key={l.id} className={cx("p-4", !l.active && "opacity-60")}>
            <div className="flex items-start gap-3">
              <MapPin className="size-5 text-pulse mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold">{l.name} <span className="text-xs text-ink-3 font-normal">{l.code}</span>
                  {!l.active && <span className="ml-2"><Badge>Closed</Badge></span>}</p>
                <p className="text-sm text-ink-2 mt-0.5">{l.address || <span className="text-amber">No address yet</span>}</p>
                {(l.manager_name || l.manager_phone) && <p className="text-sm text-ink-3 mt-1">Manager: {l.manager_name} {l.manager_phone && `· ${l.manager_phone}`}</p>}
                <div className="flex flex-wrap gap-1 mt-2">{l.amenities.map((a) => <Badge key={a}>{a}</Badge>)}</div>
                <div className="flex gap-4 mt-2 text-sm">
                  {l.maps_url ? <a className="text-pulse inline-flex items-center gap-1" href={l.maps_url} target="_blank" rel="noreferrer">Map <ExternalLink className="size-3" /></a>
                    : <span className="text-ink-3">No map link</span>}
                  {l.photos_url ? <a className="text-pulse inline-flex items-center gap-1" href={l.photos_url} target="_blank" rel="noreferrer">Photos <ExternalLink className="size-3" /></a>
                    : <span className="text-ink-3">No photo link</span>}
                </div>
              </div>
              {canEdit && <button className="p-2 rounded-lg hover:bg-mist text-ink-2" aria-label={`Edit ${l.name}`} onClick={() => setEditing(l)}><Pencil className="size-4" /></button>}
            </div>
          </Card>
        ))}
      </div>
      {editing && <LocationSheet location={editing === "new" ? null : editing} options={options} onClose={() => setEditing(null)} />}
    </div>
  );
}

function LocationSheet({ location, options, onClose }: { location: Location | null; options: string[]; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState(location?.name ?? "");
  const [address, setAddress] = useState(location?.address ?? "");
  const [maps, setMaps] = useState(location?.maps_url ?? "");
  const [photos, setPhotos] = useState(location?.photos_url ?? "");
  const [manager, setManager] = useState(location?.manager_name ?? "");
  const [phone, setPhone] = useState(location?.manager_phone ?? "");
  const [amenities, setAmenities] = useState<string[]>(location?.amenities ?? []);
  const [active, setActive] = useState(location?.active ?? true);
  const all = [...options, ...amenities.filter((a) => !options.includes(a))];
  const save = useAction(() => rpc("save_location", {
    p_id: location?.id ?? null, p_code: code, p_name: name, p_address: address, p_maps_url: maps, p_photos_url: photos,
    p_manager_name: manager, p_manager_phone: phone, p_amenities: amenities, p_active: active,
  }), { refresh: ["locations"], done: "Location saved", onDone: onClose });

  return (
    <Sheet open onClose={onClose} title={location ? location.name : "Add a location"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={name.trim().length < 2 || (!location && code.trim().length < 2)} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        {!location && <Field label="Short code" hint="2–6 capital letters or digits, like ANX. Can't be changed later.">
          <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} />
        </Field>}
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Address"><Textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Location manager"><Input value={manager} onChange={(e) => setManager(e.target.value)} /></Field>
          <Field label="Manager's phone"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </div>
        <Field label="Google Maps link"><Input value={maps} onChange={(e) => setMaps(e.target.value)} placeholder="https://maps.app.goo.gl/…" /></Field>
        <Field label="Photos link" hint="A shared Google Drive folder or album."><Input value={photos} onChange={(e) => setPhotos(e.target.value)} placeholder="https://…" /></Field>
        <Field label="Amenities" hint="The list of choices is edited under Follow-ups.">
          <div className="flex flex-wrap gap-2">
            {all.map((a) => {
              const on = amenities.includes(a);
              return <button key={a} type="button" aria-pressed={on} onClick={() => setAmenities(on ? amenities.filter((x) => x !== a) : [...amenities, a])}
                className={cx("h-8 px-3 rounded-full text-sm border", on ? "bg-ink text-white border-ink" : "bg-white text-ink-2 border-line")}>{a}</button>;
            })}
          </div>
        </Field>
        {location && <Toggle checked={active} onChange={setActive} label="Open" hint="Turn off for a location that has closed. Its history is kept." />}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
