package agent_test

import (
	"context"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
)

func TestManagerSpawnAndList(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	mgr := agent.NewManager(bus)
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
	mgr := agent.NewManager(bus)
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
	mgr := agent.NewManager(bus)
	id, err := mgr.Spawn(context.Background(), agent.SpawnOptions{
		Prompt: "long task", Command: "sleep", Args: []string{"60"}, WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("Spawn: %v", err)
	}
	err = mgr.Kill(id)
	if err != nil {
		t.Fatalf("Kill: %v", err)
	}
	time.Sleep(500 * time.Millisecond)
	agents := mgr.List()
	found := false
	for _, a := range agents {
		if a.ID == id && (a.State == "done" || a.State == "error") {
			found = true
		}
	}
	if !found {
		t.Error("expected agent to be in done or error state after kill")
	}
}

func TestManagerKillNotFound(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	mgr := agent.NewManager(bus)
	err := mgr.Kill("nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent agent")
	}
}
