import { useProposalEmailState, type ProposalVersionRow, type SentHow } from "./data";

const SENT_HOW: Record<SentHow, string> = {
  email: "Sent by email", whatsapp: "Sent by WhatsApp", paper: "Sent on paper", other: "Sent another way",
};

/** On a sent version's panel: how it went out. Versions sent before 06c have no record of it, so they show nothing */
export function EmailStatus({ version: v }: { version: ProposalVersionRow }) {
  const state = useProposalEmailState(v);
  const s = state.data;
  if (!s?.sent_how || s.sent_how === "app") return null;
  return <p className="text-sm text-ink-2">{SENT_HOW[s.sent_how]}</p>;
}
