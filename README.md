# Token Usage Service

[![Go 1.25+](https://img.shields.io/badge/Go-1.25%2B-00ADD8?style=for-the-badge&logo=go&logoColor=white)](https://go.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org/)

**Your local AI usage, in PostgreSQL.**

A Go CLI that collects provider-reported usage from agent transcripts, local databases, and Cursor CSV exports. Run it manually or on a schedule to keep queryable snapshots of model usage, token counts, and source metadata.

[Quick start](#quick-start) · [Supported sources](#supported-sources) · [Dashboard](#dashboard) · [Configuration](#configuration) · [Scheduling](#scheduling) · [Documentation](#documentation)

## How it works

```text
Discover enabled sources → Compare checkpoints → Parse changed sources → Upsert → Exit
```

Each invocation completes one pass. Latest snapshots, checkpoints, and an append-only usage-delta ledger live in PostgreSQL; an external scheduler controls the next run. Discovery work varies by adapter—database and CSV adapters may read contents while discovering sources.

Missing token values remain `null`. Vendors may embed `provider_cost`; optional **list-price** USD is computed in `v_burn_usage_rated` from the `model_costs` catalog — see [cost and accuracy](docs/cost-and-accuracy.md).

## Quick start

Prerequisites: **Go 1.25+**, **Node.js 20.19+ with npm** (only to build the dashboard), a reachable **PostgreSQL database**, and local data from a supported source. Default source paths follow Linux conventions; overrides are available.

Interactive installers:

```text
Linux:   ./scripts/install/linux.sh
macOS:   ./scripts/install/macos.sh
Windows: .\scripts\install\windows.ps1
```

### 1. Get the project

```bash
git clone https://github.com/seifhawamdeh/token-usage-service.git
cd token-usage-service
cp .env.example .env
```

### 2. Configure your database and sources

Edit `.env`. Point `DATABASE_URL` at an existing database, choose a stable machine ID, and enable the adapters you want.

```dotenv
DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/token_usage?sslmode=disable
HOST_ID=laptop-main
ENABLED_VENDORS=claude-code,codex
SINK=postgres
```

This URL is a local-development placeholder. Use your database's required TLS settings for remote connections. Keep `HOST_ID` stable: changing it creates new source identities. To rename a machine, set the new `HOST_ID` and put the previous name in `HOST_OLD_ID` for one ingest.

### 3. Initialize and ingest

```bash
go run ./cmd/ingest validate-config
go run ./cmd/ingest migrate
go run ./cmd/ingest ingest
```

Validation checks required configuration and database connectivity. Migration creates or updates the schema inside your existing database.

An illustrative unchanged run:

```text
scanned=12 unchanged_skipped=12 parsed=0 upserted=0 deferred=0 errors=0 path_remotes=0
```

## Dashboard

Local UI over Postgres (`v_burn_usage_rated`, snapshots, ledger, and ingest health):

```bash
go run ./cmd/dashboard
# open http://127.0.0.1:8080
```

Optional: `DASHBOARD_ADDR=:9090`. Uses the same `DATABASE_URL` / `.env` as ingest.

After upgrading, run `go run ./cmd/ingest migrate` once: it applies the database
migrations the dashboard needs.

Every page has the same date filter: today, 7, 30 or 90 days, all time, or your
own dates.

- **Explore**: cost over time by tool. Drag across the chart to pick days.
- **Sessions**: every session in one sortable, searchable table.
- **Projects**: cost per project, and which Git remotes and directories count towards it.
- **What if**: replay your usage on another model, and check what subscriptions are worth.
- **Prices**: add, change or remove model prices by hand.
- **Rhythm**: when you work, your most used commands and recent prompts.
- **Inbox**: things that need a decision, such as models without a price,
  directories without a project, possible duplicates and sync problems.

Prices you enter are stored in `manual_model_costs`. They win over the built-in
catalog from their start date onwards, and costs update immediately.

The dashboard has no login, and it can change projects, prices and settings.
Keep it on a private address.

## Supported sources

| Adapter | Default source | Usage behavior |
| --- | --- | --- |
| `claude-code` | `~/.claude/projects/**/*.jsonl` | Dedupes streamed-chunk lines by `message.id`, then sums usage |
| `claude-code-2` | `~/.claude-2/projects/**/*.jsonl` | A second Claude Code profile, same accounting as `claude-code`. Set its folder with `CLAUDE_2_HOME` |
| `codex` | `~/.codex/**/rollout-*.jsonl` | Finds normal/background sessions and sums the peak `total_token_usage` of each compaction segment; input excludes cache overlap |
| `opencode` | `~/.local/share/opencode/opencode.db` | Reads session token fields |
| `github-copilot` | `~/.copilot/session-store.db` | Aggregates events with date-aware billing semantics |
| `gemini` | `~/.gemini/tmp/**/session-*` | Reads local CLI session usage |
| `antigravity` | `~/.gemini/antigravity-cli/conversations/*.db` | Extracts usage from `gen_metadata` protobuf data |
| `cursor` | `~/.config/Cursor/User/globalStorage/state.vscdb` | Inventories composer sessions; tokens remain `null` |
| `cursor-usage` | `cursor-usage-reports/*.csv` | Imports dashboard usage-event exports |

See [provider usage semantics](docs/provider-usage-semantics.md) for accounting rules and format limitations. Adapter availability does not guarantee every provider version exposes complete usage data.

### Cursor: sessions and usage are separate

The `cursor` adapter reads local session metadata. The `cursor-usage` adapter reads manually downloaded dashboard exports; it does not fetch account usage automatically.

1. Export usage events from your Cursor dashboard.
2. Save the CSV in `cursor-usage-reports/`, or set `CURSOR_USAGE_REPORTS_DIR`.
3. Add `cursor-usage` to `ENABLED_VENDORS` and run ingest.

Exports describe account activity, not necessarily activity on this machine. They are not joined to composer sessions. Overlapping exports under different filenames can double-count events; avoid importing duplicate reporting periods.

The [example CSV](cursor-usage-reports/usage-events.example.csv) documents expected columns. Keep personal exports outside version control.

## Configuration

The CLI loads `.env` from its current working directory. Existing environment variables take precedence.

| Variable | Purpose | Default when unset |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | Required for PostgreSQL |
| `HOST_ID` | Stable machine identity | Falls back to `HOST`; otherwise required |
| `ENABLED_VENDORS` | Comma-separated adapter names | `claude-code` |
| `SINK` | Storage backend | `postgres`, the only implemented sink |
| `CURSOR_USAGE_REPORTS_DIR` | Directory containing exports | `cursor-usage-reports`, relative to the working directory |
| `DASHBOARD_DAY_OFFSET_HOURS` | Hours added to UTC before bucketing snapshots into calendar days on the dashboard | `3` |

The supplied `.env.example` enables all adapters; narrow that list during setup. Source-path overrides and the Copilot legacy-billing switch are listed in [`.env.example`](.env.example).

## Commands

| Command | Action |
| --- | --- |
| `go run ./cmd/ingest validate-config` | Check configuration and database connectivity |
| `go run ./cmd/ingest migrate` | Apply embedded schema migrations |
| `go run ./cmd/ingest ingest` | Run one ingestion pass |
| `go run ./cmd/ingest ingest --force` | Reprocess sources regardless of checkpoints |
| `go run ./cmd/loadworkstyle <kind>=<path> ...` | Load raw slash-command/prompt history lines into `raw_workstyle_logs` for later analysis (no token/cost data) |
| `go run ./cmd/parseworkstyle` | Parse staged `raw_workstyle_logs` rows into typed tables (idempotent) |

To install a local executable:

```bash
mkdir -p ~/.local/bin
go build -o ~/.local/bin/token-usage-ingest ./cmd/ingest
go build -o ~/.local/bin/token-usage-loadworkstyle ./cmd/loadworkstyle
go build -o ~/.local/bin/token-usage-parseworkstyle ./cmd/parseworkstyle
~/.local/bin/token-usage-ingest ingest
~/.local/bin/token-usage-loadworkstyle \
  claude_history=~/.claude/history.jsonl \
  claude_caveman_history=~/.claude/.caveman-history.jsonl \
  codex_history=~/.codex/history.jsonl \
  codex_session_index=~/.codex/session_index.jsonl
~/.local/bin/token-usage-parseworkstyle
```

Run from the directory containing `.env`, or supply configuration through environment variables.

The summary reports scanned, unchanged, parsed, upserted, skipped, deferred, and failed sources. `skipped` means a source has no supported usage fields; it is not a parse failure. Per-source parse errors can still produce exit code `0`; inspect `errors` and `deferred` when checking coverage. Configuration errors return `2`; database and fatal ingestion failures return `3`.

## Storage and accounting

| Table | Contents |
| --- | --- |
| `burn_snapshots` | Latest per-source usage, model metadata, nullable token counts, and optional reported cost |
| `burn_usage_ledger` | Immutable snapshot revisions and token/cost deltas; powers daily burn trends after migration |
| `burn_ingest_runs` / `burn_ingest_issues` | Per-run status, counters, and parser or adapter warnings/errors |
| `burn_checkpoints` | Source comparison values and processing signature |
| `path_remotes` | Source paths, repository roots, and discovered Git remotes (normalized: SSH/`.git` forms collapse to one URL) |
| `project_remotes` | Git remote URL → project name, mapped on the dashboard's Projects page or in its Inbox |
| `project_cwds` | `(host_id, work directory)` → project name, mapped on the dashboard's Projects page or in its Inbox |
| `model_costs` | USD-per-1M-token rate card by `model_key` with dated `[effective_from, effective_to)` periods |
| `manual_model_costs` | Prices entered in the dashboard; they win over `model_costs` from their start date |
| `inbox_reviews` / `vendor_plans` | Dismissed Inbox items, and monthly subscription prices |
| `model_cost_aliases` | Vendor/display labels → `model_key` |
| `burn_duplicate_groups` / `burn_duplicate_members` | Recomputed on every ingest: groups of likely-duplicate snapshots and which one is canonical |
| `raw_workstyle_logs` | Raw slash-command and prompt history lines (no token/cost data), staged by `cmd/loadworkstyle` |
| `workstyle_command_history` / `workstyle_prompt_history` / `workstyle_session_index` / `workstyle_caveman_savings` / `workstyle_job_events` | Typed work-pattern tables parsed from `raw_workstyle_logs` by `cmd/parseworkstyle`; shown on the dashboard's Rhythm page |

Query **`v_burn_usage_rated`** for snapshots plus `rated_cost_usd`. Details: catalog periods, Anthropic 5m/1h cache windows, long-context tiers, and accuracy bands — [cost and accuracy](docs/cost-and-accuracy.md).

Source identity includes the host, adapter, and source path. Reprocessing updates the existing snapshot for that identity. Adapter and schema versions participate in checkpoint comparison.

**Snapshots represent individual sources; aggregate totals are not automatically deduplicated.** Copies, branches, resumed files, and overlapping exports can repeat usage. A duplicate-detection pass (`internal/dedup`) runs on every ingest and groups files of the same vendor that share a `provider_session_id`. Subagent transcripts carry their parent's session ID but are separate usage, so they are only grouped with copies of the same transcript. Each group gets a primary snapshot (`burn_duplicate_groups` / `burn_duplicate_members`, exposed as `duplicate_group_id` / `is_canonical` / `duplicate_basis` / `duplicate_confidence` on `v_burn_usage_rated` and in the dashboard's Inbox). Groups are review hints: totals include every row, and filtering on `is_canonical` can drop real usage, because two files may share only part of their history. Missing values mean unknown usage, not zero consumption. The ledger begins at migration time; a source's first recorded revision contributes its current cumulative total, and later revisions contribute deltas.

## Scheduling

Use the [service installation index](docs/service-installation.md) for
prerequisites and upgrades, then the OS-specific guide for your platform:
[Linux](docs/service-installation-linux.md), [macOS](docs/service-installation-macos.md),
or [Windows](docs/service-installation-windows.md). The included
[systemd user service and timer](deploy/systemd/README.md) provide the Linux
units. Update the service's `WorkingDirectory` and `EnvironmentFile` to match
your clone before enabling it.

After installing the units:

```bash
systemctl --user enable --now token-usage-ingest.timer
journalctl --user -u token-usage-ingest.service -n 50
```

Cron can also invoke the executable. Use an explicit working directory so `.env` and relative export paths resolve correctly.

## Privacy

Keep `.env`, personal usage exports, local agent configuration, and database dumps private. The repository ignores `.env`, machine-specific MCP configuration, and non-example CSVs in `cursor-usage-reports/`.

Stored data includes full source paths, optional workspace metadata, and Git remotes. Remote URLs are currently stored without credential redaction, so avoid credential-bearing origin URLs. Treat the PostgreSQL database and diagnostic logs as sensitive.

## Development

Run adapter tests and build the CLI and dashboard:

```bash
npm --prefix internal/dashboard/web ci
npm --prefix internal/dashboard/web run build   # the dashboard embeds this
go test ./...
go build -o ./bin/token-usage-ingest ./cmd/ingest
go build -o ./bin/token-usage-dashboard ./cmd/dashboard
```

Database tests are skipped unless `PROJECT_CATALOG_TEST_DB` points to an empty throwaway PostgreSQL database.

## Documentation

| Guide | What it covers |
| --- | --- |
| [Architecture](docs/architecture.md) | Current design, packages, and schema |
| [Cost and accuracy](docs/cost-and-accuracy.md) | Rate catalog, cache windows, accuracy expectations |
| [Provider usage semantics](docs/provider-usage-semantics.md) | Field mappings and adapter accounting contracts |
| [Product requirements](docs/prd-local-burn-ingest.md) | Scope, goals, and acceptance status |
| [Service installation](docs/service-installation.md) | Shared prerequisites, upgrades, and verification |
| [Linux installation](docs/service-installation-linux.md) | systemd user timer and cron fallback |
| [macOS installation](docs/service-installation-macos.md) | launchd agents for ingest and dashboard |
| [Windows installation](docs/service-installation-windows.md) | Task Scheduler via GUI or PowerShell |
| [Scheduling guide](deploy/systemd/README.md) | Timer installation and operations |

Current implementation includes the one-shot CLI, PostgreSQL storage, the adapters above, the dashboard, and systemd units. Git storage, cross-source deduplication, and Cursor session-to-usage linking remain deferred.
