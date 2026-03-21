package agent_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/rules"
)

func TestManagerSpawnAndList(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	id, err := mgr.Spawn(context.Background(), agent.SpawnOptions{
		Prompt: "test prompt", Command: "echo",
		Args: []string{`{"type":"result","result":"Done."}`}, WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("Spawn: %v", err)
	}
	if id == "" {
		t.Fatal("expected non-empty agent ID")
	}
	agents := mgr.List()
	if len(agents) != 1 {
		t.Fatalf("expected 1 agent, got %d", len(agents))
	}
	if agents[0].ID != id {
		t.Errorf("expected ID %s, got %s", id, agents[0].ID)
	}
	if agents[0].Prompt != "test prompt" {
		t.Errorf("expected prompt 'test prompt', got %q", agents[0].Prompt)
	}
}

func TestManagerAgentCompletes(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	ch, subID := bus.Subscribe(50)
	defer bus.Unsubscribe(subID)
	_, err := mgr.Spawn(context.Background(), agent.SpawnOptions{
		Prompt: "test", Command: "echo",
		Args: []string{`{"type":"result","result":"Done."}`}, WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("Spawn: %v", err)
	}
	timeout := time.After(5 * time.Second)
	for {
		select {
		case ev := <-ch:
			if ev.Type == events.DaemonEventAgentDone {
				return
			}
		case <-timeout:
			t.Fatal("timed out waiting for agent_done event")
		}
	}
}

func TestManagerKill(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	ch, subID := bus.Subscribe(50)
	defer bus.Unsubscribe(subID)
	id, err := mgr.Spawn(context.Background(), agent.SpawnOptions{
		Prompt: "long task", Command: "sleep", Args: []string{"60"}, WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("Spawn: %v", err)
	}
	// Give the goroutine time to start the process before killing it.
	time.Sleep(100 * time.Millisecond)
	err = mgr.Kill(id)
	if err != nil {
		t.Fatalf("Kill: %v", err)
	}
	timeout := time.After(5 * time.Second)
	for {
		select {
		case ev := <-ch:
			if ev.AgentID == id && (ev.Type == events.DaemonEventAgentDone || ev.Type == events.DaemonEventAgentError) {
				return
			}
		case <-timeout:
			agents := mgr.List()
			for _, a := range agents {
				if a.ID == id {
					t.Fatalf("timed out waiting for agent done/error, current state: %s", a.State)
				}
			}
			t.Fatal("timed out waiting for agent done/error, agent not found")
		}
	}
}

func TestManagerKillNotFound(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	err := mgr.Kill("nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent agent")
	}
}
