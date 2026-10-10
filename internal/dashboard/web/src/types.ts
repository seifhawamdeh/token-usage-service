export interface Summary {
  sources: number;
  sources_non_cursor: number;
  tokens_input: number;
  tokens_output: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  tokens_cache_write_5m: number;
  tokens_cache_write_1h: number;
  tokens_reasoning: number;
  tokens_total: number;
  rated_cost_usd: number;
  provider_cost_sum: number;
  sources_with_rated_cost: number;
  first_event_at: string | null;
  last_event_at: string | null;
}

export interface Vendor {
  vendor: string;
  sources: number;
  tokens_input: number;
  tokens_output: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  rated_cost_usd: number;
  sources_with_rated_cost: number;
}

export interface Model {
  model: string;
  vendor: string;
  sources: number;
  tokens_input: number;
  tokens_output: number;
  tokens_reasoning: number;
  tokens_total: number;
  rated_cost_usd: number;
}

export interface Project {
  project: string;
  sources: number;
  tokens_input: number;
  tokens_output: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  rated_cost_usd: number;
  sources_with_rated_cost: number;
}

export interface Daily {
  day: string;
  tokens_input: number;
  tokens_output: number;
  rated_cost_usd: number | null;
  unpriced_sources: number;
  sources: number;
}

export interface Snapshot {
  source_id: string;
  machine: string;
  vendor: string;
  model: string;
  models_csv: string;
  source_path: string;
  project: string;
  tokens_input: number | null;
  tokens_output: number | null;
  tokens_cache_read: number | null;
  tokens_cache_write: number | null;
  tokens_cache_write_5m: number | null;
  tokens_cache_write_1h: number | null;
  tokens_reasoning: number;
  tokens_total: number;
  billing_regime: string;
  model_provider: string;
  rated_cost_usd: number | null;
  provider_cost: number | null;
  last_event_at: string | null;
  started_at: string | null;
  ingested_at: string;
}

export interface LedgerEntry {
  id: number;
  machine: string;
  vendor: string;
  model: string;
  source_path: string;
  project: string;
  occurred_at: string;
  delta_tokens_input: number | null;
  delta_tokens_output: number | null;
  delta_tokens_cache_read: number | null;
  delta_tokens_cache_write: number | null;
  delta_tokens_cache_write_5m: number | null;
  delta_tokens_cache_write_1h: number | null;
  delta_tokens_reasoning: number | null;
  delta_rated_cost_usd: number | null;
}

export interface Remote {
  remote_url: string;
  project: string | null;
  snapshots: number;
}

export interface Cwd {
  host_id: string;
  cwd: string;
  project: string | null;
  snapshots: number;
}

export interface Machine {
  machine: string;
  sources: number;
  last_sync_at: string | null;
}

export interface IngestIssue {
  vendor: string;
  source_path: string | null;
  severity: "error" | "warning";
  message: string;
  created_at: string;
}

export interface DuplicateMember {
  source_id: string;
  host_id: string;
  vendor: string;
  source_path: string;
  is_canonical: boolean;
  tokens_total: number | null;
  started_at: string | null;
  last_event_at: string | null;
}

export interface DuplicateGroup {
  id: number;
  basis: string;
  confidence: number;
  canonical_source_id: string;
  computed_at: string;
  members: DuplicateMember[];
}

export interface WorkstyleHostCounts {
  host_id: string;
  commands: number;
  prompts: number;
  sessions: number;
  job_events: number;
  caveman_savings: number;
}

export interface WorkstyleSummary {
  totals: {
    commands: number;
    prompts: number;
    sessions: number;
    job_events: number;
    caveman_savings: number;
  };
  by_host: WorkstyleHostCounts[];
}

export interface WorkstyleTopCommand {
  display: string;
  count: number;
}

export interface WorkstyleSession {
  host_id: string;
  session_id: string;
  thread_name: string;
  updated_at: string | null;
}

export interface WorkstylePrompt {
  host_id: string;
  session_id: string | null;
  occurred_at: string;
  text: string;
}

export interface IngestHealth {
  status: "ok" | "degraded" | "failed" | "running" | "no_runs";
  last_run: {
    machine: string;
    started_at: string;
    completed_at: string | null;
    scanned: number;
    unchanged_skipped: number;
    parsed: number;
    upserted: number;
    skipped: number;
    deferred: number;
    errors: number;
    fatal_error: string | null;
  } | null;
  issues: IngestIssue[];
}

export interface BillingRegimeRow {
  billing_regime: string;
  model_provider: string;
  vendor: string;
  sources: number;
  tokens_input: number;
  tokens_output: number;
  tokens_reasoning: number;
  rated_cost_usd: number;
}

export interface CavemanSaving {
  host_id: string;
  session_id: string | null;
  occurred_at: string;
  mode: string;
  model: string;
  output_tokens: number | null;
  est_saved_tokens: number | null;
  est_saved_usd: number | null;
}

export interface JobEvent {
  host_id: string;
  job_id: string;
  occurred_at: string;
  state: string;
  detail: string;
  text: string;
}
