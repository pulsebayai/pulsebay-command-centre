import { useState } from "react";
import { SUPABASE_URL, rpc } from "../../shared/supabase";
import { Badge, Button, Card, ErrorNote, Field, Input, Pills, Sheet, Spinner } from "../../shared/ui";
import { fmtDate, fmtTime } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import { usePeople } from "../leads/data";
import { useAction } from "./data";
import { DAYS, MOST, resultText, useEmailHealth, useEmailRecords, type EmailKind } from "./emails-data";

const KIND: Record<EmailKind, string> = { daily_digest: "Daily digest", monday_summary: "Monday summary",
  approval_requested: "Approval needed", approval_decided: "Approval decided", proposal: "Proposal", test: "Test email" };

/** Super admins only (SettingsPage doesn't offer the tab to anyone else, and the database refuses them) */
export function EmailsTab() {
  return (
    <div className="grid lg:grid-cols-[1fr_1.4fr] gap-4 items-start">
      <div className="space-y-4"><SwitchCard /><TestCard /></div>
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
        <Field label="Reason" hint="Kept in the audit log."><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}

function TestCard() {
  const me = useMe();
  const [kind, setKind] = useState<Exclude<EmailKind, "test">>("daily_digest");
  const send = useAction(() => rpc("send_test_email", { p_kind: kind, p_project_url: SUPABASE_URL }), { refresh: ["emails"], done: "Test email on its way" });
  return (
    <Card className="p-4 space-y-3">
      <h2 className="font-semibold">Test email</h2>
      <p className="text-sm text-ink-2">Today's email with your own figures. It goes to {me.email} only, at any time, even while scheduled emails are off.</p>
      <Field label="Which email">
        <Pills value={kind} onChange={setKind} options={[{ value: "daily_digest", label: KIND.daily_digest }, { value: "monday_summary", label: KIND.monday_summary }]} />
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
          return (
            <li key={r.id} className="py-2.5 text-sm flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-3">
              <span className="sm:w-40 shrink-0 text-ink-3">{fmtDate(r.for_day)}, {fmtTime(r.finished_at ?? r.created_at)}</span>
              <span className="flex-1 min-w-0">
                <span className="block font-medium break-words">{name(r.user_id) || r.to_email}</span>
                <span className="block text-ink-3">{KIND[r.kind]}</span>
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
