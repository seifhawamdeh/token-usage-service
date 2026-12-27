package dashboard

import (
	"database/sql"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestPortal(t *testing.T) {
	url := os.Getenv("PROJECT_CATALOG_TEST_DB")
	if url == "" {
		t.Skip("PROJECT_CATALOG_TEST_DB is not set")
	}
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(`CREATE SCHEMA portal_test; SET search_path TO portal_test`); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(`DROP SCHEMA portal_test CASCADE`)
	files, err := os.ReadDir("../sink/postgres/migrations")
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		body, err := os.ReadFile("../sink/postgres/migrations/" + file.Name())
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec(string(body)); err != nil {
			t.Fatalf("%s: %v", file.Name(), err)
		}
	}
	if _, err = db.Exec(`
		INSERT INTO model_cost_aliases (alias, model_key) VALUES ('house-model-high', 'house-model');
		INSERT INTO burn_snapshots (source_id, host_id, vendor, source_path, stable_id, model, tokens_input, tokens_output,
			tokens_cache_read, tokens_cache_write_1h, tokens_reasoning, usage_detail, last_event_at, adapter_version)
		VALUES ('new', 'host', 'codex', '/new', 'new', 'house-model-high', 1000000, 1000000, 1000000, 1000000, 1000000, '{"title":"Hello"}', '2026-12-01', 'test'),
			('old', 'host', 'codex', '/old', 'old', 'house-model', 1000000, 0, 0, 0, 0, '{}', '2026-01-01', 'test'),
			('opus', 'host', 'claude-code', '/opus', 'opus', 'claude-opus-5-6', 1000000, 0, 0, 0, 0, '{}', '2026-12-01', 'test')`); err != nil {
		t.Fatal(err)
	}
	api := &API{DB: db}
	call := func(h http.HandlerFunc, method, target, body string, want int) []byte {
		t.Helper()
		res := httptest.NewRecorder()
		h(res, httptest.NewRequest(method, target, strings.NewReader(body)))
		if res.Code != want {
			t.Fatalf("%s %s: %d %s", method, target, res.Code, res.Body)
		}
		return res.Body.Bytes()
	}
	costs := func() map[string]*float64 {
		t.Helper()
		var got struct{ Sessions []sessionRow }
		if err := json.Unmarshal(call(api.Sessions, "GET", "/api/sessions", "", 200), &got); err != nil {
			t.Fatal(err)
		}
		out := map[string]*float64{}
		for _, s := range got.Sessions {
			out[s.ID] = s.Cost
			if s.ID == "new" && (s.Title != "Hello" || s.PriceKey != "house-model") {
				t.Fatalf("session: %+v", s)
			}
		}
		return out
	}
	check := func(got *float64, want float64) {
		t.Helper()
		if got == nil || math.Abs(*got-want) > 1e-9 {
			t.Fatalf("cost=%v want %v", got, want)
		}
	}

	if _, err := db.Exec(`
		INSERT INTO burn_snapshots (source_id, host_id, vendor, source_path, stable_id, tokens_output, tokens_reasoning, adapter_version)
		VALUES ('apart', 'host', 'opencode', '/apart', 'apart', 10, 5, 'test'), ('inside', 'host', 'github-copilot', '/inside', 'inside', 10, 5, 'test')`); err != nil {
		t.Fatal(err)
	}
	var totals struct{ Sessions []sessionRow }
	if err := json.Unmarshal(call(api.Sessions, "GET", "/api/sessions", "", 200), &totals); err != nil {
		t.Fatal(err)
	}
	for _, s := range totals.Sessions {
		if want := map[string]int64{"apart": 15, "inside": 10}[s.ID]; want != 0 && s.Total != want {
			t.Fatalf("%s: total %d want %d", s.ID, s.Total, want)
		}
	}

	if c := costs(); c["new"] != nil || c["old"] != nil {
		t.Fatal("unpriced models must have a null cost")
	}
	check(costs()["opus"], 4)

	// Saved through an alias, from a date: only later usage is priced, reasoning stays inside output.
	call(api.SavePrice, "POST", "/api/prices", `{"model":"house-model-high","from":"2026-06-01","input":1,"output":2,"cache_read":0.5,"cache_write_1h":4}`, 200)
	check(costs()["new"], 7.5)
	if costs()["old"] != nil {
		t.Fatal("usage before the start date must stay unpriced")
	}
	call(api.SavePrice, "POST", "/api/prices", `{"model":"house-model","input":3,"output":3}`, 200)
	check(costs()["old"], 3)
	check(costs()["new"], 7.5)

	// A manual price wins over the built-in one until it is removed.
	call(api.SavePrice, "POST", "/api/prices", `{"model":"claude-opus-5-6","input":10,"output":10}`, 200)
	check(costs()["opus"], 10)
	var prices []price
	if err := json.Unmarshal(call(api.Prices, "GET", "/api/prices", "", 200), &prices); err != nil {
		t.Fatal(err)
	}
	manual := 0
	for _, p := range prices {
		if p.Manual {
			manual++
		}
	}
	if manual != 3 {
		t.Fatalf("manual prices=%d want 3", manual)
	}
	// A fractional reasoning price is stored exactly.
	call(api.SavePrice, "POST", "/api/prices", `{"model":"fraction","input":1.5,"output":7.5,"reasoning":7.5}`, 200)
	var reasoning float64
	if err := db.QueryRow(`SELECT reasoning_usd_per_mtok FROM manual_model_costs WHERE model_key = 'fraction'`).Scan(&reasoning); err != nil || reasoning != 7.5 {
		t.Fatalf("reasoning = %v, err %v", reasoning, err)
	}
	call(api.DeletePrice, "DELETE", "/api/prices?model=fraction", "", 200)
	call(api.DeletePrice, "DELETE", "/api/prices?model=claude-opus-5-6", "", 200)
	check(costs()["opus"], 4)
	call(api.DeletePrice, "DELETE", "/api/prices?model=claude-opus-5-6", "", 404)
	for _, bad := range []string{`{"input":1,"output":1}`, `{"model":"x","input":1}`, `{"model":"x","input":-1,"output":1}`, `{"model":"x","input":1,"output":1,"from":"soon"}`} {
		call(api.SavePrice, "POST", "/api/prices", bad, 400)
	}

	call(api.SaveReview, "POST", "/api/reviews", `{"key":"day:1","reviewed":true}`, 200)
	call(api.SaveReview, "POST", "/api/reviews", `{"key":"day:2","reviewed":true}`, 200)
	call(api.SaveReview, "POST", "/api/reviews", `{"key":"day:2","reviewed":false}`, 200)
	call(api.SavePlan, "POST", "/api/plans", `{"vendor":"codex","monthly_usd":20}`, 200)
	call(api.SavePlan, "POST", "/api/plans", `{"vendor":"cursor","monthly_usd":5}`, 200)
	call(api.SavePlan, "POST", "/api/plans", `{"vendor":"cursor","monthly_usd":0}`, 200)
	if got := strings.TrimSpace(string(call(api.Settings, "GET", "/api/settings", "", 200))); got != `{"plans":{"codex":20},"reviewed":["day:1"]}` {
		t.Fatal(got)
	}

	// The date range must include and exclude rows, not just be accepted.
	call(api.Machines, "GET", "/api/machines", "", 200)
	if _, err = db.Exec(`
		INSERT INTO raw_workstyle_logs (host_id, source_kind, source_path, line_no, raw) SELECT 'host', 'test', '/test', i, '{}' FROM generate_series(1, 4) i;
		INSERT INTO workstyle_command_history (raw_id, host_id, display, occurred_at) SELECT id, 'host', '/clear', '2026-12-01' FROM raw_workstyle_logs WHERE line_no = 1;
		INSERT INTO workstyle_prompt_history (raw_id, host_id, text, occurred_at) SELECT id, 'host', 'hello', '2026-12-01' FROM raw_workstyle_logs WHERE line_no = 2;
		INSERT INTO workstyle_caveman_savings (raw_id, host_id, occurred_at, est_saved_tokens, est_saved_usd) SELECT id, 'host', '2026-12-01', 10, 0.5 FROM raw_workstyle_logs WHERE line_no = 3;
		INSERT INTO workstyle_job_events (raw_id, host_id, job_id, occurred_at) SELECT id, 'host', 'job', '2026-12-01' FROM raw_workstyle_logs WHERE line_no = 4`); err != nil {
		t.Fatal(err)
	}
	inside, outside := "/?from=1796000000&to=1797000000", "/?from=1797000000&to=1798000000" // 2026-11-30 to 2026-12-11, and later
	for name, h := range map[string]http.HandlerFunc{"commands": api.WorkstyleTopCommands, "prompts": api.WorkstylePrompts, "savings": api.WorkstyleCavemanSavingsDetail, "jobs": api.WorkstyleJobEvents} {
		for target, want := range map[string]int{inside: 1, outside: 0} {
			var got []any
			if err := json.Unmarshal(call(h, "GET", target, "", 200), &got); err != nil || len(got) != want {
				t.Fatalf("%s %s: %d rows, want %d (%v)", name, target, len(got), want, err)
			}
		}
	}
	if got := strings.TrimSpace(string(call(api.TerseSavings, "GET", inside, "", 200))); got != `{"replies":1,"tokens":10,"usd":0.5}` {
		t.Fatal(got)
	}
}
