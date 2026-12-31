import { AlertTriangle, Ban, CheckCircle2, Hourglass, MinusCircle, Undo2, XCircle, type LucideIcon } from "lucide-react";
import { Badge } from "../../shared/ui";
import { fmtDate, fmtDateTime, plural } from "../../shared/format";
import type { ApprovalStatus, ApprovalType } from "./data";

/** Request types, as shown everywhere (spec §0) */
export const TYPE_LABEL: Record<ApprovalType, string> = {
  lead_extension: "Lead extension",
  price_exception: "Price exception",
  deposit_change: "Deposit change",
  notice_change: "Notice period",
  kyc_exception: "Onboarding exception",
};

type Tone = "grey" | "blue" | "green" | "amber" | "red";
const STATUS: Record<ApprovalStatus, { word: string; tone: Tone; icon: LucideIcon }> = {
  waiting: { word: "Waiting", tone: "amber", icon: Hourglass },
  approved: { word: "Approved", tone: "green", icon: CheckCircle2 },
  rejected: { word: "Rejected", tone: "red", icon: XCircle },
  withdrawn: { word: "Withdrawn", tone: "grey", icon: Undo2 },
  no_longer_needed: { word: "No longer needed", tone: "grey", icon: MinusCircle },
  voided: { word: "Voided", tone: "grey", icon: Ban },
};

/** A status as a word and an icon, never colour alone (AC-U2) */
export function StatusBadge({ status }: { status: ApprovalStatus }) {
  const s = STATUS[status];
  const Icon = s.icon;
  return <Badge tone={s.tone}><Icon className="size-3 mr-1 shrink-0" aria-hidden="true" />{s.word}</Badge>;
}

export function OverdueBadge() {
  return <Badge tone="red"><AlertTriangle className="size-3 mr-1 shrink-0" aria-hidden="true" />Overdue</Badge>;
}

/** A date, or a date and time with `withTime`, in a <time> element (India time) */
export function TimeText({ iso, withTime }: { iso: string; withTime?: boolean }) {
  return <time dateTime={iso}>{withTime ? fmtDateTime(iso) : fmtDate(iso)}</time>;
}

/** "Waiting since today" · "Waiting 1 working day" · "Waiting {n} working days" */
export function waitingText(n: number | null): string {
  if (n === null) return "Waiting";
  return n <= 0 ? "Waiting since today" : `Waiting ${plural(n, "working day")}`;
}

/** "Decided after {n} working day(s)" */
export function decidedAfterText(n: number | null): string {
  return n === null ? "" : `Decided after ${plural(n, "working day")}`;
}
