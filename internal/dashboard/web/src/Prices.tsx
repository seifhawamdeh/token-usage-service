import { useMemo, useState } from "react";
import { api, count, groupBy, noPriceReason, priceOf, shortDay, parseDay, sum, unpriced, usd, usePortal, within } from "./data";
import type { Preset, Price } from "./data";
import { Title } from "./ui";

const FIELDS = [["input", "Input"], ["output", "Output"], ["cache_read", "Cache read"], ["cache_write", "Cache write, 5 min"], ["cache_write_1h", "Cache write, 1 hour"], ["reasoning", "Reasoning"]] as const;
type Draft = { model: string; from: string } & Record<(typeof FIELDS)[number][0], string>;
const blank: Draft = { model: "", from: "", input: "", output: "", cache_read: "", cache_write: "", cache_write_1h: "", reasoning: "" };
const toDraft = (p: Price, from: string) => ({ model: p.model, from, ...Object.fromEntries(FIELDS.map(([k]) => [k, p[k] === null ? "" : String(p[k])])) }) as Draft;
const rate = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);

export default function Prices({ preset }: { preset: Preset }) {
  const { sessions, range, prices, act } = usePortal();
  // Starts from the model's current price, if it has one, so an older period is quick to fill in.
  const draftFor = (model: string): Draft => { const p = priceOf(prices, model); return p ? toDraft(p, "") : { ...blank, model }; };
  const [form, setForm] = useState<{ draft: Draft; fixed: boolean } | null>(preset.model ? { draft: draftFor(preset.model), fixed: false } : null);
  const [all, setAll] = useState(false);
  const [q, setQ] = useState("");
  const usage = useMemo(() => new Map(groupBy(within(sessions, range), (s) => s.price_key).map((g) => [g.name, g])), [sessions, range]);
  const missing = useMemo(() => groupBy(within(sessions, range).filter(unpriced), (s) => s.price_key || "unknown"), [sessions, range]);
  const rows = prices.filter((p) => (all || p.manual || usage.has(p.model)) && p.model.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (usage.get(b.model)?.cost ?? -1) - (usage.get(a.model)?.cost ?? -1) || a.model.localeCompare(b.model) || Number(b.manual) - Number(a.manual));
  const edit = (p: Price) => { setForm({ fixed: p.manual, draft: toDraft(p, p.manual ? p.from : "") }); scrollTo(0, 0); };
  const add = (model = "") => { setForm({ draft: draftFor(model), fixed: false }); scrollTo(0, 0); };
  const names = [...new Set([...sessions.map((s) => s.price_key), ...prices.map((p) => p.model)])].filter(Boolean).sort();

  return (
    <>
      <Title name="Prices">USD per million tokens. Your own prices win over the built-in ones, and every cost updates at once.</Title>
      {form ? <PriceForm key={`${form.draft.model} ${form.draft.from} ${form.fixed}`} {...form} names={names} onClose={() => setForm(null)} /> : <div><button className="btn" onClick={() => add()}>Add a price</button></div>}
      {missing.length > 0 && (
        <section>
          <h2 className="warn">⚠ {count(missing.length, "model")} without a price</h2>
          {missing.map((g) => (
            <div key={g.name} className="place"><span><b>{g.name}</b><small>{noPriceReason(prices, g.name, g.items.length)}</small></span><button className="btn" onClick={() => add(g.name)}>Add price</button></div>
          ))}
        </section>
      )}
      <section>
        <div className="p-filters">
          <h2>{all ? "Every price" : "Models you use, and prices you set"}</h2>
          <input type="search" aria-label="Search models" placeholder="Search models" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show the whole catalog</label>
        </div>
        {rows.length === 0 ? <p className="p-empty">No prices to show.</p> : (
          <div className="p-scroll"><table className="list one-line still">
            <thead><tr><th>Model</th><th>Set by</th><th>Applies from</th>{FIELDS.map(([k, n]) => <th key={k} className="num">{n}</th>)}<th className="num">Cost in period</th><th /></tr></thead>
            <tbody>{rows.map((p) => {
              const g = usage.get(p.model), from = parseDay(p.from);
              return (
                <tr key={`${p.model} ${p.from} ${p.manual}`}>
                  <td className="mid" title={p.model}>{p.model}</td><td>{p.manual ? <b>You</b> : "Built in"}</td><td>{from === null ? "All usage" : shortDay(from)}</td>
                  {FIELDS.map(([k]) => <td key={k} className="num">{k === "reasoning" && !p[k] ? "As output" : rate(p[k])}</td>)}
                  <td className="num">{g ? usd(sum(g.items)) : "—"}</td>
                  <td className="num"><button className="link" onClick={() => edit(p)}>{p.manual ? "Edit" : "Override"}</button>
                    {p.manual && <> <button className="link" onClick={() => act(() => api(`/api/prices?${new URLSearchParams({ model: p.model, from: p.from })}`, undefined, "DELETE"), `Your price for ${p.model} was removed.`, () => api("/api/prices", p))}>Remove</button></>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </section>
    </>
  );
}

function PriceForm({ draft, fixed, names, onClose }: { draft: Draft; fixed: boolean; names: string[]; onClose: () => void }) {
  const { act } = usePortal();
  const [d, setD] = useState(draft);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const body = { model: d.model.trim(), from: d.from, ...Object.fromEntries(FIELDS.map(([k]) => [k, d[k] === "" ? null : Number(d[k])])) };
    const ok = await act(() => api("/api/prices", body), `Price for ${body.model} saved. Costs are up to date.`);
    setSaving(false);
    if (ok) onClose();
  };
  return (
    <form className="price" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2>{fixed ? `Edit your price for ${d.model}` : "Add a price"}</h2>
      <div>
        <label className="wide">Model name, as it appears in usage<input list="models" required readOnly={fixed} autoFocus={!fixed && !d.model} value={d.model} onChange={(e) => setD({ ...d, model: e.target.value })} /></label>
        <datalist id="models">{names.map((n) => <option key={n} value={n} />)}</datalist>
        <label>Applies from<input type="date" readOnly={fixed} value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} /><small>Empty means all usage</small></label>
      </div>
      <div>
        {FIELDS.map(([k, n]) => (
          <label key={k}>{n}<input type="number" min={0} max={999999} step="any" inputMode="decimal" placeholder="0.00" required={k === "input" || k === "output"} autoFocus={k === "input" && (fixed || Boolean(draft.model))} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
            <small>{k === "input" || k === "output" ? "Required" : k === "reasoning" ? "Empty uses the output price, if billed apart" : k === "cache_write_1h" ? "Empty uses the 5 min price" : "Empty means free"}</small></label>
        ))}
      </div>
      <p><button className="btn" disabled={saving}>{saving ? "Saving…" : "Save price"}</button><button type="button" className="link" onClick={onClose}>Cancel</button></p>
    </form>
  );
}
