import { Link } from "react-router-dom";
import { AlertCircle } from "lucide-react";
import { useProposalEmailProblems, type ProposalEmailState } from "../proposals/data";

const what = (s: ProposalEmailState) =>
  s.status === "unsure" ? "may not have reached Amazon" : s.status === "skipped" ? "wasn't emailed" : "didn't reach Amazon";

/** For the person who sent it: a proposal whose last email failed, was stopped or wasn't confirmed, while it can still be
 * emailed again. If the check itself fails, it says nothing.
 * `ready`: the page's own data has loaded, so this check doesn't slow it down */
export function ProposalEmailWarning({ userId, ready }: { userId: string; ready: boolean }) {
  const problems = useProposalEmailProblems(userId, ready);
  if (problems.isError || !problems.data?.length) return null;
  return (
    <div role="status" className="mb-4 rounded-xl bg-[#FCECE8] text-[#A0301B] px-3 py-1 text-sm">
      <ul>
        {problems.data.map((s) => (
          <li key={s.id} className="flex gap-x-2">
            <AlertCircle className="mt-2.5 size-4 shrink-0" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="py-2">Proposal {s.ref} {what(s)}.</span>
              <Link to={`/proposals/${s.proposal_id}/versions/${s.version_no}`} className="min-h-11 inline-flex items-center font-semibold underline">Open proposal {s.ref}</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
