import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button, Card, ErrorNote, Field, Input, PageTitle, useToast } from "../../shared/ui";
import { useLeads } from "../leads/data";
import { rpc } from "../../shared/supabase";
import { useMe } from "../auth/AuthContext";

const COMING = [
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
      {!me.isLandlord && <MyLeads userId={me.user_id} />}
      <h2 className="text-sm font-semibold text-ink-2 mt-6 mb-2">Coming in the next releases</h2>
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

function MyLeads({ userId }: { userId: string }) {
  const leads = useLeads();
  const mine = (leads.data ?? []).filter((l) => l.is_open && l.owner_id === userId);
  const overdue = mine.filter((l) => l.followup_state === "overdue").length;
  const today = mine.filter((l) => l.followup_state === "today").length;
  const flagged = mine.filter((l) => l.close_or_extend).length;
  const tiles: [string, number, string][] = [
    ["Overdue follow-ups", overdue, overdue ? "text-alert" : "text-ink"],
    ["Due today", today, today ? "text-amber" : "text-ink"],
    ["Close or extend", flagged, flagged ? "text-alert" : "text-ink"],
    ["My open leads", mine.length, "text-ink"],
  ];
  return (
    <Card className="p-4">
      <div className="flex items-center mb-3">
        <h2 className="font-semibold flex-1">Your leads</h2>
        <Link to="/leads" className="text-sm text-pulse inline-flex items-center gap-1">Open leads <ArrowRight className="size-4" /></Link>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {tiles.map(([label, n, tone]) => (
          <div key={label} className="rounded-xl bg-mist px-3 py-2.5">
            <p className={`text-2xl font-semibold ${tone}`}>{leads.isLoading ? "–" : n}</p>
            <p className="text-xs text-ink-3">{label}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
