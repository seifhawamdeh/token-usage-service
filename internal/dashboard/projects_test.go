package dashboard

import (
	"database/sql"
	"encoding/json"
	_ "github.com/jackc/pgx/v5/stdlib"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestSaveProjectRejectsInvalidNamesBeforeDatabaseAccess(t *testing.T) {
	for _, body := range []string{
		`{`,
		`{"name":""}`,
		`{"name":"   "}`,
		`{"name":" (unmapped) "}`,
	} {
		t.Run(body, func(t *testing.T) {
			api := &API{}
			response := httptest.NewRecorder()
			api.SaveProject(response, httptest.NewRequest("POST", "/api/projects", strings.NewReader(body)))
			if response.Code != 400 {
				t.Fatalf("status = %d, want 400", response.Code)
			}
		})
	}
}

// Use a dedicated disposable database: this test creates its own schema.
func TestProjectCatalogPersistence(t *testing.T) {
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
	_, err = db.Exec(`CREATE SCHEMA project_catalog_test;
		SET search_path TO project_catalog_test;
		CREATE TABLE project_remotes (remote_url text PRIMARY KEY, project text);
		CREATE TABLE project_cwds (host_id text, cwd text, project text);
		CREATE TABLE v_burn_usage_rated (source_id text, project text);
		INSERT INTO project_remotes VALUES ('remote', 'Existing');
		INSERT INTO project_cwds VALUES ('host', '/work', 'Existing');`)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Exec(`DROP SCHEMA project_catalog_test CASCADE`)
	migration, err := os.ReadFile("../sink/postgres/migrations/015_project_catalog.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(string(migration)); err != nil {
		t.Fatal(err)
	}
	api := &API{DB: db}
	post := func(body string, want int) {
		t.Helper()
		response := httptest.NewRecorder()
		api.SaveProject(response, httptest.NewRequest("POST", "/api/projects", strings.NewReader(body)))
		if response.Code != want {
			t.Fatalf("status %d, want %d: %s", response.Code, want, response.Body.String())
		}
	}
	post(`{"name":" New project "}`, 200)
	post(`{"name":"New project"}`, 409)
	post(`{"name":"Renamed","previous":"Existing"}`, 200)
	post(`{"name":"New project","previous":"Renamed"}`, 409)
	var count int
	if err = db.QueryRow(`SELECT count(*) FROM (
		SELECT project FROM project_remotes WHERE project = 'Renamed'
		UNION ALL SELECT project FROM project_cwds WHERE project = 'Renamed'
	) m`).Scan(&count); err != nil || count != 2 {
		t.Fatalf("renamed mappings = %d, err = %v", count, err)
	}
	response := httptest.NewRecorder()
	api.Projects(response, httptest.NewRequest("GET", "/api/projects", nil))
	if response.Code != 200 {
		t.Fatal(response.Body.String())
	}
	var projects []struct {
		Project string `json:"project"`
		Sources int    `json:"sources"`
	}
	if err = json.Unmarshal(response.Body.Bytes(), &projects); err != nil {
		t.Fatal(err)
	}
	if len(projects) != 2 || projects[0].Project != "New project" || projects[1].Project != "Renamed" || projects[0].Sources != 0 {
		t.Fatalf("unexpected catalog: %+v", projects)
	}
}
