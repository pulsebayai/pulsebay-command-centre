import { NavLink, Outlet } from "react-router-dom";
import { Building2, CalendarRange, ClipboardCheck, Home, LogOut, Settings, Target, Users } from "lucide-react";
import { Avatar, cx } from "../shared/ui";
import { Logo } from "../shared/Logo";
import { useAuth, useMe } from "./auth/AuthContext";
import { useWaitingForMe } from "./approvals/data";
import { useActionSummary, usePageLoaded } from "./actions/data";
import { plural } from "../shared/format";

const ROLE_LABEL = { super_admin: "Super admin", staff: "Pulsebay staff", landlord: "Landlord" } as const;
export { ROLE_LABEL };

export function Layout() {
  const me = useMe();
  const { signOut } = useAuth();
  // Requests the viewer may decide (super admins only): the "Approvals" count pill
  const waiting = useWaitingForMe(me.user_id, me.isSuper).data?.waiting ?? 0;
  // The viewer's own overdue and due-today actions: the "Home" count pill. No pill after a failed read, rather than an old number
  const pageLoaded = usePageLoaded();
  const actions = useActionSummary(!me.isLandlord && pageLoaded);
  const own = actions.isError ? undefined : actions.data?.find((o) => o.owner_id === me.user_id);
  const due = own ? own.overdue + own.today : 0;
  const items: { to: string; label: string; icon: typeof Home; end: boolean; count?: number; about?: string }[] =
    [{ to: "/", label: "Home", icon: Home, end: true, count: due, about: due ? `${plural(due, "action")} due` : undefined }];
  if (!me.isLandlord) {
    items.push({ to: "/leads", label: "Leads", icon: Target, end: false });
    items.push({ to: "/customers", label: "Customers", icon: Building2, end: false });
    items.push({ to: "/enquiries", label: "Enquiries", icon: CalendarRange, end: false });
    if (me.isSuper) items.push({ to: "/approvals", label: "Approvals", icon: ClipboardCheck, end: false, count: waiting });
    items.push({ to: "/settings", label: "Settings", icon: Settings, end: false });
  }
  if (me.isSuper) items.push({ to: "/team", label: "Team", icon: Users, end: false });

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-ink text-white">
        <div className="max-w-7xl mx-auto px-4 md:px-6 flex flex-wrap items-center justify-between gap-x-6 xl:flex-nowrap xl:h-14">
          <Logo light />
          {/* On a phone or tablet the menu has its own row, icon above label, and wraps rather than scrolls: every item stays in sight */}
          <nav className="order-last -mx-4 w-[calc(100%+2rem)] flex flex-wrap border-t border-white/10 px-0.5 md:mx-0 md:w-full xl:order-none xl:w-auto xl:flex-1 xl:flex-nowrap xl:items-center xl:gap-1 xl:border-0 xl:px-0 xl:overflow-x-auto">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} aria-label={i.about ? i.label : i.count ? `${i.label}, ${i.count} waiting` : undefined}
                aria-describedby={i.about ? "home-count" : undefined}
                className={({ isActive }) => cx("relative flex flex-col items-center justify-center gap-0.5 h-12 min-w-12 flex-1 text-[10px] min-[380px]:text-[11px] font-medium xl:static xl:inline-flex xl:flex-none xl:flex-row xl:gap-1.5 xl:h-9 xl:min-w-0 xl:px-2.5 xl:rounded-lg xl:text-sm",
                  isActive ? "bg-white/15 text-white" : "text-[#B9CCE0] hover:text-white")}>
                <i.icon className="size-4" /> {i.label}
                {!!i.count && <span aria-hidden="true" className="absolute left-1/2 top-0.5 ml-1.5 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-white text-ink text-[10px] font-semibold xl:static xl:ml-0 xl:min-w-5 xl:h-5 xl:px-1.5 xl:bg-white/20 xl:text-white xl:text-xs">{i.count}</span>}
              </NavLink>
            ))}
            {items.filter((i) => i.about).map((i) => <span key={i.to} id="home-count" hidden>{i.about}</span>)}
          </nav>
          <div className="flex h-14 items-center gap-3">
            <div className="hidden md:block text-right leading-tight">
              <p className="text-sm font-medium">{me.full_name || me.email}</p>
              <p className="text-xs text-[#B9CCE0]">{ROLE_LABEL[me.role]}{me.kyc_verifier ? " · KYC verifier" : ""}</p>
            </div>
            <Avatar name={me.full_name || me.email} side="pulsebay" />
            <button onClick={signOut} className="p-2 rounded-lg text-[#B9CCE0] hover:text-white hover:bg-white/10" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </header>
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 md:px-6 py-6">
        <Outlet />
      </main>
    </div>
  );
}
