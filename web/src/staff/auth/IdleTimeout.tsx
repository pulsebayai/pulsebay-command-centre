import { useEffect } from "react";
import { supabase } from "../../shared/supabase";

/** Sign out after 60 minutes with no activity in any open tab. */
const LIMIT_MS = 60 * 60 * 1000;
const KEY = "cc_last_active";
export const IDLE_FLAG = "cc_signed_out_idle";

function stamp() { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } }
function last() { try { return Number(localStorage.getItem(KEY)) || Date.now(); } catch { return Date.now(); } }

/** Call before showing the app: an old session left open overnight is closed straight away. */
export async function closeIfIdle() {
  const { data } = await supabase.auth.getSession();
  if (data.session && Date.now() - last() > LIMIT_MS) {
    try { sessionStorage.setItem(IDLE_FLAG, "1"); } catch { /* ignore */ }
    await supabase.auth.signOut({ scope: "local" });
  }
}

export function IdleTimeout() {
  useEffect(() => {
    stamp();
    let t = 0;
    const onActivity = () => { const now = Date.now(); if (now - t > 15_000) { t = now; stamp(); } };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    const timer = setInterval(async () => {
      if (Date.now() - last() > LIMIT_MS) {
        try { sessionStorage.setItem(IDLE_FLAG, "1"); } catch { /* ignore */ }
        await supabase.auth.signOut({ scope: "local" });
      }
    }, 30_000);
    return () => { events.forEach((e) => window.removeEventListener(e, onActivity)); clearInterval(timer); };
  }, []);
  return null;
}
