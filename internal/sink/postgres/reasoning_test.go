package postgres

import (
	"context"
	"math"
	"os"
	"testing"
)

// Ledger rows as older versions stored them are corrected by migration 022.
func TestReasoningAndCacheRates(t *testing.T) {
	url := os.Getenv("PROJECT_CATALOG_TEST_DB")
	if url == "" {
		t.Skip("PROJECT_CATALOG_TEST_DB is not set")
	}
	s, err := Open(url)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	s.db.SetMaxOpenConns(1)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE SCHEMA reasoning_test; SET search_path TO reasoning_test`)
	defer s.db.Exec(`DROP SCHEMA reasoning_test CASCADE`)
	if err := s.Migrate(context.Background()); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		vendor, model string
		want          float64 // 1M input, 1M output, 1M cache read, 1M reasoning
	}{
		{"claude-code", "claude-opus-5", 5 + 25 + 0.5},
		{"claude-code-2", "claude-opus-5", 5 + 25 + 0.5},
		{"codex", "gpt-5.5", 5 + 30 + 0.5},
		{"antigravity", "claude-sonnet-5-5", 2 + 10 + 0.1 + 10},
		{"opencode", "gpt-6.2-sol", 2 + 10 + 0.1 + 10},
		{"github-copilot", "gpt-5.5", 5 + 30 + 0.5},
		{"gemini", "gemini-2.5-pro", 1.25 + 10 + 0.125 + 10},
	} {
		id := c.vendor
		exec(`INSERT INTO burn_snapshots (source_id, host_id, vendor, source_path, stable_id, model, last_event_at, tokens_input, tokens_output, tokens_cache_read, tokens_reasoning, adapter_version)
			VALUES ($1, 'h', $1, $1, $1, $2, '2026-12-01', 1000000, 1000000, 1000000, 1000000, 't')`, id, c.model)
		// Two revisions rated too high; the first one covers only half of its total.
		exec(`INSERT INTO burn_usage_ledger (source_id, host_id, vendor, source_path, model, occurred_at, recorded_at, total_tokens_input, delta_tokens_input,
				total_tokens_output, total_tokens_cache_read, total_tokens_reasoning, total_rated_cost_usd, delta_rated_cost_usd)
			VALUES ($1, 'h', $1, $1, $2, '2026-12-01', '2026-12-01', 500000, 250000, 500000, 500000, 500000, 40, 20),
				($1, 'h', $1, $1, $2, '2026-12-01', '2026-12-02', 1000000, 999, 1000000, 1000000, 1000000, 80, 40)`, id, c.model)
		var got float64
		if err := s.db.QueryRow(`SELECT rated_cost_usd FROM v_burn_usage_rated WHERE source_id = $1`, id).Scan(&got); err != nil || math.Abs(got-c.want) > 1e-6 {
			t.Errorf("%s: snapshot cost %v want %v (%v)", c.vendor, got, c.want, err)
		}
	}
	body, err := migrationFS.ReadFile("migrations/022_reasoning_and_cache_rates.sql")
	if err != nil {
		t.Fatal(err)
	}
	for range 2 { // repeating it changes nothing
		exec(string(body))
		rows, err := s.db.Query(`SELECT l.source_id, v.rated_cost_usd, sum(l.delta_rated_cost_usd), max(l.total_rated_cost_usd), max(l.delta_tokens_input)
			FROM burn_usage_ledger l JOIN v_burn_usage_rated v USING (source_id) GROUP BY 1, 2`)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var id string
			var want, sum, total float64
			var input int64
			if err := rows.Scan(&id, &want, &sum, &total, &input); err != nil {
				t.Fatal(err)
			}
			if math.Abs(total-want) > 1e-6 || math.Abs(sum-want*0.75) > 1e-6 {
				t.Errorf("%s: ledger total %v sum %v, want %v and %v", id, total, sum, want, want*0.75)
			}
			if rebuilt := id == "gemini" || id == "claude-code" || id == "claude-code-2"; rebuilt && input != 500000 {
				t.Errorf("%s: input delta %d", id, input)
			}
		}
		rows.Close()
	}
}
