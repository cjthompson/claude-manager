package transport_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/rules"
	"github.com/cjthompson/claude-manager/internal/transport"
)

// newTestManager creates a Manager with a temp configDir for layout persistence.
func newTestManager(t *testing.T) *agent.Manager {
	t.Helper()
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	engine := rules.NewEngine(rules.DefaultRules)
	return agent.NewManagerWithConfigDir(bus, sessions, engine, t.TempDir())
}

func collectResponse(cmd transport.Command, mgr transport.AgentManager) transport.Response {
	var got transport.Response
	transport.HandleCommand(context.Background(), mgr, cmd, func(v any) error {
		if r, ok := v.(transport.Response); ok {
			got = r
		}
		return nil
	})
	return got
}

func TestHandleSaveAndLoadLayout(t *testing.T) {
	t.Parallel()
	mgr := newTestManager(t)

	layout := json.RawMessage(`{"panels":["left","right"],"sizes":[50,50]}`)

	// Save the layout.
	saveResp := collectResponse(transport.Command{
		Type:   transport.CmdSaveLayout,
		ID:     "save1",
		Layout: layout,
	}, mgr)

	if saveResp.Type != transport.RespLayoutResult {
		t.Fatalf("save: expected %s, got %s (error: %s)", transport.RespLayoutResult, saveResp.Type, saveResp.Error)
	}
	if saveResp.ID != "save1" {
		t.Errorf("save: expected ID save1, got %s", saveResp.ID)
	}

	// Load the layout back and verify it matches.
	loadResp := collectResponse(transport.Command{
		Type: transport.CmdLoadLayout,
		ID:   "load1",
	}, mgr)

	if loadResp.Type != transport.RespLayoutResult {
		t.Fatalf("load: expected %s, got %s (error: %s)", transport.RespLayoutResult, loadResp.Type, loadResp.Error)
	}
	if loadResp.ID != "load1" {
		t.Errorf("load: expected ID load1, got %s", loadResp.ID)
	}
	if string(loadResp.Layout) != string(layout) {
		t.Errorf("load: expected layout %s, got %s", layout, loadResp.Layout)
	}
}

func TestHandleLoadLayoutNotFound(t *testing.T) {
	t.Parallel()
	mgr := newTestManager(t)

	// Load without saving first — should return layout_result with nil/empty layout.
	resp := collectResponse(transport.Command{
		Type: transport.CmdLoadLayout,
		ID:   "load-nf",
	}, mgr)

	if resp.Type != transport.RespLayoutResult {
		t.Fatalf("expected %s, got %s (error: %s)", transport.RespLayoutResult, resp.Type, resp.Error)
	}
	if len(resp.Layout) != 0 {
		t.Errorf("expected empty layout when no file exists, got %s", resp.Layout)
	}
}

func TestHandleSaveLayoutRoundTrip(t *testing.T) {
	t.Parallel()
	mgr := newTestManager(t)

	layouts := []json.RawMessage{
		json.RawMessage(`{"v":1}`),
		json.RawMessage(`{"v":2,"extra":true}`),
	}

	for _, layout := range layouts {
		saveResp := collectResponse(transport.Command{
			Type:   transport.CmdSaveLayout,
			ID:     "s",
			Layout: layout,
		}, mgr)
		if saveResp.Type != transport.RespLayoutResult {
			t.Fatalf("save: expected %s, got %s", transport.RespLayoutResult, saveResp.Type)
		}

		loadResp := collectResponse(transport.Command{
			Type: transport.CmdLoadLayout,
			ID:   "l",
		}, mgr)
		if loadResp.Type != transport.RespLayoutResult {
			t.Fatalf("load: expected %s, got %s", transport.RespLayoutResult, loadResp.Type)
		}
		if string(loadResp.Layout) != string(layout) {
			t.Errorf("round-trip mismatch: saved %s, loaded %s", layout, loadResp.Layout)
		}
	}
}
