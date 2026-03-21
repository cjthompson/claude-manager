package agent

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/cjthompson/claude-manager/internal/events"
)

// SpawnOptions configures how to spawn a new agent.
type SpawnOptions struct {
	Prompt  string
	Command string
	Args    []string
	WorkDir string
}

// AgentSummary is a read-only snapshot of an agent's state.
type AgentSummary struct {
	ID      string    `json:"id"`
	Prompt  string    `json:"prompt"`
	State   string    `json:"state"`
	Started time.Time `json:"started"`
}

// agentEntry holds the mutable state of a running or completed agent.
type agentEntry struct {
	id      string
	prompt  string
	state   *StateMachine
	process *Process
	cancel  context.CancelFunc
	started time.Time
}

// Manager wires Process + StateMachine + Bus to manage agent lifecycles.
type Manager struct {
	mu     sync.RWMutex
	agents map[string]*agentEntry
	bus    *events.Bus
}

// NewManager creates a new Manager backed by the given event bus.
func NewManager(bus *events.Bus) *Manager {
	return &Manager{agents: make(map[string]*agentEntry), bus: bus}
}

// Spawn creates and starts a new agent. Returns the agent ID.
// If Command is "claude" (default) and Args is empty, the standard
// Claude Code CLI flags are built from the Prompt.
func (m *Manager) Spawn(ctx context.Context, opts SpawnOptions) (string, error) {
	if opts.Command == "" {
		opts.Command = "claude"
	}
	if len(opts.Args) == 0 && opts.Command == "claude" {
		opts.Args = []string{
			"-p", opts.Prompt,
			"--output-format", "stream-json",
			"--verbose",
			"--max-turns", "1",
			"--permission-mode", "acceptEdits",
		}
	}

	id := m.generateID()
	proc, err := NewProcess(ProcessConfig{Command: opts.Command, Args: opts.Args, WorkDir: opts.WorkDir})
	if err != nil {
		return "", fmt.Errorf("create process: %w", err)
	}

	agentCtx, cancel := context.WithCancel(ctx)
	entry := &agentEntry{
		id:      id,
		prompt:  opts.Prompt,
		state:   NewStateMachine(StateIdle),
		process: proc,
		cancel:  cancel,
		started: time.Now(),
	}

	m.mu.Lock()
	m.agents[id] = entry
	m.mu.Unlock()

	_ = entry.state.Transition(EventStarted)
	m.bus.Publish(events.Event{
		Type:      events.DaemonEventAgentSpawned,
		AgentID:   id,
		Prompt:    opts.Prompt,
		State:     string(StateRunning),
		Timestamp: time.Now(),
	})

	slog.Info("agent spawned", "agent_id", id, "prompt", truncate(opts.Prompt, 100))
	go m.runAgent(agentCtx, entry)
	return id, nil
}

// runAgent drives the agent goroutine: runs the process, publishes stream events,
// and publishes a final done/error event when the process exits.
func (m *Manager) runAgent(ctx context.Context, entry *agentEntry) {
	eventCh := make(chan events.RawStreamEvent, 256)
	errCh := make(chan error, 1)
	go func() { errCh <- entry.process.Run(ctx, eventCh); close(eventCh) }()

	var sessionID string
	var totalIn, totalOut, toolCalls int
	for ev := range eventCh {
		m.processStreamEvent(entry, ev, &sessionID, &totalIn, &totalOut, &toolCalls)
	}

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

	elapsed := time.Since(entry.started).Seconds()
	slog.Info("agent finished", "agent_id", entry.id, "state", entry.state.Current(), "duration_s", fmt.Sprintf("%.1f", elapsed), "tokens_in", totalIn, "tokens_out", totalOut, "tool_calls", toolCalls)
	m.bus.Publish(events.Event{
		Type:      finalEvent,
		AgentID:   entry.id,
		SessionID: sessionID,
		State:     string(entry.state.Current()),
		Reason:    reason,
		Error:     reason,
		Timestamp: time.Now(),
		Stats: &events.AgentStats{
			TokensIn:        totalIn,
			TokensOut:       totalOut,
			ToolCalls:       toolCalls,
			DurationSeconds: elapsed,
		},
	})
}

// processStreamEvent converts a RawStreamEvent into daemon-level bus events.
func (m *Manager) processStreamEvent(
	entry *agentEntry,
	ev events.RawStreamEvent,
	sessionID *string,
	totalIn, totalOut, toolCalls *int,
) {
	now := time.Now()
	switch ev.Type {
	case events.EventTypeSystem:
		slog.Debug("stream event", "agent_id", entry.id, "type", "system", "subtype", ev.Subtype)
		if ev.Subtype == string(events.SystemSubtypeInit) && ev.SessionID != "" {
			*sessionID = ev.SessionID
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
					Type:      events.DaemonEventTextDelta,
					AgentID:   entry.id,
					Text:      block.Text,
					Timestamp: now,
				})
			case events.ContentTypeToolUse:
				*toolCalls++
				slog.Debug("stream event", "agent_id", entry.id, "type", "tool_use", "tool", block.Name)
				m.bus.Publish(events.Event{
					Type:      events.DaemonEventToolUse,
					AgentID:   entry.id,
					Tool:      block.Name,
					ToolInput: summarizeInput(block.Input),
					Timestamp: now,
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
					Type:       events.DaemonEventToolResult,
					AgentID:    entry.id,
					ToolOutput: truncate(output, 500),
					Timestamp:  now,
				})
			}
		}

	case events.EventTypeResult:
		slog.Debug("stream event", "agent_id", entry.id, "type", "result", "stop_reason", ev.StopReason)
		if ev.Usage != nil {
			*totalIn += ev.Usage.InputTokens
			*totalOut += ev.Usage.OutputTokens
		}
	}
}

// Kill cancels the context for a running agent, causing its process to be killed.
func (m *Manager) Kill(id string) error {
	m.mu.RLock()
	entry, ok := m.agents[id]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("agent %s not found", id)
	}
	entry.cancel()
	return nil
}

// List returns a snapshot of all known agents.
func (m *Manager) List() []AgentSummary {
	m.mu.RLock()
	defer m.mu.RUnlock()
	result := make([]AgentSummary, 0, len(m.agents))
	for _, entry := range m.agents {
		result = append(result, AgentSummary{
			ID:      entry.id,
			Prompt:  entry.prompt,
			State:   string(entry.state.Current()),
			Started: entry.started,
		})
	}
	return result
}

// generateID returns a unique agent ID in the form "agent-<8-hex-chars>".
func (m *Manager) generateID() string {
	for {
		b := make([]byte, 4)
		_, _ = rand.Read(b)
		id := "agent-" + hex.EncodeToString(b)
		m.mu.RLock()
		_, exists := m.agents[id]
		m.mu.RUnlock()
		if !exists {
			return id
		}
	}
}

// summarizeInput extracts a short description of a tool's input map.
func summarizeInput(input map[string]any) string {
	if cmd, ok := input["command"]; ok {
		return truncate(fmt.Sprint(cmd), 200)
	}
	if path, ok := input["file_path"]; ok {
		return fmt.Sprint(path)
	}
	return ""
}

// truncate shortens s to max bytes, appending "..." if truncated.
func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}
