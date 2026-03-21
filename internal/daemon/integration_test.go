package daemon_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/daemon"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/pkg/client"
)

func TestIntegrationSpawnAndStream(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping integration test in short mode")
	}

	tmpDir := t.TempDir()
	sockPath := filepath.Join(tmpDir, "test.sock")

	cfg := daemon.Config{
		SocketPath:          sockPath,
		PIDFile:             filepath.Join(tmpDir, "test.pid"),
		ShutdownDrainSec:    2,
		ClaudeExecutable:    "echo",
		MaxConcurrentAgents: 5,
		OutputBufferLines:   50,
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	d := daemon.New(cfg)
	daemonErr := make(chan error, 1)
	go func() { daemonErr <- d.Run(ctx) }()

	// Wait for socket to be ready.
	time.Sleep(300 * time.Millisecond)

	// Connect client.
	c, err := client.Dial(sockPath)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer c.Close()

	// Ping verifies the daemon is responding.
	if err := c.Ping(); err != nil {
		t.Fatalf("ping: %v", err)
	}

	// Spawn an agent directly via the manager, using a command that exits
	// cleanly. The process emits no valid NDJSON (echo just prints its
	// arguments), so the parser skips all output, and the manager publishes
	// agent_done when the process exits with code 0.
	agentID, err := d.Manager().Spawn(ctx, agent.SpawnOptions{
		Prompt:  "test prompt",
		Command: "echo",
		Args:    []string{"hello"},
		WorkDir: tmpDir,
	})
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}
	if agentID == "" {
		t.Fatal("expected non-empty agent ID")
	}

	// Collect events until we see agent_done or agent_error, or time out.
	timeout := time.After(10 * time.Second)
	gotSpawned := false
	gotDone := false

	for !gotDone {
		select {
		case ev, ok := <-c.Events:
			if !ok {
				t.Fatal("events channel closed before agent finished")
			}
			switch ev.Type {
			case events.DaemonEventAgentSpawned:
				if ev.AgentID == agentID {
					gotSpawned = true
				}
			case events.DaemonEventAgentDone, events.DaemonEventAgentError:
				if ev.AgentID == agentID {
					gotDone = true
				}
			}
		case <-timeout:
			t.Fatal("timed out waiting for agent events")
		}
	}

	if !gotSpawned {
		t.Error("never received agent_spawned event")
	}

	// Shut down the daemon.
	cancel()
	select {
	case err := <-daemonErr:
		if err != nil {
			t.Fatalf("daemon error: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("daemon did not shut down")
	}
}
