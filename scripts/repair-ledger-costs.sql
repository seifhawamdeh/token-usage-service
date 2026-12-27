-- Re-rate the stored ledger from v_burn_ledger_rated. Run it after a price change
-- with psql -X -1 -v ON_ERROR_STOP=1 -f scripts/repair-ledger-costs.sql.
-- Safe to repeat. Rows without a price keep what they have.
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
