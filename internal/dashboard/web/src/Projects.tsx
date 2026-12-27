import { useMemo, useState } from "react";
import { api, before, change, costLabel, count, days, groupBy, label, pct, shortDay, sum, titleOf, usd, usePortal, within } from "./data";
import type { Preset, Rule } from "./data";
import { Bars, Title } from "./ui";

export default function Projects({ preset }: { preset: Preset }) {
  const { sessions, projects, rules, remotes, machines, range, first, act, go } = usePortal();
  const prior = before(range, first);
  const cards = useMemo(() => {
    const now = new Map(groupBy(within(sessions, range), label.project).map((g) => [g.name, g])), was = new Map(prior ? groupBy(within(sessions, prior), label.project).map((g) => [g.name, g.cost]) : []);
    const n = Math.min(30, days(range));
    return projects.map((name) => {
      const items = now.get(name)?.items ?? [], bars = Array<number>(n).fill(0);
      for (const s of items) bars[Math.min(n - 1, Math.floor(((s.day - range.from) / days(range)) * n))] += s.cost ?? 0;
      return { name, items, bars, cost: sum(items), diff: prior && change(sum(items), was.get(name) ?? 0) };
    }).sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));
    // prior is derived from range and first
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, projects, range, first]);
  const max = Math.max(...cards.flatMap((c) => c.bars), 1e-9);
  const [pick, setPick] = useState(preset.project ?? "");
  const [rename, setRename] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [dir, setDir] = useState({ machine: machines[0]?.machine ?? "", path: "" });
  const open = cards.find((c) => c.name === pick) ?? cards[0];
  const taken = (n: string) => projects.some((p) => p.toLowerCase() === n.trim().toLowerCase());
  const mapDir = (r: Rule, project: string) => api("/api/cwds/map", { ...r, project });
  const add = async () => { const v = name.trim(); if (await act(() => api("/api/projects", { name: v }), `${v} was added.`)) { setPick(v); setName(""); } };
  const own = open ? rules.filter((r) => r.project === open.name) : [], ownRemotes = open ? remotes.filter((r) => r.project === open.name) : [];

  return (
    <>
      <Title name="Projects">{prior ? `Compared with the ${days(range) === 1 ? "day" : `${days(range)} days`} before.` : "Cost, models and directories of each project."}</Title>
      <form className="p-filters" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input aria-label="New project name" placeholder="New project" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim() || taken(name)}>Add project</button>{name.trim() && taken(name) && <small>That name is already used.</small>}
      </form>
      {!open ? <p className="p-empty">No projects yet. Add your first one above.</p> : <>
        <div className="cards" role="group" aria-label="Choose a project">
          {cards.map((c) => (
            <button key={c.name} aria-pressed={c.name === open.name} onClick={() => { setPick(c.name); setRename(null); }}>
              <b title={c.name}>{c.name}</b><strong>{usd(c.cost)}</strong>
              <small>{c.diff === null ? count(c.items.length, "session") : `${c.diff >= 0 ? "▲" : "▼"} ${pct(c.diff)}`}</small>
              <span className="spark" aria-hidden="true">{c.bars.map((d, i) => <i key={i} style={{ height: `${(d / max) * 100}%` }} />)}</span>
            </button>
          ))}
        </div>
        <section className="profile">
          <header>
            {rename === null ? <><h2>{open.name}</h2><button className="link" onClick={() => setRename(open.name)}>Rename</button></> : (
              <form onSubmit={async (e) => { e.preventDefault(); const v = rename.trim(); if (await act(() => api("/api/projects", { name: v, previous: open.name }), `${open.name} is now called ${v}.`)) { setPick(v); setRename(null); } }}>
                <input autoFocus aria-label={`New name for ${open.name}`} value={rename} onChange={(e) => setRename(e.target.value)} />
                <button className="btn" disabled={!rename.trim() || rename.trim() === open.name || (taken(rename) && rename.trim().toLowerCase() !== open.name.toLowerCase())}>Save name</button>
                <button type="button" className="link" onClick={() => setRename(null)}>Cancel</button>
              </form>
            )}
          </header>
          {open.items.length === 0 ? <p className="p-empty">No usage in this period.</p> : (
            <div className="p-cols">
              <div><h3>Models used</h3><Bars rows={groupBy(open.items, label.model).slice(0, 8).map((g) => [g.name, g.cost, costLabel(g)])} format={usd} /></div>
              <div>
                <h3>Most expensive sessions</h3>
                <ul className="lines">{[...open.items].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0)).slice(0, 4).map((s) => <li key={s.id}><button onClick={() => go("Sessions", { project: open.name, id: s.id })}><span>{titleOf(s)}<small>{label.model(s)}, {shortDay(s.day)}</small></span><em>{usd(s.cost)}</em></button></li>)}</ul>
                <button className="link" onClick={() => go("Sessions", { project: open.name })}>See all sessions</button>
              </div>
            </div>
          )}
          <h3>What counts towards it</h3>
          {own.length + ownRemotes.length === 0 && <p className="p-empty">Nothing yet. Add a directory below, or assign one from the Inbox.</p>}
          {ownRemotes.map((r) => (
            <div key={r.remote_url} className="place">
              <span><code>{r.remote_url}</code><small>Git remote, {count(r.snapshots, "session")}</small></span>
              <button className="link" onClick={() => act(() => api("/api/remotes/map", { remote_url: r.remote_url, project: "" }), `${r.remote_url} was removed from ${open.name}.`, () => api("/api/remotes/map", { remote_url: r.remote_url, project: open.name }))}>Remove</button>
            </div>
          ))}
          {own.map((r) => (
            <div key={`${r.host_id} ${r.cwd}`} className="place">
              <span><code>{r.cwd}</code><small>Directory on {r.host_id}</small></span>
              <label><input type="checkbox" checked={r.include_children} onChange={(e) => act(() => mapDir({ ...r, include_children: e.target.checked }, r.project), `${r.cwd} was updated.`)} />Include subdirectories</label>
              <button className="link" onClick={() => act(() => mapDir(r, ""), `${r.cwd} was removed from ${open.name}.`, () => mapDir(r, open.name))}>Remove</button>
            </div>
          ))}
          <form onSubmit={async (e) => { e.preventDefault(); const cwd = dir.path.trim(); if (await act(() => mapDir({ host_id: dir.machine, cwd, project: "", include_children: true }, open.name), `${cwd} now counts towards ${open.name}.`)) setDir({ ...dir, path: "" }); }}>
            <select aria-label="Machine of the directory" value={dir.machine} onChange={(e) => setDir({ ...dir, machine: e.target.value })}>{machines.map((m) => <option key={m.machine}>{m.machine}</option>)}</select>
            <input className="wide" aria-label="Directory path" placeholder="/home/user/work/new-app" value={dir.path} onChange={(e) => setDir({ ...dir, path: e.target.value })} />
            <button className="btn" disabled={!dir.path.trim() || !dir.machine}>Add directory</button>
          </form>
        </section>
      </>}
    </>
  );
}
