import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button, Card, ErrorNote, Field, Input, PageTitle, Spinner, useToast } from "../../shared/ui";
import { useLeads } from "../leads/data";
import { closedText, useMyRequests, useWaitingForMe, type ApprovalRow } from "../approvals/data";
import { useCustomerNames } from "../approvals/ExceptionItems";
import { OverdueBadge, StatusBadge, TimeText, waitingText } from "../approvals/status";
import { useProposalVersionStates, type ProposalVersionState } from "../proposals/data";
import { rpc } from "../../shared/supabase";
import { useMe } from "../auth/AuthContext";
import { ActionList, type Whose } from "../actions/ActionList";
import { OverdueByOwner } from "../actions/OverdueByOwner";
import { FirstContact } from "../actions/FirstContact";
import { EmailWarning } from "./EmailWarning";
import { ProposalEmailWarning } from "./ProposalEmailWarning";
import { ownerLabel, usePageLoaded } from "../actions/data";

const COMING = [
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
  // Read here, not in EmailWarning: a parent's effects run after its children have started their reads
  const pageLoaded = usePageLoaded();
  const [whose, setWhose] = useState<Whose>({ kind: "mine" });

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
      {me.isSuper && <EmailWarning ready={pageLoaded} />}
      {!me.isLandlord && <ProposalEmailWarning userId={me.user_id} ready={pageLoaded} />}
      {!me.isLandlord && <ActionList userId={me.user_id} whose={whose} onWhose={setWhose} />}
      {me.isSuper && <OverdueByOwner onPick={(o) => setWhose({ kind: "picked", id: o.owner_id, name: ownerLabel(o) })} />}
      {!me.isLandlord && <MyLeads userId={me.user_id} />}
      {me.isSuper && <ApprovalsCard userId={me.user_id} />}
      {!me.isLandlord && <MyRequestsCard userId={me.user_id} />}
      {me.isSuper && <FirstContact />}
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
    <Card className="p-4 mt-4">
      <div className="flex items-center mb-3">
        <h2 className="font-semibold flex-1">Your leads</h2>
        <Link to="/leads" className="text-sm text-pulse inline-flex items-center gap-1">Open leads <ArrowRight className="size-4" /></Link>
      </div>
      {leads.isError ? (
        <div className="space-y-2">
          <ErrorNote error="Couldn't load your leads." />
          <Button variant="quiet" className="h-11 md:h-9" onClick={() => void leads.refetch()}>Try again</Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {tiles.map(([label, n, tone]) => (
            <div key={label} className="rounded-xl bg-mist px-3 py-2.5">
              <p className={`text-2xl font-semibold ${tone}`}>{leads.isLoading ? "–" : n}</p>
              <p className="text-xs text-ink-3">{label}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** H1: requests the viewer may decide, and how many are overdue (super admins) */
function ApprovalsCard({ userId }: { userId: string }) {
  const counts = useWaitingForMe(userId, true);
  const tiles: [string, number | undefined][] = [
    ["Waiting for your approval", counts.data?.waiting],
    ["Overdue", counts.data?.overdue],
  ];
  return (
    <Card className="p-4 mt-4">
      <div className="flex items-center mb-3">
        <h2 className="font-semibold flex-1">Approvals</h2>
        <Link to="/approvals" className="text-sm text-pulse inline-flex items-center gap-1">Open approvals <ArrowRight className="size-4" /></Link>
      </div>
      {counts.isError ? (
        <div className="space-y-2">
          <ErrorNote error="Couldn't load approvals." />
          <Button variant="quiet" className="h-9" onClick={() => void counts.refetch()}>Try again</Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {tiles.map(([label, n]) => (
              <div key={label} className="rounded-xl bg-mist px-3 py-2.5">
                <p className={`text-2xl font-semibold ${n ? "text-alert" : "text-ink"}`}>
                  {n === undefined ? <><span aria-hidden="true">–</span><span className="sr-only">Loading</span></> : n}
                </p>
                <p className="text-xs text-ink-3">{label}</p>
              </div>
            ))}
          </div>
          {counts.data?.waiting === 0 && <p className="text-sm text-ink-3 mt-3">Nothing waiting for you.</p>}
        </>
      )}
    </Card>
  );
}

/** H2 row text after the badge and the lead */
function requestLine(r: ApprovalRow) {
  const when = r.decided_at ? <TimeText iso={r.decided_at} /> : null;
  switch (r.status) {
    case "waiting":
      return <>{r.extend_until && <>More time until <TimeText iso={r.extend_until} /> · </>}{waitingText(r.waiting_working_days)}</>;
    case "approved":
      return <>Approved by {r.decider_name} · {when}.{r.extend_until && <> Extended until <TimeText iso={r.extend_until} />.</>}</>;
    case "rejected":
      return <>Rejected by {r.decider_name} · {when}: "{r.decision_reason}"</>;
    case "withdrawn":
      return <>Withdrawn · {when}</>;
    case "no_longer_needed":
      return <>No longer needed: {closedText(r)}</>;
    default:
      return <>Voided · {when}</>;
  }
}

/** H2 row text for a proposal request (05 ux §9.5; 05b AC-12). `state` is undefined until, or unless, it could be read. */
function proposalRequestLine(r: ApprovalRow, state: ProposalVersionState | undefined) {
  if (r.status === "no_longer_needed") return requestLine(r);
  const name = state ? `Proposal ${state.ref}, version ${r.target_version}` : `Version ${r.target_version} of a proposal`;
  const link = <Link to={`/proposals/${r.target_id}/versions/${r.target_version}`} className="text-pulse hover:underline">{name}</Link>;
  const when = r.decided_at ? <TimeText iso={r.decided_at} /> : null;
  switch (r.status) {
    case "waiting":
      return <>{link} · {waitingText(r.waiting_working_days)}</>;
    case "approved":
      return <>{link} approved by {r.decider_name} · {when}.{state?.status === "approved" && !state.send_blocker && " Ready to send."}</>;
    case "rejected":
      return <>{link} rejected by {r.decider_name} · {when}: "{r.decision_reason}"</>;
    case "withdrawn":
      return <>{link} · Withdrawn · {when}</>;
    default:
      return <>{link} · Approval voided · {r.voided_at ? <TimeText iso={r.voided_at} /> : when}</>;
  }
}

/** H2 row text for an onboarding exception (17) */
function exceptionLine(r: ApprovalRow) {
  const when = r.decided_at ? <TimeText iso={r.decided_at} /> : null;
  switch (r.status) {
    case "waiting": return <>Onboarding exception · {waitingText(r.waiting_working_days)}</>;
    case "approved": return <>Onboarding exception approved by {r.decider_name} · {when}. The customer has its number.</>;
    case "rejected": return <>Onboarding exception rejected by {r.decider_name} · {when}: "{r.decision_reason}"</>;
    case "no_longer_needed": return <>Onboarding exception no longer needed: {closedText(r)}</>;
    default: return <>Onboarding exception · Withdrawn · {when}</>;
  }
}

/** H2: the viewer's own requests, waiting first, then decided in the last 14 days */
function MyRequestsCard({ userId }: { userId: string }) {
  const mine = useMyRequests(userId, true);
  const isProposal = (r: ApprovalRow) => r.target_type === "proposal_version";
  const states = useProposalVersionStates([...new Set((mine.data?.rows ?? []).filter(isProposal).map((r) => r.target_id))].sort());
  const stateOf = (r: ApprovalRow) => states.data?.find((s) => s.proposal_id === r.target_id && s.version_no === r.target_version);
  const names = useCustomerNames(mine.data?.rows ?? []).data;
  let body;
  if (mine.isLoading) body = <Spinner label="Loading your requests…" />;
  else if (mine.isError) body = (
    <div className="space-y-2">
      <ErrorNote error="Couldn't load your requests." />
      <Button variant="quiet" className="h-9" onClick={() => void mine.refetch()}>Try again</Button>
    </div>
  );
  else if (!mine.data?.rows.length) body = <p className="text-sm text-ink-3">You have no requests waiting or decided in the last 14 days.</p>;
  else body = (
    <>
      <ul className="divide-y divide-line">
        {mine.data.rows.map((r) => (
          <li key={r.id} className="py-2.5 text-sm space-y-1">
            <div className="flex flex-col items-start gap-1 md:flex-row md:items-center md:gap-2">
              <span className="inline-flex items-center gap-1"><StatusBadge status={r.status} />{r.status === "waiting" && r.overdue && <OverdueBadge />}</span>
              {r.lead_id
                ? <Link to={`/leads/${r.lead_id}`} className="font-medium text-pulse hover:underline">
                  {r.lead_contact_name || r.lead_company}{r.lead_ref ? <span className="text-ink-3 font-normal"> {r.lead_ref}</span> : null}
                </Link>
                : r.target_type === "customer" ? <Link to={`/customers/${r.target_id}`} className="font-medium text-pulse hover:underline">{names?.get(r.target_id) ?? "Open the customer"}</Link>
                  : <span className="font-medium">{r.lead_ref}</span>}
            </div>
            <p className="text-ink-2">{r.target_type === "customer" ? exceptionLine(r) : isProposal(r) ? proposalRequestLine(r, stateOf(r)) : requestLine(r)}</p>
          </li>
        ))}
      </ul>
      {mine.data.more > 0 && <p className="text-sm text-ink-3 mt-2">{mine.data.more} more. Open each lead to see its requests.</p>}
    </>
  );
  return (
    <Card className="p-4 mt-4">
      <h2 className="font-semibold mb-2">My requests</h2>
      {body}
    </Card>
  );
}
