import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rpc, supabase } from "../../shared/supabase";

export type Role = "super_admin" | "staff" | "landlord";
export type Me =
  | { known: false }
  | { known: true; user_id: string; email: string; full_name: string; role: Role; kyc_verifier: boolean;
      status: "active" | "disabled"; aal2: boolean; location_ids: string[] };

export type AuthValue = { session: Session | null; loading: boolean; me: Me | undefined; meLoading: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> };
export const AuthCtx = createContext<AuthValue>(null as unknown as AuthValue);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_OUT") qc.clear();
      // A new code (sign-in, authenticator) changes what the database lets us see
      if (event === "SIGNED_IN" || event === "MFA_CHALLENGE_VERIFIED") qc.invalidateQueries();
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
