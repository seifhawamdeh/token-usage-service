-- +migrate Up
-- Structured tables parsed out of raw_workstyle_logs. Each row in a parsed
-- table traces back to exactly one raw_workstyle_logs row via raw_id, so
-- re-running the parser is idempotent (ON CONFLICT (raw_id) DO NOTHING) and
-- raw_workstyle_logs.parsed_at marks rows already processed.

ALTER TABLE raw_workstyle_logs
    ADD COLUMN IF NOT EXISTS parsed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS raw_workstyle_logs_unparsed_idx
    ON raw_workstyle_logs (id) WHERE parsed_at IS NULL;

-- claude_history: slash-command / input line history per Claude Code session.
CREATE TABLE IF NOT EXISTS workstyle_command_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    raw_id BIGINT NOT NULL UNIQUE REFERENCES raw_workstyle_logs (id) ON DELETE CASCADE,
    host_id TEXT NOT NULL,
    session_id TEXT,
    project TEXT,
    display TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS workstyle_command_history_host_time_idx
    ON workstyle_command_history (host_id, occurred_at);
CREATE INDEX IF NOT EXISTS workstyle_command_history_session_idx
    ON workstyle_command_history (session_id);

-- codex_history: raw prompt text sent to Codex, per session.
CREATE TABLE IF NOT EXISTS workstyle_prompt_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    raw_id BIGINT NOT NULL UNIQUE REFERENCES raw_workstyle_logs (id) ON DELETE CASCADE,
    host_id TEXT NOT NULL,
    session_id TEXT,
    occurred_at TIMESTAMPTZ NOT NULL,
    text TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS workstyle_prompt_history_host_time_idx
    ON workstyle_prompt_history (host_id, occurred_at);
CREATE INDEX IF NOT EXISTS workstyle_prompt_history_session_idx
    ON workstyle_prompt_history (session_id);

-- codex_session_index: session id -> thread title, a dimension row per
-- (host_id, session_id).
CREATE TABLE IF NOT EXISTS workstyle_session_index (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    raw_id BIGINT NOT NULL UNIQUE REFERENCES raw_workstyle_logs (id) ON DELETE CASCADE,
    host_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    thread_name TEXT,
    updated_at TIMESTAMPTZ,
    UNIQUE (host_id, session_id)
);

-- claude_caveman_history: synthetic token-savings estimates per session.
CREATE TABLE IF NOT EXISTS workstyle_caveman_savings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    raw_id BIGINT NOT NULL UNIQUE REFERENCES raw_workstyle_logs (id) ON DELETE CASCADE,
    host_id TEXT NOT NULL,
    session_id TEXT,
    occurred_at TIMESTAMPTZ NOT NULL,
    mode TEXT,
    model TEXT,
    output_tokens BIGINT,
    est_saved_tokens BIGINT,
    est_saved_usd NUMERIC
);

CREATE INDEX IF NOT EXISTS workstyle_caveman_savings_host_time_idx
    ON workstyle_caveman_savings (host_id, occurred_at);

-- claude_job_timeline: step-by-step log lines for one background job run.
-- job_id comes from the source file's parent directory name (the job id),
-- not from the JSON payload itself.
CREATE TABLE IF NOT EXISTS workstyle_job_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    raw_id BIGINT NOT NULL UNIQUE REFERENCES raw_workstyle_logs (id) ON DELETE CASCADE,
    host_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    state TEXT,
    detail TEXT,
    text TEXT
);

CREATE INDEX IF NOT EXISTS workstyle_job_events_host_job_idx
    ON workstyle_job_events (host_id, job_id, occurred_at);
