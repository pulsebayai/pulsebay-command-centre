import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { Badge, Button, Card, Empty, ErrorNote, Input, PageTitle, Pills, Select, Spinner } from "../../shared/ui";
import { fmtDate, plural } from "../../shared/format";
import { useMe } from "../auth/AuthContext";
import { leadTitle } from "../leads/data";
import { STATES, useOnboardingStates, type OnboardingState, type StateRow } from "./onboarding-data";
import { useCustomers, useWonWithoutCustomer, type CustomerRow } from "./data";

type View = "mine" | "all" | "closed";
const inView = (c: CustomerRow, v: View, me: string) => v === "closed" ? c.state === "closed" : c.state !== "closed" && (v === "all" || c.owner_id === me);

/** Words in any part of the record, or at least 4 digits of a phone number typed in any format */
function matches(c: CustomerRow, q: string) {
  const term = q.trim().toLowerCase();
  if (!term) return true;
  if (`${c.name} ${c.customer_no ?? ""} ${c.search_text}`.toLowerCase().includes(term)) return true;
  const digits = /[a-z@]/.test(term) ? "" : term.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return digits.length >= 4 && c.search_text.replace(/[\s()+-]/g, "").includes(digits);
}

export function CustomerNumber({ customer: c }: { customer: Pick<CustomerRow, "state" | "customer_no"> }) {
  if (c.state === "closed") return <Badge>Closed</Badge>;
  return c.customer_no ? <Badge tone="green">{c.customer_no}</Badge> : <Badge tone="amber">Provisional</Badge>;
}

/** How far onboarding is; nothing for a closed customer, or while it loads */
function Progress({ of }: { of?: StateRow }) {
  const state = STATES.find((s) => s.value === of?.state);
  return state ? <span className="flex flex-wrap gap-1.5">{of!.registration_pending && <Badge tone="blue">Registration pending</Badge>}<Badge tone={state.tone}>{state.label}</Badge></span> : null;
}

export default function CustomersPage() {
  const me = useMe();
  const customers = useCustomers();
  const [view, setView] = useState<View>("mine");
  const [q, setQ] = useState("");
  const onboarding = useOnboardingStates();
  const [stage, setStage] = useState<OnboardingState | "">("");
  const states = onboarding.data;
  // A closed customer has no onboarding, and a filter that can't be read hides nobody
  const only = view === "closed" || !states ? "" : stage;
  const all = useMemo(() => customers.data ?? [], [customers.data]);
  const rows = useMemo(() => all.filter((c) => inView(c, view, me.user_id) && matches(c, q) && (!only || states?.[c.id]?.state === only)), [all, view, q, me.user_id, only, states]);
  const count = (v: View) => all.filter((c) => inView(c, v, me.user_id)).length;

  return (
    <>
      <PageTitle title="Customers" sub="Everyone who signed up, with their companies and contacts." />
      <MissingRecords />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Pills value={view} onChange={setView} options={[
          { value: "mine", label: `Mine (${count("mine")})` }, { value: "all", label: `All (${count("all")})` }, { value: "closed", label: `Closed (${count("closed")})` },
        ]} />
        {view !== "closed" && states && <Select aria-label="Onboarding" className="!w-auto h-11 md:h-9 text-sm" value={stage} onChange={(e) => setStage(e.target.value as OnboardingState | "")}>
          <option value="">Any onboarding state</option>{STATES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>}
        <div className="relative flex-1 min-w-48 max-w-sm ml-auto">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, contact, mobile, PBC-…" className="pl-9" aria-label="Search customers" />
        </div>
      </div>
      {onboarding.error && <div className="mb-4"><ErrorNote error="Couldn't load how far onboarding is." /></div>}
      {customers.isLoading ? <Spinner /> : customers.error ? (
        <Card className="p-4 space-y-3">
          <p className="font-medium">Couldn't load customers.</p>
          <ErrorNote error={customers.error} />
          <Button variant="outline" onClick={() => { void customers.refetch(); }}>Try again</Button>
        </Card>
      ) : rows.length === 0 ? (
        <Card><Empty title={q || only ? "No customers match" : view === "mine" ? "No customers of yours yet" : view === "all" ? "No customers yet" : "No closed customers"}>
          {!q && !only && view !== "closed" && "A customer record is made when a lead is marked won."}</Empty></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {rows.map((c) => (
              <li key={c.id}>
                <Link to={`/customers/${c.id}`} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1 hover:bg-mist/60">
                  <div className="flex-1 min-w-52">
                    <h2 className="font-medium font-sans">{c.name}</h2>
                    {c.legal_name && c.legal_name !== c.name && <p className="text-sm text-ink-2">{c.legal_name}</p>}
                    <p className="text-xs text-ink-3">{[c.location_names.join(", "), c.contact_name, c.owner_name].filter(Boolean).join(" · ")}</p>
                    {c.state === "closed" && <p className="text-xs text-ink-3">Closed on {fmtDate(c.closed_at)}: {c.closed_reason}</p>}
                  </div>
                  <Progress of={states?.[c.id]} />
                  <CustomerNumber customer={c} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

/** Leads won before customer records existed (FR-4). Quiet when there are none, or while they load */
function MissingRecords() {
  const missing = useWonWithoutCustomer();
  if (missing.isError) return <div className="mb-4"><ErrorNote error="Couldn't check for won leads without a customer record." /></div>;
  const leads = missing.data ?? [];
  if (!leads.length) return null;
  const title = `${plural(leads.length, "won lead has", "won leads have")} no customer record yet`;
  return (
    <Card className="mb-4">
      <div role="region" aria-label={title}>
        <h2 className="font-semibold px-4 pt-3 pb-2">{title}</h2>
        <ul className="divide-y divide-line border-t border-line max-h-72 overflow-y-auto">
          {leads.map((l) => (
            <li key={l.id}><Link to={`/leads/${l.id}`} className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 text-sm hover:bg-mist/60">
              <span className="font-medium">{leadTitle(l)}{l.contact_name && l.company ? ` · ${l.company}` : ""}</span>
              <span className="text-ink-3">{l.ref} · won {fmtDate(l.closed_at)}</span>
              <span className="ml-auto text-pulse font-medium">Create customer record</span>
            </Link></li>
          ))}
        </ul>
      </div>
    </Card>
  );
}
