-- Gemini cache prices were unknown, which rated cached tokens at zero. Google
-- charges a tenth of the input price for 2.5 and newer, a quarter before that.
UPDATE model_costs
SET cache_read_usd_per_mtok = input_usd_per_mtok
    * CASE WHEN model_key ~* '^gemini[- ](1|2\.0|pro$)' THEN 0.25 ELSE 0.1 END
WHERE provider = 'google' AND cache_read_usd_per_mtok IS NULL;

-- Whether reasoning is part of output depends on the tool, not on the model:
-- Gemini, Antigravity and OpenCode report it apart, at the output price. The
-- others report it inside output, so it must not be charged again.
-- Same as 020, except for reasoning.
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
          + COALESCE(r.tokens_reasoning, 0) * CASE
                WHEN r.vendor IN ('gemini', 'antigravity', 'opencode')
                    THEN COALESCE(NULLIF(c.reasoning_usd_per_mtok, 0), c.output_usd_per_mtok, 0)
                ELSE 0
            END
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

-- Same as 020, except for reasoning.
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
          + COALESCE(r.total_tokens_reasoning, 0) * CASE
                WHEN r.vendor IN ('gemini', 'antigravity', 'opencode')
                    THEN COALESCE(NULLIF(c.reasoning_usd_per_mtok, 0), c.output_usd_per_mtok, 0)
                ELSE 0
            END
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

-- Copilot counts cached tokens inside input, like Gemini in 021. Adapter version
-- 2 stores them apart, so only older rows are corrected, and only once.
UPDATE burn_usage_ledger l
SET delta_tokens_input = l.delta_tokens_input - COALESCE(l.delta_tokens_cache_read, 0),
    total_tokens_input = l.total_tokens_input - l.total_tokens_cache_read
FROM burn_snapshots s
WHERE s.source_id = l.source_id AND s.vendor = 'github-copilot' AND s.adapter_version = '1'
  AND l.total_tokens_input >= l.total_tokens_cache_read;
UPDATE burn_snapshots
SET tokens_input = GREATEST(tokens_input - COALESCE(tokens_cache_read, 0), 0), adapter_version = '2'
WHERE vendor = 'github-copilot' AND adapter_version = '1';

-- Rebuild deltas of the counters corrected in 019 and 021. A revision recorded
-- between two program versions compared an old total with a corrected one.
WITH revisions AS (
    SELECT id, lag(id) OVER w IS NOT NULL AS follows,
           total_tokens_input - COALESCE(lag(total_tokens_input) OVER w, 0) AS input,
           total_tokens_total - COALESCE(lag(total_tokens_total) OVER w, 0) AS total
    FROM burn_usage_ledger
    WHERE vendor = 'gemini' OR vendor LIKE 'claude-code%'
    WINDOW w AS (PARTITION BY source_id ORDER BY recorded_at, id)
)
UPDATE burn_usage_ledger l
SET delta_tokens_input = r.input, delta_tokens_total = r.total
FROM revisions r
WHERE l.id = r.id AND r.follows
  AND (l.delta_tokens_input IS DISTINCT FROM r.input OR l.delta_tokens_total IS DISTINCT FROM r.total);

-- Same as scripts/repair-ledger-costs.sql.
LOCK TABLE burn_usage_ledger IN SHARE ROW EXCLUSIVE MODE;
WITH revisions AS (
    SELECT l.id, r.rated_cost_usd AS total,
           CASE
               WHEN lag(l.id) OVER w IS NOT NULL
                   THEN r.rated_cost_usd - COALESCE(lag(r.rated_cost_usd) OVER w, 0)
               -- A first revision can start mid-session: keep its share of the total.
               WHEN l.total_rated_cost_usd > 0
                   THEN l.delta_rated_cost_usd * r.rated_cost_usd / l.total_rated_cost_usd
               ELSE r.rated_cost_usd
           END AS delta
    FROM burn_usage_ledger l
    JOIN v_burn_ledger_rated r USING (id)
    WINDOW w AS (PARTITION BY l.source_id ORDER BY l.recorded_at, l.id)
)
UPDATE burn_usage_ledger l
SET total_rated_cost_usd = r.total, delta_rated_cost_usd = r.delta
FROM revisions r
WHERE l.id = r.id AND r.total IS NOT NULL
  AND (round(l.total_rated_cost_usd, 9) IS DISTINCT FROM round(r.total, 9)
    OR round(l.delta_rated_cost_usd, 9) IS DISTINCT FROM round(r.delta, 9));
