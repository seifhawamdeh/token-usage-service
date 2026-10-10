import { useEffect, useState } from "react";
import { getJSON, buildUrl } from "./lib/api";
import type {
  Summary,
  Vendor,
  Model,
  Project,
  Daily,
  Remote,
  Machine,
  Snapshot,
  Cwd,
  LedgerEntry,
  IngestHealth,
  DuplicateGroup,
  WorkstyleSummary,
  WorkstyleTopCommand,
  WorkstyleSession,
  WorkstylePrompt,
  BillingRegimeRow,
  CavemanSaving,
  JobEvent,
} from "./types";
import { fmt } from "./lib/utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { RefreshCw, Gauge, Calendar, Server, Settings, Copy, Terminal, ChevronDown, TrendingUp } from "lucide-react";

const TABS = [
  { id: "home", label: "Ledger", icon: Gauge },
  { id: "daily", label: "Daily", icon: Calendar },
  { id: "machines", label: "Machines", icon: Server },
  { id: "configs", label: "Configs", icon: Settings },
  { id: "duplicates", label: "Duplicates", icon: Copy },
  { id: "workstyle", label: "Workstyle", icon: Terminal },
  { id: "billing", label: "Billing", icon: TrendingUp },
] as const;

export default function App() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [daily, setDaily] = useState<Daily[]>([]);
  const [remotes, setRemotes] = useState<Remote[]>([]);
  const [cwds, setCwds] = useState<Cwd[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ingestHealth, setIngestHealth] = useState<IngestHealth | null>(null);
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [dailyLedger, setDailyLedger] = useState<LedgerEntry[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [workstyleSummary, setWorkstyleSummary] = useState<WorkstyleSummary | null>(null);
  const [topCommands, setTopCommands] = useState<WorkstyleTopCommand[]>([]);
  const [workstyleSessions, setWorkstyleSessions] = useState<WorkstyleSession[]>([]);
  const [workstylePrompts, setWorkstylePrompts] = useState<WorkstylePrompt[]>([]);
  const [billingRegimes, setBillingRegimes] = useState<BillingRegimeRow[]>([]);
  const [cavemanSavings, setCavemanSavings] = useState<CavemanSaving[]>([]);
  const [jobEvents, setJobEvents] = useState<JobEvent[]>([]);

  const [filterMachine, setFilterMachine] = useState("");
  const [filterProject, setFilterProject] = useState("");
  const [filterVendor, setFilterVendor] = useState("");

  const [activeTab, setActiveTab] = useState("home");
  const [selectedDay, setSelectedDay] = useState<string>("");
  const [isHealthOpen, setIsHealthOpen] = useState(false);
  // "cost" | "tokens" toggle for the daily chart
  const [dailyChartMode, setDailyChartMode] = useState<"cost" | "tokens">("cost");

  const [error, setError] = useState("");

  const loadAll = async () => {
    try {
      setError("");

      const m = await getJSON("/api/machines");
      setMachines(m);

      const p = await getJSON("/api/projects");
      setProjects(p);

      const params = { machine: filterMachine, project: filterProject };
      const machineParam = { machine: filterMachine };
      const [
        sum, v, mod, bp, d, r, c, health, dupes,
        wsSummary, wsCommands, wsSessions, wsPrompts,
        billing, caveman, jobs,
      ] = await Promise.all([
        getJSON(buildUrl("/api/summary", params)),
        getJSON(buildUrl("/api/by-vendor", params)),
        getJSON(buildUrl("/api/by-model", { ...params, limit: "40" })),
        getJSON(buildUrl("/api/by-project", params)),
        getJSON(buildUrl("/api/daily", { ...params, days: "45" })),
        getJSON(buildUrl("/api/remotes", params)),
        getJSON(buildUrl("/api/cwds", params)),
        getJSON(buildUrl("/api/ingest-health", { machine: filterMachine })),
        getJSON("/api/duplicates"),
        getJSON(buildUrl("/api/workstyle/summary", machineParam)),
        getJSON(buildUrl("/api/workstyle/top-commands", { ...machineParam, limit: "25" })),
        getJSON(buildUrl("/api/workstyle/sessions", { ...machineParam, limit: "50" })),
        getJSON(buildUrl("/api/workstyle/prompts", { ...machineParam, limit: "50" })),
        getJSON(buildUrl("/api/by-billing-regime", params)),
        getJSON(buildUrl("/api/workstyle/caveman-savings", { ...machineParam, limit: "100" })),
        getJSON(buildUrl("/api/workstyle/job-events", { ...machineParam, limit: "200" })),
      ]);

      setSummary(sum);
      setVendors(v);
      setModels(mod);
      setProjects(bp);
      setDaily(d);
      setRemotes(r);
      setCwds(c);
      setIngestHealth(health);
      setDuplicates(dupes);
      setWorkstyleSummary(wsSummary);
      setTopCommands(wsCommands);
      setWorkstyleSessions(wsSessions);
      setWorkstylePrompts(wsPrompts);
      setBillingRegimes(billing);
      setCavemanSavings(caveman);
      setJobEvents(jobs);

      if (!selectedDay && d.length > 0) {
        setSelectedDay(d[d.length - 1].day);
      }

      await loadSnaps();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const loadSnaps = async () => {
    const params = {
      machine: filterMachine,
      project: filterProject,
      vendor: filterVendor,
      limit: "50",
    };
    try {
      const s = await getJSON(buildUrl("/api/snapshots", params));
      setSnaps(s);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [filterMachine, filterProject]);

  useEffect(() => {
    loadSnaps();
  }, [filterVendor]);

  useEffect(() => {
    if (!selectedDay) return;
    const loadDailyLedger = async () => {
      const params = {
        machine: filterMachine,
        project: filterProject,
        day: selectedDay,
        limit: "500",
      };
      try {
        const entries = await getJSON(buildUrl("/api/ledger", params));
        setDailyLedger(entries);
      } catch (err: any) {
        setError(err.message);
      }
    };
    loadDailyLedger();
  }, [selectedDay, filterMachine, filterProject]);

  const handleSaveProject = async (remote_url: string, project: string) => {
    try {
      const res = await fetch("/api/remotes/map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remote_url, project }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "failed");
      }
      loadAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleSaveCwd = async (hostId: string, cwd: string, project: string) => {
    try {
      const res = await fetch("/api/cwds/map", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host_id: hostId, cwd, project }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "failed");
      }
      loadAll();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // ── Cache efficiency helper ──────────────────────────────────────────────
  const cacheHitRatio = (() => {
    if (!summary) return null;
    const reads = summary.tokens_cache_read || 0;
    const writes = (summary.tokens_cache_write_5m || 0) + (summary.tokens_cache_write_1h || 0) || summary.tokens_cache_write || 0;
    const total = reads + writes;
    if (total === 0) return null;
    return (reads / total) * 100;
  })();

  const healthClasses =
    ingestHealth?.status === "ok"
      ? { border: "border-signal", text: "text-signal", dot: "bg-signal" }
      : ingestHealth?.status === "no_runs"
      ? { border: "border-meter", text: "text-meter", dot: "bg-meter" }
      : { border: "border-alert", text: "text-alert", dot: "bg-alert" };

  // ── Total caveman savings ────────────────────────────────────────────────
  const totalCavemanUSD = cavemanSavings.reduce((s, c) => s + (c.est_saved_usd ?? 0), 0);
  const totalCavemanTok = cavemanSavings.reduce((s, c) => s + (c.est_saved_tokens ?? 0), 0);

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col md:flex-row">
      {/* Index rail */}
      <aside className="w-full md:w-64 flex-shrink-0 bg-panel border-b md:border-b-0 md:border-r-2 border-rule">
        <div className="px-5 py-6 flex items-center gap-3">
          <div className="w-9 h-9 flex items-center justify-center bg-gradient-to-br from-meter-light to-meter-dark text-paper shadow-[3px_3px_0_0_rgba(27,24,21,0.25)]">
            <Gauge className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] tracking-wide text-muted">METER</div>
            <div className="text-lg font-semibold leading-tight">Token Usage</div>
          </div>
        </div>
        <nav className="flex md:flex-col overflow-x-auto md:overflow-visible px-3 pb-4 gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`shrink-0 flex items-center gap-3 px-3 py-2.5 text-sm text-left transition-colors ${
                  isActive
                    ? "bg-gradient-to-r from-meter to-meter-dark text-paper font-medium shadow-[3px_3px_0_0_rgba(27,24,21,0.18)]"
                    : "text-ink/80 hover:bg-paper hover:text-ink"
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? "text-paper" : "text-muted"}`} />
                <span className="flex-1">{t.label}</span>
                {t.id === "duplicates" && duplicates.length > 0 && (
                  <span className={`text-xs font-semibold px-1.5 ${isActive ? "text-paper" : "text-alert"}`}>{duplicates.length}</span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="border-b border-rule sticky top-0 z-10 bg-paper">
          <div className="px-6 py-3 flex flex-wrap items-center justify-end gap-4 text-sm">
            <label className="flex items-center gap-2 text-muted">
              machine
              <Select value={filterMachine} onChange={setFilterMachine}>
                <option value="">all</option>
                {machines.map((m) => (
                  <option key={m.machine} value={m.machine}>
                    {m.machine} ({fmt.int(m.sources)})
                  </option>
                ))}
              </Select>
            </label>

            <label className="flex items-center gap-2 text-muted">
              project
              <Select value={filterProject} onChange={setFilterProject}>
                <option value="">all</option>
                {projects.map((p) => (
                  <option key={p.project} value={p.project}>
                    {p.project} ({fmt.int(p.sources)})
                  </option>
                ))}
              </Select>
            </label>

            {ingestHealth && (
              <div className="relative">
                <button
                  onClick={() => setIsHealthOpen((open) => !open)}
                  className={`flex items-center gap-2 px-3 py-1 text-xs font-medium border ${healthClasses.border} ${healthClasses.text}`}
                  aria-expanded={isHealthOpen}
                  aria-controls="ingest-health-popover"
                >
                  <span className={`inline-block w-1.5 h-1.5 rounded-full ${healthClasses.dot}`} />
                  ingest: {ingestHealth.status}
                </button>
                {isHealthOpen && (
                  <div id="ingest-health-popover" className="absolute right-0 top-full z-20 mt-2 w-[min(28rem,calc(100vw-3rem))] border border-rule bg-paper p-5 text-left shadow-[4px_4px_0_0_rgba(27,24,21,0.08)]">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="font-semibold text-ink">Ingest health</h2>
                      <button onClick={() => setIsHealthOpen(false)} className="text-xs text-muted hover:text-ink">close</button>
                    </div>
                    {ingestHealth.last_run ? (
                      <p className="mt-2 text-xs text-muted">last run {fmt.when(ingestHealth.last_run.completed_at || ingestHealth.last_run.started_at)} · {fmt.int(ingestHealth.last_run.upserted)} updated · {fmt.int(ingestHealth.last_run.errors)} errors · {fmt.int(ingestHealth.last_run.skipped)} skipped</p>
                    ) : (
                      <p className="mt-2 text-xs text-muted">No completed ingest run recorded.</p>
                    )}
                    {ingestHealth.issues.length > 0 && (
                      <ul className="mt-4 space-y-2 border-t border-rule pt-3 text-xs text-ink">
                        {ingestHealth.issues.slice(0, 5).map((issue, i) => (
                          <li key={`${issue.created_at}-${i}`}><span className="font-medium">{issue.severity}: {issue.vendor}</span> — {issue.message}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              onClick={loadAll}
              className="p-1.5 text-muted hover:text-ink border border-transparent hover:border-rule"
              title="Refresh data"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6 space-y-8">
          {error && (
            <div className="border-l-2 border-alert bg-alert-dim px-4 py-3">
              <p className="text-sm text-alert">{error}</p>
            </div>
          )}

          {/* ── HOME TAB ──────────────────────────────────────────────── */}
          {activeTab === "home" && summary && (
            <div className="space-y-8">
              {/* ── Point 1, 2, 3, 5: Extended summary stats bar ─────── */}
              <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)]">
                <div className="divide-x divide-rule grid grid-cols-2 md:grid-cols-4 border-b border-rule">
                  <Reading label="sources" value={fmt.int(summary.sources)} />
                  <Reading label="rated cost" value={fmt.usd(summary.rated_cost_usd)} tone="meter" big />
                  {/* Point 2: provider cost comparison */}
                  <Reading label="provider cost" value={fmt.usd(summary.provider_cost_sum)} />
                  {/* Point 3: tokens_total */}
                  <Reading label="total tokens" value={fmt.compact(summary.tokens_total)} />
                </div>
                <div className="divide-x divide-rule grid grid-cols-2 md:grid-cols-5">
                  <Reading label="tokens in" value={fmt.compact(summary.tokens_input)} />
                  <Reading label="tokens out" value={fmt.compact(summary.tokens_output)} />
                  {/* Point 1: reasoning tokens */}
                  <Reading label="reasoning" value={fmt.compact(summary.tokens_reasoning)} />
                  <Reading label="cache read" value={fmt.compact(summary.tokens_cache_read)} />
                  <Reading label="cache write 5m/1h" value={`${fmt.compact(summary.tokens_cache_write_5m)}/${fmt.compact(summary.tokens_cache_write_1h)}`} />
                </div>
                {/* Point 5: cache efficiency metric */}
                {cacheHitRatio !== null && (
                  <div className="px-4 py-2 border-t border-rule bg-panel/50 flex items-center gap-4 text-xs text-muted">
                    <span>cache efficiency</span>
                    <div className="flex-1 max-w-[240px] h-2 bg-rule">
                      <div
                        className="h-full bg-gradient-to-r from-signal/70 to-signal"
                        style={{ width: `${Math.min(cacheHitRatio, 100)}%` }}
                      />
                    </div>
                    <span className="font-mono tabular-nums text-signal font-medium">{cacheHitRatio.toFixed(1)}% hit ratio</span>
                  </div>
                )}
                {/* Point 2: provider vs rated cost note */}
                {summary.provider_cost_sum > 0 && summary.rated_cost_usd > 0 && (
                  <div className="px-4 py-2 border-t border-rule bg-panel/50 text-xs text-muted">
                    provider reported <span className="font-mono text-ink">{fmt.usd(summary.provider_cost_sum)}</span>
                    {" · "}
                    rated estimate <span className="font-mono text-ink">{fmt.usd(summary.rated_cost_usd)}</span>
                    {" · "}
                    delta{" "}
                    <span className={`font-mono font-medium ${summary.rated_cost_usd > summary.provider_cost_sum ? "text-alert" : "text-signal"}`}>
                      {fmt.usd(summary.rated_cost_usd - summary.provider_cost_sum)}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-1 border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] p-5 flex flex-col">
                  <SectionTitle>Vendor breakdown</SectionTitle>
                  <div className="space-y-3 flex-1 mt-4">
                    {vendors.map((v) => {
                      const max = Math.max(...vendors.map((r) => r.rated_cost_usd || 0), 1);
                      const pct = ((v.rated_cost_usd || 0) / max) * 100;
                      return (
                        <div key={v.vendor} className="flex items-center gap-3 text-xs">
                          <div className="w-24 text-ink truncate" title={v.vendor}>{v.vendor}</div>
                          <div className="flex-1 h-3 bg-panel">
                            <div className="h-full bg-gradient-to-r from-meter-light to-meter-dark" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="w-20 text-right font-mono tabular-nums text-muted">{fmt.usd(v.rated_cost_usd)}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-2">
                  <Card title="Projects">
                    <Table headers={["Project", "Sources", "In", "Out", "Rated USD"]}>
                      {projects.map((p) => (
                        <tr key={p.project}>
                          <td className="text-ink">{p.project}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.int(p.sources)}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(p.tokens_input)}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(p.tokens_output)}</td>
                          <td className="font-mono tabular-nums text-right text-meter font-medium">{fmt.usd(p.rated_cost_usd)}</td>
                        </tr>
                      ))}
                    </Table>
                  </Card>
                </div>
              </div>

              {/* Point 1: reasoning tokens in models table */}
              <Card title="Models (top 40)">
                <Table headers={["Model", "Vendor", "Sources", "In", "Out", "Reasoning", "Total", "Rated USD"]}>
                  {models.map((m) => (
                    <tr key={`${m.model}-${m.vendor}`}>
                      <td className="text-ink">{m.model}</td>
                      <td className="text-muted">{m.vendor}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.int(m.sources)}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(m.tokens_input)}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(m.tokens_output)}</td>
                      {/* Point 1: reasoning */}
                      <td className="font-mono tabular-nums text-right text-muted">{m.tokens_reasoning > 0 ? fmt.compact(m.tokens_reasoning) : "—"}</td>
                      {/* Point 3: total */}
                      <td className="font-mono tabular-nums text-right text-muted">{m.tokens_total > 0 ? fmt.compact(m.tokens_total) : "—"}</td>
                      <td className="font-mono tabular-nums text-right text-meter font-medium">{fmt.usd(m.rated_cost_usd)}</td>
                    </tr>
                  ))}
                </Table>
              </Card>

              <Card title="Latest snapshots (all time)">
                <div className="mb-4">
                  <Select value={filterVendor} onChange={setFilterVendor} className="text-xs">
                    <option value="">all vendors</option>
                    {vendors.map((v) => (
                      <option key={v.vendor} value={v.vendor}>{v.vendor}</option>
                    ))}
                  </Select>
                </div>
                <div className="overflow-x-auto">
                  {/* Point 1, 3, 9: reasoning, total, multi-model in snapshot table */}
                  <Table headers={["When", "Machine", "Project", "Vendor", "Model(s)", "In", "Out", "Reasoning", "CR/CW", "CW 5m/1h", "Total", "Rated USD", "Path"]}>
                    {snaps.slice(0, 50).map((s) => {
                      const allModels = s.models_csv
                        ? [...new Set([s.model, ...s.models_csv.split(",").filter(Boolean)])].filter(Boolean)
                        : [s.model].filter(Boolean);
                      return (
                        <tr key={s.source_id}>
                          <td className="text-muted whitespace-nowrap">{fmt.when(s.last_event_at || s.started_at || s.ingested_at)}</td>
                          <td className="text-ink">{s.machine}</td>
                          <td className="text-ink">{s.project}</td>
                          <td className="text-ink">{s.vendor}</td>
                          {/* Point 9: multi-model */}
                          <td className="text-muted text-xs max-w-[160px]" title={allModels.join(", ")}>
                            {allModels.length > 1
                              ? <span>{allModels[0]} <span className="text-meter">+{allModels.length - 1}</span></span>
                              : (allModels[0] || "—")}
                          </td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(s.tokens_input)}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(s.tokens_output)}</td>
                          {/* Point 1: reasoning */}
                          <td className="font-mono tabular-nums text-right text-muted">{s.tokens_reasoning > 0 ? fmt.compact(s.tokens_reasoning) : "—"}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(s.tokens_cache_read)}/{fmt.compact(s.tokens_cache_write)}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(s.tokens_cache_write_5m)}/{fmt.compact(s.tokens_cache_write_1h)}</td>
                          {/* Point 3: total */}
                          <td className="font-mono tabular-nums text-right text-muted">{s.tokens_total > 0 ? fmt.compact(s.tokens_total) : "—"}</td>
                          <td className="font-mono tabular-nums text-right text-meter font-medium">{fmt.usd(s.rated_cost_usd)}</td>
                          <td className="text-muted text-xs truncate max-w-[200px]" title={s.source_path}>{s.source_path}</td>
                        </tr>
                      );
                    })}
                  </Table>
                </div>
              </Card>
            </div>
          )}

          {/* ── DAILY TAB ─────────────────────────────────────────────── */}
          {activeTab === "daily" && (
            <div className="space-y-8">
              <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] p-5">
                <div className="flex flex-col sm:flex-row items-center justify-between mb-5 gap-4">
                  <SectionTitle>
                    {dailyChartMode === "cost" ? "Daily rated cost (USD)" : "Daily token volume"}
                  </SectionTitle>
                  <div className="flex items-center gap-4">
                    {/* Point 4: chart mode toggle */}
                    <div className="flex border border-rule text-xs">
                      <button
                        onClick={() => setDailyChartMode("cost")}
                        className={`px-3 py-1 ${dailyChartMode === "cost" ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
                      >
                        cost
                      </button>
                      <button
                        onClick={() => setDailyChartMode("tokens")}
                        className={`px-3 py-1 border-l border-rule ${dailyChartMode === "tokens" ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
                      >
                        tokens
                      </button>
                    </div>
                    <label className="flex items-center gap-3 text-xs text-muted">
                      day
                      <input
                        type="date"
                        className="bg-transparent border-b border-rule text-ink focus:outline-none focus:border-ink px-1 py-0.5"
                        value={selectedDay}
                        onChange={(e) => setSelectedDay(e.target.value)}
                      />
                    </label>
                  </div>
                </div>
                {dailyChartMode === "cost" && daily.some((d) => d.unpriced_sources > 0) && (
                  <p role="status" className="mb-4 text-sm text-ink">
                    Some usage has no model price. Daily costs are incomplete; days without prices have no cost bar.
                  </p>
                )}
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {/* Point 4: conditionally render cost or token chart */}
                    {dailyChartMode === "cost" ? (
                      <BarChart data={daily}>
                        <defs>
                          <linearGradient id="costBar" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#D28A2E" />
                            <stop offset="100%" stopColor="#6E4207" />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D8CFB8" />
                        <XAxis dataKey="day" tickFormatter={fmt.day} axisLine={false} tickLine={false} tick={{ fill: '#7A7160', fontSize: 11, fontFamily: 'IBM Plex Mono' }} onClick={(data: any) => { if (data && data.value) setSelectedDay(data.value); }} />
                        <YAxis axisLine={false} tickLine={false} tickFormatter={(v: number) => `$${v}`} tick={{ fill: '#7A7160', fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                        <Tooltip formatter={(value: any) => fmt.usd(Number(value))} labelFormatter={(label: any) => fmt.day(String(label))} cursor={{ fill: '#F1EBDC' }} contentStyle={{ border: '1px solid #D8CFB8', borderRadius: 0, fontFamily: 'IBM Plex Mono', fontSize: 12 }} />
                        <Bar dataKey="rated_cost_usd" fill="url(#costBar)" radius={[0, 0, 0, 0]} className="cursor-pointer" onClick={(data: any) => { if (data && data.day) setSelectedDay(data.day); }} />
                      </BarChart>
                    ) : (
                      <BarChart data={daily}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#D8CFB8" />
                        <XAxis dataKey="day" tickFormatter={fmt.day} axisLine={false} tickLine={false} tick={{ fill: '#7A7160', fontSize: 11, fontFamily: 'IBM Plex Mono' }} onClick={(data: any) => { if (data && data.value) setSelectedDay(data.value); }} />
                        <YAxis axisLine={false} tickLine={false} tickFormatter={(v: number) => fmt.compact(v)} tick={{ fill: '#7A7160', fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                        <Tooltip formatter={(value: any, name: any) => [fmt.compact(Number(value)), name]} labelFormatter={(label: any) => fmt.day(String(label))} cursor={{ fill: '#F1EBDC' }} contentStyle={{ border: '1px solid #D8CFB8', borderRadius: 0, fontFamily: 'IBM Plex Mono', fontSize: 12 }} />
                        <Legend wrapperStyle={{ fontFamily: 'IBM Plex Mono', fontSize: 11, color: '#7A7160' }} />
                        <Bar dataKey="tokens_input" name="input" stackId="tok" fill="#D28A2E" className="cursor-pointer" onClick={(data: any) => { if (data && data.day) setSelectedDay(data.day); }} />
                        <Bar dataKey="tokens_output" name="output" stackId="tok" fill="#6E4207" className="cursor-pointer" onClick={(data: any) => { if (data && data.day) setSelectedDay(data.day); }} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              {selectedDay && (
                <Card title={`Usage changes on ${selectedDay}`}>
                  <div className="overflow-x-auto">
                    {/* Point 6: extended ledger with cache and reasoning deltas */}
                    <Table headers={["When", "Machine", "Project", "Vendor", "Model", "In", "Out", "Cache R", "Cache W", "Reasoning", "Rated USD"]}>
                      {dailyLedger.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="text-center py-4 text-muted">No usage changes recorded on this day.</td>
                        </tr>
                      ) : (
                        dailyLedger.map((entry) => (
                          <tr key={entry.id}>
                            <td className="text-muted whitespace-nowrap">{fmt.when(entry.occurred_at)}</td>
                            <td className="text-ink">{entry.machine}</td>
                            <td className="text-ink">{entry.project}</td>
                            <td className="text-ink">{entry.vendor}</td>
                            <td className="text-muted">{entry.model || "—"}</td>
                            <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(entry.delta_tokens_input)}</td>
                            <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(entry.delta_tokens_output)}</td>
                            {/* Point 6: cache deltas */}
                            <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(entry.delta_tokens_cache_read)}</td>
                            <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(entry.delta_tokens_cache_write)}</td>
                            {/* Point 6: reasoning delta */}
                            <td className="font-mono tabular-nums text-right text-muted">{entry.delta_tokens_reasoning ? fmt.compact(entry.delta_tokens_reasoning) : "—"}</td>
                            <td className="font-mono tabular-nums text-right text-meter font-medium">{fmt.usd(entry.delta_rated_cost_usd)}</td>
                          </tr>
                        ))
                      )}
                    </Table>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* ── MACHINES TAB ──────────────────────────────────────────── */}
          {activeTab === "machines" && (
            <div className="space-y-8">
              <Card title="Machines">
                <Table headers={["Machine", "Sources", "Last Sync"]}>
                  {machines.map((m) => (
                    <tr key={m.machine}>
                      <td className="text-ink">{m.machine}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.int(m.sources)}</td>
                      <td className="text-muted">{fmt.when(m.last_sync_at)}</td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </div>
          )}

          {/* ── CONFIGS TAB ───────────────────────────────────────────── */}
          {activeTab === "configs" && (
            <div className="space-y-8">
              <Card title="Path to project remotes">
                <Table headers={["Remote URL", "Snapshots", "Project Mapping", "Action"]}>
                  {remotes.map((r) => (
                    <tr key={r.remote_url}>
                      <td className="text-ink break-all">{r.remote_url}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.int(r.snapshots)}</td>
                      <td>
                        <input
                          type="text"
                          defaultValue={r.project || ""}
                          className="w-full text-sm bg-transparent border-b border-rule focus:outline-none focus:border-ink px-1 py-1"
                          placeholder="project name"
                          id={`remote-${r.remote_url}`}
                        />
                      </td>
                      <td className="w-24">
                        <button
                          onClick={() => {
                            const input = document.getElementById(`remote-${r.remote_url}`) as HTMLInputElement;
                            if (input) handleSaveProject(r.remote_url, input.value.trim());
                          }}
                          className="w-full px-3 py-1.5 text-xs font-medium text-paper bg-ink hover:bg-meter"
                        >
                          save
                        </button>
                      </td>
                    </tr>
                  ))}
                </Table>
              </Card>

              <Card title="Work directory mapping">
                <Table headers={["Work Directory", "Snapshots", "Project Mapping", "Action"]}>
                  {cwds.map((c) => (
                    <tr key={`${c.host_id}:${c.cwd}`}>
                      <td className="text-ink break-all">{c.cwd}</td>
                      <td className="font-mono tabular-nums text-right text-muted">{fmt.int(c.snapshots)}</td>
                      <td>
                        <input
                          type="text"
                          defaultValue={c.project || ""}
                          className="w-full text-sm bg-transparent border-b border-rule focus:outline-none focus:border-ink px-1 py-1"
                          placeholder="project name"
                          id={`cwd-${c.host_id}-${c.cwd}`}
                        />
                      </td>
                      <td className="w-24">
                        <button
                          onClick={() => {
                            const input = document.getElementById(`cwd-${c.host_id}-${c.cwd}`) as HTMLInputElement;
                            if (input) handleSaveCwd(c.host_id, c.cwd, input.value.trim());
                          }}
                          className="w-full px-3 py-1.5 text-xs font-medium text-paper bg-ink hover:bg-meter"
                        >
                          save
                        </button>
                      </td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </div>
          )}

          {/* ── DUPLICATES TAB ────────────────────────────────────────── */}
          {activeTab === "duplicates" && (
            <div className="space-y-6">
              {duplicates.length === 0 ? (
                <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] p-6 text-sm text-muted">
                  No possible duplicates detected in the last ingest run.
                </div>
              ) : (
                duplicates.map((g) => (
                  <div key={g.id} className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)]">
                    <div className="px-5 py-3 border-b border-rule flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-sm">
                        <span className="font-medium text-ink">
                          {g.basis === "provider_session_id" ? "Same session ID" : "Overlapping time window"}
                        </span>
                        <span className={`text-xs font-medium ${g.confidence >= 0.9 ? "text-signal" : "text-meter"}`}>
                          {Math.round(g.confidence * 100)}% confidence
                        </span>
                      </div>
                      <span className="text-xs text-muted">{g.members.length} sources</span>
                    </div>
                    <Table headers={["Canonical", "Machine", "Vendor", "Tokens", "Started", "Last Event", "Path"]}>
                      {g.members.map((m) => (
                        <tr key={m.source_id} className={m.is_canonical ? "" : "bg-panel/50"}>
                          <td>
                            {m.is_canonical ? (
                              <span className="text-signal text-xs font-medium">counted</span>
                            ) : (
                              <span className="text-muted text-xs">excluded</span>
                            )}
                          </td>
                          <td className="text-ink">{m.host_id}</td>
                          <td className="text-ink">{m.vendor}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(m.tokens_total)}</td>
                          <td className="text-muted whitespace-nowrap">{fmt.when(m.started_at)}</td>
                          <td className="text-muted whitespace-nowrap">{fmt.when(m.last_event_at)}</td>
                          <td className="text-muted text-xs truncate max-w-[240px]" title={m.source_path}>{m.source_path}</td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ── WORKSTYLE TAB ─────────────────────────────────────────── */}
          {activeTab === "workstyle" && (
            <div className="space-y-8">
              <p className="text-xs text-muted -mt-2">
                Raw slash-command and prompt history — no token/cost data. Volume and patterns only.
              </p>

              {workstyleSummary && (
                <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] divide-x divide-rule grid grid-cols-2 md:grid-cols-5">
                  <Reading label="commands" value={fmt.int(workstyleSummary.totals.commands)} />
                  <Reading label="prompts" value={fmt.int(workstyleSummary.totals.prompts)} />
                  <Reading label="sessions indexed" value={fmt.int(workstyleSummary.totals.sessions)} />
                  <Reading label="job events" value={fmt.int(workstyleSummary.totals.job_events)} />
                  <Reading label="caveman savings logged" value={fmt.int(workstyleSummary.totals.caveman_savings)} tone="signal" />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <Card title="By machine">
                  <Table headers={["Machine", "Commands", "Prompts", "Sessions", "Job events"]}>
                    {(workstyleSummary?.by_host ?? []).map((h) => (
                      <tr key={h.host_id}>
                        <td className="text-ink">{h.host_id}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(h.commands)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(h.prompts)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(h.sessions)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(h.job_events)}</td>
                      </tr>
                    ))}
                  </Table>
                </Card>

                <Card title="Top commands">
                  <Table headers={["Command", "Count"]}>
                    {topCommands.map((c) => (
                      <tr key={c.display}>
                        <td className="text-ink">{c.display}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(c.count)}</td>
                      </tr>
                    ))}
                  </Table>
                </Card>
              </div>

              <Card title="Recent session titles">
                <Table headers={["Machine", "Session", "Updated"]}>
                  {workstyleSessions.map((s) => (
                    <tr key={`${s.host_id}-${s.session_id}`}>
                      <td className="text-ink">{s.host_id}</td>
                      <td className="text-ink">{s.thread_name || "(untitled)"}</td>
                      <td className="text-muted whitespace-nowrap">{fmt.when(s.updated_at)}</td>
                    </tr>
                  ))}
                </Table>
              </Card>

              <Card title="Recent prompts">
                <Table headers={["When", "Machine", "Prompt"]}>
                  {workstylePrompts.map((p, i) => (
                    <tr key={`${p.host_id}-${p.occurred_at}-${i}`}>
                      <td className="text-muted whitespace-nowrap">{fmt.when(p.occurred_at)}</td>
                      <td className="text-ink">{p.host_id}</td>
                      <td className="text-ink truncate max-w-[480px]" title={p.text}>{p.text}</td>
                    </tr>
                  ))}
                </Table>
              </Card>

              {/* Point 7: Caveman savings detail */}
              {cavemanSavings.length > 0 && (
                <Card title={`Caveman savings detail (est. ${fmt.usd(totalCavemanUSD)} saved · ${fmt.compact(totalCavemanTok)} tokens)`}>
                  <div className="overflow-x-auto">
                    <Table headers={["When", "Machine", "Mode", "Model", "Output Tokens", "Est. Saved Tokens", "Est. Saved USD"]}>
                      {cavemanSavings.map((c, i) => (
                        <tr key={`${c.host_id}-${c.occurred_at}-${i}`}>
                          <td className="text-muted whitespace-nowrap">{fmt.when(c.occurred_at)}</td>
                          <td className="text-ink">{c.host_id}</td>
                          <td className="text-muted">{c.mode || "—"}</td>
                          <td className="text-muted">{c.model || "—"}</td>
                          <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(c.output_tokens)}</td>
                          <td className="font-mono tabular-nums text-right text-signal font-medium">{fmt.compact(c.est_saved_tokens)}</td>
                          <td className="font-mono tabular-nums text-right text-signal font-medium">{fmt.usd(c.est_saved_usd)}</td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                </Card>
              )}

              {/* Point 8: Job events viewer */}
              {jobEvents.length > 0 && (
                <Card title="Recent job events">
                  <div className="overflow-x-auto">
                    <Table headers={["When", "Machine", "Job ID", "State", "Detail", "Text"]}>
                      {jobEvents.map((e, i) => (
                        <tr key={`${e.host_id}-${e.occurred_at}-${i}`}>
                          <td className="text-muted whitespace-nowrap">{fmt.when(e.occurred_at)}</td>
                          <td className="text-ink">{e.host_id}</td>
                          <td className="text-muted font-mono text-xs truncate max-w-[120px]" title={e.job_id}>{e.job_id}</td>
                          <td>
                            <span className={`text-xs font-medium px-1.5 py-0.5 ${
                              e.state === "done" || e.state === "success" ? "text-signal" :
                              e.state === "error" || e.state === "failed" ? "text-alert" :
                              "text-muted"
                            }`}>{e.state || "—"}</span>
                          </td>
                          <td className="text-muted text-xs">{e.detail || "—"}</td>
                          <td className="text-ink text-xs truncate max-w-[280px]" title={e.text}>{e.text || "—"}</td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* ── BILLING TAB (Point 10) ────────────────────────────────── */}
          {activeTab === "billing" && (
            <div className="space-y-8">
              <p className="text-xs text-muted -mt-2">
                Breakdown by billing regime and model provider — useful for understanding API plan exposure.
              </p>

              <Card title="By billing regime &amp; provider">
                <div className="overflow-x-auto">
                  <Table headers={["Regime", "Provider", "Vendor", "Sources", "In", "Out", "Reasoning", "Rated USD"]}>
                    {billingRegimes.map((b, i) => (
                      <tr key={i}>
                        <td className="text-ink font-medium">{b.billing_regime}</td>
                        <td className="text-muted">{b.model_provider}</td>
                        <td className="text-muted">{b.vendor}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.int(b.sources)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(b.tokens_input)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{fmt.compact(b.tokens_output)}</td>
                        <td className="font-mono tabular-nums text-right text-muted">{b.tokens_reasoning > 0 ? fmt.compact(b.tokens_reasoning) : "—"}</td>
                        <td className="font-mono tabular-nums text-right text-meter font-medium">{fmt.usd(b.rated_cost_usd)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              </Card>

              {/* Visual breakdown bar */}
              {billingRegimes.length > 0 && (() => {
                const totalRated = billingRegimes.reduce((s, r) => s + (r.rated_cost_usd || 0), 0);
                const grouped = billingRegimes.reduce<Record<string, number>>((acc, r) => {
                  const key = r.billing_regime;
                  acc[key] = (acc[key] || 0) + (r.rated_cost_usd || 0);
                  return acc;
                }, {});
                const entries = Object.entries(grouped).sort((a, b) => b[1] - a[1]);
                return (
                  <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] p-5">
                    <SectionTitle>Cost distribution by regime</SectionTitle>
                    <div className="mt-4 space-y-3">
                      {entries.map(([regime, cost]) => {
                        const pct = totalRated > 0 ? (cost / totalRated) * 100 : 0;
                        return (
                          <div key={regime} className="flex items-center gap-3 text-xs">
                            <div className="w-32 text-ink truncate" title={regime}>{regime}</div>
                            <div className="flex-1 h-3 bg-panel">
                              <div className="h-full bg-gradient-to-r from-meter-light to-meter-dark" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="w-20 text-right font-mono tabular-nums text-muted">{fmt.usd(cost)}</div>
                            <div className="w-12 text-right font-mono tabular-nums text-muted">{pct.toFixed(1)}%</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Reading({ label, value, tone, big }: { label: string; value: string; tone?: "meter" | "signal"; big?: boolean }) {
  const toneClass = tone === "meter" ? "text-meter" : tone === "signal" ? "text-signal" : "text-ink";
  return (
    <div className="p-4">
      <p className="text-[11px] text-muted truncate">{label}</p>
      <p className={`mt-1 font-mono tabular-nums font-semibold ${big ? "text-2xl" : "text-xl"} ${toneClass}`}>{value}</p>
    </div>
  );
}

function Select({ value, onChange, children, className }: { value: string; onChange: (v: string) => void; children: React.ReactNode; className?: string }) {
  return (
    <div className={`relative ${className || ""}`}>
      <select
        className="appearance-none bg-paper border border-rule pl-3 pr-8 py-1.5 text-ink shadow-[2px_2px_0_0_rgba(27,24,21,0.08)] hover:border-ink focus:outline-none focus:border-meter focus:shadow-[2px_2px_0_0_rgba(168,101,12,0.35)] cursor-pointer"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
      <ChevronDown className="w-3.5 h-3.5 text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-sm font-semibold text-ink">{children}</h2>;
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-rule bg-paper shadow-[4px_4px_0_0_rgba(27,24,21,0.1)] flex flex-col">
      <div className="px-5 py-3 border-b border-rule">
        <SectionTitle>{title}</SectionTitle>
      </div>
      <div className="p-5 flex-1 overflow-auto">{children}</div>
    </div>
  );
}

function Table({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full">
        <thead>
          <tr className="border-b border-rule">
            {headers.map((h, i) => (
              <th
                key={i}
                className={`px-3 py-2 text-left text-[11px] font-medium text-muted whitespace-nowrap ${
                  h === "Sources" || h === "In" || h === "Out" || h === "Rated USD" || h.includes("/") || h === "Snapshots" ||
                  h === "Commands" || h === "Prompts" || h === "Sessions" || h === "Job events" || h === "Count" ||
                  h === "Reasoning" || h === "Total" || h === "Cache R" || h === "Cache W" ||
                  h === "Output Tokens" || h === "Est. Saved Tokens" || h === "Est. Saved USD"
                    ? "text-right"
                    : ""
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-rule text-sm [&_td]:px-3 [&_td]:py-2">{children}</tbody>
      </table>
    </div>
  );
}
