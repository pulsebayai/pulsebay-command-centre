import { Logo } from "../shared/Logo";
import { EnvBanner } from "../shared/EnvBanner";

/** onboard.pulsebay.in — the client onboarding portal arrives in release 1b. */
export default function Portal() {
  return (
    <div className="min-h-screen flex flex-col">
      <EnvBanner />
      <header className="bg-ink px-6 py-4"><Logo light product="Onboarding" /></header>
      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="max-w-md text-center">
          <h1 className="font-display text-2xl font-semibold">Welcome to Pulsebay</h1>
          <p className="text-ink-3 mt-3">
            This is where you'll share your company details and documents when you join Pulsebay Coworking.
            If you've been sent a link, please use that link. For help, write to hello@pulsebay.in.
          </p>
        </div>
      </main>
    </div>
  );
}
