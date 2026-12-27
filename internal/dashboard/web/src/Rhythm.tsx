import { useEffect, useMemo, useState } from "react";
import { api, clock, count, dayEpoch, minuteOf, pct, shortDay, titleOf, usePortal, weekday, when, within } from "./data";
import type { Session } from "./data";
import { Bars, Title } from "./ui";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const length = (s: Session) => { const m = Math.round((s.last - s.started) / 60); return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`; };

export default function Rhythm() {
  const { sessions, range, offset, machine } = usePortal();
  // Usage events and subagents are not sessions someone started.
  const data = useMemo(() => within(sessions, range).filter((s) => s.vendor !== "cursor-usage" && !/[\\/]subagents[\\/]/.test(s.path)), [sessions, range]);
  const { grid, top, max } = useMemo(() => {
    const grid = WEEK.map(() => Array<number>(24).fill(0));
    for (const s of data) grid[weekday(Math.floor((s.started + offset) / 86400))][Math.floor(minuteOf(s.started, offset) / 60)]++;
    let top: [number, number] = [0, 0];
    grid.forEach((r, d) => r.forEach((v, h) => { if (v > grid[top[0]][top[1]]) top = [d, h]; }));
    return { grid, top, max: Math.max(...grid.flat(), 1) };
  }, [data, offset]);
  const [cell, setCell] = useState<[number, number] | null>(null);
  const show = cell ?? top;
  const active = new Set(data.map((s) => s.day));
  let best = 0;
  for (let d = range.from, run = 0; d <= range.to; d++) { run = active.has(d) ? run + 1 : 0; best = Math.max(best, run); }
  const share = (f: (s: Session) => boolean) => pct(data.length ? data.filter(f).length / data.length : 0);
  const longest = data.reduce<Session | null>((a, b) => (!a || b.last - b.started > a.last - a.started ? b : a), null);

  const query = `from=${dayEpoch(range.from, offset)}&to=${dayEpoch(range.to + 1, offset)}&machine=${encodeURIComponent(machine)}`;
  const [history, setHistory] = useState<{ commands: { display: string; count: number }[]; prompts: { host_id: string; occurred_at: string; text: string }[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    Promise.all([api<{ display: string; count: number }[]>(`/api/workstyle/top-commands?limit=10&${query}`), api<{ host_id: string; occurred_at: string; text: string }[]>(`/api/workstyle/prompts?limit=10&${query}`)])
      .then(([commands, prompts]) => { if (live) { setHistory({ commands, prompts }); setError(""); } })
      .catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [query]);

  return (
    <>
      <Title name="Rhythm">When and how you work with these tools.</Title>
      {data.length === 0 ? <p className="p-empty">No sessions in this period.</p> : <>
        <section><dl className="stats">
          <div><dt>Active days</dt><dd>{active.size}</dd><small>Longest streak {count(best, "day")}</small></div>
          <div><dt>After 18:00</dt><dd>{share((s) => minuteOf(s.started, offset) >= 1080)}</dd><small>of sessions</small></div>
          <div><dt>On weekends</dt><dd>{share((s) => weekday(Math.floor((s.started + offset) / 86400)) > 4)}</dd><small>of sessions</small></div>
          {longest && <div><dt>Longest from start to end</dt><dd>{length(longest)}</dd><small>{titleOf(longest)}, {shortDay(longest.day)}</small></div>}
        </dl></section>
        <section>
          <h2>When you start sessions</h2>
          <p className="p-read">{cell ? "" : "Busiest: "}{WEEK[show[0]]} {clock(show[1] * 60)}, {count(grid[show[0]][show[1]], "session")}</p>
          <div className="heat" role="img" aria-label={`Sessions by weekday and hour. Busiest is ${WEEK[top[0]]} at ${clock(top[1] * 60)}.`} onPointerLeave={() => setCell(null)}>
            {grid.map((r, d) => [<span key={d}>{WEEK[d]}</span>, ...r.map((v, h) => <i key={`${d}-${h}`} onPointerEnter={() => setCell([d, h])} style={{ background: v ? `color-mix(in oklab, var(--bar) ${15 + (v / max) * 85}%, var(--raise))` : "var(--raise)" }} />)])}
            <span />{Array.from({ length: 24 }, (_, h) => <span key={h}>{h % 4 === 0 ? clock(h * 60) : ""}</span>)}
          </div>
        </section>
      </>}
      {error && <p role="alert" className="p-error">Could not load commands and prompts: {error}</p>}
      {history && <div className="p-cols">
        <section><h2>Most used commands</h2>{history.commands.length ? <Bars rows={history.commands.map((c) => [c.display, c.count])} format={String} /> : <p className="p-empty">None recorded in this period.</p>}</section>
        <section><h2>Recent prompts</h2>{history.prompts.length ? <ul className="lines">{history.prompts.map((p, i) => <li key={i}><span className="clip" title={p.text}>{p.text}</span><small>{when(Date.parse(p.occurred_at) / 1000, offset)}, {p.host_id}</small></li>)}</ul> : <p className="p-empty">None recorded in this period.</p>}</section>
      </div>}
    </>
  );
}
