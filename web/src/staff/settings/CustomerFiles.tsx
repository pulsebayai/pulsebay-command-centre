import { useState } from "react";
import { APP_ENV, SUPABASE_URL, rpc } from "../../shared/supabase";
import { Button, Card, ErrorNote, Field, Input, Sheet, Spinner } from "../../shared/ui";
import { filesMode } from "../customers/documents-data";
import { useAction, useSettings } from "./data";

/** Super admins only. Production's files are real, so its mode is "on"; every other environment holds made-up ones, "test" */
const ON = APP_ENV === "production" ? "on" : "test";

export function CustomerFilesTab() {
  const settings = useSettings();
  const [asking, setAsking] = useState(false);
  if (settings.isPending) return <Spinner />;
  if (settings.error) return <Card className="p-4 space-y-3 max-w-xl"><p className="text-sm font-medium">Couldn't check whether customer files are on.</p>
    <Button variant="outline" onClick={() => { void settings.refetch(); }}>Try again</Button></Card>;
  const on = filesMode(settings.data) !== "off";
  return (
    <Card className="p-4 space-y-3 max-w-xl">
      <h2 className="font-semibold">Customer files</h2>
      <p className="text-sm text-ink-2">
        {on ? "Customer files are on. The team can add documents on a customer's page. KYC verifiers and super admins can open and review them."
          : "Customer files are off. Nobody can add or open a customer's documents."}
      </p>
      {ON === "test" && <p className="text-sm text-ink-2">This isn't the live system: use made-up files only.</p>}
      <Button variant={on ? "outline" : "primary"} onClick={() => setAsking(true)}>{on ? "Turn off" : "Turn on"}</Button>
      {asking && <SwitchSheet on={!on} onClose={() => setAsking(false)} />}
    </Card>
  );
}

function SwitchSheet({ on, onClose }: { on: boolean; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const verb = on ? "Turn on" : "Turn off";
  const save = useAction(() => rpc("set_files_mode", { p_mode: on ? ON : "off", p_project_url: SUPABASE_URL, p_reason: reason }),
    { fresh: true, refresh: ["settings", "documents"], done: on ? "Customer files are on" : "Customer files are off", onDone: onClose });
  return (
    <Sheet open onClose={onClose} busy={save.isPending} title={`${verb} customer files`} footer={<>
      <Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button>
      <Button busy={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate(undefined)}>{verb}</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-ink-2">{on ? (ON === "on" ? "Only turn this on after the restore test has passed and its record is signed." : "For made-up files only.") : "Nothing can be added, opened or reviewed until it is on again. No file is deleted."}</p>
        <Field label="Reason"><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>
        <ErrorNote error={save.error} />
      </div>
    </Sheet>
  );
}
