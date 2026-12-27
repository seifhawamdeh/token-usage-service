package gemini

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/seif/token-usage-service/internal/model"
)

func TestParseKeepsInputFreshOnly(t *testing.T) {
	first := `{"type":"gemini","model":"m","tokens":{"input":100,"output":10,"cached":80,"thoughts":5,"total":115}}`
	second := `{"type":"gemini","model":"m","tokens":{"input":50,"output":1,"cached":0,"thoughts":0,"total":51}}`
	for name, content := range map[string]string{
		"session-a.jsonl": first + "\n" + second + "\n",
		"session-b.json":  "{\n\"sessionId\":\"s\",\n\"messages\":[" + first + ",\n" + second + "]}",
	} {
		path := filepath.Join(t.TempDir(), name)
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		res := New("").Parse(context.Background(), model.SourceDescriptor{SourcePath: path})
		if res.Error != nil {
			t.Fatal(res.Error)
		}
		tok := res.Snapshot.Tokens
		if *tok.Input != 70 || *tok.CacheRead != 80 || *tok.Output != 11 || *tok.Reasoning != 5 || *tok.Total != 166 {
			t.Errorf("%s: input %d cache %d output %d reasoning %d total %d", name, *tok.Input, *tok.CacheRead, *tok.Output, *tok.Reasoning, *tok.Total)
		}
	}
}
