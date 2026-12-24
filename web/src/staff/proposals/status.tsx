import {
  AlertTriangle, ArrowUp, Ban, CalendarX, Check, CheckCircle2, FilePen, History, Hourglass, MinusCircle, Send, ThumbsDown,
  ThumbsUp, Trash2, Undo2, XCircle, type LucideIcon,
} from "lucide-react";
import { rupees } from "../../shared/format";
import { Badge } from "../../shared/ui";
import type { ProposalStatus } from "./data";

type Tone = "grey" | "blue" | "green" | "amber" | "red";
const STATUS: Record<ProposalStatus, { word: string; tone: Tone; icon: LucideIcon }> = {
  draft: { word: "Draft", tone: "grey", icon: FilePen },
  waiting: { word: "Waiting for approval", tone: "amber", icon: Hourglass },
  approved: { word: "Approved", tone: "green", icon: CheckCircle2 },
  rejected: { word: "Rejected", tone: "red", icon: XCircle },
  withdrawn: { word: "Request withdrawn", tone: "grey", icon: Undo2 },
  closed: { word: "Request closed", tone: "grey", icon: MinusCircle },
  voided: { word: "Approval cancelled", tone: "grey", icon: Ban },
  sent: { word: "Sent", tone: "blue", icon: Send },
  accepted: { word: "Accepted", tone: "green", icon: ThumbsUp },
  declined: { word: "Declined", tone: "red", icon: ThumbsDown },
  expired: { word: "Expired", tone: "grey", icon: CalendarX },
  replaced: { word: "Replaced", tone: "grey", icon: History },
  discarded: { word: "Discarded", tone: "grey", icon: Trash2 },
};

/** A version's status as a word and an icon, never colour alone (ux §0.1, AC-U2). `ready` false: an approved version that
 *  can never be sent, because another version was accepted (05b AC-10). */
export function VersionBadge({ status, ready = true }: { status: ProposalStatus; ready?: boolean }) {
  const s = STATUS[status];
  const Icon = s.icon;
  const badge = <Badge tone={s.tone}><Icon className="size-3 mr-1 shrink-0" aria-hidden="true" />{s.word}</Badge>;
  if (status !== "approved" || !ready) return badge;
  return <span className="inline-flex items-center gap-2">{badge}<span className="text-xs text-ink-3">Ready to send</span></span>;
}

/** Percentage difference, one decimal place, no trailing ".0" (as 04's effect.ts) */
const pct = (t: number, r: number) => String(Math.round((Math.abs(t - r) / t) * 1000) / 10);

/** A line's price against its tariff, in words with an icon (ux §4.2, §6.1). Amounts in paise. */
export function LineResult({ tariff, price, per }: { tariff: number; price: number; per: string }) {
  const [Icon, words] = price === tariff ? [Check, "At tariff"]
    : price < tariff ? [AlertTriangle, `${rupees(tariff - price)} below tariff per ${per} (${pct(tariff, price)}%)`]
    : [ArrowUp, `${rupees(price - tariff)} above tariff per ${per}`];
  return <span className="inline-flex items-center gap-1"><Icon className="size-4 shrink-0" aria-hidden="true" />{words}</span>;
}
