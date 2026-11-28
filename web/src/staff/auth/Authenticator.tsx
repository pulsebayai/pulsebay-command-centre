import { useEffect, useState, type FormEvent } from "react";
import { ShieldCheck, Smartphone } from "lucide-react";
import { friendly, supabase } from "../../shared/supabase";
import { Button, ErrorNote, Field, Input, Spinner } from "../../shared/ui";
import { Logo } from "../../shared/Logo";
import { useAuth } from "./AuthContext";

type Setup = { factorId: string; qr: string; secret: string };

/** Second step of sign-in: set up an authenticator app (first time) or enter its code. */
export function Authenticator() {
  const { session, signOut } = useAuth();
  const [mode, setMode] = useState<"loading" | "setup" | "verify">("loading");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (!live) return;
      if (error) { setErr(friendly(error.message)); return; }
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) { setFactorId(verified.id); setMode("verify"); return; }
      // Clear any half-finished set-up from an earlier attempt, then start a fresh one
      for (const f of data.all.filter((f) => f.status === "unverified")) await supabase.auth.mfa.unenroll({ factorId: f.id });
      const en = await supabase.auth.mfa.enroll({
        factorType: "totp", issuer: "Pulsebay Command Centre",
        friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16)}`,
      });
      if (!live) return;
      if (en.error) { setErr(friendly(en.error.message)); return; }
      setSetup({ factorId: en.data.id, qr: en.data.totp.qr_code, secret: en.data.totp.secret });
      setFactorId(en.data.id);
      setMode("setup");
    })();
    return () => { live = false; };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) { setCode(""); setErr(/invalid|expired/i.test(error.message) ? "That code didn't match. Codes change every 30 seconds — enter the one showing now." : friendly(error.message)); }
  }

  const codeInput = (
    <Field label="6-digit code from the app">
      <Input inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="[0-9]{6}"
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
        className="tracking-[0.4em] text-center text-xl font-semibold" placeholder="••••••" />
    </Field>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-ink px-6 py-4"><Logo light /></header>
      <main className="flex-1 flex items-start md:items-center justify-center px-6 py-10">
        <div className="w-full max-w-md">
          {mode === "loading" && (err ? <ErrorNote error={err} /> : <Spinner label="One moment…" />)}

          {mode === "setup" && setup && (
            <form onSubmit={submit} className="space-y-5">
              <div className="flex gap-3">
                <Smartphone className="size-6 text-pulse shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xl font-semibold">Set up your authenticator</h2>
                  <p className="text-sm text-ink-3 mt-1">
                    Command Centre holds customer KYC and agreements, so every sign-in needs a code from your phone as well as your email.
                    Use Google Authenticator, Microsoft Authenticator or a password manager.
                  </p>
                </div>
              </div>
              <ol className="text-sm text-ink-2 space-y-1 list-decimal pl-5">
                <li>Open the app and choose <b>Add</b> or <b>Scan a QR code</b>.</li>
                <li>Scan this code, then type the 6 digits the app shows.</li>
              </ol>
              <div className="flex justify-center">
                <img src={setup.qr} alt="QR code for your authenticator app" className="size-48 rounded-xl border border-line bg-white p-2" />
              </div>
              <div className="text-center">
                {showKey
                  ? <code className="text-sm break-all select-all bg-white border border-line rounded-lg px-2 py-1">{setup.secret}</code>
                  : <button type="button" className="text-sm text-pulse" onClick={() => setShowKey(true)}>Can't scan? Type a key instead</button>}
              </div>
              {codeInput}
              <ErrorNote error={err} />
              <Button type="submit" busy={busy} className="w-full" disabled={code.length !== 6}>Turn on and continue</Button>
            </form>
          )}

          {mode === "verify" && (
            <form onSubmit={submit} className="space-y-5">
              <div className="flex gap-3">
                <ShieldCheck className="size-6 text-pulse shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xl font-semibold">Enter your authenticator code</h2>
                  <p className="text-sm text-ink-3 mt-1">Open your authenticator app and enter the code for Pulsebay Command Centre.</p>
                </div>
              </div>
              {codeInput}
              <ErrorNote error={err} />
              <Button type="submit" busy={busy} className="w-full" disabled={code.length !== 6}>Continue</Button>
              <p className="text-xs text-ink-3">Lost or changed your phone? Ask Sankar or Raja to reset your authenticator, then sign in again.</p>
            </form>
          )}

          <p className="text-center text-sm text-ink-3 mt-8">
            Signed in as {session?.user.email} · <button className="text-pulse" onClick={signOut}>Sign out</button>
          </p>
        </div>
      </main>
    </div>
  );
}
