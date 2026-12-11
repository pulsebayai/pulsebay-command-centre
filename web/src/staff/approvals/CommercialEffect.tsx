import { commercialEffect, type ApprovalTerms } from "./effect";

/** Line 1 with its arrow hidden from screen readers, which hear "changed to" instead (AC-21) */
function Changed({ line }: { line: string }) {
  const at = line.indexOf(" → ");
  if (at < 0) return <>{line}</>;
  return <>{line.slice(0, at)}{" "}<span aria-hidden="true">→</span><span className="sr-only">changed to</span>{" "}{line.slice(at + 3)}</>;
}

/** C4: each changed line in words. Desktop: two columns per row; phone: one above the other. */
export function CommercialEffect({ terms }: { terms: ApprovalTerms }) {
  const effect = commercialEffect(terms);
  return (
    <div className="space-y-2 text-sm">
      {effect.rows.map((r, i) => (
        <div key={i} className="grid gap-0.5 md:grid-cols-2 md:gap-4">
          <p className="text-ink"><Changed line={r.line1} /></p>
          <p className="text-ink-2">{r.line2}</p>
        </div>
      ))}
      {effect.overall && <p className="font-medium text-ink">{effect.overall}</p>}
    </div>
  );
}
