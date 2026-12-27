import { useEffect, useMemo, useRef, useState } from "react";
import { before, change, clock, compact, costLabel, count, dayEpoch, days, groupBy, label, longDay, minuteOf, pct, shortDay, sum, titleOf, unpriced, usd, usePortal, within } from "./data";
import type { Range, Session } from "./data";
import { DateFilter } from "./ui";

// Validated as neighbours on the dark surface, in this order.
const COLORS: [string, string][] = [["claude-code", "#E0703F"], ["codex", "#4A8FE8"], ["opencode", "#2FA37C"], ["gemini", "#B07CE8"], ["github-copilot", "#B98A1E"]], OTHER = "#76839A";
/** The costliest tools get a colour, their usual one if they have it; the rest share grey. */
function palette(vendors: string[]) {
  const top = vendors.slice(0, COLORS.length), others = top.filter((v) => !COLORS.some(([name]) => name === v));
  const colored = COLORS.map(([name, hex]) => [top.includes(name) ? name : others.shift(), hex] as const);
  return new Map<string, string>([...colored.filter((c): c is readonly [string, string] => Boolean(c[0])), ...vendors.slice(COLORS.length).map((v) => [v, OTHER] as const)]);
}

/** What the chart shows for a range: recent days for context, or the range with some room around it. */
function chartFor(r: Range, first: number, today: number) {
  let from: number, to: number;
  if (r.id === "all") { from = Math.min(first, today - 13); to = today; }
  else if (today - r.from < 60) { from = today - 59; to = today; }
  else { const pad = Math.max(14, Math.ceil(days(r) / 4)); from = r.from - pad; to = Math.min(today, r.to + pad); }
  const len = to - from + 1, size = len <= 100 ? 1 : len <= 730 ? 7 : 30, n = Math.ceil(len / size);
  return { from: to - n * size + 1, size, n };
}

export default function Explore() {
  const { sessions, vendors, range, setRange, first, today, offset, go } = usePortal();
  const [off, setOff] = useState<string[]>([]);
  const [project, setProject] = useState("");
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [chart, setChart] = useState(() => chartFor(range, first, today));
  const anchor = useRef(0);
  const plot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!range.fromChart) setChart(chartFor(range, first, today)); }, [range, first, today]);

  const colors = useMemo(() => palette(vendors), [vendors]);
  const tools = useMemo(() => { const paid = new Set(sessions.filter((s) => s.cost).map((s) => s.vendor)); return [...colors.keys()].filter((v) => paid.has(v)); }, [sessions, colors]);
  const color = (v: string) => colors.get(v) ?? OTHER;
  const visible = useMemo(() => sessions.filter((s) => !off.includes(s.vendor) && (!project || label.project(s) === project)), [sessions, off, project]);
  const cols = useMemo(() => {
    const out = Array.from({ length: chart.n }, () => ({ total: 0, by: new Map<string, number>() }));
    for (const s of visible) {
      const c = out[Math.floor((s.day - chart.from) / chart.size)];
      if (c && s.cost) { c.total += s.cost; c.by.set(s.vendor, (c.by.get(s.vendor) ?? 0) + s.cost); }
    }
    return out.map((c) => ({ total: c.total, parts: tools.filter((v) => c.by.has(v)).map((v) => ({ v, cost: c.by.get(v)! })) }));
  }, [visible, tools, chart]);
  const peak = Math.max(...cols.map((c) => c.total), 0.01);
  const mag = 10 ** Math.floor(Math.log10(peak / 4)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => peak / s <= 4) ?? 10 * mag;
  const top = Math.ceil(peak / step) * step;

  const len = days(range), prior = before(range, first);
  const selected = useMemo(() => within(visible, range), [visible, range]);
  const cost = sum(selected), diff = prior && change(cost, sum(within(visible, prior)));
  const all = useMemo(() => within(sessions, range).filter((s) => !off.includes(s.vendor)), [sessions, range, off]);
  const missing = selected.filter(unpriced).length;
  const span = (i: number) => ({ from: chart.from + i * chart.size, to: Math.min(today, chart.from + (i + 1) * chart.size - 1) });
  const left = Math.max(0, (range.from - chart.from) / chart.size / chart.n), right = Math.min(1, (range.to + 1 - chart.from) / chart.size / chart.n);
  const name = (a: number, b: number) => (a === b ? longDay(a) : `${shortDay(a)} to ${shortDay(b)}`);

  const colAt = (x: number) => { const r = plot.current!.getBoundingClientRect(); return Math.max(0, Math.min(chart.n - 1, Math.floor(((x - r.left) / r.width) * chart.n))); };
  const select = (a: number, b: number) => {
    const from = span(Math.min(a, b)).from, to = span(Math.max(a, b)).to;
    if (from !== range.from || to !== range.to || range.id !== "custom") setRange({ id: "custom", from, to, fromChart: true });
  };
  const ticks = Array.from({ length: Math.min(9, chart.n) }, (_, i) => Math.floor((i * chart.n) / Math.min(9, chart.n)));

  return (
    <>
      <header className="t-head">
        <div>
          <p className="t-dim">{range.id === "all" ? "All time" : name(range.from, range.to)}{project && `, ${project} only`}</p>
          <h1 className="t-cost">{usd(cost)}</h1>
          <p className="t-dim">
            {diff === null ? "" : `${pct(diff)} ${diff >= 0 ? "more" : "less"} than the ${len === 1 ? "day" : `${len} days`} before · `}
            {count(selected.length, "session")} · {compact(sum(selected, (s) => s.total))} tokens
          </p>
          {missing > 0 && <button className="link warn" onClick={() => go("Prices")}>{count(missing, "session")} without a price, not in this total</button>}
        </div>
        <div className="t-controls">
          <DateFilter />
          <div className="t-legend" role="group" aria-label="Show tools">
            {tools.map((v) => <button key={v} aria-pressed={!off.includes(v)} onClick={() => setOff((o) => o.includes(v) ? o.filter((x) => x !== v) : [...o, v])}><i style={{ background: color(v) }} />{v}</button>)}
          </div>
        </div>
      </header>

      <div>
        <section className="t-chart" aria-label="Cost over time by tool">
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => <div key={i} className="t-grid" style={{ bottom: `${((i * step) / top) * 100}%` }}><span>${(i * step).toLocaleString("en-US", { maximumFractionDigits: 2 })}</span></div>)}
          <div ref={plot} className="t-plot"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const c = colAt(e.clientX); anchor.current = c; setDragging(true); select(c, c); }}
            onPointerMove={(e) => { const c = colAt(e.clientX); setHover(c); if (dragging) select(c, anchor.current); }}
            onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)} onPointerLeave={() => setHover(null)}>
            {right > left && <div className="t-brush" style={{ left: `${left * 100}%`, width: `${(right - left) * 100}%` }} />}
            {cols.map((c, i) => (
              <div key={i} className="t-col" data-in={(span(i).to >= range.from && span(i).from <= range.to) || undefined}>
                <div className="t-stack" style={{ height: `${(c.total / top) * 100}%` }}>{c.parts.map((p) => <i key={p.v} style={{ flexGrow: p.cost, background: color(p.v) }} />)}</div>
              </div>
            ))}
          </div>
          {hover !== null && !dragging && cols[hover] && (
            <div className="t-tip" style={hover > chart.n / 2 ? { right: `${((chart.n - hover) / chart.n) * 100 + 1}%` } : { left: `${((hover + 1) / chart.n) * 100 + 4}%` }}>
              <b>{name(span(hover).from, span(hover).to)}</b><strong>{usd(cols[hover].total)}</strong>
              {cols[hover].parts.map((p) => <span key={p.v}><i style={{ background: color(p.v) }} />{p.v}<em>{usd(p.cost)}</em></span>)}
            </div>
          )}
        </section>
        <div className="t-axis" aria-hidden="true">{ticks.map((i) => <span key={i} style={{ left: `${((i + 0.5) / chart.n) * 100}%` }}>{shortDay(span(i).from)}</span>)}</div>
        <p className="t-hint">Drag across the chart to pick {chart.size === 1 ? "days" : chart.size === 7 ? "weeks" : "months"}.</p>
      </div>

      <div className="t-below">
        <Ranked title="Projects" groups={groupBy(all, label.project)} picked={project} onPick={(p) => setProject(project === p ? "" : p)} />
        <Ranked title="Models" groups={groupBy(selected, label.model)} />
        <section>
          <h2>{len === 1 ? "Through the day" : "Most expensive sessions"}</h2>
          {selected.length === 0 && <p className="p-empty">No usage in this period.</p>}
          {len === 1 ? <Lanes items={selected} day={range.from} offset={offset} color={color} /> : [...selected].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0)).slice(0, 8).map((s) => (
            <button key={s.id} className="t-session" onClick={() => go("Sessions", { id: s.id })}>
              <i style={{ background: color(s.vendor) }} /><span>{titleOf(s)}<small>{label.project(s)} · {label.model(s)} · {shortDay(s.day)}</small></span><em>{usd(s.cost)}</em>
            </button>
          ))}
        </section>
      </div>
    </>
  );
}

function Ranked({ title, groups, picked, onPick }: { title: string; groups: { name: string; cost: number; items: Session[] }[]; picked?: string; onPick?: (name: string) => void }) {
  const [more, setMore] = useState(false);
  const max = Math.max(groups[0]?.cost ?? 0, 1e-9);
  return (
    <section>
      <h2>{title}</h2>
      {(more ? groups : groups.slice(0, 8)).map((g) => {
        const body = <><span title={g.name}>{g.name}</span><em>{costLabel(g)}</em><i style={{ transform: `scaleX(${g.cost / max})` }} /></>;
        return onPick ? <button key={g.name} className="t-row" aria-pressed={picked === g.name} data-dim={(picked && picked !== g.name) || undefined} onClick={() => onPick(g.name)}>{body}</button> : <div key={g.name} className="t-row">{body}</div>;
      })}
      {groups.length > 8 && <button className="link" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${groups.length}`}</button>}
    </section>
  );
}

function Lanes({ items, day, offset, color }: { items: Session[]; day: number; offset: number; color: (v: string) => string }) {
  const { go } = usePortal();
  const start = dayEpoch(day, offset);
  const rows = [...items].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0)).slice(0, 16).map((s) => ({ s, a: Math.max(0, (s.started - start) / 60), b: Math.max(0, (s.last - start) / 60) })).sort((x, y) => x.a - y.a);
  const from = Math.floor(Math.min(...rows.map((r) => r.a), 1380) / 60) * 60, span = 1440 - from;
  return (
    <div>
      {rows.map(({ s, a, b }) => (
        <button key={s.id} className="t-lane" onClick={() => go("Sessions", { id: s.id })}>
          <span>{titleOf(s)}<small>{s.started < start ? `since ${shortDay(Math.floor((s.started + offset) / 86400))}` : clock(minuteOf(s.started, offset))} to {clock(minuteOf(s.last, offset))}</small></span>
          <span className="t-track"><i style={{ left: `${((a - from) / span) * 100}%`, width: `${Math.max(((b - a) / span) * 100, 1)}%`, background: color(s.vendor) }} /></span>
          <em>{usd(s.cost)}</em>
        </button>
      ))}
      {items.length > rows.length && <p className="p-empty">The {rows.length} most expensive of {items.length} sessions.</p>}
    </div>
  );
}
