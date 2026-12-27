-- Prices entered in the dashboard. They live apart from the built-in catalog so
-- catalog migrations never overwrite them, and they win over it from
-- effective_from onwards. USD per million tokens.
CREATE TABLE IF NOT EXISTS manual_model_costs (
    id                          BIGSERIAL PRIMARY KEY,
    model_key                   TEXT NOT NULL CHECK (length(trim(model_key)) > 0),
    effective_from              TIMESTAMPTZ NOT NULL DEFAULT TIMESTAMPTZ '1970-01-01 00:00:00+00',
    input_usd_per_mtok          NUMERIC(12, 6) NOT NULL CHECK (input_usd_per_mtok >= 0),
    output_usd_per_mtok         NUMERIC(12, 6) NOT NULL CHECK (output_usd_per_mtok >= 0),
    cache_read_usd_per_mtok     NUMERIC(12, 6) CHECK (cache_read_usd_per_mtok >= 0),
    cache_write_5m_usd_per_mtok NUMERIC(12, 6) CHECK (cache_write_5m_usd_per_mtok >= 0),
    cache_write_1h_usd_per_mtok NUMERIC(12, 6) CHECK (cache_write_1h_usd_per_mtok >= 0),
    -- 0 when reasoning is already part of output tokens, as with most providers.
    reasoning_usd_per_mtok      NUMERIC(12, 6) NOT NULL DEFAULT 0 CHECK (reasoning_usd_per_mtok >= 0),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (model_key, effective_from)
);

-- Inbox items marked as reviewed.
CREATE TABLE IF NOT EXISTS inbox_reviews (
    item_key    TEXT PRIMARY KEY,
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- What a tool's subscription costs per month, entered in the dashboard.
CREATE TABLE IF NOT EXISTS vendor_plans (
    vendor      TEXT PRIMARY KEY,
    monthly_usd NUMERIC(12, 2) NOT NULL CHECK (monthly_usd > 0)
);

-- Built-in and manual prices together. Manual ids are negative so they stay unique.
CREATE OR REPLACE VIEW v_model_costs AS
SELECT id, model_key, provider, display_name,
    input_usd_per_mtok, output_usd_per_mtok, cache_read_usd_per_mtok,
    cache_write_usd_per_mtok, cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok,
    reasoning_usd_per_mtok, long_context_token_threshold,
    input_usd_per_mtok_long, output_usd_per_mtok_long, cache_read_usd_per_mtok_long,
    effective_from, effective_to, false AS manual
FROM model_costs
UNION ALL
SELECT -id, model_key, NULL, NULL,
    input_usd_per_mtok, output_usd_per_mtok, cache_read_usd_per_mtok,
    cache_write_5m_usd_per_mtok, cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok,
    reasoning_usd_per_mtok, NULL,
    NULL::numeric(12, 6), NULL::numeric(12, 6), NULL::numeric(12, 6),
    effective_from, NULL, true
FROM manual_model_costs;

-- Same as 016, but rated from v_model_costs with manual prices first.
CREATE OR REPLACE VIEW v_burn_usage_rated AS
WITH resolved AS (
    SELECT
        s.*,
        pr.remote_url,
        COALESCE(proj_rem.project, proj_cwd.project) AS project,
        COALESCE(a.model_key, s.model) AS rate_model_key,
        COALESCE(s.last_event_at, s.started_at, s.ingested_at) AS rate_as_of,
        NULLIF((s.usage_detail->>'prompt_tokens_for_rate')::bigint, 0) AS prompt_tokens_for_rate,
        dm.group_id AS duplicate_group_id,
        COALESCE(dm.is_canonical, true) AS is_canonical,
        dg.basis AS duplicate_basis,
        dg.confidence AS duplicate_confidence
    FROM burn_snapshots s
    LEFT JOIN path_remotes pr ON pr.host_id = s.host_id AND pr.source_path = s.source_path
    LEFT JOIN project_remotes proj_rem ON proj_rem.remote_url = pr.remote_url
    LEFT JOIN LATERAL resolve_directory_project(s.host_id, s.cwd) proj_cwd ON TRUE
    LEFT JOIN model_cost_aliases a ON a.alias = s.model
    LEFT JOIN burn_duplicate_members dm ON dm.source_id = s.source_id
    LEFT JOIN burn_duplicate_groups dg ON dg.id = dm.group_id
)
SELECT
    r.source_id,
    r.host_id,
    r.vendor,
    r.source_path,
    r.stable_id,
    r.provider_session_id,
    r.cwd,
    r.started_at,
    r.last_event_at,
    r.model,
    r.models,
    r.model_provider,
    r.tokens_input,
    r.tokens_output,
    r.tokens_cache_read,
    r.tokens_cache_write,
    r.tokens_cache_write_5m,
    r.tokens_cache_write_1h,
    r.tokens_reasoning,
    r.tokens_total,
    r.provider_cost,
    r.billing_regime,
    r.usage_detail,
    r.ingested_at,
    r.remote_url,
    r.project,
    r.rate_model_key,
    r.rate_as_of,
    r.duplicate_group_id,
    r.is_canonical,
    r.duplicate_basis,
    r.duplicate_confidence,
    c.id AS model_cost_id,
    c.provider AS rate_provider,
    c.display_name AS rate_display_name,
    c.effective_from AS rate_effective_from,
    c.effective_to AS rate_effective_to,
    c.input_usd_per_mtok,
    c.output_usd_per_mtok,
    c.cache_read_usd_per_mtok,
    c.cache_write_usd_per_mtok,
    c.cache_write_5m_usd_per_mtok,
    c.cache_write_1h_usd_per_mtok,
    c.reasoning_usd_per_mtok,
    c.long_context_token_threshold,
    c.input_usd_per_mtok_long,
    c.output_usd_per_mtok_long,
    CASE
        WHEN c.id IS NULL THEN NULL
        WHEN c.input_usd_per_mtok IS NULL
         AND c.output_usd_per_mtok IS NULL
         AND c.cache_read_usd_per_mtok IS NULL
         AND c.cache_write_usd_per_mtok IS NULL
         AND c.cache_write_5m_usd_per_mtok IS NULL
         AND c.cache_write_1h_usd_per_mtok IS NULL
         AND c.reasoning_usd_per_mtok IS NULL THEN NULL
        ELSE (
            COALESCE(r.tokens_input, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN c.input_usd_per_mtok_long
                    ELSE c.input_usd_per_mtok
                END,
                0
            )
          + COALESCE(r.tokens_output, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN c.output_usd_per_mtok_long
                    ELSE c.output_usd_per_mtok
                END,
                0
            )
          + COALESCE(r.tokens_cache_read, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN COALESCE(c.cache_read_usd_per_mtok_long, c.cache_read_usd_per_mtok)
                    ELSE c.cache_read_usd_per_mtok
                END,
                0
            )
          + CASE
                WHEN r.tokens_cache_write_5m IS NOT NULL OR r.tokens_cache_write_1h IS NOT NULL THEN
                    COALESCE(r.tokens_cache_write_5m, 0) * COALESCE(
                        c.cache_write_5m_usd_per_mtok, c.cache_write_usd_per_mtok, 0
                    )
                  + COALESCE(r.tokens_cache_write_1h, 0) * COALESCE(
                        c.cache_write_1h_usd_per_mtok,
                        c.cache_write_5m_usd_per_mtok,
                        c.cache_write_usd_per_mtok,
                        0
                    )
                ELSE
                    COALESCE(r.tokens_cache_write, 0) * COALESCE(
                        c.cache_write_usd_per_mtok,
                        c.cache_write_5m_usd_per_mtok,
                        0
                    )
            END
          + COALESCE(r.tokens_reasoning, 0) * COALESCE(
                c.reasoning_usd_per_mtok, c.output_usd_per_mtok, 0
            )
        ) / 1000000.0
    END AS rated_cost_usd
FROM resolved r
LEFT JOIN LATERAL (
    SELECT c.*
    FROM v_model_costs c
    WHERE c.model_key = r.rate_model_key
      AND r.rate_as_of >= c.effective_from
      AND (c.effective_to IS NULL OR r.rate_as_of < c.effective_to)
    ORDER BY c.manual DESC, c.effective_from DESC
    LIMIT 1
) c ON TRUE;

-- Same as 014, but rated from v_model_costs with manual prices first.
CREATE OR REPLACE VIEW v_burn_ledger_rated AS
WITH resolved AS (
    SELECT l.*, COALESCE(a.model_key, l.model) AS rate_model_key,
           l.occurred_at AS rate_as_of,
           NULLIF((l.usage_detail->>'prompt_tokens_for_rate')::bigint, 0) AS prompt_tokens_for_rate
    FROM burn_usage_ledger l
    LEFT JOIN model_cost_aliases a ON a.alias = l.model
)
SELECT r.id, r.source_id, r.recorded_at,
    CASE
        WHEN c.id IS NULL THEN NULL
        WHEN c.input_usd_per_mtok IS NULL
         AND c.output_usd_per_mtok IS NULL
         AND c.cache_read_usd_per_mtok IS NULL
         AND c.cache_write_usd_per_mtok IS NULL
         AND c.cache_write_5m_usd_per_mtok IS NULL
         AND c.cache_write_1h_usd_per_mtok IS NULL
         AND c.reasoning_usd_per_mtok IS NULL THEN NULL
        ELSE (
            COALESCE(r.total_tokens_input, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN c.input_usd_per_mtok_long
                    ELSE c.input_usd_per_mtok
                END,
                0
            )
          + COALESCE(r.total_tokens_output, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN c.output_usd_per_mtok_long
                    ELSE c.output_usd_per_mtok
                END,
                0
            )
          + COALESCE(r.total_tokens_cache_read, 0) * COALESCE(
                CASE
                    WHEN r.prompt_tokens_for_rate IS NOT NULL
                     AND c.long_context_token_threshold IS NOT NULL
                     AND r.prompt_tokens_for_rate >= c.long_context_token_threshold
                    THEN COALESCE(c.cache_read_usd_per_mtok_long, c.cache_read_usd_per_mtok)
                    ELSE c.cache_read_usd_per_mtok
                END,
                0
            )
          + CASE
                WHEN r.total_tokens_cache_write_5m IS NOT NULL OR r.total_tokens_cache_write_1h IS NOT NULL THEN
                    COALESCE(r.total_tokens_cache_write_5m, 0) * COALESCE(
                        c.cache_write_5m_usd_per_mtok, c.cache_write_usd_per_mtok, 0
                    )
                  + COALESCE(r.total_tokens_cache_write_1h, 0) * COALESCE(
                        c.cache_write_1h_usd_per_mtok,
                        c.cache_write_5m_usd_per_mtok,
                        c.cache_write_usd_per_mtok,
                        0
                    )
                ELSE
                    COALESCE(r.total_tokens_cache_write, 0) * COALESCE(
                        c.cache_write_usd_per_mtok,
                        c.cache_write_5m_usd_per_mtok,
                        0
                    )
            END
          + COALESCE(r.total_tokens_reasoning, 0) * COALESCE(
                c.reasoning_usd_per_mtok, c.output_usd_per_mtok, 0
            )
        ) / 1000000.0
    END AS rated_cost_usd
FROM resolved r
LEFT JOIN LATERAL (
    SELECT c.*
    FROM v_model_costs c
    WHERE c.model_key = r.rate_model_key
      AND r.rate_as_of >= c.effective_from
      AND (c.effective_to IS NULL OR r.rate_as_of < c.effective_to)
    ORDER BY c.manual DESC, c.effective_from DESC
    LIMIT 1
) c ON TRUE;
