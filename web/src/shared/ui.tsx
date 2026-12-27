import type React from "react";
import { createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { Loader2, X, AlertCircle, CheckCircle2 } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "go" | "ghost" | "outline" | "danger" | "quiet";
const VARIANT: Record<Variant, string> = {
  primary: "bg-pulse text-white hover:bg-pulse-dark",
  go: "bg-leaf text-ink hover:brightness-95",
  outline: "border border-line bg-white text-ink hover:bg-mist",
  ghost: "text-ink-2 hover:bg-mist",
  danger: "bg-alert text-white hover:brightness-95",
  quiet: "text-pulse hover:underline px-0",
};

export function Button({ variant = "primary", busy, className, children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx("inline-flex items-center justify-center gap-2 rounded-xl px-4 h-11 text-[15px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap",
        VARIANT[variant], className)}
    >
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  // A <label> passes clicks to its first control, so only wrap a single text box or drop-down in one.
  // Rows of option buttons, pickers and toggles get a labelled group instead.
  const id = useId();
  const single = isValidElement(children) && (children.type === Input || children.type === Select || children.type === Textarea
    || children.type === "input" || children.type === "select" || children.type === "textarea");
  const body = <>
    {hint && !error && <span className="block text-xs text-ink-3 mt-1">{hint}</span>}
    {error && <span className="block text-xs text-alert mt-1">{error}</span>}
  </>;
  if (single) return (
    <label className={cx("block", className)}>
      <span className="block text-sm font-medium text-ink-2 mb-1.5">{label}</span>
      {children}{body}
    </label>
  );
  return (
    <div role="group" aria-labelledby={id} className={cx("block", className)}>
      <span id={id} className="block text-sm font-medium text-ink-2 mb-1.5">{label}</span>
      {children}{body}
    </div>
  );
}

const inputCls = "w-full h-11 rounded-xl border border-line bg-white px-3 placeholder:text-ink-3 focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20";
export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, props.className)} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, "pr-8", props.className)} />;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-ink-3">
      <Loader2 className="size-5 animate-spin" /> {label}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div className="flex gap-2 rounded-xl bg-[#FCECE8] text-[#A0301B] px-3 py-2.5 text-sm">
      <AlertCircle className="size-4 mt-0.5 shrink-0" /> <span>{msg}</span>
    </div>
  );
}

export function Avatar({ name, side, size = 32 }: { name?: string | null; side?: string; size?: number }) {
  const bg = side === "pulsebay" ? "#1E3A54" : side === "landlord" ? "#0E8A8A" : side === "system" ? "#8593A0" : "#3B79B4";
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full text-white font-semibold"
      style={{ width: size, height: size, background: bg, fontSize: size * 0.38 }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      <p className="font-display font-semibold text-lg text-ink">{title}</p>
      {children && <div className="text-ink-3 mt-1 text-sm max-w-sm mx-auto">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("bg-white rounded-2xl border border-line", className)}>{children}</section>;
}

export function PageTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-ink truncate">{title}</h1>
        {sub && <p className="text-sm text-ink-3 mt-0.5">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

// Page scrolling is locked while any sheet is open. Sheets can open on top of each other
// (for example "Confirm it's you" over a form), so they share one count and the page
// unlocks only when the last one closes.
let openSheets = 0;
let savedOverflow = "";
function lockScroll() {
  if (openSheets++ === 0) { savedOverflow = document.body.style.overflow; document.body.style.overflow = "hidden"; }
}
function unlockScroll() {
  openSheets = Math.max(0, openSheets - 1);
  if (openSheets === 0) document.body.style.overflow = savedOverflow === "hidden" ? "" : savedOverflow;
}

// Open sheets, bottom first. Only the top one acts on Escape and Tab, so Escape in
// "Confirm it's you" doesn't also close the form underneath it.
const sheetStack: string[] = [];
const FIELDS = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const isWide = () => typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 768px)").matches;

// A button that starts a save turns busy (disabled) while it waits, and the browser then moves
// focus to <body>. Remembering the last focused element lets a sheet opened from that wait
// ("Confirm it's you") still find its opener, and focus goes back once the button is enabled.
let lastFocused: Element | null = null;
if (typeof document !== "undefined") document.addEventListener("focusin", (e) => { lastFocused = e.target as Element; }, true);
function currentOpener(): Element | null {
  const active = document.activeElement;
  if (active && active !== document.body) return active;
  return lastFocused?.isConnected && lastFocused.matches(":disabled") ? lastFocused : active;
}
// The opener may still be busy when the sheet closes, or turn busy a moment after focus came back
// (Escape pressed before the wait showed on it). Either way, focus returns once it is enabled again,
// unless the person has moved on to something else.
function focusOpener(el: HTMLElement) {
  el.focus();
  const done = () => { obs.disconnect(); clearTimeout(timer); };
  const obs = new MutationObserver(() => {
    if (el.matches(":disabled")) return;
    done();
    const active = document.activeElement;
    if (el.isConnected && (!active || active === document.body)) el.focus();
  });
  const timer = setTimeout(done, 10_000);
  obs.observe(el, { attributes: true, attributeFilter: ["disabled"] });
}

/** Bottom sheet on phones, centred dialog on larger screens */
export function Sheet({ open, onClose, title, children, footer, busy, returnFocus }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode;
  busy?: boolean;
  returnFocus?: React.RefObject<HTMLElement | null> | (() => void);
}) {
  const id = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The opener is read while rendering the open sheet, before a child's autoFocus moves focus into it.
  const openerRef = useRef<Element | null>(null);
  const wasOpenRef = useRef(false);
  if (open && !wasOpenRef.current) openerRef.current = currentOpener();
  wasOpenRef.current = open;
  useEffect(() => {
    if (!open) return;
    lockScroll();
    return unlockScroll;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    sheetStack.push(id);
    const opener = openerRef.current;
    const panel = panelRef.current;
    const heading = headingRef.current;
    if (panel && heading) {
      const close = panel.querySelector('button[aria-label="Close"]');
      const target = !isWide() ? heading
        : panel.querySelector<HTMLElement>(FIELDS)
          ?? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).find((el) => el !== close)
          ?? heading;
      target.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || sheetStack[sheetStack.length - 1] !== id) return;
      if (e.key === "Escape") {
        if (busyRef.current) return;
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab" && panelRef.current) {
        const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        if (!e.shiftKey && (i === -1 || i === items.length - 1)) { e.preventDefault(); items[0].focus(); }
        else if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const at = sheetStack.lastIndexOf(id);
      if (at !== -1) sheetStack.splice(at, 1);
      const back = returnRef.current;
      if (opener instanceof HTMLElement && opener.isConnected) focusOpener(opener);
      else if (typeof back === "function") back();
      else back?.current?.focus();
    };
  }, [open, id]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center" role="dialog" aria-modal aria-label={title}>
      <div className="absolute inset-0 bg-ink/40" onClick={() => { if (!busy) onClose(); }} />
      <div ref={panelRef} className="relative w-full md:max-w-lg bg-white rounded-t-3xl md:rounded-2xl max-h-[92vh] flex flex-col safe-bottom">
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold focus:outline-none">{title}</h2>
          <button onClick={onClose} disabled={busy} className="inline-flex items-center justify-center size-11 md:size-9 -mr-2 rounded-full hover:bg-mist" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="px-5 pb-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-line flex gap-2 justify-end">{footer}</div>}
      </div>
    </div>
  );
}

// ── Toasts ────────────────────────────────────────────────────────────────
type Toast = { id: number; text: string; kind: "ok" | "error" };
const ToastCtx = createContext<(text: string, kind?: "ok" | "error") => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === "error" ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed z-[60] left-0 right-0 bottom-20 md:bottom-6 flex flex-col items-center gap-2 px-4 pointer-events-none" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx("pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-3 text-sm shadow-lg max-w-md",
            t.kind === "ok" ? "bg-ink text-white" : "bg-alert text-white")}>
            {t.kind === "ok" ? <CheckCircle2 className="size-4 text-leaf" /> : <AlertCircle className="size-4" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx("relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-pulse" : "bg-[#C8D3DE]")}>
        <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", checked ? "left-[22px]" : "left-0.5")} />
      </button>
      <span>
        <span className="block text-[15px] text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

/** Pill-style single choice (used for departments, tabs) */
export function Pills<T extends string>({ options, value, onChange, className }: { options: { value: T; label: ReactNode }[]; value: T | null; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={cx("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <button type="button" key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={cx("h-11 md:h-9 px-3.5 rounded-full text-sm font-medium border transition-colors",
            value === o.value ? "bg-ink text-white border-ink" : "bg-white text-ink-2 border-line hover:border-ink-3")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function initials(name?: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function Badge({ children, tone = "grey" }: { children: ReactNode; tone?: "grey" | "blue" | "green" | "amber" | "red" }) {
  const t = { grey: "bg-mist text-ink-2", blue: "bg-[#E3EEF8] text-pulse-dark", green: "bg-[#EEF6DC] text-leaf-dark",
    amber: "bg-[#FBF1DC] text-amber", red: "bg-[#FCECE8] text-alert" }[tone];
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", t)}>{children}</span>;
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx("w-full rounded-xl border border-line bg-white px-3 py-2.5 placeholder:text-ink-3 focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20", props.className)} />;
}
