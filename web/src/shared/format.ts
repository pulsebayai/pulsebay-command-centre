const IST = "Asia/Kolkata";

/** Today in India as YYYY-MM-DD */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 28 Nov 2026 */
export function fmtDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T00:00:00+05:30" : iso);
  return new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric" }).format(d);
}

/** 28 Nov 2026, 2:30 pm */
export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
    .format(new Date(iso));
}

/** 2:30 pm */
export function fmtTime(iso?: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** ₹13,000 (paise in, Indian grouping out; paise shown only when not whole rupees) */
export function rupees(paise?: number | null): string {
  if (paise == null) return "";
  const r = paise / 100;
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
}

/** "13,000" or "₹13000.50" → paise; null if not a positive amount */
export function toPaise(text: string): number | null {
  const n = Number(text.replace(/[₹,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

export function plural(n: number, one: string, many = one + "s") {
  return `${n} ${n === 1 ? one : many}`;
}
