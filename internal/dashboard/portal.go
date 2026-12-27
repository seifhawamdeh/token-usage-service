package dashboard

import (
	"compress/gzip"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"
)

// Endpoints behind the portal. It loads every session once and does date
// filtering, grouping and what-if maths in the browser.

type sessionRow struct {
	ID           string   `json:"id"`
	Machine      string   `json:"machine"`
	Vendor       string   `json:"vendor"`
	Provider     string   `json:"provider"`
	Model        string   `json:"model"`
	PriceKey     string   `json:"price_key"`
	Models       int      `json:"models"`
	Project      string   `json:"project"`
	Title        string   `json:"title"`
	Cwd          string   `json:"cwd"`
	Remote       string   `json:"remote"`
	Path         string   `json:"path"`
	Billing      string   `json:"billing"`
	Started      int64    `json:"started"`
	Last         int64    `json:"last"`
	Input        int64    `json:"input"`
	Output       int64    `json:"output"`
	CacheRead    int64    `json:"cache_read"`
	CacheWrite   int64    `json:"cache_write"`
	CacheWrite1h int64    `json:"cache_write_1h"`
	Reasoning    int64    `json:"reasoning"`
	Total        int64    `json:"total"`
	Cost         *float64 `json:"cost"`
	ProviderCost *float64 `json:"provider_cost"`
}

// Sessions returns every usage source with its rated cost, oldest first.
// cost is null when the model has no price.
func (a *API) Sessions(w http.ResponseWriter, r *http.Request) {
	rows, err := a.DB.QueryContext(r.Context(), `
		SELECT v.source_id, v.host_id, v.vendor, COALESCE(v.model_provider, ''), COALESCE(v.model, ''),
			COALESCE(v.rate_model_key, ''), COALESCE(cardinality(v.models), 0), COALESCE(v.project, ''),
			COALESCE(NULLIF(v.usage_detail->>'ai_title', ''), NULLIF(v.usage_detail->>'title', ''),
				NULLIF(v.usage_detail->>'job_name', ''), NULLIF(i.thread_name, ''), ''),
			COALESCE(v.cwd, ''), COALESCE(v.remote_url, ''), v.source_path, COALESCE(v.billing_regime, ''),
			extract(epoch FROM COALESCE(v.started_at, v.last_event_at, v.ingested_at))::bigint,
			extract(epoch FROM COALESCE(v.last_event_at, v.started_at, v.ingested_at))::bigint AS last_epoch,
			COALESCE(v.tokens_input, 0), COALESCE(v.tokens_output, 0), COALESCE(v.tokens_cache_read, 0),
			COALESCE(v.tokens_cache_write, COALESCE(v.tokens_cache_write_5m, 0) + COALESCE(v.tokens_cache_write_1h, 0)),
			COALESCE(v.tokens_cache_write_1h, 0), COALESCE(v.tokens_reasoning, 0),
			COALESCE(v.tokens_total, COALESCE(v.tokens_input, 0) + COALESCE(v.tokens_output, 0)
				+ COALESCE(v.tokens_cache_read, 0) + COALESCE(v.tokens_cache_write, 0)
				-- These report reasoning apart from output.
				+ CASE WHEN v.vendor IN ('gemini', 'antigravity', 'opencode') THEN COALESCE(v.tokens_reasoning, 0) ELSE 0 END),
			v.rated_cost_usd::float8, v.provider_cost::float8
		FROM v_burn_usage_rated v
		LEFT JOIN workstyle_session_index i ON i.host_id = v.host_id AND i.session_id = v.provider_session_id
		ORDER BY last_epoch, v.source_id`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	sessions := []sessionRow{}
	for rows.Next() {
		var s sessionRow
		if err := rows.Scan(&s.ID, &s.Machine, &s.Vendor, &s.Provider, &s.Model, &s.PriceKey, &s.Models, &s.Project,
			&s.Title, &s.Cwd, &s.Remote, &s.Path, &s.Billing, &s.Started, &s.Last, &s.Input, &s.Output, &s.CacheRead,
			&s.CacheWrite, &s.CacheWrite1h, &s.Reasoning, &s.Total, &s.Cost, &s.ProviderCost); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		sessions = append(sessions, s)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	body := map[string]any{"day_offset_seconds": int(a.DayOffset.Seconds()), "sessions": sessions}
	if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		writeJSON(w, 200, body)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Encoding", "gzip")
	w.Header().Set("Vary", "Accept-Encoding")
	gz := gzip.NewWriter(w)
	defer gz.Close()
	_ = json.NewEncoder(gz).Encode(body)
}

type price struct {
	Model        string   `json:"model"`
	Provider     string   `json:"provider"`
	From         string   `json:"from"` // YYYY-MM-DD, empty for all usage
	Input        *float64 `json:"input"`
	Output       *float64 `json:"output"`
	CacheRead    *float64 `json:"cache_read"`
	CacheWrite   *float64 `json:"cache_write"`
	CacheWrite1h *float64 `json:"cache_write_1h"`
	Reasoning    *float64 `json:"reasoning"`
	Manual       bool     `json:"manual"`
}

// Prices lists every manual price and the current built-in price per model.
func (a *API) Prices(w http.ResponseWriter, r *http.Request) {
	rows, err := a.DB.QueryContext(r.Context(), `
		SELECT model_key, COALESCE(provider, ''),
			CASE WHEN effective_from <= TIMESTAMPTZ '1970-01-01 00:00:00+00' THEN ''
				ELSE to_char(effective_from AT TIME ZONE 'UTC', 'YYYY-MM-DD') END,
			input_usd_per_mtok::float8, output_usd_per_mtok::float8, cache_read_usd_per_mtok::float8,
			COALESCE(cache_write_5m_usd_per_mtok, cache_write_usd_per_mtok)::float8,
			cache_write_1h_usd_per_mtok::float8, reasoning_usd_per_mtok::float8, manual
		FROM (
			SELECT *, row_number() OVER (PARTITION BY model_key, manual ORDER BY effective_from DESC) AS newest
			FROM v_model_costs
			WHERE manual OR (effective_from <= now() AND input_usd_per_mtok IS NOT NULL)
		) p
		WHERE manual OR newest = 1
		ORDER BY model_key, manual DESC, effective_from DESC`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	out := []price{}
	for rows.Next() {
		var p price
		if err := rows.Scan(&p.Model, &p.Provider, &p.From, &p.Input, &p.Output, &p.CacheRead, &p.CacheWrite,
			&p.CacheWrite1h, &p.Reasoning, &p.Manual); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, out)
}

func priceDate(s string) (time.Time, error) {
	if s == "" {
		return time.Unix(0, 0).UTC(), nil
	}
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		return t, fmt.Errorf("use a date like 2026-01-31")
	}
	return t, nil
}

// SavePrice adds or replaces a manual price. A model name that is an alias in
// the catalog is saved under the name it is rated by.
func (a *API) SavePrice(w http.ResponseWriter, r *http.Request) {
	var p price
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		writeErr(w, 400, "invalid price request")
		return
	}
	p.Model = strings.TrimSpace(p.Model)
	if p.Model == "" {
		writeErr(w, 400, "enter a model name")
		return
	}
	if p.Input == nil || p.Output == nil {
		writeErr(w, 400, "enter an input and an output price")
		return
	}
	for _, v := range []*float64{p.Input, p.Output, p.CacheRead, p.CacheWrite, p.CacheWrite1h, p.Reasoning} {
		if v != nil && (math.IsNaN(*v) || *v < 0 || *v > 999999) {
			writeErr(w, 400, "prices must be between 0 and 999,999 USD per million tokens")
			return
		}
	}
	from, err := priceDate(p.From)
	if err != nil {
		writeErr(w, 400, err.Error())
		return
	}
	_, err = a.DB.ExecContext(r.Context(), `
		INSERT INTO manual_model_costs (model_key, effective_from, input_usd_per_mtok, output_usd_per_mtok,
			cache_read_usd_per_mtok, cache_write_5m_usd_per_mtok, cache_write_1h_usd_per_mtok, reasoning_usd_per_mtok)
		VALUES (COALESCE((SELECT model_key FROM model_cost_aliases WHERE alias = $1), $1), $2, $3, $4, $5, $6, $7, COALESCE($8::numeric, 0))
		ON CONFLICT (model_key, effective_from) DO UPDATE SET
			input_usd_per_mtok = EXCLUDED.input_usd_per_mtok,
			output_usd_per_mtok = EXCLUDED.output_usd_per_mtok,
			cache_read_usd_per_mtok = EXCLUDED.cache_read_usd_per_mtok,
			cache_write_5m_usd_per_mtok = EXCLUDED.cache_write_5m_usd_per_mtok,
			cache_write_1h_usd_per_mtok = EXCLUDED.cache_write_1h_usd_per_mtok,
			reasoning_usd_per_mtok = EXCLUDED.reasoning_usd_per_mtok,
			updated_at = now()`,
		p.Model, from, p.Input, p.Output, p.CacheRead, p.CacheWrite, p.CacheWrite1h, p.Reasoning)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

// DeletePrice removes one manual price; built-in prices cannot be removed.
func (a *API) DeletePrice(w http.ResponseWriter, r *http.Request) {
	from, err := priceDate(r.URL.Query().Get("from"))
	if err != nil {
		writeErr(w, 400, err.Error())
		return
	}
	res, err := a.DB.ExecContext(r.Context(), `DELETE FROM manual_model_costs WHERE model_key = $1 AND effective_from = $2`,
		r.URL.Query().Get("model"), from)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		writeErr(w, 404, "no manual price found for that model and date")
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

// Settings returns reviewed inbox items and monthly plan prices.
func (a *API) Settings(w http.ResponseWriter, r *http.Request) {
	rows, err := a.DB.QueryContext(r.Context(), `
		SELECT item_key, NULL::float8 FROM inbox_reviews
		UNION ALL SELECT vendor, monthly_usd::float8 FROM vendor_plans`)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	defer rows.Close()
	reviewed, plans := []string{}, map[string]float64{}
	for rows.Next() {
		var key string
		var usd sql.NullFloat64
		if err := rows.Scan(&key, &usd); err != nil {
			writeErr(w, 500, err.Error())
			return
		}
		if usd.Valid {
			plans[key] = usd.Float64
		} else {
			reviewed = append(reviewed, key)
		}
	}
	if err := rows.Err(); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"reviewed": reviewed, "plans": plans})
}

// SaveReview marks an inbox item as reviewed, or puts it back.
func (a *API) SaveReview(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Key      string `json:"key"`
		Reviewed bool   `json:"reviewed"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Key == "" {
		writeErr(w, 400, "invalid review request")
		return
	}
	query := `DELETE FROM inbox_reviews WHERE item_key = $1`
	if req.Reviewed {
		query = `INSERT INTO inbox_reviews (item_key) VALUES ($1) ON CONFLICT DO NOTHING`
	}
	if _, err := a.DB.ExecContext(r.Context(), query, req.Key); err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

// SavePlan sets a tool's monthly subscription price. Zero removes it.
func (a *API) SavePlan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Vendor     string  `json:"vendor"`
		MonthlyUSD float64 `json:"monthly_usd"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Vendor == "" {
		writeErr(w, 400, "invalid plan request")
		return
	}
	if req.MonthlyUSD < 0 || req.MonthlyUSD >= 1e6 {
		writeErr(w, 400, "enter a monthly price between 0 and 999,999 USD")
		return
	}
	var err error
	if req.MonthlyUSD < 0.01 {
		_, err = a.DB.ExecContext(r.Context(), `DELETE FROM vendor_plans WHERE vendor = $1`, req.Vendor)
	} else {
		_, err = a.DB.ExecContext(r.Context(), `
			INSERT INTO vendor_plans (vendor, monthly_usd) VALUES ($1, $2)
			ON CONFLICT (vendor) DO UPDATE SET monthly_usd = EXCLUDED.monthly_usd`, req.Vendor, req.MonthlyUSD)
	}
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

// TerseSavings totals the estimated savings of terse replies in a period.
func (a *API) TerseSavings(w http.ResponseWriter, r *http.Request) {
	var replies, tokens int64
	var usd float64
	err := a.DB.QueryRowContext(r.Context(), `
		SELECT count(*), COALESCE(sum(est_saved_tokens), 0)::bigint, COALESCE(sum(est_saved_usd), 0)::float8
		FROM workstyle_caveman_savings
		WHERE ($1 = '' OR host_id = $1)
		  AND ($2::bigint = 0 OR occurred_at >= to_timestamp($2::bigint))
		  AND ($3::bigint = 0 OR occurred_at < to_timestamp($3::bigint))`,
		r.URL.Query().Get("machine"), queryEpoch(r, "from"), queryEpoch(r, "to")).Scan(&replies, &tokens, &usd)
	if err != nil {
		writeErr(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"replies": replies, "tokens": tokens, "usd": usd})
}
