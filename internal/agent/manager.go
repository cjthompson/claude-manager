package agent

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/rules"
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
	ID        string            `json:"id"`
	Prompt    string            `json:"prompt"`
	State     string            `json:"state"`
	Started   time.Time         `json:"started"`
	SessionID string            `json:"session_id,omitempty"`
	Stats     events.AgentStats `json:"stats"`
}

type pendingPermission struct {
	request  events.PermissionRequest
	response chan events.PermissionDecision
}

// agentEntry holds the mutable state of a running or completed agent.
type agentEntry struct {
	id          string
	prompt      string
	workDir     string
	state       *StateMachine
	process     *Process
	cancel      context.CancelFunc
	started     time.Time
	sessionID   string
	stats       events.AgentStats
	pendingPerm *pendingPermission
}

// Manager wires Process + StateMachine + Bus to manage agent lifecycles.
type Manager struct {
	mu        sync.RWMutex
	agents    map[string]*agentEntry
	bus       *events.Bus
	sessions  *SessionStore
	rules     *rules.Engine
	configDir string
}

// NewManager creates a new Manager backed by the given event bus.
func NewManager(bus *events.Bus, sessions *SessionStore, rulesEngine *rules.Engine) *Manager {
	return &Manager{agents: make(map[string]*agentEntry), bus: bus, sessions: sessions, rules: rulesEngine}
}

// NewManagerWithConfigDir creates a new Manager with an explicit config directory for persisting layout.
func NewManagerWithConfigDir(bus *events.Bus, sessions *SessionStore, rulesEngine *rules.Engine, configDir string) *Manager {
	return &Manager{agents: make(map[string]*agentEntry), bus: bus, sessions: sessions, rules: rulesEngine, configDir: configDir}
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
			"--output-format", "stream-json",
			"--input-format", "stream-json",
			"--verbose",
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
		workDir: opts.WorkDir,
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

	// Send initial prompt via stdin (skip for resumed agents)
	if entry.prompt != "" {
		if err := entry.process.SendMessage("", entry.prompt); err != nil {
			slog.Warn("failed to send initial prompt", "agent_id", entry.id, "error", err)
		}
	}

	for ev := range eventCh {
		m.processStreamEvent(entry, ev)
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

	entry.stats.DurationSeconds = time.Since(entry.started).Seconds()
	slog.Info("agent finished", "agent_id", entry.id, "state", entry.state.Current(),
		"duration_s", fmt.Sprintf("%.1f", entry.stats.DurationSeconds),
		"tokens_in", entry.stats.TokensIn, "tokens_out", entry.stats.TokensOut,
		"tool_calls", entry.stats.ToolCalls, "turns", entry.stats.Turns,
		"cost", fmt.Sprintf("$%.4f", entry.stats.CostUSD),
		"context_pct", fmt.Sprintf("%.1f%%", entry.stats.ContextUsedPercent))
	finalStats := entry.stats
	m.bus.Publish(events.Event{
		Type:      finalEvent,
		AgentID:   entry.id,
		SessionID: entry.sessionID,
		State:     string(entry.state.Current()),
		Reason:    reason,
		Error:     reason,
		Timestamp: time.Now(),
		Stats:     &finalStats,
	})
}

// processStreamEvent converts a RawStreamEvent into daemon-level bus events.
func (m *Manager) processStreamEvent(entry *agentEntry, ev events.RawStreamEvent) {
	now := time.Now()
	switch ev.Type {
	case events.EventTypeSystem:
		slog.Debug("stream event", "agent_id", entry.id, "type", "system", "subtype", ev.Subtype)
		if ev.Subtype == string(events.SystemSubtypeInit) && ev.SessionID != "" {
			entry.sessionID = ev.SessionID
			if m.sessions != nil {
				m.sessions.Save(SessionEntry{
					AgentID: entry.id, SessionID: ev.SessionID,
					Prompt: entry.prompt, WorkDir: entry.workDir,
					Started: entry.started, State: string(entry.state.Current()),
				})
				_ = m.sessions.Flush()
			}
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
		statsCopy := entry.stats
		m.bus.Publish(events.Event{
			Type: events.DaemonEventAgentStateChanged, AgentID: entry.id,
			State: string(StateWaitingInput), Stats: &statsCopy, Timestamp: now,
		})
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

// SendInput sends a follow-up message to a waiting agent.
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

// CloseAgent closes the stdin of an agent, signaling it to finish.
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

// List returns a snapshot of all known agents.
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

// HandlePermissionRequest evaluates a permission request against rules.
// For "prompt" actions, it blocks until a client responds.
func (m *Manager) HandlePermissionRequest(sessionID string, req events.PermissionRequest) events.PermissionDecision {
	// Find agent by session ID
	m.mu.RLock()
	var entry *agentEntry
	for _, e := range m.agents {
		if e.sessionID == sessionID {
			entry = e
			break
		}
	}
	m.mu.RUnlock()

	if entry == nil {
		slog.Warn("permission request for unknown session", "session_id", sessionID, "tool", req.ToolName)
		return events.PermissionDecision{Behavior: "deny"}
	}

	action := m.rules.Evaluate(req.ToolName, req.ToolInput)

	switch action {
	case rules.ActionAccept:
		slog.Info("permission auto-accepted", "agent_id", entry.id, "tool", req.ToolName)
		return events.PermissionDecision{Behavior: "allow"}
	case rules.ActionDeny:
		slog.Info("permission auto-denied", "agent_id", entry.id, "tool", req.ToolName)
		return events.PermissionDecision{Behavior: "deny"}
	case rules.ActionPrompt:
		_ = entry.state.Transition(EventPermissionRequested)

		respCh := make(chan events.PermissionDecision, 1)
		entry.pendingPerm = &pendingPermission{request: req, response: respCh}

		m.bus.Publish(events.Event{
			Type:          events.DaemonEventPermissionPrompt,
			AgentID:       entry.id,
			Tool:          req.ToolName,
			ToolInput:     summarizeInput(req.ToolInput),
			PermissionReq: &req,
			State:         string(StateWaitingPermission),
			Timestamp:     time.Now(),
		})

		slog.Info("permission prompt sent", "agent_id", entry.id, "tool", req.ToolName)

		decision := <-respCh
		entry.pendingPerm = nil

		_ = entry.state.Transition(EventPermissionResolved)
		m.bus.Publish(events.Event{
			Type:      events.DaemonEventPermissionResolved,
			AgentID:   entry.id,
			State:     string(StateRunning),
			Timestamp: time.Now(),
		})

		slog.Info("permission resolved", "agent_id", entry.id, "tool", req.ToolName, "decision", decision.Behavior)
		return decision
	}

	return events.PermissionDecision{Behavior: "deny"}
}

// RespondPermission sends a permission decision to a waiting agent.
func (m *Manager) RespondPermission(agentID, decision string) error {
	m.mu.RLock()
	entry, ok := m.agents[agentID]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("agent %s not found", agentID)
	}
	if entry.pendingPerm == nil {
		return fmt.Errorf("agent %s has no pending permission request", agentID)
	}
	entry.pendingPerm.response <- events.PermissionDecision{Behavior: decision}
	return nil
}

// Shutdown gracefully shuts down all running agents by closing stdin,
// waiting for them to finish, and escalating to SIGTERM/SIGKILL if needed.
func (m *Manager) Shutdown(ctx context.Context) {
	m.mu.RLock()
	entries := make([]*agentEntry, 0, len(m.agents))
	for _, e := range m.agents {
		entries = append(entries, e)
	}
	m.mu.RUnlock()

	// Unblock pending permissions
	for _, e := range entries {
		if e.pendingPerm != nil {
			e.pendingPerm.response <- events.PermissionDecision{Behavior: "deny"}
		}
	}

	for _, e := range entries {
		if s := e.state.Current(); s == StateRunning || s == StateWaitingInput || s == StateWaitingPermission {
			e.process.CloseStdin()
		}
	}

	deadline := time.After(10 * time.Second)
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
				if s := e.state.Current(); s == StateRunning || s == StateWaitingInput || s == StateWaitingPermission {
					allDone = false
					break
				}
			}
			if allDone {
				return
			}
		}
	}

	for _, e := range entries {
		if s := e.state.Current(); s == StateRunning || s == StateWaitingInput || s == StateWaitingPermission {
			slog.Info("sending SIGTERM to agent", "agent_id", e.id)
			e.process.SignalGroup(syscall.SIGTERM)
		}
	}
	time.Sleep(3 * time.Second)
	for _, e := range entries {
		if s := e.state.Current(); s == StateRunning || s == StateWaitingInput || s == StateWaitingPermission {
			slog.Warn("sending SIGKILL to agent", "agent_id", e.id)
			e.process.SignalGroup(syscall.SIGKILL)
		}
	}
}

// SaveLayout atomically writes the given JSON layout data to configDir/layout.json.
func (m *Manager) SaveLayout(data json.RawMessage) error {
	if m.configDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return fmt.Errorf("get home dir: %w", err)
		}
		m.configDir = filepath.Join(home, ".claude-manager")
	}
	if err := os.MkdirAll(m.configDir, 0700); err != nil {
		return fmt.Errorf("create config dir: %w", err)
	}
	layoutPath := filepath.Join(m.configDir, "layout.json")
	tmpPath := layoutPath + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0600); err != nil {
		return fmt.Errorf("write layout tmp file: %w", err)
	}
	if err := os.Rename(tmpPath, layoutPath); err != nil {
		return fmt.Errorf("rename layout file: %w", err)
	}
	slog.Info("layout saved", "path", layoutPath, "bytes", len(data))
	return nil
}

// LoadLayout reads the layout from configDir/layout.json.
// Returns nil, nil if the file does not exist.
func (m *Manager) LoadLayout() (json.RawMessage, error) {
	if m.configDir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, fmt.Errorf("get home dir: %w", err)
		}
		m.configDir = filepath.Join(home, ".claude-manager")
	}
	layoutPath := filepath.Join(m.configDir, "layout.json")
	data, err := os.ReadFile(layoutPath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("read layout file: %w", err)
	}
	slog.Info("layout loaded", "path", layoutPath, "bytes", len(data))
	return json.RawMessage(data), nil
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
