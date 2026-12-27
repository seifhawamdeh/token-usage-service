-- Standard API list prices, short-context tier, verified 2026-12-25. Estimates, not subscription bills.
-- Sources:
-- https://developers.openai.com/api/docs/pricing
-- https://aistudio.google.com/docs/pricing
-- https://platform.claude.com/docs/en/about-claude/pricing
-- effective_from is not a release date; it is set early enough to cover all recorded usage.
-- Long-context premiums are omitted: they are per request and cannot be inferred from session totals.
INSERT INTO model_costs (
    model_key, provider, display_name, input_usd_per_mtok, output_usd_per_mtok,
    cache_read_usd_per_mtok, cache_write_usd_per_mtok,
    cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok,
    reasoning_usd_per_mtok, effective_from, source, notes
) VALUES
    ('gpt-6.2-sol', 'openai', 'GPT-6.2 Sol', 2, 10, 0.10, 2.50, 2.50, NULL, 0,
     '2026-09-01 00:00:00+00', 'openai-api', 'Standard tier.'),
    ('gpt-6.2-astra', 'openai', 'GPT-6.2 Astra', 8, 40, 0.40, 10, 10, NULL, 0,
     '2026-09-01 00:00:00+00', 'openai-api', 'Standard tier.'),
    ('gpt-6.3-astra', 'openai', 'GPT-6.3 Astra', 8, 40, 0.40, 10, 10, NULL, 0,
     '2026-09-01 00:00:00+00', 'openai-api', 'Standard tier.'),
    ('gemini-4-hydrogen', 'google', 'Gemini 4 Hydrogen', 1.50, 7.50, 0.075, NULL, NULL, NULL, 7.50,
     '2026-09-01 00:00:00+00', 'google-docs', 'Standard tier.'),
    ('claude-haiku-5-5', 'anthropic', 'Claude Haiku 5.5', 0.10, 0.50, 0.01, 0.125, 0.125, 0.20, 0,
     '2026-09-01 00:00:00+00', 'anthropic-docs', 'Standard tier.'),
    ('claude-mythos-5-2', 'anthropic', 'Claude Mythos 5.2', 8, 40, 0.20, 10, 10, 16, 0,
     '2026-09-01 00:00:00+00', 'anthropic-docs', 'Standard tier.')
ON CONFLICT (model_key, effective_from) DO NOTHING;

INSERT INTO model_cost_aliases (alias, model_key) VALUES
    ('claude-sonnet-5-5-medium', 'claude-sonnet-5-5'),
    ('gemini-4-hydrogen-high', 'gemini-4-hydrogen')
ON CONFLICT (alias) DO NOTHING;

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
