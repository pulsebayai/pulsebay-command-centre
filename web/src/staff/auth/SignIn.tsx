import { useState, type FormEvent } from "react";
import { friendly, supabase } from "../../shared/supabase";
import { Button, ErrorNote, Field, Input } from "../../shared/ui";
import { Logo } from "../../shared/Logo";

export function SignIn() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const clean = email.trim().toLowerCase();

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true); setErr(null);
    // Accounts are only made by invitation, so an unknown email gets no code
    const { error } = await supabase.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: false } });
    setBusy(false);
    if (error) {
      if (/rate|seconds/i.test(error.message)) return setErr("Please wait a minute before asking for another code.");
      if (/not allowed|not found|signups/i.test(error.message)) return setErr("This email doesn't have a Command Centre account. Ask Sankar or Raja to invite you.");
      return setErr(friendly(error.message));
    }
    setStep("code");
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.verifyOtp({ email: clean, token: code.trim(), type: "email" });
    setBusy(false);
    if (error) setErr(/expired|invalid/i.test(error.message) ? "That code is wrong or has expired. Check the latest email or send a new code." : friendly(error.message));
  }

  return (
    <div className="min-h-screen grid md:grid-cols-[1.1fr_1fr]">
      <div className="bg-ink text-white px-6 pt-8 pb-10 md:p-14 flex flex-col">
        <Logo light />
        <div className="mt-10 md:mt-auto md:mb-auto max-w-md">
          <h1 className="font-display text-[28px] md:text-[40px] leading-[1.15] font-semibold">
            Every customer,<br />from first call to move-out.
          </h1>
          <p className="mt-4 text-[#B9CCE0] text-[15px] md:text-base leading-relaxed">
            Leads, proposals, onboarding, agreements and dues — in one place, for the Pulsebay team.
          </p>
        </div>
        <p className="hidden md:block text-xs text-[#7F99B2]">For Pulsebay staff and landlord partners. Access is by invitation.</p>
      </div>

      <div className="flex items-start md:items-center justify-center px-6 py-10">
        <div className="w-full max-w-sm">
          {step === "email" ? (
            <form onSubmit={sendCode} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Sign in</h2>
                <p className="text-sm text-ink-3 mt-1">We'll email you a one-time code, then ask for the code from your authenticator app.</p>
              </div>
              <Field label="Work email">
                <Input type="email" required autoComplete="email" inputMode="email" autoFocus
                  value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@pulsebay.in" />
              </Field>
              <ErrorNote error={err} />
              <Button type="submit" busy={busy} className="w-full">Email me a code</Button>
            </form>
          ) : (
            <form onSubmit={verify} className="space-y-5">
              <div>
                <h2 className="text-xl font-semibold">Check your email</h2>
                <p className="text-sm text-ink-3 mt-1">We sent a code to <b className="text-ink">{clean}</b>. It may take a minute — check spam too.</p>
              </div>
              <Field label="Code from the email">
                <Input inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="[0-9]{6,10}"
                  value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  className="tracking-[0.4em] text-center text-xl font-semibold" placeholder="••••••" />
              </Field>
              <ErrorNote error={err} />
              <Button type="submit" busy={busy} className="w-full" disabled={code.length < 6}>Continue</Button>
              <div className="flex justify-between text-sm">
                <button type="button" className="text-pulse" onClick={() => { setStep("email"); setCode(""); setErr(null); }}>Use another email</button>
                <button type="button" className="text-pulse disabled:text-ink-3" disabled={busy || resent}
                  onClick={async () => { await sendCode(); setResent(true); setTimeout(() => setResent(false), 60_000); }}>
                  {resent ? "Code sent" : "Send a new code"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
