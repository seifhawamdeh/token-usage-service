// Command parseworkstyle parses raw_workstyle_logs rows (staged as-is by
// cmd/loadworkstyle) into typed tables per source_kind. Idempotent: each
// parsed row is tied to its raw row via a unique raw_id, and raw rows are
// marked parsed_at once processed so re-runs only touch new rows.
package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/joho/godotenv"
)

type rawRow struct {
	id         int64
	hostID     string
	sourceKind string
	sourcePath string
	raw        []byte
}

func main() {
	_ = godotenv.Load()
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		fmt.Fprintln(os.Stderr, "usage: DATABASE_URL=... parseworkstyle")
		os.Exit(2)
	}

	db, err := sql.Open("pgx", dbURL)
	if err != nil {
		fmt.Fprintf(os.Stderr, "open db: %v\n", err)
		os.Exit(3)
	}
	defer db.Close()

	ctx := context.Background()
	parsed, skipped, errCount := 0, 0, 0

	for {
		rows, err := fetchBatch(ctx, db, 500)
		if err != nil {
			fmt.Fprintf(os.Stderr, "fetch batch: %v\n", err)
			os.Exit(3)
		}
		if len(rows) == 0 {
			break
		}

		batchErrors := 0
		for _, r := range rows {
			ok, err := parseRow(ctx, db, r)
			if err != nil {
				fmt.Fprintf(os.Stderr, "row %d (%s): %v\n", r.id, r.sourceKind, err)
				errCount++
				batchErrors++
				continue
			}
			if ok {
				parsed++
			} else {
				skipped++
			}
			if _, err := db.ExecContext(ctx, `UPDATE raw_workstyle_logs SET parsed_at = now() WHERE id = $1`, r.id); err != nil {
				fmt.Fprintf(os.Stderr, "mark parsed %d: %v\n", r.id, err)
				errCount++
				batchErrors++
			}
		}
		if batchErrors == len(rows) {
			fmt.Fprintln(os.Stderr, "aborting: entire batch failed, would loop forever on unparsed rows")
			break
		}
	}

	fmt.Printf("parsed=%d skipped=%d errors=%d\n", parsed, skipped, errCount)
	if errCount > 0 {
		os.Exit(1)
	}
}

func fetchBatch(ctx context.Context, db *sql.DB, limit int) ([]rawRow, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT id, host_id, source_kind, source_path, raw
		FROM raw_workstyle_logs
		WHERE parsed_at IS NULL
		ORDER BY id
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []rawRow
	for rows.Next() {
		var r rawRow
		if err := rows.Scan(&r.id, &r.hostID, &r.sourceKind, &r.sourcePath, &r.raw); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// parseRow returns (true, nil) if it inserted a structured row, (false, nil)
// if the row was recognized but had nothing usable to insert, and a non-nil
// error only for unexpected failures (bad JSON, DB errors).
func parseRow(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	switch r.sourceKind {
	case "claude_history":
		return parseClaudeHistory(ctx, db, r)
	case "codex_history":
		return parseCodexHistory(ctx, db, r)
	case "codex_session_index":
		return parseCodexSessionIndex(ctx, db, r)
	case "claude_caveman_history":
		return parseCavemanHistory(ctx, db, r)
	case "claude_job_timeline":
		return parseJobTimeline(ctx, db, r)
	default:
		return false, nil
	}
}

func parseClaudeHistory(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	var v struct {
		Display   string `json:"display"`
		Timestamp int64  `json:"timestamp"`
		Project   string `json:"project"`
		SessionID string `json:"sessionId"`
	}
	if err := json.Unmarshal(r.raw, &v); err != nil {
		return false, err
	}
	if v.Display == "" || v.Timestamp == 0 {
		return false, nil
	}
	occurredAt := time.UnixMilli(v.Timestamp).UTC()
	_, err := db.ExecContext(ctx, `
		INSERT INTO workstyle_command_history (raw_id, host_id, session_id, project, display, occurred_at)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (raw_id) DO NOTHING
	`, r.id, r.hostID, nullIfEmpty(v.SessionID), nullIfEmpty(v.Project), v.Display, occurredAt)
	return err == nil, err
}

func parseCodexHistory(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	var v struct {
		SessionID string `json:"session_id"`
		TS        int64  `json:"ts"`
		Text      string `json:"text"`
	}
	if err := json.Unmarshal(r.raw, &v); err != nil {
		return false, err
	}
	if v.Text == "" || v.TS == 0 {
		return false, nil
	}
	occurredAt := time.Unix(v.TS, 0).UTC()
	_, err := db.ExecContext(ctx, `
		INSERT INTO workstyle_prompt_history (raw_id, host_id, session_id, occurred_at, text)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (raw_id) DO NOTHING
	`, r.id, r.hostID, nullIfEmpty(v.SessionID), occurredAt, v.Text)
	return err == nil, err
}

func parseCodexSessionIndex(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	var v struct {
		ID         string `json:"id"`
		ThreadName string `json:"thread_name"`
		UpdatedAt  string `json:"updated_at"`
	}
	if err := json.Unmarshal(r.raw, &v); err != nil {
		return false, err
	}
	if v.ID == "" {
		return false, nil
	}
	var updatedAt sql.NullTime
	if v.UpdatedAt != "" {
		if t, err := time.Parse(time.RFC3339, v.UpdatedAt); err == nil {
			updatedAt = sql.NullTime{Time: t, Valid: true}
		}
	}
	_, err := db.ExecContext(ctx, `
		INSERT INTO workstyle_session_index (raw_id, host_id, session_id, thread_name, updated_at)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (host_id, session_id) DO UPDATE SET
			raw_id = EXCLUDED.raw_id,
			thread_name = EXCLUDED.thread_name,
			updated_at = EXCLUDED.updated_at
		WHERE EXCLUDED.updated_at IS NULL
			OR workstyle_session_index.updated_at IS NULL
			OR EXCLUDED.updated_at >= workstyle_session_index.updated_at
	`, r.id, r.hostID, v.ID, nullIfEmpty(v.ThreadName), updatedAt)
	return err == nil, err
}

func parseCavemanHistory(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	var v struct {
		TS             int64   `json:"ts"`
		SessionID      string  `json:"session_id"`
		Mode           string  `json:"mode"`
		Model          string  `json:"model"`
		OutputTokens   int64   `json:"output_tokens"`
		EstSavedTokens int64   `json:"est_saved_tokens"`
		EstSavedUSD    float64 `json:"est_saved_usd"`
	}
	if err := json.Unmarshal(r.raw, &v); err != nil {
		return false, err
	}
	if v.TS == 0 {
		return false, nil
	}
	occurredAt := time.UnixMilli(v.TS).UTC()
	_, err := db.ExecContext(ctx, `
		INSERT INTO workstyle_caveman_savings
			(raw_id, host_id, session_id, occurred_at, mode, model, output_tokens, est_saved_tokens, est_saved_usd)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT (raw_id) DO NOTHING
	`, r.id, r.hostID, nullIfEmpty(v.SessionID), occurredAt, nullIfEmpty(v.Mode), nullIfEmpty(v.Model),
		v.OutputTokens, v.EstSavedTokens, v.EstSavedUSD)
	return err == nil, err
}

func parseJobTimeline(ctx context.Context, db *sql.DB, r rawRow) (bool, error) {
	var v struct {
		At     string `json:"at"`
		State  string `json:"state"`
		Detail string `json:"detail"`
		Text   string `json:"text"`
	}
	if err := json.Unmarshal(r.raw, &v); err != nil {
		return false, err
	}
	if v.At == "" {
		return false, nil
	}
	occurredAt, err := time.Parse(time.RFC3339, v.At)
	if err != nil {
		return false, nil
	}
	jobID := filepath.Base(filepath.Dir(r.sourcePath))
	_, err = db.ExecContext(ctx, `
		INSERT INTO workstyle_job_events (raw_id, host_id, job_id, occurred_at, state, detail, text)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (raw_id) DO NOTHING
	`, r.id, r.hostID, jobID, occurredAt, nullIfEmpty(v.State), nullIfEmpty(v.Detail), nullIfEmpty(v.Text))
	return err == nil, err
}

func nullIfEmpty(s string) sql.NullString {
	if s == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}
