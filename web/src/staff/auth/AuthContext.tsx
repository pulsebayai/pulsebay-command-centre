import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { claims, rpc, supabase } from "../../shared/supabase";

export type Role = "super_admin" | "staff" | "landlord";
export type Me =
  | { known: false }
  | { known: true; user_id: string; email: string; full_name: string; role: Role; kyc_verifier: boolean;
      status: "active" | "disabled"; aal2: boolean; location_ids: string[] };

export type AuthValue = { session: Session | null; loading: boolean; me: Me | undefined; meLoading: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> };
export const AuthCtx = createContext<AuthValue>(null as unknown as AuthValue);
export const useAuth = () => useContext(AuthCtx);

/** Both sessions are the same person's and past the second step, so the database shows them the same rows */
const sameAccess = (a: Session | null, b: Session | null) =>
  !!a && !!b && a.user.id === b.user.id && claims(a.access_token)?.aal === "aal2" && claims(b.access_token)?.aal === "aal2";

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const last = useRef<Session | null>(null);

  useEffect(() => {
    const keep = (s: Session | null) => { last.current = s; setSession(s); };
    supabase.auth.getSession().then(({ data }) => { keep(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      const before = last.current;
      keep(s);
      if (event === "SIGNED_OUT") qc.clear();
      // Finishing sign-in changes what the database lets us see. A fresh code for a sensitive action doesn't
      // (only that action checks it), and reloading then would put every read on the page ahead of its save
      if (event === "SIGNED_IN" || (event === "MFA_CHALLENGE_VERIFIED" && !sameAccess(before, s))) qc.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [qc]);

  const whoami = useQuery({
    queryKey: ["whoami", session?.user.id, session?.access_token ? "t" : ""],
    queryFn: () => rpc<Me>("whoami"),
    enabled: !!session,
    staleTime: 60_000,
  });

  const value: AuthValue = {
    session, loading,
    me: whoami.data, meLoading: !!session && whoami.isLoading,
    refresh: async () => { await supabase.auth.refreshSession(); await qc.invalidateQueries(); },
    signOut: async () => { await supabase.auth.signOut({ scope: "local" }); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

/** Signed-in, two-step-verified Pulsebay user. Only use inside the gated app. */
export function useMe() {
  const { me } = useAuth();
  if (!me || !me.known) throw new Error("useMe outside the signed-in app");
  return { ...me, isSuper: me.role === "super_admin", isLandlord: me.role === "landlord" };
}
