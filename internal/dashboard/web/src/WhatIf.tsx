import { useEffect, useMemo, useState } from "react";
import { api, compact, costParts, count, dayEpoch, days, groupBy, label, pct, priceOf, sum, usd, usePortal, within } from "./data";
import type { Price } from "./data";
import { Title } from "./ui";

const Slider = ({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (n: number) => void }) => (
  <label className="slider"><span>{label}<b>{value}%</b></span><input type="range" min={0} max={max} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>
);
const MONTH = 365.25 / 12;

export default function WhatIf() {
  const { sessions, range, prices, plans, act, machine, offset } = usePortal();
  const data = useMemo(() => within(sessions, range), [sessions, range]);
  const used = useMemo(() => groupBy(data.filter((s) => s.cost && priceOf(prices, s.price_key)), (s) => s.price_key).map((g) => g.name), [data, prices]);
  const targets = useMemo(() => [...new Set(prices.filter((p) => p.input !== null && p.output !== null).map((p) => p.model))], [prices]);
  const [fromChoice, setFrom] = useState("");
  const [toChoice, setTo] = useState("");
  const [share, setShare] = useState(50);
  const [output, setOutput] = useState(0);
  const [writes, setWrites] = useState(0);
  const from = used.includes(fromChoice) ? fromChoice : used[0] ?? "";
  const others = [...used.filter((m) => m !== from), ...targets.filter((m) => m !== from && !used.includes(m))];
  const to = others.includes(toChoice) ? toChoice : others[0] ?? "";

  const { now, then, moved, rows } = useMemo(() => {
    const priced = data.filter((s) => s.cost !== null && s.cost > 0);
    const pool = priced.filter((s) => s.price_key === from).sort((a, b) => a.cost! - b.cost!);
    const moved = new Set(pool.slice(0, Math.round((pool.length * share) / 100)).map((s) => s.id));
    const byKey = new Map<string, Price | undefined>(), find = (k: string) => { if (!byKey.has(k)) byKey.set(k, priceOf(prices, k)); return byKey.get(k); };
    const totals = new Map<string, { now: number; then: number }>(), add = (m: string, k: "now" | "then", v: number) => { const t = totals.get(m) ?? { now: 0, then: 0 }; t[k] += v; totals.set(m, t); };
    for (const s of priced) {
      const own = find(s.price_key), target = moved.has(s.id) ? find(to) : undefined;
      // Google reports thinking apart from output; most others already count it inside.
      const apart = own?.provider === "google" && !target?.reasoning;
      const parts = target ? costParts(apart ? { ...s, output: s.output + s.reasoning, reasoning: 0 } : s, target) : own ? costParts(s, own) : [];
      const part = (n: string) => parts.find((p) => p[0] === n)?.[1] ?? 0;
      const base = target ? parts.reduce((t, p) => t + p[1], 0) : s.cost!;
      add(s.price_key, "now", s.cost!);
      add(target ? to : s.price_key, "then", Math.max(0, base - ((part("Output") + part("Reasoning")) * output) / 100 - (part("Cache write") * writes) / 100));
    }
    const rows = [...totals].map(([m, t]) => ({ m, ...t })).sort((a, b) => Math.max(b.now, b.then) - Math.max(a.now, a.then));
    return { now: sum(priced), then: rows.reduce((t, r) => t + r.then, 0), moved: moved.size, rows };
  }, [data, prices, from, to, share, output, writes]);
  const max = Math.max(...rows.flatMap((r) => [r.now, r.then]), 1e-9), saves = now - then;

  const tools = groupBy(data, label.vendor).filter((g) => g.cost > 0 || plans[g.name]);
  const since = useMemo(() => { const m = new Map<string, number>(); for (const s of sessions) m.set(s.vendor, Math.min(m.get(s.vendor) ?? s.day, s.day)); return m; }, [sessions]);
  const token = data.filter((s) => !plans[s.vendor]), reported = token.filter((s) => s.provider_cost !== null && s.cost !== null);
  const terse = useTerse(`from=${dayEpoch(range.from, offset)}&to=${dayEpoch(range.to + 1, offset)}&machine=${encodeURIComponent(machine)}`);

  return (
    <>
      <Title name="What if">Replay {range.id === "all" ? "all your usage" : `these ${count(days(range), "day")}`} with different choices.</Title>
      {!from ? <p className="p-empty">No priced usage in this period.</p> : (
        <div className="sim">
          <section>
            <h2>Change something</h2>
            <div className="swap">
              <label>Move work from<select value={from} onChange={(e) => setFrom(e.target.value)}>{used.map((m) => <option key={m}>{m}</option>)}</select></label>
              <label>to<select value={to} onChange={(e) => setTo(e.target.value)}>{others.map((m) => <option key={m}>{m}</option>)}</select></label>
            </div>
            <Slider label="Share of those sessions, cheapest first" value={share} max={100} onChange={setShare} />
            <Slider label="Shorter replies" value={output} max={60} onChange={setOutput} />
            <Slider label="Fewer cold starts, so less cache writing" value={writes} max={80} onChange={setWrites} />
            <button className="link" onClick={() => { setShare(0); setOutput(0); setWrites(0); }}>Reset to what happened</button>
          </section>
          <section className="result" aria-live="polite">
            <h2>{Math.abs(saves) < 0.005 ? "Same as what happened" : saves > 0 ? "You would have saved" : "You would have spent more"}</h2>
            <p className="huge">{usd(Math.abs(saves))}</p>
            <p>{usd(then)} instead of {usd(now)}{now > 0 && Math.abs(saves) >= 0.005 && `, ${pct(saves / now)} ${saves >= 0 ? "less" : "more"}`}. {count(moved, "session")} would switch model.</p>
            <div className="versus">{rows.slice(0, 7).map((r) => <div key={r.m}><span title={r.m}>{r.m}</span><div><i style={{ transform: `scaleX(${r.now / max})` }} /><i style={{ transform: `scaleX(${r.then / max})` }} /></div><em>{usd(r.then)}</em></div>)}</div>
            <p className="key"><i />What happened <i />What if</p>
            <small>Assumes the other model would need the same number of tokens. It may need more.</small>
          </section>
        </div>
      )}
      <section>
        <h2>Are your subscriptions worth it?</h2>
        <p>Set what you pay per month, or leave it empty for tools you pay by the token. The bar is what this usage would cost at API prices; the line is what you paid in the same days, counted from your first use of each tool.</p>
        <div className="worth">
          {tools.map((g) => {
            const used = Math.max(0, range.to - Math.max(range.from, since.get(g.name) ?? range.from) + 1), pay = ((plans[g.name] ?? 0) * used) / MONTH, top = Math.max(g.cost, pay, 0.01) * 1.05;
            return (
              <div key={g.name}>
                <b>{g.name}</b>
                <label>$<PlanInput key={plans[g.name] ?? 0} name={g.name} value={plans[g.name]} onSave={(v) => act(() => api("/api/plans", { vendor: g.name, monthly_usd: v }), v ? `${g.name} costs ${usd(v)} a month.` : `${g.name} has no subscription.`)} /> a month</label>
                <span className="break"><i style={{ transform: `scaleX(${g.cost / top})` }} data-short={g.cost < pay || undefined} />{pay > 0 && <u style={{ left: `${(pay / top) * 100}%` }} />}</span>
                <em>{usd(g.cost)} of usage</em>
                <small>{!pay ? "Paid by the token" : g.cost >= pay ? `✓ Worth ${(g.cost / pay).toFixed(1)} times its price` : `Paying by the token would be ${usd(pay - g.cost)} cheaper`}</small>
              </div>
            );
          })}
        </div>
      </section>
      <div className="p-cols">
        <section><h2>Paid by the token</h2><p className="big">{usd(sum(token))}</p><p>{reported.length > 0 ? `Providers reported ${usd(sum(reported, (s) => s.provider_cost!))} for ${count(reported.length, "session")} that we estimate at ${usd(sum(reported))}.` : "Our estimate for tools without a subscription above. No provider reported its own cost."}</p></section>
        {terse && terse.replies > 0 && <section><h2>Already saved by terse replies</h2><p className="big">{usd(terse.usd)}</p><p>About {compact(terse.tokens)} output tokens avoided in {count(terse.replies, "reply", "replies")}. This is an estimate.</p></section>}
      </div>
    </>
  );
}

function PlanInput({ name, value, onSave }: { name: string; value?: number; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : "");
  const save = () => { const v = Number(draft) || 0; if (v >= 0 && v !== (value ?? 0)) onSave(v); };
  return <input type="number" min={0} step="any" aria-label={`Monthly price for ${name}`} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

function useTerse(query: string) {
  const [v, setV] = useState<{ usd: number; tokens: number; replies: number } | null>(null);
  useEffect(() => {
    let live = true;
    api<{ usd: number; tokens: number; replies: number }>(`/api/terse-savings?${query}`)
      .then((x) => { if (live) setV(x); })
      .catch(() => { if (live) setV(null); });
    return () => { live = false; };
  }, [query]);
  return v;
}
