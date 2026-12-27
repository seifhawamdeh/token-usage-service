-- Standard API list prices, verified 2026-12-25. These are estimates, not subscription bills.
-- Source: https://platform.claude.com/docs/en/about-claude/pricing
-- effective_from is not a release date; it is set early enough to cover all recorded usage.
INSERT INTO model_costs (
    model_key, provider, display_name, input_usd_per_mtok, output_usd_per_mtok,
    cache_read_usd_per_mtok, cache_write_usd_per_mtok,
    cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok,
    reasoning_usd_per_mtok, effective_from, source, notes
) VALUES
    ('claude-fable-5-2', 'anthropic', 'Claude Fable 5.2', 8, 40, 0.20, 10, 10, 16, 0,
     '2026-09-01 00:00:00+00', 'anthropic-docs', 'Standard global API pricing.'),
    ('claude-opus-5-6', 'anthropic', 'Claude Opus 5.6', 4, 20, 0.20, 5, 5, 8, 0,
     '2026-09-01 00:00:00+00', 'anthropic-docs', 'Standard global API pricing.'),
    ('claude-sonnet-5-6', 'anthropic', 'Claude Sonnet 5.6', 2, 10, 0.10, 2.50, 2.50, 4, 0,
     '2026-09-01 00:00:00+00', 'anthropic-docs', 'Standard global API pricing.')
ON CONFLICT (model_key, effective_from) DO NOTHING;

-- Re-rate unpriced ledger revisions (same repair as 014).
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
