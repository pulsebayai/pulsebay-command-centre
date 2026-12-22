import { useId, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button, Card, Empty, ErrorNote, PageTitle, Pills, Spinner } from "../../shared/ui";
import { useMe } from "../auth/AuthContext";
import { useLead } from "../leads/data";
import { useProposal, useProposalLines, type ProposalStatus, type ProposalVersionRow } from "./data";
import { NoProposalAccess, ProposalEditor, ProposalHeader, useLeaveGuard } from "./ProposalEditor";

/** The status words of ux §0.1, for the version pills */
const WORD: Record<ProposalStatus, string> = {
  draft: "Draft", waiting: "Waiting for approval", approved: "Approved", rejected: "Rejected", withdrawn: "Request withdrawn",
  closed: "Request closed", voided: "Approval cancelled", sent: "Sent", accepted: "Accepted", declined: "Declined",
  expired: "Expired", replaced: "Replaced", discarded: "Discarded",
};

/** A draft, or a draft that carries an earlier version's approval (still unfrozen, D-B), shows the builder */
const editable = (v: ProposalVersionRow) => v.status === "draft" || (v.status === "approved" && !v.frozen_at);

/** `/proposals/:id` and `/proposals/:id/versions/:n` (ux §6). Landlords are refused from the role, before any read. */
export default function ProposalPage() {
  const me = useMe();
  if (me.isLandlord) return <NoProposalAccess />;
  return <ProposalView />;
}

function ProposalView() {
  const { id, n } = useParams();
  const navigate = useNavigate();
  const versions = useProposal(id);

  if (versions.isPending) return <Spinner label="Loading proposal…" />;
  if (versions.isError) return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={() => { void versions.refetch(); }}>Try again</Button>
    </div>
  );
  const rows = versions.data;
  if (!rows.length) return (
    <div>
      <PageTitle title="Proposal" />
      <Card><Empty title="Proposal not found" action={<Link to="/leads" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to leads</Link>} /></Card>
    </div>
  );
  const latest = rows.find((v) => v.is_current) ?? rows.reduce((a, b) => (b.version_no > a.version_no ? b : a));
  const chosen = n === undefined ? latest : rows.find((v) => String(v.version_no) === n);
  if (!chosen) return (
    <div>
      <PageTitle title="Proposal" />
      <Card>
        <Empty title="Proposal not found"
          action={<Link to={`/proposals/${id}`} state={{ focus: "h1" }} className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Open the latest version</Link>}>
          Version {n} of {latest.ref} doesn't exist.
        </Empty>
      </Card>
    </div>
  );

  const picker = rows.length > 1 ? (
    <VersionPicker rows={rows} chosen={chosen.version_no}
      onPick={(no) => navigate(`/proposals/${chosen.proposal_id}/versions/${no}`, { state: { focus: "h1" } })} />
  ) : undefined;

  if (editable(chosen)) return <DraftVersion version={chosen} picker={picker} />;

  // Step 5 adds the read-only view, the status panel and the send panel
  return (
    <ProposalHeader leadId={chosen.lead_id} backText={chosen.lead_contact_name || chosen.lead_company || chosen.lead_ref}
      title={`Proposal ${chosen.ref}`} contact={chosen.lead_contact_name} company={chosen.lead_company} leadRef={chosen.lead_ref}
      version={chosen} picker={picker} />
  );
}

/** The pills ask first when the builder has unsaved changes (S-ED-LEAVE); the picker renders inside the builder's header */
function VersionPicker({ rows, chosen, onPick }: { rows: ProposalVersionRow[]; chosen: number; onPick: (n: number) => void }) {
  const id = useId();
  const guard = useLeaveGuard();
  const proposalId = rows[0].proposal_id;
  const options = [...rows].sort((a, b) => b.version_no - a.version_no)
    .map((v) => ({ value: String(v.version_no), label: `Version ${v.version_no} · ${WORD[v.status]}` }));
  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} className="block text-sm font-medium text-ink-2 mb-1.5">Version</span>
      <Pills options={options} value={String(chosen)}
        onChange={(v) => { if (guard(`/proposals/${proposalId}/versions/${v}`, { focus: "h1" })) onPick(Number(v)); }} />
    </div>
  );
}

/** A draft version: its lead and lines, then the builder */
function DraftVersion({ version, picker }: { version: ProposalVersionRow; picker?: ReactNode }) {
  const lead = useLead(version.lead_id);
  const lines = useProposalLines(version.id);
  if (lead.isPending || lines.isPending) {
    if ((lead.isError && !lead.data) || (lines.isError && !lines.data)) return <LoadError retry={() => { void lead.refetch(); void lines.refetch(); }} />;
    return <Spinner label="Loading proposal…" />;
  }
  if (lead.isError || lines.isError) return <LoadError retry={() => { void lead.refetch(); void lines.refetch(); }} />;
  if (!lead.data) return (
    <div>
      <PageTitle title="Proposal" />
      <Card><Empty title="Proposal not found" action={<Link to="/leads" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to leads</Link>} /></Card>
    </div>
  );
  // A newer save or a reread starts the builder again from what is saved
  return <ProposalEditor key={`${version.id}:${version.updated_at}:${lines.dataUpdatedAt}`}
    lead={lead.data} version={version} lines={lines.data} picker={picker} />;
}

function LoadError({ retry }: { retry: () => void }) {
  return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the proposal." />
      <Button variant="outline" onClick={retry}>Try again</Button>
    </div>
  );
}
