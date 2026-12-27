package dashboard

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestDirectoryRules(t *testing.T) {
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
	if _, err = db.Exec(`CREATE SCHEMA directory_test; SET search_path TO directory_test`); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(`DROP SCHEMA directory_test CASCADE`)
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
	api := &API{DB: db}
	save := func(body string) {
		t.Helper()
		res := httptest.NewRecorder()
		api.MapCwd(res, httptest.NewRequest("POST", "/api/cwds/map", strings.NewReader(body)))
		if res.Code != 200 {
			t.Fatal(res.Body.String())
		}
	}
	save(`{"host_id":"host","cwd":"/work/client/","project":"Parent","include_children":true}`)
	save(`{"host_id":"host","cwd":"/work/client/app","project":"Child","include_children":true}`)
	save(`{"host_id":"host","cwd":"/exact","project":"Exact","include_children":false}`)
	save(`{"host_id":"host","cwd":"C:\\projects\\client","project":"Windows","include_children":true}`)
	for _, tc := range []struct{ host, path, want string }{
		{"host", "/work/client", "Parent"},
		{"host", "/work/client/new/deep", "Parent"},
		{"host", "/work/client/app/deep", "Child"},
		{"host", "/work/client-other", ""},
		{"other", "/work/client/app", ""},
		{"host", "/exact", "Exact"},
		{"host", "/exact/child", ""},
		{"host", `C:\projects\client\child`, "Windows"},
		{"host", `C:/projects/client-other`, ""},
	} {
		var got string
		err := db.QueryRow(`SELECT COALESCE((SELECT project FROM resolve_directory_project($1,$2)), '')`, tc.host, tc.path).Scan(&got)
		if err != nil || got != tc.want {
			t.Errorf("%s %s: got %q, want %q, err %v", tc.host, tc.path, got, tc.want, err)
		}
	}
	if _, err = db.Exec(`INSERT INTO burn_snapshots (source_id,host_id,vendor,source_path,stable_id,cwd,adapter_version)
 VALUES ('source','host','codex','source-path','source','/work/client/app/deep','test');
 INSERT INTO burn_usage_ledger (source_id,host_id,vendor,source_path,cwd,occurred_at,recorded_at)
 VALUES ('source','host','codex','source-path','/work/client/app/deep',now(),now());`); err != nil {
		t.Fatal(err)
	}
	var project string
	if err = db.QueryRow(`SELECT project FROM v_burn_usage_rated WHERE source_id = 'source'`).Scan(&project); err != nil || project != "Child" {
		t.Fatalf("view: %q, %v", project, err)
	}
	for _, handler := range []func(*httptest.ResponseRecorder){
		func(res *httptest.ResponseRecorder) { api.Cwds(res, httptest.NewRequest("GET", "/api/cwds", nil)) },
		func(res *httptest.ResponseRecorder) {
			api.Ledger(res, httptest.NewRequest("GET", "/api/ledger?project=Child", nil))
		},
	} {
		res := httptest.NewRecorder()
		handler(res)
		var rows []map[string]any
		if res.Code != 200 {
			t.Fatal(res.Body.String())
		}
		if err := json.Unmarshal(res.Body.Bytes(), &rows); err != nil {
			t.Fatal(err)
		}
		if len(rows) != 1 || rows[0]["project"] != "Child" {
			t.Fatalf("unexpected resolved rows: %s", res.Body.String())
		}
	}
	save(`{"host_id":"host","cwd":"/work/client/app","project":""}`)
	if err = db.QueryRow(`SELECT project FROM v_burn_usage_rated WHERE source_id='source'`).Scan(&project); err != nil || project != "Parent" {
		t.Fatalf("fallback: %q %v", project, err)
	}
	res := httptest.NewRecorder()
	api.DirectoryRules(res, httptest.NewRequest("GET", "/api/directory-rules", nil))
	var rules []map[string]any
	if err = json.Unmarshal(res.Body.Bytes(), &rules); err != nil || res.Code != 200 || len(rules) != 3 {
		t.Fatalf("rules without usage: %s %v", res.Body.String(), err)
	}
}
