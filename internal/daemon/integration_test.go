package daemon_test

import (
	"context"
	"os"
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

func TestIntegrationMultiTurn(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping integration test in short mode")
	}

	tmpDir := t.TempDir()

	// Create a mock script that simulates multi-turn claude behavior
	script := filepath.Join(tmpDir, "mock-claude.sh")
	os.WriteFile(script, []byte(`#!/bin/bash
# Emit init event
echo '{"type":"system","subtype":"init","session_id":"test-session-1"}'
# Read each input line, emit an assistant response + result for each
while IFS= read -r line; do
  echo '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"response to input"}]}}'
  echo '{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.01,"session_id":"test-session-1","modelUsage":{"test-model":{"inputTokens":100,"outputTokens":50,"cacheReadInputTokens":0,"cacheCreationInputTokens":0,"contextWindow":200000,"maxOutputTokens":8000,"costUSD":0.01}}}'
done
`), 0755)

	sockPath := filepath.Join(tmpDir, "test.sock")
	cfg := daemon.Config{
		SocketPath:          sockPath,
		PIDFile:             filepath.Join(tmpDir, "test.pid"),
		ShutdownDrainSec:    2,
		ClaudeExecutable:    script,
		MaxConcurrentAgents: 5,
		OutputBufferLines:   50,
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	d := daemon.New(cfg)
	daemonErr := make(chan error, 1)
	go func() { daemonErr <- d.Run(ctx) }()
	time.Sleep(300 * time.Millisecond)

	c, err := client.Dial(sockPath)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer c.Close()

	if err := c.Ping(); err != nil {
		t.Fatalf("ping: %v", err)
	}

	// Spawn agent with mock script
	agentID, err := d.Manager().Spawn(ctx, agent.SpawnOptions{
		Prompt:  "test prompt",
		Command: script,
		WorkDir: tmpDir,
	})
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}

	// Wait for waiting_input state (first turn complete)
	waitForState(t, c, agentID, "waiting_input", 10*time.Second)

	// Send follow-up input
	if err := d.Manager().SendInput(agentID, "follow-up message"); err != nil {
		t.Fatalf("send input: %v", err)
	}

	// Wait for waiting_input again (second turn complete)
	waitForState(t, c, agentID, "waiting_input", 10*time.Second)

	// Verify stats have accumulated
	agents := d.Manager().List()
	var found *agent.AgentSummary
	for i := range agents {
		if agents[i].ID == agentID {
			found = &agents[i]
			break
		}
	}
	if found == nil {
		t.Fatal("agent not found in list")
	}
	if found.Stats.Turns != 2 {
		t.Errorf("expected 2 turns, got %d", found.Stats.Turns)
	}
	if found.Stats.CostUSD <= 0 {
		t.Error("expected non-zero cost")
	}
	if found.Stats.ContextWindow != 200000 {
		t.Errorf("expected context window 200000, got %d", found.Stats.ContextWindow)
	}

	// Close the agent
	if err := d.Manager().CloseAgent(agentID); err != nil {
		t.Fatalf("close: %v", err)
	}

	// Wait for done
	waitForState(t, c, agentID, "done", 10*time.Second)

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

func TestIntegrationPermissionRules(t *testing.T) {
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
	time.Sleep(300 * time.Millisecond)

	// Test auto-accept: Read should be accepted by default rules
	// (HandlePermissionRequest returns deny for unknown sessions,
	//  so we test the rules engine path through the manager)
	decision := d.Manager().HandlePermissionRequest("nonexistent", events.PermissionRequest{
		ToolName:  "Read",
		ToolInput: map[string]any{"file_path": "/tmp/test"},
	})
	// Unknown session returns deny
	if decision.Behavior != "deny" {
		t.Errorf("expected deny for unknown session, got %s", decision.Behavior)
	}

	// Spawn a real mock agent to get a session ID, then test permissions
	script := filepath.Join(tmpDir, "mock-claude-perm.sh")
	os.WriteFile(script, []byte(`#!/bin/bash
echo '{"type":"system","subtype":"init","session_id":"perm-test-session"}'
while IFS= read -r line; do
  echo '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"ok"}]}}'
  echo '{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.01,"session_id":"perm-test-session"}'
done
`), 0755)

	c, err := client.Dial(sockPath)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer c.Close()

	agentID, err := d.Manager().Spawn(ctx, agent.SpawnOptions{
		Prompt:  "test",
		Command: script,
		WorkDir: tmpDir,
	})
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}

	// Wait for the agent to reach waiting_input (first turn done)
	waitForState(t, c, agentID, "waiting_input", 10*time.Second)

	// Now the agent has session_id "perm-test-session"
	// Test auto-accept for Read
	decision = d.Manager().HandlePermissionRequest("perm-test-session", events.PermissionRequest{
		ToolName:  "Read",
		ToolInput: map[string]any{"file_path": "/tmp/test"},
	})
	if decision.Behavior != "allow" {
		t.Errorf("expected allow for Read, got %s", decision.Behavior)
	}

	// Test auto-deny for rm -rf
	decision = d.Manager().HandlePermissionRequest("perm-test-session", events.PermissionRequest{
		ToolName:  "Bash",
		ToolInput: map[string]any{"command": "rm -rf /home"},
	})
	if decision.Behavior != "deny" {
		t.Errorf("expected deny for rm -rf, got %s", decision.Behavior)
	}

	// Test prompt action for Write (default rules prompt for Write)
	// This would block, so test it in a goroutine
	doneCh := make(chan events.PermissionDecision, 1)
	go func() {
		d := d.Manager().HandlePermissionRequest("perm-test-session", events.PermissionRequest{
			ToolName:  "Write",
			ToolInput: map[string]any{"file_path": "/tmp/foo.txt"},
		})
		doneCh <- d
	}()

	// Wait for the permission prompt event
	waitForState(t, c, agentID, "waiting_permission", 10*time.Second)

	// Respond with allow
	if err := d.Manager().RespondPermission(agentID, "allow"); err != nil {
		t.Fatalf("respond permission: %v", err)
	}

	// Check the decision
	select {
	case dec := <-doneCh:
		if dec.Behavior != "allow" {
			t.Errorf("expected allow after response, got %s", dec.Behavior)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for permission decision")
	}

	// Cleanup
	d.Manager().CloseAgent(agentID)
	cancel()
	<-daemonErr
}

func waitForState(t *testing.T, c *client.Client, agentID, wantState string, timeout time.Duration) {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case ev, ok := <-c.Events:
			if !ok {
				t.Fatal("events channel closed")
			}
			if ev.AgentID == agentID && ev.State == wantState {
				return
			}
		case <-deadline:
			t.Fatalf("timed out waiting for agent %s to reach state %s", agentID, wantState)
		}
	}
}
