import { cx } from "./ui";

export type LocationOption = { id: string; code: string; name: string; active: boolean };

/** Pick one or more locations as pills */
export function LocationPicker({ locations, value, onChange }: { locations: LocationOption[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {locations.filter((l) => l.active || value.includes(l.id)).map((l) => {
        const on = value.includes(l.id);
        return (
          <button type="button" key={l.id} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== l.id) : [...value, l.id])}
            className={cx("h-9 px-3.5 rounded-full text-sm font-medium border transition-colors",
              on ? "bg-ink text-white border-ink" : "bg-white text-ink-2 border-line hover:border-ink-3")}>
            {l.name}
          </button>
        );
      })}
    </div>
  );
}
