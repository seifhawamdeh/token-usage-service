package dedup

import (
	"testing"
	"time"

	"github.com/seif/token-usage-service/internal/model"
)

func ptr(v int64) *int64 { return &v }

func at(s string) *time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return &t
}

func TestDetect_ProviderSessionID(t *testing.T) {
	snaps := []model.BurnSnapshot{
		{SourceID: "a", Vendor: "claude-code", ProviderSessionID: "sess-1", Tokens: model.Tokens{Total: ptr(100)}},
		{SourceID: "b", Vendor: "claude-code", ProviderSessionID: "sess-1", Tokens: model.Tokens{Total: ptr(140)}},
		{SourceID: "c", Vendor: "claude-code", ProviderSessionID: "sess-2", Tokens: model.Tokens{Total: ptr(10)}},
	}
	groups := Detect(snaps)
	if len(groups) != 1 {
		t.Fatalf("groups=%d want 1", len(groups))
	}
	g := groups[0]
	if g.Basis != "provider_session_id" {
		t.Fatalf("basis=%s", g.Basis)
	}
	if g.CanonicalSourceID != "b" {
		t.Fatalf("canonical=%s want b (highest tokens)", g.CanonicalSourceID)
	}
	if len(g.SourceIDs) != 2 {
		t.Fatalf("members=%v", g.SourceIDs)
	}
}

func TestDetect_ParallelSessionsNotDuplicates(t *testing.T) {
	window := func(id, vendor, session string) model.BurnSnapshot {
		return model.BurnSnapshot{
			SourceID: id, HostID: "host1", Vendor: vendor, SourcePath: "/" + id, ProviderSessionID: session,
			CWD: "/repo", StartedAt: at("2026-01-01T10:00:00Z"), LastEventAt: at("2026-01-01T10:20:00Z"),
		}
	}
	groups := Detect([]model.BurnSnapshot{
		window("a", "claude-code", "sess-1"),
		window("b", "claude-code", "sess-2"),
		window("c", "codex", "sess-3"),
		window("d", "cursor-usage", ""),
		window("e", "cursor-usage", ""),
	})
	if len(groups) != 0 {
		t.Fatalf("groups=%+v want none", groups)
	}
}

func TestDetect_SubagentsSharingSessionID(t *testing.T) {
	snap := func(id, vendor, path string) model.BurnSnapshot {
		return model.BurnSnapshot{SourceID: id, Vendor: vendor, SourcePath: path, ProviderSessionID: "sess-1"}
	}
	tests := []struct {
		name  string
		snaps []model.BurnSnapshot
		want  int
	}{
		{"claude parent and subagents", []model.BurnSnapshot{
			snap("a", "claude-code", "/p/sess-1.jsonl"),
			snap("b", "claude-code", "/p/sess-1/subagents/agent-1.jsonl"),
			snap("c", "claude-code", "/p/sess-1/subagents/agent-2.jsonl"),
		}, 0},
		{"windows paths", []model.BurnSnapshot{
			snap("a", "claude-code", `C:\p\sess-1.jsonl`),
			snap("b", "claude-code", `C:\p\sess-1\subagents\agent-1.jsonl`),
		}, 0},
		{"codex parent and spawned thread", []model.BurnSnapshot{
			snap("a", "codex", "/s/rollout-1.jsonl"),
			snap("b", "codex", "/s/rollout-2.jsonl"),
		}, 0},
		{"copied subagent transcript", []model.BurnSnapshot{
			snap("a", "claude-code", "/p/sess-1/subagents/agent-1.jsonl"),
			snap("b", "claude-code", "/backup/sess-1/subagents/agent-1.jsonl"),
		}, 1},
		{"copied codex rollout", []model.BurnSnapshot{
			snap("a", "codex", "/s/rollout-1.jsonl"),
			snap("b", "codex", "/backup/rollout-1.jsonl"),
		}, 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if groups := Detect(tt.snaps); len(groups) != tt.want {
				t.Fatalf("groups=%+v want %d", groups, tt.want)
			}
		})
	}
}
