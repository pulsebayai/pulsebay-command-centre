import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Card, ErrorNote, Pills, Spinner, cx } from "../../shared/ui";
import { fmtDate, plural } from "../../shared/format";
import { ITEM_LABEL } from "../customers/items";
import { useLocations } from "../settings/data";
import { ownerLabel, useActionItems, useActionSummary, type ActionItem, type Bucket } from "./data";

/** Whose actions the list shows. `picked`: chosen under "Overdue by owner" */
export type Whose = { kind: "mine" } | { kind: "all" } | { kind: "picked"; id: string; name: string };

const TABS: { value: Bucket; label: string; empty: string }[] = [
  { value: "overdue", label: "Overdue", empty: "Nothing overdue." },
  { value: "today", label: "Today", empty: "Nothing due today." },
  { value: "week", label: "This week", empty: "Nothing else due in the next 6 days." },
];
const PAGE = 50;
/** Well under PostgREST's 1,000-row cap, which would cut the list without saying so */
const MOST = 500;

export function ActionList({ userId, whose, onWhose }: { userId: string; whose: Whose; onWhose: (w: Whose) => void }) {
  const summary = useActionSummary(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const [tab, setTab] = useState<Bucket | null>(null);
  const [limit, setLimit] = useState(PAGE);

  const owner = whose.kind === "all" ? null : whose.kind === "mine" ? userId : whose.id;
  const counts = summary.isError ? undefined : summary.data;
  const count = (b: Bucket) => (counts ?? []).reduce((n, o) => n + (owner === null || o.owner_id === owner ? o[b] : 0), 0);
  // Until a tab is chosen: the first one with rows. If the counts can't be read, overdue work must not hide behind "Today"
  const bucket = tab ?? (counts ? TABS.find((t) => count(t.value) > 0)?.value ?? "today" : "overdue");
  const items = useActionItems(owner, bucket, limit, tab !== null || !summary.isPending);

  const choose = (b: Bucket | null) => { setTab(b); setLimit(PAGE); };
  useEffect(() => {
    if (whose.kind !== "picked") return;
    choose("overdue");
    heading.current?.focus();
  }, [whose]);

  const whoseOptions = [{ value: "mine", label: "Mine" }, { value: "all", label: "Everyone" }];
  if (whose.kind === "picked") whoseOptions.push({ value: "picked", label: whose.name });

  let body;
  if (items.isPending) body = <Spinner label="Loading your actions…" />;
  else if (items.isError) body = (
    <div className="space-y-2">
      <ErrorNote error="Couldn't load your actions." />
      <Button variant="quiet" className="h-11 md:h-9" onClick={() => { void items.refetch(); void summary.refetch(); }}>Try again</Button>
    </div>
  );
  else if (!items.data.rows.length) body = <p className="text-sm text-ink-3 py-2">{TABS.find((t) => t.value === bucket)!.empty}</p>;
  else body = (
    <>
      <ul className="divide-y divide-line">
        {items.data.rows.map((i) => <Row key={i.key} item={i} showOwner={whose.kind !== "mine"} />)}
      </ul>
      {items.data.more && (limit >= MOST
        ? <p className="text-sm text-ink-3 mt-2">Showing the first {MOST}, earliest due first.</p>
        : <Button variant="quiet" className="mt-2" busy={items.isFetching} onClick={() => setLimit(limit + PAGE)}>Show more</Button>)}
    </>
  );

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <h2 ref={heading} tabIndex={-1} className="font-semibold flex-1 outline-none">Action list</h2>
        <div role="group" aria-label="Whose actions">
          <Pills value={whose.kind} options={whoseOptions}
            onChange={(v) => { if (v !== "picked") { onWhose({ kind: v as "mine" | "all" }); choose(null); } }} />
        </div>
      </div>
      <div role="group" aria-label="When it's due" className="mb-2">
        <Pills value={bucket} onChange={choose} options={TABS.map((t) => ({ value: t.value, label: (
          <>{t.label}{counts ? <> {count(t.value)}</> : summary.isPending ? <> <span aria-hidden="true">–</span><span className="sr-only">loading</span></> : null}</>
        ) }))} />
      </div>
      {body}
    </Card>
  );
}

/** "2", "2 and 5", "2, 5 and 10" */
const listOf = (days: number[]) => (days.length < 2 ? days.join("") : `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`);

function wording(i: ActionItem): { title: string; detail?: string; to: string; area: "Leads" | "Proposals" | "Customers" } {
  const lead = `/leads/${i.lead_id}`;
  const customer = { to: `/customers/${i.customer_id}`, area: "Customers" as const }, item = i.item && ITEM_LABEL[i.item];
  switch (i.rule) {
    case "first_contact": return { title: "Make first contact", to: lead, area: "Leads" };
    case "proposal_followup":
      return { title: `Follow up on proposal ${i.proposal_ref}`, detail: `Day ${listOf(i.step_days ?? [])} · Valid until ${fmtDate(i.valid_until)}`, to: lead, area: "Proposals" };
    case "proposal_expired":
      return {
        title: i.bucket === "week" ? `Proposal ${i.proposal_ref} expires on ${fmtDate(i.valid_until)}` : `Proposal ${i.proposal_ref} has expired`,
        detail: "Send a new version, or close the lead", to: `/proposals/${i.proposal_id}/versions/${i.version_no}`, area: "Proposals",
      };
    case "close_or_extend": return { title: "Close this lead, or ask for more time", to: lead, area: "Leads" };
    case "check_back": return { title: "Check back with this lost lead", to: lead, area: "Leads" };
    case "onboarding_idle": return { title: "Onboarding has stopped: ask for what is missing", ...customer };
    case "papers_to_review": return { title: `Review ${plural(i.n_items ?? 0, "paper")}`, detail: "Waiting for any verifier", ...customer };
    case "ready_to_verify": return { title: "Verify this customer and issue the number", detail: "Waiting for any verifier", ...customer };
    case "exception_due": return { title: `Promised under an exception: ${item}`, ...customer };
    case "still_needed": return { title: `Still needed: ${item}`, ...customer };
    case "paper_expires": return { title: `Ask for a new one: ${item}`, detail: "The one on file expires soon, or has expired", ...customer };
    case "pondy_gst": return { title: "Check on the Pondicherry GST registration", ...customer };
    case "registration_pending": return { title: "Check whether the company is registered now", ...customer };
    default: return { title: "Follow up", to: lead, area: "Leads" };
  }
}

function Row({ item: i, showOwner }: { item: ActionItem; showOwner: boolean }) {
  const locations = useLocations();
  const w = wording(i);
  const places = i.location_ids.map((id) => locations.data?.find((l) => l.id === id)?.name).filter(Boolean).join(", ");
  const facts = [
    // Say "No location yet" only when there is none, not when the names couldn't be read
    i.location_ids.length ? places : "No location yet", w.area, showOwner && ownerLabel(i),
  ].filter(Boolean).join(" · ");
  return (
    <li>
      <Link to={w.to} className="flex flex-col gap-1 py-2.5 min-h-11 text-sm rounded-lg hover:bg-mist md:flex-row md:items-start md:gap-4 md:px-2">
        <span className="flex-1 min-w-0 break-words">
          <span className="block font-medium text-pulse">{w.title}</span>{" "}
          {w.detail && <span className="block text-ink-2">{w.detail}</span>}{" "}
          <span className="block text-ink">{i.customer_name ?? [i.lead_contact_name, i.lead_company].filter(Boolean).join(", ")} <span className="text-ink-3">{i.lead_ref}</span></span>{" "}
          <span className="block text-ink-3">{facts}</span>
        </span>
        <span className={cx("shrink-0", i.bucket === "overdue" ? "text-alert font-medium" : "text-ink-2")}>
          {i.bucket === "overdue" ? `Overdue · ${fmtDate(i.due_on)}` : i.bucket === "today" ? "Today" : fmtDate(i.due_on)}
        </span>
      </Link>
    </li>
  );
}
