package postgres

import (
	"context"
	"os"
	"testing"

	"github.com/seif/token-usage-service/internal/identity"
)

func TestRenameVendor(t *testing.T) {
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
	ctx := context.Background()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := s.db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE SCHEMA rename_test; SET search_path TO rename_test`)
	defer s.db.Exec(`DROP SCHEMA rename_test CASCADE`)
	if err := s.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	add := func(host, vendor, path string) string {
		id := identity.SourceID(host, vendor, path)
		exec(`INSERT INTO burn_snapshots (source_id, host_id, vendor, source_path, stable_id, tokens_total, adapter_version) VALUES ($1, $2, $3, $4, $4, 10, 't')`, id, host, vendor, path)
		exec(`INSERT INTO burn_checkpoints (source_id, host_id, vendor, source_path, mtime_ns, size_bytes, processing_signature) VALUES ($1, $2, $3, $4, 1, 1, 's')`, id, host, vendor, path)
		exec(`INSERT INTO burn_usage_ledger (source_id, host_id, vendor, source_path, occurred_at, recorded_at, delta_tokens_total) VALUES ($1, $2, $3, $4, now(), now(), 10)`, id, host, vendor, path)
		return id
	}
	a := add("one", "old", "/a")
	add("one", "old", "/twice")
	add("one", "claude-code-2", "/twice")
	add("one", "claude-code", "/a")
	add("two", "old", "/a")
	exec(`INSERT INTO burn_duplicate_groups (basis, confidence, canonical_source_id) VALUES ('b', 1, $1)`, a)
	exec(`INSERT INTO burn_duplicate_members (group_id, source_id, is_canonical) SELECT id, $1, true FROM burn_duplicate_groups`, a)
	exec(`INSERT INTO burn_ingest_runs (host_id) VALUES ('one')`)
	exec(`INSERT INTO burn_ingest_issues (run_id, vendor, severity, message) SELECT id, 'old', 'warning', 'm' FROM burn_ingest_runs`)

	for i, want := range []int64{1, 0} { // the second run finds nothing left to do
		if n, err := s.RenameVendor(ctx, "one", "old", "claude-code-2"); err != nil || n != want {
			t.Fatalf("run %d: n=%d err=%v", i, n, err)
		}
	}
	count := func(want int, q string, args ...any) {
		t.Helper()
		var got int
		if err := s.db.QueryRow(q, args...).Scan(&got); err != nil || got != want {
			t.Fatalf("%s: got %d want %d (%v)", q, got, want, err)
		}
	}
	renamed := identity.SourceID("one", "claude-code-2", "/a")
	for _, table := range []string{"burn_snapshots", "burn_checkpoints", "burn_usage_ledger"} {
		count(0, `SELECT count(*) FROM `+table+` WHERE host_id = 'one' AND vendor = 'old'`)
		count(2, `SELECT count(*) FROM `+table+` WHERE host_id = 'one' AND vendor = 'claude-code-2'`)
		count(1, `SELECT count(*) FROM `+table+` WHERE source_id = $1 AND vendor = 'claude-code-2'`, renamed)
		count(1, `SELECT count(*) FROM `+table+` WHERE host_id = 'two' AND vendor = 'old'`)
		count(1, `SELECT count(*) FROM `+table+` WHERE host_id = 'one' AND vendor = 'claude-code'`)
	}
	count(1, `SELECT count(*) FROM burn_duplicate_members m JOIN burn_duplicate_groups g ON g.id = m.group_id WHERE m.source_id = $1 AND g.canonical_source_id = $1`, renamed)
	count(0, `SELECT count(*) FROM burn_ingest_issues WHERE vendor = 'old'`)

	// Host rename: "two" becomes "three", which already synced one of its files.
	add("two", "codex", "/b")
	add("three", "codex", "/b")
	for _, host := range []string{"two", "three"} {
		exec(`INSERT INTO path_remotes (host_id, source_path) VALUES ($1, '/b')`, host)
		exec(`INSERT INTO project_cwds (host_id, cwd, project) VALUES ($1, '/work', 'p')`, host)
	}
	exec(`INSERT INTO project_cwds (host_id, cwd, project) VALUES ('two', '/other', 'p')`)
	exec(`INSERT INTO raw_workstyle_logs (host_id, source_kind, source_path, line_no, raw) VALUES ('two', 'k', '/h', 1, '{}')`)
	exec(`INSERT INTO workstyle_command_history (raw_id, host_id, display, occurred_at) SELECT id, 'two', '/clear', now() FROM raw_workstyle_logs`)
	exec(`INSERT INTO burn_ingest_runs (host_id) VALUES ('two')`)
	for i, want := range []int64{1, 0} {
		if n, err := s.RenameHost(ctx, "two", "three"); err != nil || n != want {
			t.Fatalf("host run %d: n=%d err=%v", i, n, err)
		}
	}
	for table, want := range map[string]int{"burn_snapshots": 2, "burn_checkpoints": 2, "burn_usage_ledger": 2, "path_remotes": 1, "project_cwds": 2, "raw_workstyle_logs": 1, "workstyle_command_history": 1, "burn_ingest_runs": 1} {
		count(0, `SELECT count(*) FROM `+table+` WHERE host_id = 'two'`)
		count(want, `SELECT count(*) FROM `+table+` WHERE host_id = 'three'`)
	}
	count(1, `SELECT count(*) FROM burn_snapshots WHERE source_id = $1`, identity.SourceID("three", "old", "/a"))
	if n, err := s.RenameHost(ctx, "three", "three"); err != nil || n != 0 {
		t.Fatalf("same name: n=%d err=%v", n, err)
	}
	count(2, `SELECT count(*) FROM project_cwds WHERE host_id = 'three'`)
}
