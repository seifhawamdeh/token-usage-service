import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ago, api, compact, costLabel, count, dayOf, groupBy, isoDay, label, longDay, noPriceReason, rangeFor, sum, unpriced, usd, usePortal, when, within } from "./data";
import type { Page, Portal, Preset, Range } from "./data";
import { DateFilter, Pick, Title } from "./ui";

interface Item { key: string; kind: string; title: string; text: string; assign?: (project: string) => Promise<unknown>; more?: ReactNode; open?: { text: string; page: Page; preset?: Preset; day?: number } }

/** Everything that needs a decision, newest problems first within each kind. */
export function inboxItems(p: Portal, range: Range): Item[] {
  const inRange = (iso: string | null) => { if (!iso) return range.id === "all"; const d = dayOf(Date.parse(iso) / 1000, p.offset); return d >= range.from && d <= range.to; };
  const items: Item[] = [], data = within(p.sessions, range), mine = (host: string) => !p.machine || host === p.machine;

  if (p.health.last_run?.fatal_error && mine(p.health.last_run.machine)) items.push({ key: `run:${p.health.last_run.started_at}`, kind: "Sync failed", title: `Last sync on ${p.health.last_run.machine} stopped early`, text: p.health.last_run.fatal_error });
  for (const m of p.machines) if (mine(m.machine) && (!m.last_sync_at || Date.now() - Date.parse(m.last_sync_at) > 864e5)) items.push({ key: `late:${m.machine}:${m.last_sync_at}`, kind: "Not syncing", title: `${m.machine} last synced ${ago(m.last_sync_at)}`, text: "Its newer usage is missing from every total here." });

  for (const g of groupBy(data.filter(unpriced), (s) => s.price_key || "unknown")) items.push({ key: `price:${g.name}`, kind: "No price", title: g.name, text: noPriceReason(p.prices, g.name, g.items.length), open: { text: "Add price", page: "Prices", preset: { model: g.name } } });

  const places = groupBy(data.filter((s) => !s.project && (s.remote || s.cwd)), (s) => (s.remote ? `remote:${s.remote}` : `dir:${s.machine}:${s.cwd}`));
  for (const g of places) {
    const s = g.items[0];
    items.push({
      key: `place:${g.name}`, kind: "No project", title: s.remote || s.cwd, text: `${s.remote ? "Git remote" : `Directory on ${s.machine}`}, ${count(g.items.length, "session")}, ${costLabel(g)}`,
      assign: (project) => (s.remote ? api("/api/remotes/map", { remote_url: s.remote, project }) : api("/api/cwds/map", { host_id: s.machine, cwd: s.cwd, project, include_children: true })),
    });
  }

  const byDay = new Map(groupBy(p.sessions, (s) => String(s.day)).map((g) => [Number(g.name), g])), costs = [...byDay.values()].map((g) => g.cost).filter((c) => c > 0).sort((a, b) => a - b);
  const typical = costs[Math.floor(costs.length / 2)] ?? 0;
  if (costs.length >= 7) for (const [day, g] of [...byDay].filter(([d, g]) => d >= range.from && d <= range.to && g.cost > typical * 4).sort((a, b) => b[1].cost - a[1].cost).slice(0, 5)) {
    const lead = groupBy(g.items, label.project)[0];
    items.push({ key: `day:${isoDay(day)}`, kind: "Unusual day", title: `${longDay(day)} cost ${usd(g.cost)}`, text: `${(g.cost / typical).toFixed(1)} times a typical day. ${lead.name} was ${usd(sum(lead.items))} of it.`, open: { text: "See that day", page: "Explore", day } });
  }

  for (const d of p.duplicates) {
    if (!d.members.some((m) => inRange(m.last_event_at)) || !d.members.some((m) => mine(m.host_id))) continue;
    const s = p.sessions.find((x) => x.id === d.canonical_source_id);
    items.push({
      key: `copy:${d.canonical_source_id}:${d.members.length}`, kind: "Possible duplicate", title: s?.title || `${d.members[0].vendor} session`, text: `${d.members.length} files share one session ID. Totals include all of them.`,
      more: <div className="copy">{d.members.map((m) => <div key={m.source_id}><b>{m.is_canonical ? "Primary" : "Possible duplicate"}</b><code>{m.source_path}</code><em>{m.tokens_total === null ? "—" : compact(m.tokens_total)} tokens</em><small>{m.host_id}{m.last_event_at && `, last used ${when(Date.parse(m.last_event_at) / 1000, p.offset)}`}</small></div>)}</div>,
    });
  }

  if (!p.health.last_run || mine(p.health.last_run.machine)) for (const i of p.health.issues) if (inRange(i.created_at)) items.push({ key: `issue:${i.vendor}:${i.source_path}:${i.message}`, kind: i.severity === "error" ? "Sync error" : "Sync warning", title: i.message, text: i.vendor, more: i.source_path ? <code>{i.source_path}</code> : undefined });

  const seen = new Set<string>();
  for (const j of p.jobs) { // newest first, so the first event is the job's current state
    const id = `${j.host_id}:${j.job_id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (["error", "failed"].includes(j.state) && inRange(j.occurred_at) && mine(j.host_id)) items.push({ key: `job:${id}:${j.occurred_at}`, kind: "Failed job", title: j.text || j.detail || j.job_id, text: `${j.host_id}, ${when(Date.parse(j.occurred_at) / 1000, p.offset)}` });
  }
  return items.filter((i) => !p.reviewed.includes(i.key));
}

export default function Inbox() {
  const portal = usePortal();
  const { act, go, setRange, projects, machines, health, first, today } = portal;
  // Starts at all time on purpose, so a short period elsewhere never hides open items.
  const [range, setOwn] = useState(() => rangeFor("all", first, today));
  const [open, setOpen] = useState("");
  const [full, setFull] = useState<string[]>([]);
  const items = useMemo(() => inboxItems(portal, range), [portal, range]);
  const kinds = [...new Set(items.map((i) => i.kind))];
  const review = (key: string, reviewed: boolean) => () => api("/api/reviews", { key, reviewed });
  const run = health.last_run;
  return (
    <>
      <Title name="Inbox" dates={<DateFilter value={range} onChange={setOwn} />}>{items.length ? `${count(items.length, "thing")} ${items.length === 1 ? "needs" : "need"} a decision` : "Nothing needs you in this period"}</Title>
      {kinds.map((kind) => {
        const own = items.filter((i) => i.kind === kind), shown = full.includes(kind) ? own : own.slice(0, 5);
        return (
          <section key={kind} className="inbox">
            <h2>{kind}{own.length > 1 && <small>{own.length}</small>}</h2>
            {shown.map((i) => (
              <article key={i.key}>
                <div><b>{i.title}</b><small>{i.text}</small>{open === i.key && <div className="more">{i.more}</div>}</div>
                <div className="acts">
                  {i.more && <button className="link" aria-expanded={open === i.key} onClick={() => setOpen(open === i.key ? "" : i.key)}>{open === i.key ? "Hide files" : "Show files"}</button>}
                  {i.assign && <Pick label={`Project for ${i.title}`} all="Choose project" value="" options={projects} onChange={(v) => act(() => i.assign!(v), `${i.title} now counts towards ${v}.`, () => i.assign!(""))} />}
                  {i.open && <button className="btn" onClick={() => { const o = i.open!; if (o.day !== undefined) setRange({ id: "custom", from: o.day, to: o.day }); go(o.page, o.preset); }}>{i.open.text}</button>}
                  <button className="link" onClick={() => act(review(i.key, true), `Dismissed: ${i.title}`, review(i.key, false))}>Dismiss</button>
                </div>
              </article>
            ))}
            {own.length > 5 && <button className="link" onClick={() => setFull(full.includes(kind) ? full.filter((k) => k !== kind) : [...full, kind])}>{full.includes(kind) ? "Show fewer" : `Show all ${own.length}`}</button>}
          </section>
        );
      })}
      <section>
        <h2>Machines</h2>
        <dl className="stats">{machines.map((m) => { const late = !m.last_sync_at || Date.now() - Date.parse(m.last_sync_at) > 864e5; return <div key={m.machine}><dt>{m.machine}</dt><dd className={late ? "sync warn" : "sync"}>{late ? "⚠ " : "✓ "}{ago(m.last_sync_at)}</dd><small>{count(m.sources, "session")}</small></div>; })}</dl>
        {run && <p className="run">Last sync, {run.machine}, {ago(run.completed_at ?? run.started_at)}: {run.scanned.toLocaleString("en-US")} files checked, {run.upserted} updated, {run.skipped} skipped, {count(run.errors, "error")}.</p>}
      </section>
    </>
  );
}
