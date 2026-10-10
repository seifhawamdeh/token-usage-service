-- Standard API list prices, verified 2026-10-10. These are estimates, not subscription bills.
-- Sources:
-- https://developers.openai.com/api/docs/models/gpt-6.1-sol
-- https://www.anthropic.com/claude-opus-5-5 (released 2026-09-22)
-- https://www.anthropic.com/claude-sonnet-5-5 (released 2026-09-28)
-- https://platform.claude.com/docs/en/about-claude/pricing
INSERT INTO model_costs (
    model_key, provider, display_name, input_usd_per_mtok, output_usd_per_mtok,
    cache_read_usd_per_mtok, cache_write_usd_per_mtok,
    cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok,
    reasoning_usd_per_mtok, effective_from, source, notes
) VALUES
    ('gpt-6.1-sol', 'openai', 'GPT-6.1 Sol', 2, 10, 0.10, 2.50, 2.50, NULL, 0,
     '2026-09-29 00:00:00+00', 'openai-api', 'Standard tier; reasoning is included in output tokens. Per-request tier and long-context premiums cannot be inferred from cumulative session totals.'),
    ('claude-opus-5-5', 'anthropic', 'Claude Opus 5.5', 4, 20, 0.20, 5, 5, 8, 0,
     '2026-09-22 00:00:00+00', 'anthropic-docs', 'Standard global API pricing.'),
    ('claude-sonnet-5-5', 'anthropic', 'Claude Sonnet 5.5', 2, 10, 0.10, 2.50, 2.50, 4, 0,
     '2026-09-28 00:00:00+00', 'anthropic-docs', 'Standard global API pricing.')
ON CONFLICT (model_key, effective_from) DO NOTHING;

INSERT INTO model_cost_aliases (alias, model_key) VALUES
    ('claude-fable-5-1', 'claude-fable-5.1'),
    ('claude-mythos-5-1', 'claude-mythos-5.1'),
    ('anthropic.claude-haiku-4-5-20251001-v1:0', 'claude-haiku-4-5-20251001')
ON CONFLICT (alias) DO NOTHING;
