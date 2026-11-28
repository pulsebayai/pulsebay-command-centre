import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Card, ErrorNote, Field, Input, PageTitle, useToast } from "../../shared/ui";
import { rpc } from "../../shared/supabase";
import { useMe } from "../auth/AuthContext";

const COMING = [
  ["Leads", "Enquiries from every source, follow-ups and the lead pipeline"],
  ["Proposals", "Quotes from the tariff, with approval for anything below it"],
  ["Action list", "What's due today for you and the team"],
  ["Onboarding & KYC", "Client portal, documents and verification"],
  ["Agreements & deposits", "Drafts, signing, deposits and refunds"],
  ["Subscriptions & dues", "Seats, renewals, invoices and payments"],
];

export function HomePage() {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(me.full_name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  return (
    <>
      <PageTitle title={`Welcome${me.full_name ? `, ${me.full_name.split(" ")[0]}` : ""}`} sub="Pulsebay Command Centre is being built in stages." />
      {!me.full_name && (
        <Card className="p-5 mb-6 max-w-lg">
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setErr(null);
            try { await rpc("update_my_name", { p_full_name: name }); await qc.invalidateQueries({ queryKey: ["whoami"] }); toast("Saved"); }
            catch (x) { setErr(x); } finally { setBusy(false); }
          }}>
            <Field label="Your full name" hint="Shown to the team on leads and approvals.">
              <Input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
            </Field>
            <ErrorNote error={err} />
            <Button type="submit" busy={busy}>Save</Button>
          </form>
        </Card>
      )}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {COMING.map(([t, d]) => (
          <Card key={t} className="p-4">
            <p className="font-semibold">{t}</p>
            <p className="text-sm text-ink-3 mt-1">{d}</p>
            <p className="text-xs text-ink-3 mt-3">Coming soon</p>
          </Card>
        ))}
      </div>
    </>
  );
}
