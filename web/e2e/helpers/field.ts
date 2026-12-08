// Drop-down names for the journeys: spec 00-sdlc-foundations, FR-6. Tester-owned.
// `Field` (web/src/shared/ui.tsx) wraps a single <select> in a <label>. Under accname,
// a select inside its own label adds its chosen option's text to the name, so the
// name is "<label text> <chosen option>" (for example "Where did it come from? Pick a
// source") and changes as the choice changes. These names match the exact label text
// at the start, followed by a space or the end, so they hold for every choice.

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Name pattern for a <select> wrapped in a `Field` label: the exact label, then the chosen option. */
export function selectName(label: string): RegExp {
  return new RegExp(`^${escape(label)}(?:\\s|$)`);
}
