import { NavLink, Outlet } from "react-router-dom";
import { CalendarRange, ClipboardCheck, Home, LogOut, Settings, Target, Users } from "lucide-react";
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
    items.push({ to: "/enquiries", label: "Enquiries", icon: CalendarRange, end: false });
    if (me.isSuper) items.push({ to: "/approvals", label: "Approvals", icon: ClipboardCheck, end: false, count: waiting });
    items.push({ to: "/settings", label: "Settings", icon: Settings, end: false });
  }
  if (me.isSuper) items.push({ to: "/team", label: "Team", icon: Users, end: false });

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-ink text-white">
        <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 flex items-center gap-6">
          <Logo light />
          <nav className="flex items-center gap-1 flex-1 overflow-x-auto">
            {items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.end} aria-label={i.about ? i.label : i.count ? `${i.label}, ${i.count} waiting` : undefined}
                aria-describedby={i.about ? "home-count" : undefined}
                className={({ isActive }) => cx("inline-flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium",
                  isActive ? "bg-white/15 text-white" : "text-[#B9CCE0] hover:text-white")}>
                <i.icon className="size-4" /> {i.label}
                {!!i.count && <span aria-hidden="true" className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-white/20 text-white text-xs font-semibold">{i.count}</span>}
              </NavLink>
            ))}
            {items.filter((i) => i.about).map((i) => <span key={i.to} id="home-count" hidden>{i.about}</span>)}
          </nav>
          <div className="flex items-center gap-3">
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
