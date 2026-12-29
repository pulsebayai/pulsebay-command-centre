import { useState } from "react";
import { SUPABASE_URL, rpc } from "../../shared/supabase";
import { Badge, Button, Card, ErrorNote, Field, Input, Pills, Sheet, Spinner } from "../../shared/ui";
import { fmtDate, fmtTime } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import { usePeople } from "../leads/data";
import { useAction, useSettings } from "./data";
import { DAYS, MOST, resultText, useEmailHealth, useEmailRecords, type EmailKind, type EmailRecord } from "./emails-data";

const KIND: Record<EmailKind, string> = { daily_digest: "Daily digest", monday_summary: "Monday summary",
  approval_requested: "Approval needed", approval_decided: "Approval decided", proposal: "Proposal", tariff_changed: "Price change", files_alert: "File alert", test: "Test email" };

const TESTS = ["daily_digest", "monday_summary", "approval_requested", "approval_decided", "proposal", "tariff_changed"] as const;

/** Super admins only (SettingsPage doesn't offer the tab to anyone else, and the database refuses them) */
export function EmailsTab() {
  return (
    <div className="grid lg:grid-cols-[1fr_1.4fr] gap-4 items-start">
      <div className="space-y-4"><SwitchCard /><InstantCards /><TestCard /></div>
      <RecordsCard />
    </div>
  );
}

function SwitchCard() {
  const health = useEmailHealth();
  const [asking, setAsking] = useState(false);
  const on = health.data?.on;
  return (
    <Card className="p-4 space-y-3">
      <h2 className="font-semibold">Scheduled emails</h2>
      {health.isPending ? <Spinner /> : on === undefined ? (
        <TryAgain text="Couldn't check whether scheduled emails are on." again={() => void health.refetch()} />
      ) : (
        <>
          <p className="text-sm text-ink-2">
            {on
              ? "Scheduled emails are on. Everyone with something due gets the daily digest at 9:00 am on working days. Super admins also get the Monday summary, on the week's first working day."
              : "Scheduled emails are off. Nobody gets the daily digest or the Monday summary."}
          </p>
          <Button variant={on ? "outline" : "primary"} onClick={() => setAsking(true)}>{on ? "Turn off" : "Turn on"}</Button>
          {asking && <SwitchSheet on={!on} onClose={() => setAsking(false)} />}
        </>
      )}
    </Card>
  );
}

function SwitchSheet({ on, onClose }: { on: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const verb = on ? "Turn on" : "Turn off";
  const save = useAction(() => rpc("set_emails_on", { p_on: on, p_project_url: SUPABASE_URL, p_reason: reason }),
    { fresh: true, refresh: ["emails", "settings"], done: on ? "Scheduled emails are on" : "Scheduled emails are off", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`${verb} scheduled emails`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>{verb}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">
          {on
            ? "Turned on before 12 noon on a working day, today's emails go out within a few minutes. Send yourself a test email first."
            : "No more go out. Any still waiting today are held, and are dropped at 12 noon unless you turn this on again."}
        </p>
        <Reason value={reason} onChange={setReason} />
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

// ── Emails that go at once: approvals, and proposals to clients ──

type ProposalEmails = "off" | "team" | "clients";
const WHO: { value: ProposalEmails; label: string; now: string }[] = [
  { value: "off", label: "Off", now: "Off. Nobody can send a proposal from here." },
  { value: "team", label: "Pulsebay addresses only", now: "Pulsebay addresses only. Proposals can be sent to Pulsebay's own addresses, to try it out." },
  { value: "clients", label: "Clients", now: "Clients. Anyone on the team can email a ready proposal to a client." },
];
const HELD = "No more go out. Any still waiting are held, and are dropped 3 hours after they were asked for unless you turn this on again.";

/** Both switches are ordinary settings, read together. Only the database changes them, and only for a super admin */
function InstantCards() {
  const settings = useSettings();
  if (settings.isPending) return <Card className="p-4"><Spinner /></Card>;
  if (!settings.data) return (
    <Card className="p-4 space-y-2">
      <ErrorNote error="Couldn't check the approval and proposal emails." />
      <Button variant="quiet" className="h-11 md:h-9" onClick={() => void settings.refetch()}>Check again</Button>
    </Card>
  );
  return (
    <>
      <ApprovalEmailsCard on={settings.data.approval_emails_on === true} />
      <ProposalEmailsCard now={WHO.find((w) => w.value === settings.data.proposal_emails) ?? WHO[0]} />
    </>
  );
}

function ApprovalEmailsCard({ on }: { on: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <Card className="p-4 space-y-3">
      <h2 className="font-semibold">Approval emails</h2>
      <p className="text-sm text-ink-2">
        {on
          ? "Approval emails are on. Super admins hear at once when someone asks for approval, and the person who asked hears the answer."
          : "Approval emails are off. Requests still show on Approvals."}
      </p>
      <p className="text-sm text-ink-2">
        This switch covers price changes too: the other super admins are told when someone changes a price in Settings. Turning it off stops both. Alerts about customer files follow this switch too.
      </p>
      <Button variant={on ? "outline" : "primary"} onClick={() => setAsking(true)}>{on ? "Turn off approval emails" : "Turn on approval emails"}</Button>
      {asking && <ApprovalEmailsSheet on={!on} onClose={() => setAsking(false)} />}
    </Card>
  );
}

function ApprovalEmailsSheet({ on, onClose }: { on: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const verb = on ? "Turn on" : "Turn off";
  const save = useSetInstant(on ? "Approval emails are on" : "Approval emails are off", onClose);
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`${verb} approval emails`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate({ what: "approvals", value: on ? "on" : "off", reason })}>{verb}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{on ? "Requests, decisions and price changes from now on send an email. Older ones don't." : `${HELD} This stops the emails about price changes too.`}</p>
        <Reason value={reason} onChange={setReason} />
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function ProposalEmailsCard({ now }: { now: (typeof WHO)[number] }) {
  const [asking, setAsking] = useState(false);
  return (
    <Card className="p-4 space-y-3">
      <h2 className="font-semibold">Proposal emails to clients</h2>
      <p className="text-sm text-ink-2">{now.now}</p>
      <Button variant="outline" onClick={() => setAsking(true)}>Change proposal emails</Button>
      {asking && <ProposalEmailsSheet now={now.value} onClose={() => setAsking(false)} />}
    </Card>
  );
}

function ProposalEmailsSheet({ now, onClose }: { now: ProposalEmails; onClose: () => void }) {
  const [who, setWho] = useState(now);
  const [reason, setReason] = useState("");
  const save = useSetInstant(who === "off" ? "Proposal emails are off" : "Proposal emails changed", onClose);
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title="Change proposal emails" footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={who === now || reason.trim().length < 3} onClick={() => save.mutate({ what: "proposals", value: who, reason })}>Save</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Who can be emailed"><Pills value={who} onChange={(w) => { if (!save.isPending) setWho(w); }} options={WHO} /></Field>
        {who !== now && who === "clients" && <p className="text-sm text-ink-2">Anyone on the team can then email a ready proposal to a client. Send yourself a test first.</p>}
        {who !== now && who === "team" && <p className="text-sm text-ink-2">A proposal goes only if the lead's address is one of Pulsebay's own.</p>}
        {who !== now && who === "off" && <p className="text-sm text-ink-2">{HELD}</p>}
        <Reason value={reason} onChange={setReason} />
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

const useSetInstant = (done: string, onDone: () => void) => useAction(
  (a: { what: "approvals" | "proposals"; value: string; reason: string }) =>
    rpc("set_instant_emails", { p_what: a.what, p_value: a.value, p_project_url: SUPABASE_URL, p_reason: a.reason }),
  { fresh: true, refresh: ["emails", "settings"], done, onDone });

function Reason({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Reason" hint="Kept in the audit log."><Input value={value} onChange={(e) => onChange(e.target.value)} /></Field>;
}

function TestCard() {
  const me = useMe();
  const [kind, setKind] = useState<Exclude<EmailKind, "test">>("daily_digest");
  const scheduled = kind === "daily_digest" || kind === "monday_summary";
  const send = useAction(() => rpc("send_test_email", { p_kind: kind, p_project_url: SUPABASE_URL }), { refresh: ["emails"], done: "Test email on its way" });
  return (
    <Card className="p-4 space-y-3">
      <h2 className="font-semibold">Test email</h2>
      <p className="text-sm text-ink-2">{scheduled ? "Today's email with your own figures." : "Made-up content, laid out as the real one."} It goes to {me.email} only, at any time, even while {scheduled ? "scheduled emails are" : "these emails are"} off.</p>
      <Field label="Which email">
        <Pills value={kind} onChange={setKind} options={TESTS.map((value) => ({ value, label: KIND[value] }))} />
      </Field>
      <ErrorNote error={send.error} />
      <Button variant="outline" busy={send.isPending} onClick={() => send.mutate(undefined)}>Send me a test email</Button>
    </Card>
  );
}

function RecordsCard() {
  const records = useEmailRecords();
  const people = usePeople();
  const health = useEmailHealth();
  const now = records.dataUpdatedAt;
  const name = (id: string | null) => people.data?.find((p) => p.user_id === id)?.full_name;
  // A proposal goes to a client, so its line names the address, and who sent it
  const lines = (r: EmailRecord): [string, string] => (r.kind === "proposal"
    ? [r.to_email, `Proposal ${r.ref ?? ""}, sent by ${name(r.user_id) || "someone no longer on the team"}`]
    : [name(r.user_id) || r.to_email, r.ref ? `${KIND[r.kind]}, ${r.ref}` : KIND[r.kind]]);
  let body;
  if (records.isPending) body = <Spinner label="Loading the emails…" />;
  else if (records.isError) body = <TryAgain text="Couldn't load the emails." again={() => void records.refetch()} />;
  else if (!records.data.length) body = (
    <p className="text-sm text-ink-3 py-2">No emails yet.{health.data?.on && " The first go out at 9:00 am on the next working day."}</p>
  );
  else body = (
    <>
      <ul className="divide-y divide-line">
        {records.data.map((r) => {
          const [text, tone] = resultText(r, now);
          const [who, what] = lines(r);
          return (
            <li key={r.id} className="py-2.5 text-sm flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3">
              <span className="sm:w-40 shrink-0 text-ink-3">{fmtDate(r.for_day)}, {fmtTime(r.finished_at ?? r.created_at)}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium break-words">{who}</span>
                <span className="block text-ink-3">{what}</span>
              </span>
              <span className="sm:max-w-[45%]"><Badge tone={tone}>{text}</Badge></span>
            </li>
          );
        })}
      </ul>
      {records.data.length === MOST && <p className="text-sm text-ink-3 mt-2">Showing the newest {MOST}.</p>}
    </>
  );
  return (
    <Card className="p-4">
      <h2 className="font-semibold">Last {DAYS} days</h2>
      <p className="text-xs text-ink-3 mb-2">One line for each person and email, with what happened to it.</p>
      {body}
    </Card>
  );
}

function TryAgain({ text, again }: { text: string; again: () => void }) {
  return (
    <div className="space-y-2">
      <ErrorNote error={text} />
      <Button variant="quiet" className="h-11 md:h-9" onClick={again}>Try again</Button>
    </div>
  );
}
