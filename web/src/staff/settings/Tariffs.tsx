import { useMemo, useState } from "react";
import { History, Plus, Tag } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Pills, Select, Sheet, Spinner, Toggle, cx } from "../../shared/ui";
import { fmtDate, rupees, toPaise, todayIST } from "../../shared/format";
import {
  BASIS_LABEL, UNIT_LABEL, inForce, useAction, useLocations, useServices, useTariffs,
  type Location, type PriceBasis, type Service, type Tariff, type Unit,
} from "./data";

const SHORT_UNITS: Unit[] = ["hour", "day", "week"];

function depositText(t: Tariff) {
  if (t.deposit_kind === "months") return `${t.deposit_months} month${t.deposit_months === 1 ? "" : "s"} deposit`;
  if (t.deposit_kind === "fixed") return `${rupees(t.deposit_paise)} deposit`;
  return "No deposit";
}

export function TariffsTab({ canEdit }: { canEdit: boolean }) {
  const services = useServices();
  const tariffs = useTariffs();
  const locations = useLocations();
  const [editing, setEditing] = useState<{ service: Service; base?: Tariff } | null>(null);
  const [history, setHistory] = useState<Service | null>(null);
  const [addService, setAddService] = useState<Service | "new" | null>(null);
  const today = todayIST();

  if (services.isLoading || tariffs.isLoading || locations.isLoading) return <Spinner />;
  const err = services.error ?? tariffs.error ?? locations.error;
  if (err) return <ErrorNote error={err} />;
  const all = tariffs.data!;
  const locs = locations.data!;
  const locName = (id: string | null) => (id ? locs.find((l) => l.id === id)?.name ?? "?" : "All locations");

  const groups: { title: string; term: "long" | "short"; hint: string }[] = [
    { title: "Long-term plans", term: "long", hint: "Monthly prices. Deposits and notice follow the tariff unless Sankar or Raja approve otherwise." },
    { title: "Short-term bookings", term: "short", hint: "Hourly, day and weekly prices for passes and meeting rooms." },
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-3">
        All prices exclude GST. A change starts a new version from the date you pick; proposals and subscriptions keep the version they were priced on.
      </p>
      {groups.map((g) => (
        <section key={g.term}>
          <div className="flex items-end justify-between gap-3 mb-2">
            <div>
              <h2 className="font-semibold">{g.title}</h2>
              <p className="text-xs text-ink-3">{g.hint}</p>
            </div>
            {canEdit && g.term === "long" && <Button variant="outline" onClick={() => setAddService("new")}><Plus className="size-4" /> Add service</Button>}
          </div>
          <Card>
            <ul className="divide-y divide-line">
              {services.data!.filter((s) => s.term === g.term).map((s) => {
                const mine = all.filter((t) => t.service_code === s.code);
                const now = mine.filter((t) => inForce(t, today));
                const later = mine.filter((t) => t.effective_from > today);
                const general = now.filter((t) => t.location_id === null);
                const local = now.filter((t) => t.location_id !== null);
                const monthly = general.find((t) => t.unit === "month");
                return (
                  <li key={s.code} className={cx("px-4 py-3", !s.active && "opacity-60")}>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="flex-1 min-w-56">
                        <p className="font-medium">{s.name}
                          {s.existing_clients_only && <span className="ml-2 align-middle"><Badge tone="amber">Existing clients only</Badge></span>}
                          {!s.active && <span className="ml-2 align-middle"><Badge>Not offered</Badge></span>}
                        </p>
                        {s.description && <p className="text-sm text-ink-3">{s.description}</p>}
                      </div>
                      <div className="text-right min-w-40">
                        {g.term === "long" ? (
                          monthly ? (
                            <>
                              <p className="font-semibold">{rupees(monthly.price_paise)} <span className="font-normal text-ink-3 text-sm">{BASIS_LABEL[s.price_basis]} a month</span></p>
                              <p className="text-xs text-ink-3">
                                {depositText(monthly)}
                                {monthly.notice_months != null && ` · ${monthly.notice_months} month${monthly.notice_months === 1 ? "" : "s"} notice`}
                                {monthly.min_commitment_months > 0 && ` · ${monthly.min_commitment_months}-month commitment`}
                                {monthly.min_quantity > 1 && ` · min ${monthly.min_quantity}`}
                              </p>
                            </>
                          ) : <p className="text-sm text-amber font-medium">No price set</p>
                        ) : (
                          <p className="text-sm">
                            {SHORT_UNITS.map((u) => { const t = general.find((x) => x.unit === u); return t ? `${rupees(t.price_paise)}/${u}` : null; })
                              .filter(Boolean).join(" · ") || <span className="text-amber font-medium">No price set</span>}
                          </p>
                        )}
                      </div>
                    </div>
                    {(local.length > 0 || later.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {local.map((t) => <Badge key={t.id} tone="blue">{locName(t.location_id)}: {rupees(t.price_paise)}/{t.unit}</Badge>)}
                        {later.map((t) => <Badge key={t.id} tone="amber">{t.location_id ? `${locName(t.location_id)}: ` : ""}{rupees(t.price_paise)}/{t.unit} from {fmtDate(t.effective_from)}</Badge>)}
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1">
                      {canEdit && <Button variant="quiet" className="h-8 px-2" onClick={() => setEditing({ service: s, base: monthly ?? general[0] })}><Tag className="size-4" /> Change price</Button>}
                      {mine.length > 0 && <Button variant="quiet" className="h-8 px-2" onClick={() => setHistory(s)}><History className="size-4" /> History</Button>}
                      {canEdit && <Button variant="quiet" className="h-8 px-2 text-ink-3" onClick={() => setAddService(s)}>Edit service</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      ))}
      {editing && <TariffSheet service={editing.service} base={editing.base} locations={locs} onClose={() => setEditing(null)} />}
      {history && <HistorySheet service={history} tariffs={all.filter((t) => t.service_code === history.code)} locName={locName} canEdit={canEdit} onClose={() => setHistory(null)} />}
      {addService && <ServiceSheet service={addService === "new" ? null : addService} onClose={() => setAddService(null)} />}
    </div>
  );
}

function TariffSheet({ service, base, locations, onClose }: { service: Service; base?: Tariff; locations: Location[]; onClose: () => void }) {
  const long = service.term === "long";
  const [location, setLocation] = useState<string>("");
  const [unit, setUnit] = useState<Unit>(long ? "month" : (base?.unit ?? "hour"));
  const [price, setPrice] = useState(base ? String(base.price_paise / 100) : "");
  const [gst, setGst] = useState(String(base?.gst_percent ?? 18));
  const [depKind, setDepKind] = useState<Tariff["deposit_kind"]>(base?.deposit_kind ?? (long ? "months" : "none"));
  const [depMonths, setDepMonths] = useState(String(base?.deposit_months ?? ""));
  const [depAmount, setDepAmount] = useState(base?.deposit_paise ? String(base.deposit_paise / 100) : "");
  const [notice, setNotice] = useState(base?.notice_months != null ? String(base.notice_months) : "");
  const [commit, setCommit] = useState(String(base?.min_commitment_months ?? 0));
  const [minQty, setMinQty] = useState(String(base?.min_quantity ?? 1));
  const [capacity, setCapacity] = useState(base?.capacity_note ?? "");
  const [from, setFrom] = useState(todayIST());
  const [reason, setReason] = useState("");
  const paise = toPaise(price);

  const save = useAction(() => rpc("set_tariff", {
    p_service: service.code, p_location: location || null, p_unit: unit, p_price_paise: paise,
    p_deposit_kind: depKind, p_deposit_months: depKind === "months" ? Number(depMonths) : null,
    p_deposit_paise: depKind === "fixed" ? toPaise(depAmount) : null,
    p_notice_months: notice === "" ? null : Number(notice), p_min_commitment_months: Number(commit || 0),
    p_min_quantity: Number(minQty || 1), p_capacity_note: capacity, p_gst_percent: Number(gst || 18),
    p_effective_from: from, p_reason: reason,
  }), { fresh: true, refresh: ["tariffs"], done: "Price saved", onDone: onClose });

  return (
    <Sheet open onClose={onClose} title={`Price for ${service.name}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={!paise || reason.trim().length < 3 || !from} onClick={() => save.mutate(undefined)}>Save new price</Button></>}>
      <div className="space-y-4">
        <Field label="Applies to" hint="A location's own price is used instead of the all-locations price there.">
          <Select value={location} onChange={(e) => setLocation(e.target.value)}>
            <option value="">All locations</option>
            {locations.filter((l) => l.active).map((l) => <option key={l.id} value={l.id}>{l.name} only</option>)}
          </Select>
        </Field>
        {!long && (
          <Field label="Per"><Pills options={SHORT_UNITS.map((u) => ({ value: u, label: u[0].toUpperCase() + u.slice(1) }))} value={unit} onChange={setUnit} /></Field>
        )}
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field label={`Price ${BASIS_LABEL[service.price_basis]} ${UNIT_LABEL[unit]} (₹, before GST)`}>
            <Input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="13000" />
          </Field>
          <Field label="GST %"><Input inputMode="decimal" value={gst} onChange={(e) => setGst(e.target.value)} /></Field>
        </div>
        {long && (
          <>
            <Field label="Security deposit">
              <Pills options={[{ value: "months", label: "Months of rent" }, { value: "fixed", label: "Fixed amount" }, { value: "none", label: "None" }]}
                value={depKind} onChange={setDepKind} />
            </Field>
            {depKind === "months" && <Field label="Months of deposit"><Input inputMode="decimal" value={depMonths} onChange={(e) => setDepMonths(e.target.value)} /></Field>}
            {depKind === "fixed" && <Field label="Deposit amount (₹)"><Input inputMode="decimal" value={depAmount} onChange={(e) => setDepAmount(e.target.value)} placeholder="18000" /></Field>}
            <div className="grid grid-cols-3 gap-3">
              <Field label="Notice (months)"><Input inputMode="decimal" value={notice} onChange={(e) => setNotice(e.target.value)} /></Field>
              <Field label="Commitment (months)"><Input inputMode="numeric" value={commit} onChange={(e) => setCommit(e.target.value)} /></Field>
              <Field label="Minimum quantity"><Input inputMode="numeric" value={minQty} onChange={(e) => setMinQty(e.target.value)} /></Field>
            </div>
          </>
        )}
        <Field label="Capacity or note" hint="Shown on proposals, e.g. “3 workstations or 1 manager table + 2 guests”.">
          <Input value={capacity} onChange={(e) => setCapacity(e.target.value)} />
        </Field>
        <Field label="Starts on" hint="Today or later. The current price ends the day before.">
          <Input type="date" min={todayIST()} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Reason" hint="Kept with the price and in the audit log."><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual revision" /></Field>
        {paise && from && <p className="text-sm text-ink-2 bg-mist rounded-xl px-3 py-2">
          From {fmtDate(from)}: {rupees(paise)} {BASIS_LABEL[service.price_basis]} {UNIT_LABEL[unit]} + {gst || 18}% GST
          {location ? ` at ${locations.find((l) => l.id === location)?.name}` : " at every location"}.
        </p>}
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function HistorySheet({ service, tariffs, locName, canEdit, onClose }: {
  service: Service; tariffs: Tariff[]; locName: (id: string | null) => string; canEdit: boolean; onClose: () => void;
}) {
  const today = todayIST();
  const [reason, setReason] = useState("");
  const end = useAction((id: string) => rpc("end_tariff", { p_id: id, p_last_day: today, p_reason: reason }),
    { fresh: true, refresh: ["tariffs"], done: "Price ends today" });
  const cancel = useAction((id: string) => rpc("cancel_scheduled_tariff", { p_id: id, p_reason: reason }),
    { fresh: true, refresh: ["tariffs"], done: "Scheduled price cancelled" });
  const sorted = useMemo(() => [...tariffs].sort((a, b) => (a.location_id ?? "").localeCompare(b.location_id ?? "") || a.unit.localeCompare(b.unit) || b.effective_from.localeCompare(a.effective_from)), [tariffs]);

  return (
    <Sheet open onClose={onClose} title={`${service.name}: price history`}>
      <div className="space-y-4">
        <ul className="divide-y divide-line border border-line rounded-xl">
          {sorted.map((t) => {
            const status = t.effective_from > today ? "scheduled" : inForce(t, today) ? "current" : "ended";
            return (
              <li key={t.id} className="px-3 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{rupees(t.price_paise)}/{t.unit}</span>
                  <span className="text-ink-3">{locName(t.location_id)}</span>
                  <span className="ml-auto"><Badge tone={status === "current" ? "green" : status === "scheduled" ? "amber" : "grey"}>
                    {status === "current" ? "Current" : status === "scheduled" ? "Scheduled" : "Ended"}</Badge></span>
                </div>
                <p className="text-xs text-ink-3 mt-0.5">
                  {fmtDate(t.effective_from)} – {t.effective_to ? fmtDate(t.effective_to) : "no end date"}{t.reason ? ` · ${t.reason}` : ""}
                </p>
                {canEdit && status === "current" && t.location_id && !t.effective_to && (
                  <Button variant="quiet" className="h-7 px-0 text-xs" disabled={reason.trim().length < 3} busy={end.isPending && end.variables === t.id}
                    onClick={() => end.mutate(t.id)}>End this location price today</Button>
                )}
                {canEdit && status === "scheduled" && (
                  <Button variant="quiet" className="h-7 px-0 text-xs" disabled={reason.trim().length < 3} busy={cancel.isPending && cancel.variables === t.id}
                    onClick={() => cancel.mutate(t.id)}>Cancel this scheduled price</Button>
                )}
              </li>
            );
          })}
        </ul>
        {canEdit && <Field label="Reason (for ending or cancelling)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
        <ErrorNote error={end.error ?? cancel.error} />
        {sorted.length === 0 && <Empty title="No prices yet" />}
        <p className="text-xs text-ink-3">To change a price, use Change price. It starts a new version; old versions are never edited.</p>
      </div>
    </Sheet>
  );
}

function ServiceSheet({ service, onClose }: { service: Service | null; onClose: () => void }) {
  const [name, setName] = useState(service?.name ?? "");
  const [term, setTerm] = useState<"long" | "short">(service?.term ?? "long");
  const [basis, setBasis] = useState<PriceBasis>(service?.price_basis ?? "per_seat");
  const [existingOnly, setExistingOnly] = useState(service?.existing_clients_only ?? false);
  const [description, setDescription] = useState(service?.description ?? "");
  const [active, setActive] = useState(service?.active ?? true);
  const save = useAction(() => rpc("save_service", {
    p_code: service?.code ?? null, p_name: name, p_term: term, p_price_basis: basis,
    p_existing_clients_only: existingOnly, p_description: description, p_active: active,
  }), { refresh: ["services"], done: "Service saved", onDone: onClose });

  return (
    <Sheet open onClose={onClose} title={service ? `Edit ${service.name}` : "Add a service"}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button busy={save.isPending} disabled={name.trim().length < 2} onClick={() => save.mutate(undefined)}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        {!service && <Field label="Kind"><Pills options={[{ value: "long", label: "Long-term plan" }, { value: "short", label: "Short-term booking" }]} value={term} onChange={setTerm} /></Field>}
        <Field label="Priced">
          <Select value={basis} onChange={(e) => setBasis(e.target.value as PriceBasis)}>
            {(Object.keys(BASIS_LABEL) as PriceBasis[]).map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
          </Select>
        </Field>
        <Field label="Description"><Input value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Toggle checked={existingOnly} onChange={setExistingOnly} label="Existing clients only" hint="Like the virtual office." />
        <Toggle checked={active} onChange={setActive} label="Offered" hint="Turn off to stop it appearing in new proposals." />
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
