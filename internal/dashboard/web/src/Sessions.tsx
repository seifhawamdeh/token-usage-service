import { useMemo, useState } from "react";
import { compact, costParts, count, days, label, priceOf, sum, titleOf, unpriced, usd, usePortal, when, within } from "./data";
import type { Preset, Session } from "./data";
import { Bars, Pick, Title } from "./ui";

const COLUMNS: { name: string; num?: boolean; key: (s: Session) => string | number }[] = [
  { name: "Session", key: titleOf }, { name: "Project", key: label.project }, { name: "Tool", key: label.vendor }, { name: "Model", key: label.model }, { name: "Machine", key: (s) => s.machine },
  { name: "Last used", num: true, key: (s) => s.last }, { name: "Output", num: true, key: (s) => s.output }, { name: "Cache read", num: true, key: (s) => s.cache_read },
  { name: "All tokens", num: true, key: (s) => s.total }, { name: "Cost", num: true, key: (s) => s.cost ?? -1 },
];
const options = (xs: Session[], f: (s: Session) => string) => [...new Set(xs.map(f))].sort();

export default function Sessions({ preset }: { preset: Preset }) {
  const { sessions, range, offset } = usePortal();
  const [q, setQ] = useState("");
  const [project, setProject] = useState(preset.project ?? "");
  const [tool, setTool] = useState("");
  const [model, setModel] = useState(preset.model ?? "");
  const [sort, setSort] = useState<{ col: string; up: boolean }>({ col: preset.project ? "Cost" : "Last used", up: false });
  const [shown, setShown] = useState(50);
  const [openId, setOpenId] = useState(preset.id ?? "");
  const data = useMemo(() => within(sessions, range), [sessions, range]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase(), key = COLUMNS.find((c) => c.name === sort.col)!.key, dir = sort.up ? 1 : -1;
    return data
      .filter((s) => (!project || label.project(s) === project) && (!tool || s.vendor === tool) && (!model || label.model(s) === model) && (!needle || `${titleOf(s)} ${s.cwd}`.toLowerCase().includes(needle)))
      .sort((a, b) => { const x = key(a), y = key(b); return (typeof x === "string" ? x.localeCompare(y as string) : x - (y as number)) * dir; });
  }, [data, q, project, tool, model, sort]);
  // A session opened from elsewhere stays open even when the date filter leaves it out.
  const open = sessions.find((s) => s.id === openId);
  return (
    <>
      <Title name="Sessions">{count(rows.length, "session")}, {usd(sum(rows))}, {compact(sum(rows, (s) => s.total))} tokens</Title>
      <div className="p-filters">
        <input type="search" aria-label="Search titles and directories" placeholder="Search titles and directories" value={q} onChange={(e) => setQ(e.target.value)} />
        <Pick label="Project" all="All projects" value={project} onChange={setProject} options={options(sessions, label.project)} />
        <Pick label="Tool" all="All tools" value={tool} onChange={setTool} options={options(sessions, label.vendor)} />
        <Pick label="Model" all="All models" value={model} onChange={setModel} options={options(sessions, label.model)} />
        {(q || project || tool || model) && <button className="link" onClick={() => { setQ(""); setProject(""); setTool(""); setModel(""); }}>Clear filters</button>}
      </div>
      {rows.length === 0 ? <p className="p-empty">No sessions match in {days(range) === 1 ? "this day" : "this period"}.</p> : (
        <div className="p-scroll">
          <table className="list one-line">
            <thead><tr>{COLUMNS.map((c) => (
              <th key={c.name} className={c.num ? "num" : undefined} aria-sort={sort.col === c.name ? (sort.up ? "ascending" : "descending") : undefined}>
                <button onClick={() => setSort({ col: c.name, up: sort.col === c.name ? !sort.up : !c.num })}>{c.name}{sort.col === c.name && (sort.up ? " ↑" : " ↓")}</button>
              </th>))}</tr></thead>
            <tbody>{rows.slice(0, shown).map((s) => (
              <tr key={s.id} data-open={s.id === openId || undefined} onClick={() => setOpenId(s.id === openId ? "" : s.id)}>
                <td className="grow"><button aria-expanded={s.id === openId} title={titleOf(s)}>{titleOf(s)}</button></td>
                <td className="mid" title={label.project(s)}>{label.project(s)}</td><td>{s.vendor}</td><td className="mid" title={label.model(s)}>{label.model(s)}{s.models > 1 && ` +${s.models - 1}`}</td><td>{s.machine}</td>
                <td className="num">{when(s.last, offset)}</td><td className="num">{compact(s.output)}</td><td className="num">{compact(s.cache_read)}</td><td className="num">{compact(s.total)}</td>
                <td className="num">{unpriced(s) ? <span className="warn">No price</span> : usd(s.cost)}</td>
              </tr>))}</tbody>
          </table>
          {rows.length > shown && <button className="btn" onClick={() => setShown(shown + 100)}>Show 100 more</button>}
        </div>
      )}
      {open && <Detail s={open} onClose={() => setOpenId("")} />}
    </>
  );
}

function Detail({ s, onClose }: { s: Session; onClose: () => void }) {
  const { prices, offset, go } = usePortal();
  const price = priceOf(prices, s.price_key);
  const parts = price && s.cost !== null ? costParts(s, price).filter((p) => p[1] > 0) : [];
  const rows: [string, string][] = [
    ["Output", compact(s.output)], ["Reasoning", compact(s.reasoning)], ["Cache read", compact(s.cache_read)], ["Cache write", compact(s.cache_write)], ["New input", compact(s.input)], ["All tokens", compact(s.total)],
  ];
  const facts = ([["Project", label.project(s)], ["Tool", s.vendor], ["Provider", s.provider], ["Model", label.model(s)], ["Machine", s.machine], ["Started", when(s.started, offset)], ["Last used", when(s.last, offset)], ["Billing", s.billing], ["Provider reported", s.provider_cost === null ? "" : usd(s.provider_cost)]] as [string, string][]).filter((f) => f[1]);
  return (
    <aside className="detail" aria-label="Session details" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button className="link" autoFocus onClick={onClose}>Close</button>
      <h2>{titleOf(s)}</h2>
      <p className="big">{unpriced(s) ? "No price" : usd(s.cost)}</p>
      {unpriced(s) && <button className="btn" onClick={() => go("Prices", { model: s.price_key || s.model })}>Add a price for {label.model(s)}</button>}
      {parts.length > 0 && <><h3>What the cost is made of, at today's prices</h3><Bars format={usd} rows={parts} /></>}
      <h3>Tokens</h3><dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <h3>Details</h3><dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {s.cwd && <code>{s.cwd}</code>}<code>{s.path}</code>
    </aside>
  );
}
