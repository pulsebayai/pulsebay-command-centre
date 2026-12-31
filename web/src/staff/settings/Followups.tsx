import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { rpc } from "../../shared/supabase";
import { Button, Card, Empty, ErrorNote, Field, Input, Spinner, Textarea } from "../../shared/ui";
import { fmtDate, todayIST } from "../../shared/format";
import { useAction, useHolidays, useSettings } from "./data";

type NumKey = "first_contact_working_days" | "close_or_extend_attempts" | "close_or_extend_silent_days" | "proposal_validity_days"
  | "escalation_working_days" | "invite_unopened_days" | "onboarding_idle_days" | "still_needed_days" | "paper_expiry_days" | "onboarding_check_days";
const NUMBERS: { key: NumKey; label: string; hint: string }[] = [
  { key: "first_contact_working_days", label: "First contact within (working days)", hint: "A new lead with no call or message by then shows on the action list." },
  { key: "close_or_extend_attempts", label: "Close-or-extend after (unanswered attempts)", hint: "The lead is flagged, never closed automatically." },
  { key: "close_or_extend_silent_days", label: "…or after (days of silence)", hint: "" },
  { key: "proposal_validity_days", label: "Proposal validity (days)", hint: "Default for new proposals." },
  { key: "escalation_working_days", label: "Escalate overdue items after (working days)", hint: "They appear in the super admins' overdue list." },
  { key: "invite_unopened_days", label: "Onboarding invite unopened after (days)", hint: "Used from release 1b." },
  { key: "onboarding_idle_days", label: "Onboarding idle after (days)", hint: "With no change by then, it shows on the customer's owner's action list." },
  { key: "still_needed_days", label: "Still needed after the number (days)", hint: "A paper that comes up on a customer who has a number shows after this long." },
  { key: "paper_expiry_days", label: "Ask for a new paper before it expires (days)", hint: "" },
  { key: "onboarding_check_days", label: "Check on a registration or Pondicherry GST every (days)", hint: "" },
];

export function FollowupsTab({ canEdit }: { canEdit: boolean }) {
  const settings = useSettings();
  if (settings.isLoading) return <Spinner />;
  if (settings.error) return <ErrorNote error={settings.error} />;
  return (
    <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4 items-start">
      <RulesCard values={settings.data!} canEdit={canEdit} />
      <HolidaysCard canEdit={canEdit} />
    </div>
  );
}

function RulesCard({ values, canEdit }: { values: Record<string, unknown>; canEdit: boolean }) {
  const initial = useMemo(() => ({
    followups: ((values.followup_days_after_proposal as number[]) ?? []).join(", "),
    ...Object.fromEntries(NUMBERS.map((n) => [n.key, String(values[n.key] ?? "")])),
    terms: String(values.proposal_terms ?? ""),
    amenities: ((values.amenity_options as string[]) ?? []).join("\n"),
  }) as Record<string, string>, [values]);
  const [f, setF] = useState(initial);
  const [reason, setReason] = useState("");
  useEffect(() => setF(initial), [initial]);

  const changes = useMemo(() => {
    const out: { key: string; value: unknown }[] = [];
    if (f.followups !== initial.followups) out.push({ key: "followup_days_after_proposal", value: f.followups.split(/[,\s]+/).filter(Boolean).map(Number) });
    for (const n of NUMBERS) if (f[n.key] !== initial[n.key]) out.push({ key: n.key, value: Number(f[n.key]) });
    if (f.terms !== initial.terms) out.push({ key: "proposal_terms", value: f.terms });
    if (f.amenities !== initial.amenities) out.push({ key: "amenity_options", value: f.amenities.split("\n").map((s) => s.trim()).filter(Boolean) });
    return out;
  }, [f, initial]);

  const save = useAction(async () => {
    for (const c of changes) await rpc("set_setting", { p_key: c.key, p_value: c.value, p_reason: reason });
  }, { refresh: ["settings"], done: "Settings saved", onDone: () => setReason("") });

  return (
    <Card className="p-4">
      <h2 className="font-semibold">Follow-up rules</h2>
      <p className="text-xs text-ink-3 mb-4">The action list and reminders use these. Changes apply straight away. A sent proposal keeps the follow-up days it was sent with.</p>
      <fieldset disabled={!canEdit} className="space-y-4">
        <Field label="Follow up after a proposal on days" hint="Days after sending, separated by commas. For example 2, 5, 10, 20.">
          <Input value={f.followups} onChange={(e) => setF({ ...f, followups: e.target.value })} />
        </Field>
        <div className="grid sm:grid-cols-2 gap-x-3 gap-y-4">
          {NUMBERS.map((n) => (
            <Field key={n.key} label={n.label} hint={n.hint || undefined}>
              <Input inputMode="numeric" value={f[n.key]} onChange={(e) => setF({ ...f, [n.key]: e.target.value.replace(/\D/g, "") })} />
            </Field>
          ))}
        </div>
        <Field label="Standard terms on proposals"><Textarea rows={4} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
        <Field label="Amenity choices" hint="One per line. Picked for each location under Locations.">
          <Textarea rows={5} value={f.amenities} onChange={(e) => setF({ ...f, amenities: e.target.value })} />
        </Field>
        {canEdit && changes.length > 0 && (
          <div className="border-t border-line pt-4 space-y-3">
            <Field label="Reason for the change"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <ErrorNote error={save.error} />
            <div className="flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setF(initial)}>Undo</Button>
              <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>Save {changes.length} change{changes.length > 1 ? "s" : ""}</Button>
            </div>
          </div>
        )}
      </fieldset>
    </Card>
  );
}

function HolidaysCard({ canEdit }: { canEdit: boolean }) {
  const holidays = useHolidays();
  const [day, setDay] = useState("");
  const [name, setName] = useState("");
  const add = useAction(() => rpc("save_holiday", { p_day: day, p_name: name }), { refresh: ["holidays"], done: "Holiday added", onDone: () => { setDay(""); setName(""); } });
  const remove = useAction((d: string) => rpc("remove_holiday", { p_day: d }), { refresh: ["holidays"], done: "Holiday removed" });
  const today = todayIST();
  const upcoming = (holidays.data ?? []).filter((h) => h.day >= today);
  const past = (holidays.data ?? []).filter((h) => h.day < today);

  return (
    <Card className="p-4">
      <h2 className="font-semibold">Holidays</h2>
      <p className="text-xs text-ink-3 mb-3">Working days skip Sundays and these dates.</p>
      {holidays.isLoading ? <Spinner /> : upcoming.length === 0 ? <Empty title="No holidays added">Add the year's public holidays so working-day counts skip them.</Empty> : (
        <ul className="divide-y divide-line border border-line rounded-xl mb-3">
          {upcoming.map((h) => (
            <li key={h.day} className="px-3 py-2 flex items-center gap-2 text-sm">
              <span className="w-28 text-ink-2">{fmtDate(h.day)}</span><span className="flex-1">{h.name}</span>
              {canEdit && <button className="p-1.5 rounded-lg hover:bg-mist text-ink-3" aria-label={`Remove ${h.name}`} onClick={() => remove.mutate(h.day)}><Trash2 className="size-4" /></button>}
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 && <p className="text-xs text-ink-3 mb-3">{past.length} past holiday{past.length > 1 ? "s" : ""} kept for history.</p>}
      {canEdit && (
        <div className="space-y-2">
          <div className="grid grid-cols-[9.5rem_1fr] gap-2">
            <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Date" />
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pongal" aria-label="Holiday name" />
          </div>
          <ErrorNote error={add.error ?? remove.error} />
          <Button variant="outline" className="w-full" busy={add.isPending} disabled={!day || name.trim().length < 2} onClick={() => add.mutate(undefined)}>Add holiday</Button>
        </div>
      )}
    </Card>
  );
}
