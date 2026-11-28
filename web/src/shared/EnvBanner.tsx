import { APP_ENV } from "./supabase";

/** A strip on dev and staging so nobody mistakes them for the real thing. */
export function EnvBanner() {
  if (APP_ENV === "production") return null;
  const staging = APP_ENV === "staging";
  return (
    <div className={staging ? "bg-amber text-white" : "bg-[#7A4FB5] text-white"}>
      <p className="text-center text-xs font-semibold py-1 tracking-wide">
        {staging ? "STAGING" : "DEVELOPMENT"} · test data only — never enter real customer details here
      </p>
    </div>
  );
}
