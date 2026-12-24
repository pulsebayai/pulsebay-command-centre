import { Link } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { useEmailHealth } from "../settings/emails-data";

/** For super admins: today's scheduled emails failed, weren't confirmed, or never started. If the check itself fails, it says nothing.
 * `ready`: the page's own data has loaded, so this check doesn't slow it down */
export function EmailWarning({ ready }: { ready: boolean }) {
  const health = useEmailHealth(ready);
  if (health.isError || health.data?.warning !== true) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-2 rounded-xl bg-[#FCECE8] text-[#A0301B] px-3 py-1 text-sm">
      <AlertCircle className="size-4 shrink-0" />
      <span className="py-2">Some of today's emails didn't go out.</span>
      <Link to="/settings/emails" className="min-h-11 inline-flex items-center font-semibold underline">See which ones</Link>
    </div>
  );
}
