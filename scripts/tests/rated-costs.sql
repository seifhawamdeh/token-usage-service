-- Run with psql -X -v ON_ERROR_STOP=1 -f scripts/tests/rated-costs.sql.
-- All catalog, fixture, and repair changes are rolled back.
BEGIN;
\ir ../../internal/sink/postgres/migrations/013_current_model_prices.sql
INSERT INTO burn_snapshots (source_id,host_id,vendor,source_path,stable_id,model,adapter_version)
VALUES ('pricing-regression-fixture','pricing-test','codex','pricing-test','pricing-test','gpt-6.1-sol','test');
INSERT INTO burn_usage_ledger (source_id,host_id,vendor,source_path,model,occurred_at,recorded_at,total_tokens_input,total_tokens_output,total_tokens_reasoning)
VALUES
 ('pricing-regression-fixture','pricing-test','codex','pricing-test','gpt-6.1-sol','2026-10-01','2026-10-01',1000000,1000000,500000),
 ('pricing-regression-fixture','pricing-test','codex','pricing-test','gpt-6.1-sol','2026-10-02','2026-10-02',1000000,1000000,500000),
 ('pricing-regression-fixture','pricing-test','codex','pricing-test','gpt-6.1-sol','2026-10-03','2026-10-03',2000000,2000000,1000000);
CREATE TEMP TABLE existing_rated AS SELECT id,total_rated_cost_usd,delta_rated_cost_usd
FROM burn_usage_ledger WHERE total_rated_cost_usd IS NOT NULL OR delta_rated_cost_usd IS NOT NULL;
\ir ../../internal/sink/postgres/migrations/014_repair_unpriced_ledger.sql
DO $$
DECLARE amounts numeric[];
BEGIN
 SELECT array_agg(delta_rated_cost_usd ORDER BY recorded_at,id) INTO amounts
 FROM burn_usage_ledger WHERE source_id='pricing-regression-fixture';
 IF amounts != ARRAY[12,0,12]::numeric[] THEN
  RAISE EXCEPTION 'Incorrect revision deltas or reasoning double-billed: %',amounts;
 END IF;
 IF EXISTS(SELECT 1 FROM existing_rated e JOIN burn_usage_ledger l USING(id)
 WHERE e.total_rated_cost_usd IS DISTINCT FROM l.total_rated_cost_usd
 OR e.delta_rated_cost_usd IS DISTINCT FROM l.delta_rated_cost_usd) THEN
  RAISE EXCEPTION 'Existing rated costs changed';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM model_cost_aliases WHERE alias='claude-fable-5-1' AND model_key='claude-fable-5.1') THEN
  RAISE EXCEPTION 'Fable alias missing';
 END IF;
END $$;
CREATE TEMP TABLE repaired AS SELECT id,total_rated_cost_usd,delta_rated_cost_usd FROM burn_usage_ledger;
\ir ../../internal/sink/postgres/migrations/014_repair_unpriced_ledger.sql
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM repaired e JOIN burn_usage_ledger l USING(id)
 WHERE e.total_rated_cost_usd IS DISTINCT FROM l.total_rated_cost_usd
 OR e.delta_rated_cost_usd IS DISTINCT FROM l.delta_rated_cost_usd) THEN
  RAISE EXCEPTION 'Repair is not idempotent';
 END IF;
END $$;
ROLLBACK;
