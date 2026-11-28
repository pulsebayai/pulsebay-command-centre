import { NavLink, Navigate, useParams } from "react-router-dom";
import { Empty, PageTitle, cx } from "../../shared/ui";
import { useMe } from "../auth/AuthContext";
import { TariffsTab } from "./Tariffs";
import { LocationsTab } from "./Locations";
import { BillingTab } from "./Billing";
import { ListsTab } from "./Lists";
import { FollowupsTab } from "./Followups";
import { LandlordsTab } from "./Landlords";

const TABS = [
  { slug: "tariffs", label: "Tariffs", Tab: TariffsTab },
  { slug: "locations", label: "Locations", Tab: LocationsTab },
  { slug: "billing", label: "Entities & billing", Tab: BillingTab },
  { slug: "lists", label: "Lead lists", Tab: ListsTab },
  { slug: "follow-ups", label: "Follow-ups & holidays", Tab: FollowupsTab },
  { slug: "landlords", label: "Landlords", Tab: LandlordsTab },
] as const;

export default function SettingsPage() {
  const me = useMe();
  const { tab } = useParams();
  if (me.isLandlord) return <Empty title="Settings are for the Pulsebay team" />;
  const current = TABS.find((t) => t.slug === tab);
  if (!current) return <Navigate to="/settings/tariffs" replace />;
  const canEdit = me.isSuper;

  return (
    <>
      <PageTitle title="Settings" sub={canEdit ? "Prices, locations, billing and the lists the team works from." : "You can view these. Only Sankar or Raja can change them."} />
      <nav className="flex gap-1 overflow-x-auto no-scrollbar border-b border-line mb-5 -mx-1 px-1">
        {TABS.map((t) => (
          <NavLink key={t.slug} to={`/settings/${t.slug}`}
            className={({ isActive }) => cx("whitespace-nowrap px-3 h-10 inline-flex items-center text-sm font-medium border-b-2 -mb-px",
              isActive ? "border-pulse text-ink" : "border-transparent text-ink-3 hover:text-ink")}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      <current.Tab canEdit={canEdit} />
    </>
  );
}
