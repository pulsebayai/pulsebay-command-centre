import { Link, useParams } from "react-router-dom";
import { Button, Card, Empty, ErrorNote, PageTitle, Spinner } from "../../shared/ui";
import { useMe } from "../auth/AuthContext";
import { useLead } from "../leads/data";
import { usePriceList } from "./data";
import { NoProposalAccess, ProposalEditor } from "./ProposalEditor";

/** `/leads/:id/proposals/new` (ux §4): the builder for an unsaved proposal. Landlords are refused before any read. */
export default function NewProposalPage() {
  const me = useMe();
  if (me.isLandlord) return <NoProposalAccess />;
  return <NewProposal />;
}

function NewProposal() {
  const { id } = useParams();
  const lead = useLead(id);
  const prices = usePriceList(!!lead.data?.is_open);

  if (lead.isPending) return <Spinner label="Loading…" />;
  if (lead.isError) return (
    <div className="space-y-3">
      <ErrorNote error="Couldn't load the lead." />
      <Button variant="outline" onClick={() => { void lead.refetch(); }}>Try again</Button>
    </div>
  );
  if (!lead.data) return (
    <div>
      <PageTitle title="New proposal" />
      <Card><Empty title="Lead not found" action={<Link to="/leads" className="inline-flex items-center h-11 px-3 text-pulse hover:underline">Back to leads</Link>} /></Card>
    </div>
  );
  // S-ED-NO-LOCATIONS: no open location has a long-term tariff
  if (lead.data.is_open && prices.data && prices.data.length === 0) return (
    <div>
      <PageTitle title="New proposal" />
      <Card>
        <Empty title="No prices to quote from">Ask a super admin to add long-term prices under Settings → Tariffs.</Empty>
      </Card>
    </div>
  );
  return <ProposalEditor lead={lead.data} />;
}
