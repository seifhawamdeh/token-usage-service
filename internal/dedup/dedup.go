// Package dedup flags snapshots that likely hold the same provider session
// (copied or exported files). Groups are review hints: usage totals include
// every snapshot.
package dedup

import (
	"strings"

	"github.com/seif/token-usage-service/internal/model"
)

const confidenceProviderSessionID = 0.95

// Detect groups snapshots with the same vendor and non-empty
// provider_session_id. Overlapping activity in one directory is not evidence
// of duplication: parallel sessions are normal and each has its own usage.
//
// Subagents write their own transcript under the parent's session ID, so they
// are only grouped with copies of that same transcript (see threadKey).
//
// Within a group, the canonical snapshot is the one with the highest token
// total, tie-broken by the latest last_event_at.
func Detect(snaps []model.BurnSnapshot) []model.DuplicateGroup {
	type key struct{ vendor, sessionID, thread string }
	buckets := make(map[key][]model.BurnSnapshot)
	for _, s := range snaps {
		if s.ProviderSessionID == "" {
			continue
		}
		k := key{s.Vendor, s.ProviderSessionID, threadKey(s)}
		buckets[k] = append(buckets[k], s)
	}

	var groups []model.DuplicateGroup
	for _, members := range buckets {
		if len(members) < 2 {
			continue
		}
		groups = append(groups, buildGroup("provider_session_id", confidenceProviderSessionID, members))
	}
	return groups
}

// threadKey separates transcripts that share a session ID but record different
// threads. Claude Code subagents live in a "subagents" directory; every Codex
// rollout file name carries its own thread ID. Other sources return "".
// Paths may come from any OS, so both separators are handled.
func threadKey(s model.BurnSnapshot) string {
	path := strings.ReplaceAll(s.SourcePath, "\\", "/")
	if s.Vendor == "codex" || strings.Contains(path, "/subagents/") {
		return path[strings.LastIndex(path, "/")+1:]
	}
	return ""
}

func buildGroup(basis string, confidence float64, members []model.BurnSnapshot) model.DuplicateGroup {
	ids := make([]string, len(members))
	canonical := members[0]
	for i, m := range members {
		ids[i] = m.SourceID
		if better(m, canonical) {
			canonical = m
		}
	}
	return model.DuplicateGroup{
		Basis:             basis,
		Confidence:        confidence,
		CanonicalSourceID: canonical.SourceID,
		SourceIDs:         ids,
	}
}

// better reports whether a is a stronger canonical candidate than b: more
// complete token total wins, ties broken by the more recent last_event_at.
func better(a, b model.BurnSnapshot) bool {
	at, bt := tokenTotal(a), tokenTotal(b)
	if at != bt {
		return at > bt
	}
	ae, be := a.LastEventAt, b.LastEventAt
	if ae == nil {
		return false
	}
	if be == nil {
		return true
	}
	return ae.After(*be)
}

func tokenTotal(s model.BurnSnapshot) int64 {
	if s.Tokens.Total == nil {
		return -1
	}
	return *s.Tokens.Total
}
