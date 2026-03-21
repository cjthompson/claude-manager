# Phase 2: Multi-Turn Agents + Statistics — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform agents from one-shot prompt executors into persistent multi-turn conversations with context window tracking, cost stats, and session persistence.

**Architecture:** Remove `-p`/`--max-turns 1`, send prompts via stdin using the stream-json NDJSON protocol. Agents stay alive between turns in a `waiting_input` state. Process groups ensure clean shutdown. Session IDs persisted to disk for resume.

**Tech Stack:** Go 1.22+, bubbletea, lipgloss, `syscall.SysProcAttr` for process groups.

**Spec:** `docs/specs/2026-03-21-phase2-multi-turn-agents-design.md`

---

## File Structure

```
claude-manager/
├── internal/
│   ├── agent/
│   │   ├── state.go          # MODIFY: add waiting_input state + new transitions
│   │   ├── state_test.go     # MODIFY: test new transitions
│   │   ├── process.go        # MODIFY: add SendMessage, process groups, graceful kill
│   │   ├── process_test.go   # MODIFY: test SendMessage
│   │   ├── manager.go        # MODIFY: stdin-driven prompts, cumulative stats, Shutdown, SendInput, CloseAgent
│   │   ├── manager_test.go   # MODIFY: test multi-turn flow
│   │   ├── session.go        # CREATE: session persistence (read/write sessions.json)
│   │   └── session_test.go   # CREATE: tests
│   ├── daemon/
│   │   ├── config.go         # MODIFY: ~/.clauded/ → ~/.claude-manager/
│   │   ├── daemon.go         # MODIFY: call Manager.Shutdown on signal
│   │   └── integration_test.go # MODIFY: test multi-turn + shutdown
│   ├── events/
│   │   └── types.go          # MODIFY: expand AgentStats, add ModelUsage, TotalCostUSD
│   └── transport/
│       ├── protocol.go       # MODIFY: add CmdClose, CmdResume, SessionID field
│       └── unix.go           # MODIFY: handle input, close, resume commands
├── pkg/client/
│   └── client.go             # MODIFY: add SendInput, CloseAgent, Resume
├── tui/
│   ├── app.go                # MODIFY: input mode, sessions view routing
│   ├── style/style.go        # MODIFY: add WaitingInput, context % colors
│   ├── styles.go             # MODIFY: export new styles
│   └── views/
│       ├── agents.go         # MODIFY: context %, cost, waiting_input styling
│       ├── detail.go         # MODIFY: stats footer, input area
│       └── sessions.go       # CREATE: sessions list view
├── cmd/
│   ├── clauded/main.go       # no changes needed (config path cascades from config.go)
│   └── clauded-tui/main.go   # MODIFY: update socket path
└── CLAUDE.md                 # MODIFY: update docs
```

---

## Task 1: Prerequisite Validation

**Files:** none (manual test)

- [ ] **Step 1: Test claude without -p flag**

```bash
echo '{"type":"user","session_id":"","message":{"role":"user","content":"say hello"},"parent_tool_use_id":null}' \
  | claude --output-format stream-json --input-format stream-json --verbose --permission-mode acceptEdits --max-turns 1 2>/dev/null
```

Expected: claude starts, emits `system/init`, processes the stdin message, emits `assistant` message with "hello", emits `result`, exits.

If this fails, the multi-turn approach needs adjustment — document the failure and adjust Task 5 accordingly.

- [ ] **Step 2: Document result**

If successful, no action needed. If it fails, update the spec and this plan before proceeding.

---

## Task 2: Config Path Change

**Files:**
- Modify: `internal/daemon/config.go`
- Modify: `cmd/clauded-tui/main.go`

- [ ] **Step 1: Update DefaultConfig**

In `internal/daemon/config.go`, change `".clauded"` to `".claude-manager"`:

```go
func DefaultConfig() Config {
	home, _ := os.UserHomeDir()
	dir := filepath.Join(home, ".claude-manager")
	return Config{
		SocketPath:          filepath.Join(dir, "clauded.sock"),
		PIDFile:             filepath.Join(dir, "clauded.pid"),
		ShutdownDrainSec:    10,
		ClaudeExecutable:    "claude",
		MaxConcurrentAgents: 5,
		OutputBufferLines:   200,
	}
}
```

- [ ] **Step 2: Update TUI socket path**

In `cmd/clauded-tui/main.go`, change `".clauded"` to `".claude-manager"`:

```go
sockPath := filepath.Join(home, ".claude-manager", "clauded.sock")
```

- [ ] **Step 3: Verify build**

```bash
go build ./...
```

Expected: success.

- [ ] **Step 4: Commit**

```bash
git add internal/daemon/config.go cmd/clauded-tui/main.go
git commit -m "refactor: move config path from ~/.clauded to ~/.claude-manager"
```

---

## Task 3: Event Types Expansion

**Files:**
- Modify: `internal/events/types.go`
- Modify: `internal/events/parser_test.go`

- [ ] **Step 1: Add ModelUsageEntry type and expand RawStreamEvent**

In `internal/events/types.go`, add after `RateLimitInfo`:

```go
type ModelUsageEntry struct {
	InputTokens              int     `json:"inputTokens"`
	OutputTokens             int     `json:"outputTokens"`
	CacheReadInputTokens     int     `json:"cacheReadInputTokens"`
	CacheCreationInputTokens int     `json:"cacheCreationInputTokens"`
	ContextWindow            int     `json:"contextWindow"`
	MaxOutputTokens          int     `json:"maxOutputTokens"`
	CostUSD                  float64 `json:"costUSD"`
}
```

Add fields to `RawStreamEvent`:

```go
TotalCostUSD float64                    `json:"total_cost_usd,omitempty"`
ModelUsage   map[string]ModelUsageEntry `json:"modelUsage,omitempty"`
```

- [ ] **Step 2: Expand AgentStats**

Replace the existing `AgentStats` struct:

```go
type AgentStats struct {
	TokensIn            int     `json:"tokens_in"`
	TokensOut           int     `json:"tokens_out"`
	CacheReadTokens     int     `json:"cache_read_tokens"`
	CacheCreationTokens int     `json:"cache_creation_tokens"`
	ToolCalls           int     `json:"tool_calls"`
	Turns               int     `json:"turns"`
	DurationSeconds     float64 `json:"duration_seconds"`
	CostUSD             float64 `json:"cost_usd"`
	ContextWindow       int     `json:"context_window"`
	ContextUsedTokens   int     `json:"context_used_tokens"`
	ContextUsedPercent  float64 `json:"context_used_percent"`
}
```

- [ ] **Step 3: Add parser test for result event with modelUsage**

In `internal/events/parser_test.go`, add a test case:

```go
func TestParseResultWithModelUsage(t *testing.T) {
	input := `{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.095,"modelUsage":{"claude-opus-4-6[1m]":{"inputTokens":3,"outputTokens":6,"cacheReadInputTokens":13021,"cacheCreationInputTokens":12090,"contextWindow":1000000,"maxOutputTokens":64000,"costUSD":0.082}},"session_id":"abc123"}` + "\n"

	ch := make(chan RawStreamEvent, 10)
	err := Parse(strings.NewReader(input), ch)
	if err != nil {
		t.Fatalf("parse error: %v", err)
	}
	close(ch)

	ev := <-ch
	if ev.Type != EventTypeResult {
		t.Fatalf("expected result, got %s", ev.Type)
	}
	if ev.TotalCostUSD != 0.095 {
		t.Errorf("expected cost 0.095, got %f", ev.TotalCostUSD)
	}
	mu, ok := ev.ModelUsage["claude-opus-4-6[1m]"]
	if !ok {
		t.Fatal("missing modelUsage entry")
	}
	if mu.ContextWindow != 1000000 {
		t.Errorf("expected context window 1000000, got %d", mu.ContextWindow)
	}
}
```

- [ ] **Step 4: Run tests**

```bash
go test ./internal/events/ -v
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add internal/events/
git commit -m "feat: expand event types with ModelUsage, context window, and cost fields"
```

---

## Task 4: State Machine — Add waiting_input

**Files:**
- Modify: `internal/agent/state.go`
- Modify: `internal/agent/state_test.go`

- [ ] **Step 1: Write failing tests for new transitions**

Add to `internal/agent/state_test.go` test table:

```go
{"running to waiting_input", agent.StateRunning, agent.EventTurnComplete, agent.StateWaitingInput, false},
{"waiting_input to running", agent.StateWaitingInput, agent.EventInputSent, agent.StateRunning, false},
{"waiting_input to done", agent.StateWaitingInput, agent.EventCompleted, agent.StateDone, false},
{"waiting_input to error", agent.StateWaitingInput, agent.EventErrored, agent.StateError, false},
{"waiting_input started invalid", agent.StateWaitingInput, agent.EventStarted, agent.StateWaitingInput, true},
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
go test ./internal/agent/ -v -run TestStateTransitions
```

Expected: compilation error — `StateWaitingInput`, `EventTurnComplete`, `EventInputSent` undefined.

- [ ] **Step 3: Add new state and events**

In `internal/agent/state.go`, add the new state:

```go
const (
	StateIdle         State = "idle"
	StateRunning      State = "running"
	StateWaitingInput State = "waiting_input"
	StateDone         State = "done"
	StateError        State = "error"
)
```

Add new events:

```go
const (
	EventStarted      StateEvent = "started"
	EventTurnComplete StateEvent = "turn_complete"
	EventInputSent    StateEvent = "input_sent"
	EventCompleted    StateEvent = "completed"
	EventErrored      StateEvent = "errored"
)
```

Update transitions map:

```go
var transitions = map[State]map[StateEvent]State{
	StateIdle:         {EventStarted: StateRunning},
	StateRunning:      {EventTurnComplete: StateWaitingInput, EventCompleted: StateDone, EventErrored: StateError},
	StateWaitingInput: {EventInputSent: StateRunning, EventCompleted: StateDone, EventErrored: StateError},
}
```

- [ ] **Step 4: Run tests**

```bash
go test ./internal/agent/ -v -run TestStateTransitions
```

Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add internal/agent/state.go internal/agent/state_test.go
git commit -m "feat: add waiting_input state and turn_complete/input_sent transitions"
```

---

## Task 5: Process — SendMessage + Process Groups + Graceful Kill

**Files:**
- Modify: `internal/agent/process.go`
- Modify: `internal/agent/process_test.go`

- [ ] **Step 1: Write test for SendMessage**

In `internal/agent/process_test.go`:

```go
func TestProcessSendMessage(t *testing.T) {
	// Use "cat" as a subprocess that echoes stdin to stdout.
	proc, err := NewProcess(ProcessConfig{Command: "cat"})
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- proc.Run(ctx, eventCh); close(eventCh) }()

	// Wait for ready
	if err := proc.SendMessage("sess-123", "hello world"); err != nil {
		t.Fatalf("SendMessage: %v", err)
	}

	// Close stdin to let cat exit
	proc.CloseStdin()
	<-errCh

	// Verify the NDJSON line was written (cat echoes it, parser tries to parse)
	// We don't need to verify parsing here — just that SendMessage didn't error.
}
```

- [ ] **Step 2: Run test to verify it fails**

```bash
go test ./internal/agent/ -v -run TestProcessSendMessage
```

Expected: compilation error — `SendMessage` undefined.

- [ ] **Step 3: Implement SendMessage**

In `internal/agent/process.go`, add:

```go
import "encoding/json"

// streamJSONMessage is the wire format for stdin input to claude.
type streamJSONMessage struct {
	Type            string          `json:"type"`
	SessionID       string          `json:"session_id"`
	Message         streamUserMsg   `json:"message"`
	ParentToolUseID *string         `json:"parent_tool_use_id"`
}

type streamUserMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// SendMessage formats and writes a stream-json user message to stdin.
func (p *Process) SendMessage(sessionID, text string) error {
	msg := streamJSONMessage{
		Type:      "user",
		SessionID: sessionID,
		Message:   streamUserMsg{Role: "user", Content: text},
	}
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal message: %w", err)
	}
	data = append(data, '\n')
	return p.WriteStdin(data)
}
```

- [ ] **Step 4: Add process groups and graceful kill**

In `internal/agent/process.go`, add import `"syscall"` and modify `Run`:

```go
func (p *Process) Run(ctx context.Context, eventCh chan<- events.RawStreamEvent) error {
	p.cmd = exec.CommandContext(ctx, p.config.Command, p.config.Args...)
	p.cmd.Dir = p.config.WorkDir
	p.cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}

	// Override default context cancel behavior: send SIGTERM to process group
	// instead of SIGKILL to process.
	p.cmd.Cancel = func() error {
		return syscall.Kill(-p.cmd.Process.Pid, syscall.SIGTERM)
	}
	p.cmd.WaitDelay = 5 * time.Second // SIGKILL after 5s if SIGTERM doesn't work
	// ... rest unchanged
```

Add a method to kill the process group:

```go
// SignalGroup sends a signal to the process group.
func (p *Process) SignalGroup(sig syscall.Signal) error {
	if p.cmd == nil || p.cmd.Process == nil {
		return nil
	}
	return syscall.Kill(-p.cmd.Process.Pid, sig)
}
```

- [ ] **Step 5: Run tests**

```bash
go test ./internal/agent/ -v
```

Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add internal/agent/process.go internal/agent/process_test.go
git commit -m "feat: add SendMessage, process groups, and graceful kill to Process"
```

---

## Task 6: Manager — Multi-Turn Spawn + SendInput + Shutdown

**Files:**
- Modify: `internal/agent/manager.go`

This is the largest change. The manager switches from one-shot `-p` spawning to stdin-driven multi-turn conversations.

- [ ] **Step 1: Update SpawnOptions and agentEntry**

Add `workDir` to `agentEntry`. Update `AgentSummary` to include stats and session ID:

```go
type AgentSummary struct {
	ID        string          `json:"id"`
	Prompt    string          `json:"prompt"`
	State     string          `json:"state"`
	Started   time.Time       `json:"started"`
	SessionID string          `json:"session_id,omitempty"`
	Stats     events.AgentStats `json:"stats"`
}

type agentEntry struct {
	id        string
	prompt    string
	workDir   string
	state     *StateMachine
	process   *Process
	cancel    context.CancelFunc
	started   time.Time
	sessionID string
	stats     events.AgentStats
}
```

- [ ] **Step 2: Update Spawn — remove -p, send prompt via stdin**

Replace the args-building block in `Spawn`:

```go
if len(opts.Args) == 0 && opts.Command == "claude" {
	opts.Args = []string{
		"--output-format", "stream-json",
		"--input-format", "stream-json",
		"--verbose",
		"--permission-mode", "acceptEdits",
	}
}
```

In `runAgent`, send the initial prompt after process starts:

```go
func (m *Manager) runAgent(ctx context.Context, entry *agentEntry) {
	eventCh := make(chan events.RawStreamEvent, 256)
	errCh := make(chan error, 1)
	go func() { errCh <- entry.process.Run(ctx, eventCh); close(eventCh) }()

	// Send initial prompt via stdin (skip for resumed agents where prompt is empty)
	if entry.prompt != "" {
		if err := entry.process.SendMessage("", entry.prompt); err != nil {
			slog.Warn("failed to send initial prompt", "agent_id", entry.id, "error", err)
		}
	}

	for ev := range eventCh {
		m.processStreamEvent(entry, ev)
	}
	// ... rest of runAgent
```

- [ ] **Step 3: Update processStreamEvent — cumulative stats, turn detection**

Replace the method signature to take `entry` directly (remove the local variable pointers):

```go
func (m *Manager) processStreamEvent(entry *agentEntry, ev events.RawStreamEvent) {
	now := time.Now()
	switch ev.Type {
	case events.EventTypeSystem:
		slog.Debug("stream event", "agent_id", entry.id, "type", "system", "subtype", ev.Subtype)
		if ev.Subtype == string(events.SystemSubtypeInit) && ev.SessionID != "" {
			entry.sessionID = ev.SessionID
		}

	case events.EventTypeAssistant:
		if ev.Message == nil {
			return
		}
		for _, block := range ev.Message.Content {
			switch block.Type {
			case events.ContentTypeText:
				slog.Debug("stream event", "agent_id", entry.id, "type", "text", "len", len(block.Text))
				m.bus.Publish(events.Event{
					Type: events.DaemonEventTextDelta, AgentID: entry.id,
					Text: block.Text, Timestamp: now,
				})
			case events.ContentTypeToolUse:
				entry.stats.ToolCalls++
				slog.Debug("stream event", "agent_id", entry.id, "type", "tool_use", "tool", block.Name)
				m.bus.Publish(events.Event{
					Type: events.DaemonEventToolUse, AgentID: entry.id,
					Tool: block.Name, ToolInput: summarizeInput(block.Input), Timestamp: now,
				})
			}
		}

	case events.EventTypeUser:
		if ev.Message == nil {
			return
		}
		for _, block := range ev.Message.Content {
			if block.ToolUseID != "" {
				output := ""
				if s, ok := block.Content.(string); ok {
					output = s
				}
				m.bus.Publish(events.Event{
					Type: events.DaemonEventToolResult, AgentID: entry.id,
					ToolOutput: truncate(output, 500), Timestamp: now,
				})
			}
		}

	case events.EventTypeResult:
		slog.Debug("stream event", "agent_id", entry.id, "type", "result", "stop_reason", ev.StopReason)
		entry.stats.Turns++
		if ev.Usage != nil {
			entry.stats.TokensIn += ev.Usage.InputTokens
			entry.stats.TokensOut += ev.Usage.OutputTokens
			entry.stats.CacheReadTokens += ev.Usage.CacheReadInputTokens
			entry.stats.CacheCreationTokens += ev.Usage.CacheCreationInputTokens
		}
		if ev.TotalCostUSD > 0 {
			entry.stats.CostUSD += ev.TotalCostUSD
		}
		if ev.ModelUsage != nil {
			for _, mu := range ev.ModelUsage {
				entry.stats.ContextWindow = mu.ContextWindow
				entry.stats.ContextUsedTokens = mu.InputTokens + mu.CacheReadInputTokens + mu.CacheCreationInputTokens
				if mu.ContextWindow > 0 {
					entry.stats.ContextUsedPercent = float64(entry.stats.ContextUsedTokens) / float64(mu.ContextWindow) * 100
				}
			}
		}
		entry.stats.DurationSeconds = time.Since(entry.started).Seconds()

		// Turn complete — transition to waiting_input
		_ = entry.state.Transition(EventTurnComplete)
		statsCopy := entry.stats // value copy to avoid data race with subscribers
		m.bus.Publish(events.Event{
			Type: events.DaemonEventAgentStateChanged, AgentID: entry.id,
			State: string(StateWaitingInput), Stats: &statsCopy, Timestamp: now,
		})
	}
}
```

- [ ] **Step 4: Update runAgent post-loop — use entry.stats**

```go
	runErr := <-errCh

	var finalEvent events.DaemonEventType
	var reason string
	if runErr != nil {
		_ = entry.state.Transition(EventErrored)
		finalEvent = events.DaemonEventAgentError
		stderr := entry.process.Stderr()
		reason = runErr.Error()
		if stderr != "" {
			reason = reason + "\n" + stderr
		}
		slog.Warn("agent process error", "agent_id", entry.id, "error", runErr, "stderr", stderr)
	} else {
		_ = entry.state.Transition(EventCompleted)
		finalEvent = events.DaemonEventAgentDone
		reason = "completed"
	}

	entry.stats.DurationSeconds = time.Since(entry.started).Seconds()
	slog.Info("agent finished", "agent_id", entry.id, "state", entry.state.Current(),
		"duration_s", fmt.Sprintf("%.1f", entry.stats.DurationSeconds),
		"tokens_in", entry.stats.TokensIn, "tokens_out", entry.stats.TokensOut,
		"tool_calls", entry.stats.ToolCalls, "turns", entry.stats.Turns,
		"cost", fmt.Sprintf("$%.4f", entry.stats.CostUSD),
		"context_pct", fmt.Sprintf("%.1f%%", entry.stats.ContextUsedPercent))
	finalStats := entry.stats // value copy
	m.bus.Publish(events.Event{
		Type: finalEvent, AgentID: entry.id, SessionID: entry.sessionID,
		State: string(entry.state.Current()), Reason: reason, Error: reason,
		Timestamp: time.Now(), Stats: &finalStats,
	})
```

- [ ] **Step 5: Add SendInput method**

```go
// SendInput sends a follow-up message to an agent in waiting_input state.
func (m *Manager) SendInput(id, text string) error {
	m.mu.RLock()
	entry, ok := m.agents[id]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("agent %s not found", id)
	}
	if entry.state.Current() != StateWaitingInput {
		return fmt.Errorf("agent %s is in state %s, not waiting_input", id, entry.state.Current())
	}
	if err := entry.process.SendMessage(entry.sessionID, text); err != nil {
		return fmt.Errorf("write stdin: %w", err)
	}
	_ = entry.state.Transition(EventInputSent)
	m.bus.Publish(events.Event{
		Type: events.DaemonEventAgentStateChanged, AgentID: id,
		State: string(StateRunning), Timestamp: time.Now(),
	})
	slog.Info("input sent", "agent_id", id, "text", truncate(text, 100))
	return nil
}
```

- [ ] **Step 6: Add CloseAgent method**

```go
// CloseAgent closes an agent's stdin pipe, signaling EOF.
func (m *Manager) CloseAgent(id string) error {
	m.mu.RLock()
	entry, ok := m.agents[id]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("agent %s not found", id)
	}
	entry.process.CloseStdin()
	slog.Info("agent stdin closed", "agent_id", id)
	return nil
}
```

- [ ] **Step 7: Update List to include stats and sessionID**

```go
func (m *Manager) List() []AgentSummary {
	m.mu.RLock()
	defer m.mu.RUnlock()
	result := make([]AgentSummary, 0, len(m.agents))
	for _, entry := range m.agents {
		result = append(result, AgentSummary{
			ID:        entry.id,
			Prompt:    entry.prompt,
			State:     string(entry.state.Current()),
			Started:   entry.started,
			SessionID: entry.sessionID,
			Stats:     entry.stats,
		})
	}
	return result
}
```

- [ ] **Step 8: Add Shutdown method**

```go
// Shutdown gracefully stops all agents. Close stdin first, then SIGTERM, then SIGKILL.
func (m *Manager) Shutdown(ctx context.Context) {
	m.mu.RLock()
	entries := make([]*agentEntry, 0, len(m.agents))
	for _, e := range m.agents {
		entries = append(entries, e)
	}
	m.mu.RUnlock()

	// Phase 1: close stdin on all agents
	for _, e := range entries {
		if e.state.Current() == StateRunning || e.state.Current() == StateWaitingInput {
			e.process.CloseStdin()
		}
	}

	// Phase 2: wait for drain or context deadline
	deadline := time.After(time.Duration(10) * time.Second)
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
drain:
	for {
		select {
		case <-ctx.Done():
			break drain
		case <-deadline:
			break drain
		case <-ticker.C:
			allDone := true
			for _, e := range entries {
				s := e.state.Current()
				if s == StateRunning || s == StateWaitingInput {
					allDone = false
					break
				}
			}
			if allDone {
				return
			}
		}
	}

	// Phase 3: SIGTERM remaining process groups
	for _, e := range entries {
		s := e.state.Current()
		if s == StateRunning || s == StateWaitingInput {
			slog.Info("sending SIGTERM to agent", "agent_id", e.id)
			e.process.SignalGroup(syscall.SIGTERM)
		}
	}

	time.Sleep(3 * time.Second)

	// Phase 4: SIGKILL stragglers
	for _, e := range entries {
		s := e.state.Current()
		if s == StateRunning || s == StateWaitingInput {
			slog.Warn("sending SIGKILL to agent", "agent_id", e.id)
			e.process.SignalGroup(syscall.SIGKILL)
		}
	}
}
```

- [ ] **Step 9: Verify build**

```bash
go build ./...
```

Expected: success.

- [ ] **Step 10: Commit**

```bash
git add internal/agent/manager.go
git commit -m "feat: multi-turn agent lifecycle with SendInput, CloseAgent, and Shutdown"
```

---

## Task 7: Daemon Shutdown Integration

**Files:**
- Modify: `internal/daemon/daemon.go`

- [ ] **Step 1: Call Manager.Shutdown after signal**

In `daemon.go`, update `Run`:

```go
func (d *Daemon) Run(ctx context.Context) error {
	// ... existing setup ...
	ctx, cancel := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	srv.Serve(ctx)
	slog.Info("daemon shutting down")
	d.bus.Publish(events.Event{Type: events.DaemonEventDaemonShuttingDown, Reason: "signal"})
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutdownCancel()
	d.mgr.Shutdown(shutdownCtx)
	return nil
}
```

Add `"time"` to imports.

- [ ] **Step 2: Verify build**

```bash
go build ./...
```

- [ ] **Step 3: Commit**

```bash
git add internal/daemon/daemon.go
git commit -m "feat: graceful agent shutdown on daemon exit"
```

---

## Task 8: Transport — Input, Close, Resume Commands

**Files:**
- Modify: `internal/transport/protocol.go`
- Modify: `internal/transport/unix.go`

- [ ] **Step 1: Update protocol types**

In `protocol.go`, add new command types and `SessionID` field:

```go
const (
	CmdSpawn        CommandType = "spawn"
	CmdInput        CommandType = "input"
	CmdClose        CommandType = "close"
	CmdKill         CommandType = "kill"
	CmdList         CommandType = "list"
	CmdResume       CommandType = "resume"
	CmdSubscribeAll CommandType = "subscribe_all"
	CmdSync         CommandType = "sync"
	CmdPing         CommandType = "ping"
	CmdStats        CommandType = "stats"
)

type Command struct {
	Type         CommandType `json:"type"`
	ID           string      `json:"id,omitempty"`
	AgentID      string      `json:"agent_id,omitempty"`
	Prompt       string      `json:"prompt,omitempty"`
	WorkDir      string      `json:"working_dir,omitempty"`
	SessionID    string      `json:"session_id,omitempty"`
	AllowedTools []string    `json:"allowed_tools,omitempty"`
	Text         string      `json:"text,omitempty"`
}
```

- [ ] **Step 2: Add command handlers in unix.go**

In `handleCommand`, add cases:

```go
case CmdInput:
	if err := s.mgr.SendInput(cmd.AgentID, cmd.Text); err != nil {
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
		return
	}
	writeLine(Response{Type: RespPong, ID: cmd.ID})
case CmdClose:
	if err := s.mgr.CloseAgent(cmd.AgentID); err != nil {
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
		return
	}
	writeLine(Response{Type: RespPong, ID: cmd.ID})
case CmdResume:
	id, err := s.mgr.Spawn(ctx, agent.SpawnOptions{
		Prompt:  "",  // empty prompt — resumed agents don't send an initial message
		Command: "claude",
		Args:    []string{"--resume", cmd.SessionID, "--output-format", "stream-json", "--input-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits"},
		WorkDir: cmd.WorkDir,
	})
	if err != nil {
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "resume_failed"})
		return
	}
	writeLine(Response{Type: RespSpawnResult, ID: cmd.ID, AgentID: id})
```

- [ ] **Step 3: Run tests**

```bash
go test ./internal/transport/ -v
```

- [ ] **Step 4: Commit**

```bash
git add internal/transport/
git commit -m "feat: add input, close, and resume command handlers"
```

---

## Task 9: Client — SendInput, CloseAgent, Resume

**Files:**
- Modify: `pkg/client/client.go`

- [ ] **Step 1: Add new client methods**

```go
func (c *Client) SendInput(agentID, text string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdInput, ID: id, AgentID: agentID, Text: text}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) CloseAgent(agentID string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdClose, ID: id, AgentID: agentID}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) Resume(sessionID, workDir string) (string, error) {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdResume, ID: id, SessionID: sessionID, WorkDir: workDir}); err != nil {
		return "", err
	}
	resp, err := c.waitResponse(id)
	if err != nil {
		return "", err
	}
	return resp.AgentID, nil
}
```

- [ ] **Step 2: Verify build**

```bash
go build ./...
```

- [ ] **Step 3: Commit**

```bash
git add pkg/client/client.go
git commit -m "feat: add SendInput, CloseAgent, Resume to client library"
```

---

## Task 10: Session Persistence

**Files:**
- Create: `internal/agent/session.go`
- Create: `internal/agent/session_test.go`

- [ ] **Step 1: Write tests for session store**

```go
package agent_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
)

func TestSessionStore(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "sessions.json")

	store := agent.NewSessionStore(path)

	// Save a session
	store.Save(agent.SessionEntry{
		AgentID:   "agent-abc123",
		SessionID: "sess-1",
		Prompt:    "test prompt",
		WorkDir:   "/tmp/test",
		Started:   time.Now(),
		State:     "waiting_input",
	})

	if err := store.Flush(); err != nil {
		t.Fatalf("flush: %v", err)
	}

	// Read it back
	store2 := agent.NewSessionStore(path)
	if err := store2.Load(); err != nil {
		t.Fatalf("load: %v", err)
	}

	entries := store2.List()
	if len(entries) != 1 {
		t.Fatalf("expected 1 entry, got %d", len(entries))
	}
	if entries[0].SessionID != "sess-1" {
		t.Errorf("expected sess-1, got %s", entries[0].SessionID)
	}

	// Delete
	store2.Delete("agent-abc123")
	if err := store2.Flush(); err != nil {
		t.Fatal(err)
	}

	data, _ := os.ReadFile(path)
	if string(data) != "{}\n" {
		t.Errorf("expected empty JSON, got %s", data)
	}
}
```

- [ ] **Step 2: Run test to verify it fails**

```bash
go test ./internal/agent/ -v -run TestSessionStore
```

Expected: compilation error.

- [ ] **Step 3: Implement SessionStore**

Create `internal/agent/session.go`:

```go
package agent

import (
	"encoding/json"
	"os"
	"sync"
	"time"
)

type SessionEntry struct {
	AgentID   string    `json:"agent_id"`
	SessionID string    `json:"session_id"`
	Prompt    string    `json:"prompt"`
	WorkDir   string    `json:"working_dir"`
	Started   time.Time `json:"started"`
	State     string    `json:"state"`
}

type SessionStore struct {
	mu       sync.RWMutex
	path     string
	sessions map[string]SessionEntry
}

func NewSessionStore(path string) *SessionStore {
	return &SessionStore{path: path, sessions: make(map[string]SessionEntry)}
}

func (s *SessionStore) Load() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return json.Unmarshal(data, &s.sessions)
}

func (s *SessionStore) Save(entry SessionEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sessions[entry.AgentID] = entry
}

func (s *SessionStore) Delete(agentID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sessions, agentID)
}

func (s *SessionStore) List() []SessionEntry {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]SessionEntry, 0, len(s.sessions))
	for _, e := range s.sessions {
		result = append(result, e)
	}
	return result
}

func (s *SessionStore) Flush() error {
	s.mu.RLock()
	defer s.mu.RUnlock()
	data, err := json.MarshalIndent(s.sessions, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return os.WriteFile(s.path, data, 0600)
}
```

- [ ] **Step 4: Run tests**

```bash
go test ./internal/agent/ -v -run TestSessionStore
```

Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add internal/agent/session.go internal/agent/session_test.go
git commit -m "feat: session persistence store (read/write sessions.json)"
```

---

## Task 11: Wire Sessions into Manager

**Files:**
- Modify: `internal/agent/manager.go`
- Modify: `internal/daemon/daemon.go`

- [ ] **Step 1: Add SessionStore to Manager**

Update `Manager` struct and `NewManager`:

```go
type Manager struct {
	mu       sync.RWMutex
	agents   map[string]*agentEntry
	bus      *events.Bus
	sessions *SessionStore
}

func NewManager(bus *events.Bus, sessions *SessionStore) *Manager {
	return &Manager{agents: make(map[string]*agentEntry), bus: bus, sessions: sessions}
}
```

- [ ] **Step 2: Save session on system/init and state changes**

In `processStreamEvent`, after capturing sessionID:

```go
if ev.Subtype == string(events.SystemSubtypeInit) && ev.SessionID != "" {
	entry.sessionID = ev.SessionID
	m.sessions.Save(SessionEntry{
		AgentID: entry.id, SessionID: ev.SessionID,
		Prompt: entry.prompt, WorkDir: entry.workDir,
		Started: entry.started, State: string(entry.state.Current()),
	})
	_ = m.sessions.Flush()
}
```

- [ ] **Step 3: Update daemon.go to create SessionStore**

```go
func New(cfg Config) *Daemon {
	bus := events.NewBus()
	sessPath := filepath.Join(filepath.Dir(cfg.SocketPath), "sessions.json")
	sessions := agent.NewSessionStore(sessPath)
	_ = sessions.Load()
	return &Daemon{config: cfg, bus: bus, mgr: agent.NewManager(bus, sessions)}
}
```

- [ ] **Step 4: Update manager_test.go for new NewManager signature**

All calls to `agent.NewManager(bus)` in `internal/agent/manager_test.go` must add a SessionStore:

```go
sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
mgr := agent.NewManager(bus, sessions)
```

Add `"path/filepath"` to imports if not already present.

The integration test in `daemon_test.go` uses `daemon.New(cfg)` which handles session creation internally — no changes needed there.

- [ ] **Step 5: Run all tests**

```bash
go test ./... -v
```

- [ ] **Step 6: Commit**

```bash
git add internal/agent/manager.go internal/agent/manager_test.go internal/daemon/daemon.go
git commit -m "feat: wire session persistence into manager and daemon"
```

---

## Task 12: TUI — Styles and Visual Indicators

**Files:**
- Modify: `tui/style/style.go`
- Modify: `tui/styles.go`

- [ ] **Step 1: Add new styles**

In `tui/style/style.go`:

```go
var (
	// ... existing styles ...
	WaitingInput = lipgloss.NewStyle().Foreground(lipgloss.Color("214")) // amber/yellow
	CtxLow       = lipgloss.NewStyle().Foreground(lipgloss.Color("42"))  // green <50%
	CtxMed       = lipgloss.NewStyle().Foreground(lipgloss.Color("214")) // yellow 50-80%
	CtxHigh      = lipgloss.NewStyle().Foreground(lipgloss.Color("196")) // red >80%
)
```

In `tui/styles.go`, export the new styles:

```go
var (
	// ... existing ...
	StyleWaitingInput = style.WaitingInput
)
```

- [ ] **Step 2: Commit**

```bash
git add tui/style/style.go tui/styles.go
git commit -m "feat: add waiting_input and context percentage color styles"
```

---

## Task 13: TUI — Agent List with Stats

**Files:**
- Modify: `tui/views/agents.go`
- Modify: `tui/views/detail.go`
- Modify: `tui/app.go`

- [ ] **Step 1: Update AgentDetail and AgentListItem with stats**

In `tui/views/detail.go`, add stats fields to `AgentDetail`:

```go
type AgentDetail struct {
	ID     string
	Prompt string
	State  string
	Lines  []string
	Stats  events.AgentStats
}
```

In `tui/views/agents.go`, add stats to `AgentListItem`:

```go
type AgentListItem struct {
	ID     string
	Prompt string
	State  string
	Output string
	Stats  events.AgentStats
}
```

- [ ] **Step 2: Update agent list rendering with context % and cost**

In `RenderAgentList`, update the state style switch to handle `waiting_input`, and add stats to each line:

```go
case "waiting_input":
	stateStyle = style.WaitingInput.Render
```

After the prompt, append stats:

```go
statsStr := ""
if a.Stats.ContextWindow > 0 {
	pct := a.Stats.ContextUsedPercent
	ctxStr := fmt.Sprintf("%.0f%% ctx", pct)
	switch {
	case pct > 80:
		ctxStr = style.CtxHigh.Render(ctxStr)
	case pct > 50:
		ctxStr = style.CtxMed.Render(ctxStr)
	default:
		ctxStr = style.CtxLow.Render(ctxStr)
	}
	statsStr = ctxStr
}
if a.Stats.CostUSD > 0 {
	costStr := style.Dim.Render(fmt.Sprintf("$%.2f", a.Stats.CostUSD))
	if statsStr != "" {
		statsStr += "  "
	}
	statsStr += costStr
}
line := fmt.Sprintf("%s%s [%s] %s", cursor, a.ID, stateStyle(a.State), Truncate(a.Prompt, 40))
if statsStr != "" {
	line += "  " + statsStr
}
```

- [ ] **Step 3: Add stats footer to detail view**

In `RenderAgentDetail`, add before the help line:

```go
if d.Stats.ContextWindow > 0 || d.Stats.CostUSD > 0 {
	b.WriteString(style.Dim.Render("── stats "))
	b.WriteString(style.Dim.Render(strings.Repeat("─", max(0, width-10))))
	b.WriteString("\n")
	var parts []string
	if d.Stats.ContextWindow > 0 {
		used := float64(d.Stats.ContextUsedTokens) / 1000
		total := float64(d.Stats.ContextWindow) / 1000
		unit := "k"
		if total >= 1000 {
			used /= 1000
			total /= 1000
			unit = "M"
		}
		parts = append(parts, fmt.Sprintf("context: %.0f%% (%.0f%s/%.0f%s)", d.Stats.ContextUsedPercent, used, unit, total, unit))
	}
	if d.Stats.TokensIn > 0 {
		parts = append(parts, fmt.Sprintf("tokens: %d in / %d out", d.Stats.TokensIn, d.Stats.TokensOut))
	}
	if d.Stats.CostUSD > 0 {
		parts = append(parts, fmt.Sprintf("cost: $%.2f", d.Stats.CostUSD))
	}
	if d.Stats.ToolCalls > 0 {
		parts = append(parts, fmt.Sprintf("tools: %d", d.Stats.ToolCalls))
	}
	if d.Stats.Turns > 0 {
		parts = append(parts, fmt.Sprintf("turns: %d", d.Stats.Turns))
	}
	parts = append(parts, fmt.Sprintf("duration: %.1fs", d.Stats.DurationSeconds))
	b.WriteString(style.Dim.Render(strings.Join(parts, "  ")))
	b.WriteString("\n")
}
```

- [ ] **Step 4: Update app.go handleEvent to populate stats**

In `tui/app.go`, update `handleEvent` to store stats from events:

```go
case events.DaemonEventAgentStateChanged:
	d.State = ev.State
	if ev.Stats != nil {
		d.Stats = *ev.Stats
	}
case events.DaemonEventAgentDone:
	d.State = "done"
	if ev.Stats != nil {
		d.Stats = *ev.Stats
	}
case events.DaemonEventAgentError:
	d.State = "error"
	if ev.Stats != nil {
		d.Stats = *ev.Stats
	}
```

Update `View()` list rendering to pass stats:

```go
items[i] = views.AgentListItem{ID: d.ID, Prompt: d.Prompt, State: d.State, Output: output, Stats: d.Stats}
```

- [ ] **Step 5: Verify build**

```bash
go build ./...
```

- [ ] **Step 6: Commit**

```bash
git add tui/
git commit -m "feat: TUI stats display with context %, cost, and waiting_input styling"
```

---

## Task 14: TUI — Input Mode

**Files:**
- Modify: `tui/app.go`

- [ ] **Step 1: Add input mode view state**

Add `viewInput` to the view enum:

```go
const (
	viewList view = iota
	viewDetail
	viewNewPrompt
	viewInput
)
```

- [ ] **Step 2: Add input mode key handling**

In `handleKey`, add `viewInput` handling (similar to `viewNewPrompt`):

```go
if m.view == viewInput {
	switch key {
	case "enter":
		if m.promptInput != "" && m.selected < len(m.agentIDs) {
			_ = m.client.SendInput(m.agentIDs[m.selected], m.promptInput)
			m.promptInput = ""
			m.view = viewDetail
		}
		return m, nil
	case "esc":
		m.promptInput = ""
		m.view = viewDetail
		return m, nil
	case "backspace":
		if len(m.promptInput) > 0 {
			m.promptInput = m.promptInput[:len(m.promptInput)-1]
		}
		return m, nil
	default:
		if len(key) == 1 {
			m.promptInput += key
		}
		return m, nil
	}
}
```

In the detail view key handling, add `i` for input:

```go
case "i":
	if m.view == viewDetail && m.selected < len(m.agentIDs) {
		if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_input" {
			m.view = viewInput
			m.promptInput = ""
		}
	}
```

- [ ] **Step 3: Add input mode rendering in View()**

```go
case viewInput:
	if m.selected < len(m.agentIDs) {
		if d, ok := m.agents[m.agentIDs[m.selected]]; ok {
			detail := views.RenderAgentDetail(*d, m.width, m.height-3)
			return detail + "\n" + StyleTitle.Render("Input: ") + m.promptInput + "_\n" + StyleHelp.Render("enter: send  esc: cancel")
		}
	}
	return "No agent selected"
```

- [ ] **Step 4: Update detail view help text**

In `detail.go`, make help text dynamic based on state:

```go
help := "esc: back  q: quit"
if d.State == "waiting_input" {
	help = "i: input  esc: back  q: quit"
}
b.WriteString(style.Help.Render(help))
```

- [ ] **Step 5: Verify build**

```bash
go build ./...
```

- [ ] **Step 6: Commit**

```bash
git add tui/app.go tui/views/detail.go
git commit -m "feat: TUI input mode for sending follow-up messages to agents"
```

---

## Task 15: Integration Test — Multi-Turn Flow

**Files:**
- Modify: `internal/daemon/integration_test.go`

- [ ] **Step 1: Write multi-turn integration test**

Add a new test that uses a helper script to simulate multi-turn claude:

```go
func TestIntegrationMultiTurn(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping integration test in short mode")
	}

	// Create a script that reads NDJSON from stdin, echoes a result event, then waits for more
	tmpDir := t.TempDir()
	script := filepath.Join(tmpDir, "mock-claude.sh")
	os.WriteFile(script, []byte(`#!/bin/bash
# Emit init event
echo '{"type":"system","subtype":"init","session_id":"test-session-1"}'
# Read each input line, emit a result for each
while IFS= read -r line; do
  echo '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"response"}]}}'
  echo '{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.01,"session_id":"test-session-1","modelUsage":{"test-model":{"inputTokens":100,"outputTokens":50,"cacheReadInputTokens":0,"cacheCreationInputTokens":0,"contextWindow":200000,"maxOutputTokens":8000}}}'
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

	// Spawn agent with mock script
	agentID, err := d.Manager().Spawn(ctx, agent.SpawnOptions{
		Prompt:  "test prompt",
		Command: script,
		WorkDir: tmpDir,
	})
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}

	// Wait for waiting_input state
	waitForState(t, c, agentID, "waiting_input", 10*time.Second)

	// Send follow-up input
	if err := d.Manager().SendInput(agentID, "follow-up message"); err != nil {
		t.Fatalf("send input: %v", err)
	}

	// Wait for waiting_input again (second turn)
	waitForState(t, c, agentID, "waiting_input", 10*time.Second)

	// Close the agent
	if err := d.Manager().CloseAgent(agentID); err != nil {
		t.Fatalf("close: %v", err)
	}

	// Wait for done
	waitForState(t, c, agentID, "done", 10*time.Second)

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
```

- [ ] **Step 2: Run the test**

```bash
go test ./internal/daemon/ -v -run TestIntegrationMultiTurn -timeout 30s
```

Expected: pass — the mock script simulates multi-turn: init → prompt → result → waiting_input → follow-up → result → waiting_input → close → done.

- [ ] **Step 3: Commit**

```bash
git add internal/daemon/integration_test.go
git commit -m "test: multi-turn integration test with mock claude script"
```

---

## Task 16: CLAUDE.md Updates

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update CLI interface docs**

Update the "Claude Code CLI Interface" section:

- Remove `--include-partial-messages` from the spawn command
- Remove `-p` from the spawn command for multi-turn agents
- Add stream-json input protocol documentation
- Note that `--permission-mode acceptEdits` (camelCase, not kebab-case)
- Update config path to `~/.claude-manager/`

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md for Phase 2 multi-turn protocol"
```

---

## Task 17: Manual Smoke Test

- [ ] **Step 1: Build both binaries**

```bash
make
```

- [ ] **Step 2: Start the daemon**

```bash
./clauded -debug
```

Expected: build version log, "daemon started" with `~/.claude-manager/` socket path.

- [ ] **Step 3: Connect TUI and spawn an agent**

```bash
./clauded-tui
```

Press `n`, type a prompt, press Enter. Expected: agent appears as `running`, streams output, transitions to `waiting_input`.

- [ ] **Step 4: Send follow-up input**

Press Enter on the agent to view detail, press `i`, type a follow-up, press Enter. Expected: agent transitions back to `running`, processes the follow-up, returns to `waiting_input`.

- [ ] **Step 5: Verify stats**

In the detail view, verify stats footer shows context %, token counts, cost, turns, duration.

- [ ] **Step 6: Verify shutdown**

Ctrl+C the daemon. Expected: logs show graceful shutdown — stdin closed, agents exit cleanly.

- [ ] **Step 7: Verify session persistence**

Check `~/.claude-manager/sessions.json` contains the session entry.

- [ ] **Step 8: Commit any fixes**

```bash
go test ./... -v
git add -A
git commit -m "fix: smoke test fixes for Phase 2"
```
