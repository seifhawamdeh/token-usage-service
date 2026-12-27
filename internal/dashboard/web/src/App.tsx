import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PAGES, PortalContext, ago, api, dayOf, groupBy, isoDay, parseDay, rangeFor, shortDay, titleOf, usd } from "./data";
import type { DuplicateGroup, Health, JobEvent, Machine, Page, Portal, Preset, Price, Range, RangeId, Remote, Rule, Session } from "./data";
import Explore from "./Explore";
import Inbox, { inboxItems } from "./Inbox";
import Prices from "./Prices";
import Projects from "./Projects";
import Rhythm from "./Rhythm";
import Sessions from "./Sessions";
import WhatIf from "./WhatIf";

interface Loaded {
  offset: number; sessions: Session[]; machines: Machine[]; projects: string[]; prices: Price[]; rules: Rule[]; remotes: Remote[];
  duplicates: DuplicateGroup[]; health: Health; jobs: JobEvent[]; reviewed: string[]; plans: Record<string, number>;
}
async function load(): Promise<Loaded> {
  const [s, machines, projects, prices, rules, remotes, duplicates, health, jobs, settings] = await Promise.all([
    api<{ day_offset_seconds: number; sessions: Session[] }>("/api/sessions"),
    api<Machine[]>("/api/machines"), api<{ project: string }[]>("/api/projects"), api<Price[]>("/api/prices"), api<Rule[]>("/api/directory-rules"),
    api<Remote[]>("/api/remotes"), api<DuplicateGroup[]>("/api/duplicates"), api<Health>("/api/ingest-health"), api<JobEvent[]>("/api/workstyle/job-events?limit=500"),
    api<{ reviewed: string[]; plans: Record<string, number> }>("/api/settings"),
  ]);
  const offset = s.day_offset_seconds;
  for (const x of s.sessions) x.day = dayOf(x.last, offset);
  return { offset, sessions: s.sessions, machines, projects: projects.map((p) => p.project), prices, rules, remotes, duplicates, health, jobs, ...settings };
}

const query = () => new URLSearchParams(location.search);
type Choice = { id: RangeId; from?: number; to?: number; fromChart?: boolean };
function choiceFromUrl(): Choice {
  const r = query().get("range") ?? "30";
  if (["today", "7", "30", "90", "all"].includes(r)) return { id: r as RangeId };
  const [from, to] = r.split("..").map((d) => parseDay(d ?? ""));
  return from != null && to != null ? { id: "custom", from: Math.min(from, to), to: Math.max(from, to) } : { id: "30" };
}

export default function App() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [page, setPage] = useState<Page>(() => PAGES.find((p) => p === query().get("page")) ?? "Explore");
  const [preset, setPreset] = useState<Preset & { n: number }>({ n: 0 });
  const [machine, setMachine] = useState(() => query().get("machine") ?? "");
  const [choice, setChoice] = useState<Choice>(choiceFromUrl);
  const [note, setNote] = useState<{ text: string; undo?: () => Promise<unknown> } | null>(null);
  const [jump, setJump] = useState(false);

  const reload = useCallback(async () => {
    setBusy(true);
    try { setData(await load()); setError(""); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setJump(true); } };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const q = new URLSearchParams({ page, range: choice.id === "custom" ? `${isoDay(choice.from!)}..${isoDay(choice.to!)}` : choice.id });
    if (machine) q.set("machine", machine);
    history.replaceState(null, "", `?${q}`);
  }, [page, choice, machine]);

  const go = useCallback((p: Page, next: Preset = {}) => { setPreset((x) => ({ ...next, n: x.n + 1 })); setPage(p); setJump(false); setNote(null); scrollTo(0, 0); }, []);
  const act = useCallback(async (change: () => Promise<unknown>, text: string, undo?: () => Promise<unknown>) => {
    try { await change(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; }
    await reload();
    setNote({ text, undo });
    return true;
  }, [reload]);

  const portal = useMemo<Portal | null>(() => {
    if (!data) return null;
    const sessions = machine ? data.sessions.filter((s) => s.machine === machine) : data.sessions;
    const today = dayOf(Date.now() / 1000, data.offset), first = data.sessions.reduce((m, s) => Math.min(m, s.day), today);
    const range: Range = choice.id === "custom" ? { id: "custom", from: choice.from!, to: choice.to!, fromChart: choice.fromChart } : rangeFor(choice.id, first, today);
    return { ...data, sessions, vendors: groupBy(data.sessions, (s) => s.vendor).filter((g) => g.cost > 0).map((g) => g.name), machine, first, today, range, setRange: setChoice, go, act };
  }, [data, machine, choice, go, act]);
  const waiting = useMemo(() => (portal ? inboxItems(portal, rangeFor("all", portal.first, portal.today)).length : 0), [portal]);

  if (!portal || !data) {
    return <div className="boot">{error ? <><p role="alert">Could not load usage: {error}</p><button className="btn" onClick={reload}>Try again</button></> : <p>Loading usage…</p>}</div>;
  }
  const synced = data.machines.reduce<string | null>((a, m) => (m.last_sync_at && (!a || m.last_sync_at > a) ? m.last_sync_at : a), null);
  const Body = { Explore, Sessions, Projects, "What if": WhatIf, Prices, Rhythm, Inbox }[page];
  return (
    <PortalContext.Provider value={portal}>
      <div className="portal">
        <header className="p-nav">
          <b>Token usage</b>
          <nav aria-label="Pages">
            {PAGES.map((p) => <button key={p} aria-current={p === page ? "page" : undefined} onClick={() => go(p)}>{p}{p === "Inbox" && waiting > 0 && <small>{waiting}</small>}</button>)}
          </nav>
          <div className="p-side">
            <button className="p-jump" onClick={() => setJump(true)}>Jump to<kbd>Ctrl K</kbd></button>
            <select aria-label="Machine" value={machine} onChange={(e) => setMachine(e.target.value)}>
              <option value="">All machines</option>{data.machines.map((m) => <option key={m.machine}>{m.machine}</option>)}
            </select>
            <button className="p-sync" onClick={reload} disabled={busy} title="Reload">{busy ? "Loading…" : `Synced ${ago(synced)}`}</button>
          </div>
        </header>
        <main className="page">
          {error && <p role="alert" className="p-error">{error} <button className="link" onClick={() => setError("")}>Dismiss</button></p>}
          <p role="status" className="p-note">{note && <>{note.text}{note.undo && <> <button className="link" onClick={() => { void act(note.undo!, "Undone."); }}>Undo</button></>}</>}</p>
          <Body key={preset.n} preset={preset} />
        </main>
        {jump && <Jump portal={portal} onClose={() => setJump(false)} />}
      </div>
    </PortalContext.Provider>
  );
}

function Jump({ portal, onClose }: { portal: Portal; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const all = portal.sessions;
  useEffect(() => { const d = box.current!; if (!d.open) d.showModal(); }, []);
  const needle = q.trim().toLowerCase(), has = (t: string) => t.toLowerCase().includes(needle);
  const hits: Session[] = [];
  if (needle) for (let i = all.length - 1; i >= 0 && hits.length < 8; i--) if (has(titleOf(all[i]))) hits.push(all[i]);
  const found = [
    ...PAGES.filter(has).map((p) => ({ key: p as string, name: p as string, note: "Page", run: () => portal.go(p) })),
    ...portal.projects.filter(has).slice(0, 8).map((p) => ({ key: `p-${p}`, name: p, note: "Project", run: () => portal.go("Projects", { project: p }) })),
    ...hits.map((s) => ({ key: s.id, name: titleOf(s), note: `${s.project || s.vendor}, ${shortDay(s.day)}, ${usd(s.cost)}`, run: () => portal.go("Sessions", { id: s.id }) })),
  ];
  return (
    <dialog ref={box} className="jump" aria-label="Jump to" onClose={onClose} onClick={(e) => { if (e.target === box.current) onClose(); }}>
      <input type="search" autoFocus aria-label="Search pages, projects and sessions" placeholder="Page, project or session" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))); }
          if (e.key === "Enter") { e.preventDefault(); found[at]?.run(); } // or the same key press lands on the page it opens
          if (e.key === "Escape") { e.preventDefault(); onClose(); }
        }} />
      {found.map((f, i) => <button key={f.key} data-at={i === at || undefined} onPointerMove={() => setAt(i)} onClick={f.run}><span>{f.name}</span><small>{f.note}</small></button>)}
      {found.length === 0 && <p className="p-empty">Nothing matches “{q}”.</p>}
    </dialog>
  );
}
