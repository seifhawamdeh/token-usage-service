import { createContext, useContext } from "react";

export interface Session {
  id: string; machine: string; vendor: string; provider: string; model: string; price_key: string; models: number;
  project: string; title: string; cwd: string; remote: string; path: string; billing: string;
  started: number; last: number;
  input: number; output: number; cache_read: number; cache_write: number; cache_write_1h: number; reasoning: number; total: number;
  cost: number | null; provider_cost: number | null;
  /** Local calendar day of the last event, in days since 1970. */
  day: number;
}
export interface Price {
  model: string; provider: string; from: string; manual: boolean;
  input: number | null; output: number | null; cache_read: number | null; cache_write: number | null; cache_write_1h: number | null; reasoning: number | null;
}
export interface Machine { machine: string; sources: number; last_sync_at: string | null }
export interface Rule { host_id: string; cwd: string; project: string; include_children: boolean }
export interface Remote { remote_url: string; project: string; snapshots: number }
export interface DuplicateGroup {
  id: number; canonical_source_id: string;
  members: { source_id: string; host_id: string; vendor: string; source_path: string; is_canonical: boolean; tokens_total: number | null; last_event_at: string | null }[];
}
export interface Health {
  status: string;
  last_run: { machine: string; started_at: string; completed_at: string | null; scanned: number; unchanged_skipped: number; upserted: number; skipped: number; errors: number; fatal_error: string | null } | null;
  issues: { vendor: string; source_path: string | null; severity: string; message: string; created_at: string }[];
}
export interface JobEvent { host_id: string; job_id: string; occurred_at: string; state: string; detail: string; text: string }

export type RangeId = "today" | "7" | "30" | "90" | "all" | "custom";
/** Inclusive day numbers. fromChart keeps Explore's chart still while you drag on it. */
export interface Range { id: RangeId; from: number; to: number; fromChart?: boolean }

export const PAGES = ["Explore", "Sessions", "Projects", "What if", "Prices", "Rhythm", "Inbox"] as const;
export type Page = (typeof PAGES)[number];
export interface Preset { project?: string; id?: string; model?: string }

export interface Portal {
  sessions: Session[]; machine: string; machines: Machine[]; projects: string[]; prices: Price[]; rules: Rule[]; remotes: Remote[];
  duplicates: DuplicateGroup[]; health: Health; jobs: JobEvent[]; reviewed: string[]; plans: Record<string, number>;
  /** Tools with a cost, costliest first, over all machines and dates. */
  vendors: string[];
  first: number; today: number; offset: number; range: Range; setRange: (r: Range) => void;
  go: (page: Page, preset?: Preset) => void;
  /** Runs a change, reloads, and shows the note. Resolves to false when it failed. */
  act: (change: () => Promise<unknown>, note: string, undo?: () => Promise<unknown>) => Promise<boolean>;
}
export const PortalContext = createContext<Portal | null>(null);
export const usePortal = () => useContext(PortalContext)!;

/* ── Requests ── */
export async function api<T = unknown>(path: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
  const res = await fetch(path, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `${path} answered ${res.status}`);
  return data as T;
}

/* ── Dates ── */
const DAY = 86400;
export const dayOf = (epoch: number, offset: number) => Math.floor((epoch + offset) / DAY);
export const minuteOf = (epoch: number, offset: number) => Math.floor((((epoch + offset) % DAY) + DAY) % DAY / 60);
export const dayEpoch = (day: number, offset: number) => day * DAY - offset;
export const isoDay = (day: number) => new Date(day * DAY * 1000).toISOString().slice(0, 10);
export const parseDay = (iso: string) => { const ms = Date.parse(`${iso}T00:00:00Z`); return Number.isNaN(ms) ? null : ms / 1000 / DAY; };
export const weekday = (day: number) => (((day + 3) % 7) + 7) % 7; // Monday is 0
const formatDay = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }); return (day: number) => f.format(day * DAY * 1000); };
const dayMonth = formatDay({ day: "numeric", month: "short" }), dayMonthYear = formatDay({ day: "numeric", month: "short", year: "numeric" });
const thisYear = new Date().getUTCFullYear();
export const shortDay = (day: number) => (new Date(day * DAY * 1000).getUTCFullYear() === thisYear ? dayMonth(day) : dayMonthYear(day));
export const longDay = formatDay({ weekday: "long", day: "numeric", month: "long" });
export const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const when = (epoch: number, offset: number) => `${shortDay(dayOf(epoch, offset))}, ${clock(minuteOf(epoch, offset))}`;
export const ago = (iso: string | null) => {
  if (!iso) return "never";
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 2880 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
};
export function rangeFor(id: Exclude<RangeId, "custom">, first: number, today: number): Range {
  return { id, to: today, from: id === "all" ? first : id === "today" ? today : today - Number(id) + 1 };
}
export const days = (r: Range) => r.to - r.from + 1;
export const within = (xs: Session[], r: { from: number; to: number }) => xs.filter((s) => s.day >= r.from && s.day <= r.to);
/** The same number of days right before the range, or null when data does not reach that far back. */
export const before = (r: Range, first: number) => (r.from - days(r) >= first ? { from: r.from - days(r), to: r.from - 1 } : null);

/* ── Numbers ── */
export const sum = (xs: Session[], f: (s: Session) => number = (s) => s.cost ?? 0) => xs.reduce((t, s) => t + f(s), 0);
export const usd = (n: number | null) => n === null ? "—" : n > 0 && n < 0.005 ? "<$0.01" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2, maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
export const compact = (n: number) => n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const pct = (n: number) => `${Math.round(Math.abs(n) * 100).toLocaleString("en-US")}%`;
export const change = (now: number, was: number) => (was > 0 ? (now - was) / was : null);

/* ── Sessions ── */
export const NO_PROJECT = "No project";
export const label = {
  project: (s: Session) => s.project || NO_PROJECT,
  model: (s: Session) => s.model || "unknown",
  vendor: (s: Session) => s.vendor,
};
export const titleOf = (s: Session) => s.title || (s.vendor === "cursor-usage" ? "Usage event" : /[\\/]subagents[\\/]/.test(s.path) ? "Subagent" : "Untitled session");
export const unpriced = (s: Session) => s.cost === null && s.total > 0;
export function groupBy(xs: Session[], key: (s: Session) => string) {
  const m = new Map<string, Session[]>();
  for (const s of xs) { const k = key(s), g = m.get(k); if (g) g.push(s); else m.set(k, [s]); }
  return [...m].map(([name, items]) => ({ name, items, cost: sum(items) })).sort((a, b) => b.cost - a.cost || b.items.length - a.items.length);
}

/** A group's cost, or "No price" when nothing in it could be priced. */
export const costLabel = (g: { items: Session[]; cost: number }) => (g.cost === 0 && g.items.some(unpriced) ? "No price" : usd(g.cost));

/* ── Prices ── */
/** Why sessions of a model have no cost. */
export const noPriceReason = (prices: Price[], key: string, n: number) => {
  const from = parseDay(prices.find((p) => p.model === key)?.from ?? "");
  return from === null ? `${count(n, "session")} missing from every cost total.` : `${count(n, "session")} from before its price starts on ${shortDay(from)}, missing from every cost total.`;
};
/** The price in force today: a manual one first, then the built-in one. */
export const priceOf = (prices: Price[], key: string) => {
  const today = new Date().toISOString().slice(0, 10);
  return prices.find((p) => p.model === key && p.from <= today);
};
/** Tools that report reasoning apart from output. Claude Code and Codex count it inside. */
const reasoningRate = (vendor: string, p: Price) =>
  vendor.startsWith("claude-code") || vendor === "codex" ? 0 : vendor === "gemini" || vendor === "antigravity" ? p.reasoning || p.output : p.reasoning ?? p.output;
/** Same formula as v_burn_usage_rated, without long-context premiums. */
export function costParts(s: Session, p: Price): [string, number][] {
  const w5 = p.cache_write ?? 0, per = (tokens: number, rate: number | null) => (tokens * (rate ?? 0)) / 1e6;
  return [
    ["Output", per(s.output, p.output)], ["Reasoning", per(s.reasoning, reasoningRate(s.vendor, p))], ["Cache read", per(s.cache_read, p.cache_read)],
    ["Cache write", per(s.cache_write - s.cache_write_1h, w5) + per(s.cache_write_1h, p.cache_write_1h ?? w5)], ["New input", per(s.input, p.input)],
  ];
}
