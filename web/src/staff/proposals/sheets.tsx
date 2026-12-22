import { useEffect, useRef } from "react";
import { Button, Field, Sheet } from "../../shared/ui";

/**
 * S-CT-FALLBACK (ux §6.3, AC-U13): the clipboard is missing or refused, so the client text is shown in a read-only box,
 * already selected, to copy by hand. Copying records nothing, so there is no error toast.
 */
export function CopyFallbackSheet({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  // Runs after the sheet has moved focus in, so the whole text stays selected
  useEffect(() => {
    if (!open) return;
    const el = box.current;
    if (el) { el.focus(); el.setSelectionRange(0, el.value.length); }
  }, [open, text]);
  return (
    <Sheet open={open} onClose={onClose} title="Copy the text" footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-3">
        <Field label="Proposal text">
          <textarea ref={box} readOnly rows={14} value={text}
            className="w-full rounded-xl border border-line bg-white px-3 py-2.5 font-mono text-sm focus:border-pulse focus:outline-none focus:ring-2 focus:ring-pulse/20" />
        </Field>
        <p className="text-sm text-ink-2">Select all and copy it (Ctrl+C, or press and hold on a phone).</p>
      </div>
    </Sheet>
  );
}
