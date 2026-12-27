package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/seif/token-usage-service/internal/adapter"
	"github.com/seif/token-usage-service/internal/adapter/antigravity"
	"github.com/seif/token-usage-service/internal/adapter/claudecode"
	"github.com/seif/token-usage-service/internal/adapter/codex"
	"github.com/seif/token-usage-service/internal/adapter/cursor"
	"github.com/seif/token-usage-service/internal/adapter/cursorusage"
	"github.com/seif/token-usage-service/internal/adapter/gemini"
	"github.com/seif/token-usage-service/internal/adapter/githubcopilot"
	"github.com/seif/token-usage-service/internal/adapter/opencode"
	"github.com/seif/token-usage-service/internal/config"
	"github.com/seif/token-usage-service/internal/pipeline"
	"github.com/seif/token-usage-service/internal/sink/postgres"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	cmd := os.Args[1]
	force := hasFlag("--force")

	cfg, err := config.Load(".env")
	if err != nil {
		fmt.Fprintf(os.Stderr, "config: %v\n", err)
		os.Exit(2)
	}

	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))

	ctx := context.Background()

	switch cmd {
	case "migrate":
		if cfg.Sink != "postgres" {
			fmt.Fprintln(os.Stderr, "migrate only supported for SINK=postgres")
			os.Exit(2)
		}
		s, err := postgres.Open(cfg.DatabaseURL)
		if err != nil {
			fmt.Fprintf(os.Stderr, "postgres: %v\n", err)
			os.Exit(3)
		}
		defer s.Close()
		if err := s.Migrate(ctx); err != nil {
			fmt.Fprintf(os.Stderr, "migrate: %v\n", err)
			os.Exit(3)
		}
		fmt.Println("migrate: ok")
	case "validate-config":
		fmt.Printf("host_id=%s sink=%s vendors=%s\n", cfg.HostID, cfg.Sink, strings.Join(cfg.EnabledVendors, ","))
		if cfg.Sink == "postgres" {
			s, err := postgres.Open(cfg.DatabaseURL)
			if err != nil {
				fmt.Fprintf(os.Stderr, "postgres: %v\n", err)
				os.Exit(3)
			}
			_ = s.Close()
			fmt.Println("postgres: reachable")
		}
		fmt.Println("validate-config: ok")
	case "ingest", "run", "--once":
		if cmd == "--once" {
			// allow `ingest --once` style when binary is named ingest; here subcommand is first arg
		}
		adapters, err := buildAdapters(cfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "adapters: %v\n", err)
			os.Exit(2)
		}
		if cfg.Sink != "postgres" {
			fmt.Fprintf(os.Stderr, "unsupported sink %q (v1: postgres only)\n", cfg.Sink)
			os.Exit(2)
		}
		s, err := postgres.Open(cfg.DatabaseURL)
		if err != nil {
			fmt.Fprintf(os.Stderr, "postgres: %v\n", err)
			os.Exit(3)
		}
		defer s.Close()

		if cfg.OldHostID != "" {
			n, err := s.RenameHost(ctx, cfg.OldHostID, cfg.HostID)
			if err != nil {
				fmt.Fprintf(os.Stderr, "rename host: %v\n", err)
				os.Exit(3)
			}
			if n > 0 {
				log.Info("renamed host", "sources", n, "to", cfg.HostID)
			}
		}
		if err := renameSecondProfile(ctx, cfg, s, log); err != nil {
			fmt.Fprintf(os.Stderr, "rename vendor: %v\n", err)
			os.Exit(3)
		}

		r := &pipeline.Runner{
			HostID:   cfg.HostID,
			Adapters: adapters,
			Sink:     s,
			Force:    force,
			Log:      log,
		}
		sum, err := r.Run(ctx)
		if err != nil {
			fmt.Fprintf(os.Stderr, "ingest failed: %v\n", err)
			os.Exit(3)
		}
		fmt.Printf("scanned=%d unchanged_skipped=%d parsed=%d upserted=%d skipped=%d deferred=%d errors=%d path_remotes=%d duplicate_groups=%d\n",
			sum.Scanned, sum.UnchangedSkipped, sum.Parsed, sum.Upserted, sum.Skipped, sum.Deferred, sum.Errors, sum.PathRemotesUpsert, sum.DuplicateGroups)
		// Per-source errors still exit 0 (PRD)
		os.Exit(0)
	case "help", "-h", "--help":
		usage()
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n", cmd)
		usage()
		os.Exit(2)
	}
}

const secondProfile = "claude-code-2"

var knownVendors = []string{"claude-code", secondProfile, "codex", "opencode", "github-copilot", "gemini", "antigravity", "cursor", "cursor-usage"}

// renameSecondProfile moves this machine's rows from CLAUDE_2_OLD_NAME to
// claude-code-2. It must run before the sources are read: the vendor is part of
// source_id, so they would otherwise be stored a second time.
func renameSecondProfile(ctx context.Context, cfg *config.Config, s *postgres.Sink, log *slog.Logger) error {
	old := cfg.Claude2OldName
	if old == "" || !slices.Contains(cfg.EnabledVendors, secondProfile) {
		return nil
	}
	if slices.Contains(knownVendors, old) {
		return fmt.Errorf("CLAUDE_2_OLD_NAME must not be a built-in vendor name")
	}
	n, err := s.RenameVendor(ctx, cfg.HostID, old, secondProfile)
	if err == nil && n > 0 {
		log.Info("renamed vendor", "sources", n, "to", secondProfile)
	}
	return err
}

func buildAdapters(cfg *config.Config) ([]adapter.VendorAdapter, error) {
	var out []adapter.VendorAdapter
	for _, name := range cfg.EnabledVendors {
		switch name {
		case "claude-code":
			out = append(out, claudecode.New(cfg.ClaudeProjectsRoot, cfg.ClaudeJobsRoot))
		case secondProfile:
			out = append(out, claudecode.NewForVendor(secondProfile, cfg.Claude2Home))
		case "codex":
			out = append(out, codex.New(cfg.CodexRoot))
		case "opencode":
			out = append(out, opencode.New(cfg.OpenCodeDBPath))
		case "github-copilot":
			out = append(out, githubcopilot.New(cfg.CopilotDBPath, time.Time{}, cfg.CopilotForceLegacy))
		case "gemini":
			out = append(out, gemini.New(cfg.GeminiTmpRoot))
		case "antigravity":
			out = append(out, antigravity.New(cfg.AntigravityRoot))
		case "cursor":
			out = append(out, cursor.New(cfg.CursorStateDB))
		case "cursor-usage":
			out = append(out, cursorusage.New(cfg.CursorUsageReportsDir))
		default:
			// Skip instead of failing so a stale binary still ingests the vendors it knows.
			fmt.Fprintf(os.Stderr, "warning: skipping unknown adapter %q (known: %s)\n", name, strings.Join(knownVendors, ", "))
		}
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no known adapters in ENABLED_VENDORS %v", cfg.EnabledVendors)
	}
	return out, nil
}

func hasFlag(name string) bool {
	for _, a := range os.Args[2:] {
		if a == name {
			return true
		}
	}
	return false
}

func usage() {
	fmt.Fprintf(os.Stderr, `token-usage-service ingest CLI

Usage:
  go run ./cmd/ingest migrate
  go run ./cmd/ingest validate-config
  go run ./cmd/ingest ingest [--force]

Environment: load from .env (see .env.example)
`)
}
