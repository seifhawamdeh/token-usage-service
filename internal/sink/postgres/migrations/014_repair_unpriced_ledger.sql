-- Re-rate previously unpriced ledger revisions without changing usage or timestamps.
-- This view also supports future repairs after updating the catalog.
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
    FROM model_costs c
    WHERE c.model_key = r.rate_model_key
      AND r.rate_as_of >= c.effective_from
      AND (c.effective_to IS NULL OR r.rate_as_of < c.effective_to)
    ORDER BY c.effective_from DESC
    LIMIT 1
) c ON TRUE;


-- Lock out concurrent ledger inserts while computing revision deltas.
LOCK TABLE burn_usage_ledger IN SHARE ROW EXCLUSIVE MODE;
WITH revisions AS (
    SELECT id, rated_cost_usd,
           rated_cost_usd - COALESCE(lag(rated_cost_usd) OVER
               (PARTITION BY source_id ORDER BY recorded_at, id), 0) AS delta_rated_cost_usd
    FROM v_burn_ledger_rated
)
UPDATE burn_usage_ledger l
SET total_rated_cost_usd = r.rated_cost_usd,
    delta_rated_cost_usd = r.delta_rated_cost_usd
FROM revisions r
WHERE l.id = r.id AND l.total_rated_cost_usd IS NULL
  AND l.delta_rated_cost_usd IS NULL AND r.rated_cost_usd IS NOT NULL;
