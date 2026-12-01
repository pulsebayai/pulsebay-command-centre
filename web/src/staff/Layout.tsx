import { NavLink, Outlet } from "react-router-dom";
import { CalendarRange, Home, LogOut, Settings, Target, Users } from "lucide-react";
import { Avatar, cx } from "../shared/ui";
import { Logo } from "../shared/Logo";
import { useAuth, useMe } from "./auth/AuthContext";

const ROLE_LABEL = { super_admin: "Super admin", staff: "Pulsebay staff", landlord: "Landlord" } as const;
export { ROLE_LABEL };

export function Layout() {
  const me = useMe();
  const { signOut } = useAuth();
  const items = [{ to: "/", label: "Home", icon: Home, end: true }];
  if (!me.isLandlord) {
    items.push({ to: "/leads", label: "Leads", icon: Target, end: false });
    items.push({ to: "/enquiries", label: "Enquiries", icon: CalendarRange, end: false });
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
              <NavLink key={i.to} to={i.to} end={i.end}
                className={({ isActive }) => cx("inline-flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium",
                  isActive ? "bg-white/15 text-white" : "text-[#B9CCE0] hover:text-white")}>
                <i.icon className="size-4" /> {i.label}
              </NavLink>
            ))}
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
