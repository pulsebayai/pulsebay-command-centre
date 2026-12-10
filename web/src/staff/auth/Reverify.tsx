import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from "react";
import { friendly, secondsSinceCode, supabase } from "../../shared/supabase";
import { Button, ErrorNote, Field, Input, Sheet } from "../../shared/ui";

/**
 * Sensitive actions (inviting people, changing roles, resetting authenticators, and later
 * approvals and KYC files) need the authenticator code to have been entered in the last
 * 10 minutes. The database enforces this; this asks for the code first so the action
 * doesn't fail.
 */
const FRESH_SECONDS = 9 * 60; // a minute's margin under the database's 10
export type EnsureFresh = (opts?: { force?: boolean }) => Promise<void>;
export const FreshCtx = createContext<EnsureFresh>(async () => {});
export const useFresh = () => useContext(FreshCtx);

export function ReverifyProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const waiter = useRef<{ resolve: () => void; reject: (e: Error) => void } | null>(null);

  // force: always ask (the database refused the code even though the client thought it recent)
  const ensureFresh = useCallback<EnsureFresh>(async (opts) => {
    if (!opts?.force) {
      const { data } = await supabase.auth.getSession();
      const age = secondsSinceCode(data.session?.access_token);
      if (age !== null && age < FRESH_SECONDS) return;
    }
    setCode(""); setErr(null); setOpen(true);
    return new Promise<void>((resolve, reject) => { waiter.current = { resolve, reject }; });
  }, []);

  function close() {
    setOpen(false);
    waiter.current?.reject(new Error("Cancelled."));
    waiter.current = null;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const { data } = await supabase.auth.mfa.listFactors();
    const factor = data?.totp.find((f) => f.status === "verified");
    if (!factor) { setBusy(false); return setErr("No authenticator found. Sign out and sign in again."); }
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    setBusy(false);
    if (error) { setCode(""); return setErr(/invalid|expired/i.test(error.message) ? "That code didn't match. Enter the one showing now." : friendly(error.message)); }
    setOpen(false);
    waiter.current?.resolve();
    waiter.current = null;
  }

  return (
    <FreshCtx.Provider value={ensureFresh}>
      {children}
      <Sheet open={open} onClose={close} title="Confirm it's you" busy={busy}>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-ink-3">This change needs a fresh code from your authenticator app.</p>
          <Field label="6-digit code">
            <Input inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="[0-9]{6}"
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="tracking-[0.4em] text-center text-xl font-semibold" placeholder="••••••" />
          </Field>
          <ErrorNote error={err} />
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" busy={busy} disabled={code.length !== 6}>Confirm</Button>
          </div>
        </form>
      </Sheet>
    </FreshCtx.Provider>
  );
}
