import type { ReactNode } from "react";
import { isoDay, parseDay, rangeFor, usePortal } from "./data";
import type { Range } from "./data";

export function Bars({ rows, format }: { rows: [name: string, value: number, text?: string][]; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r[1]), 1e-9);
  return <div className="bars">{rows.map(([name, v, text]) => <div key={name}><span title={name}>{name}</span><div><i style={{ width: `${(v / max) * 100}%` }} /></div><em>{text ?? format(v)}</em></div>)}</div>;
}

export function Pick({ label, value, all, options, onChange }: { label: string; value: string; all: string; options: string[]; onChange: (v: string) => void }) {
  return <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{all}</option>{options.map((o) => <option key={o}>{o}</option>)}</select>;
}

const PRESETS = [["today", "Today"], ["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["all", "All time"]] as const;

/** Date filter shown on every page. Shared by default; the Inbox passes its own range. */
export function DateFilter({ value, onChange }: { value?: Range; onChange?: (r: Range) => void }) {
  const portal = usePortal();
  const range = value ?? portal.range, set = onChange ?? portal.setRange;
  const custom = (from: number | null, to: number | null) => { if (from !== null && to !== null) set({ id: "custom", from: Math.min(from, to), to: Math.max(from, to) }); };
  return (
    <div className="dates">
      <div className="seg" role="group" aria-label="Period">
        {PRESETS.map(([id, name]) => <button key={id} aria-pressed={range.id === id} onClick={() => set(rangeFor(id, portal.first, portal.today))}>{name}</button>)}
      </div>
      <div className="custom" data-on={range.id === "custom" || undefined}>
        <input type="date" aria-label="From" max={isoDay(portal.today)} value={isoDay(range.from)} onChange={(e) => custom(parseDay(e.target.value), range.to)} />
        <span>to</span>
        <input type="date" aria-label="To" max={isoDay(portal.today)} value={isoDay(range.to)} onChange={(e) => custom(range.from, parseDay(e.target.value))} />
      </div>
    </div>
  );
}

export const Title = ({ name, children, dates = <DateFilter /> }: { name: string; children: ReactNode; dates?: ReactNode }) => (
  <header className="p-title"><div><h1>{name}</h1><p>{children}</p></div>{dates}</header>
);
