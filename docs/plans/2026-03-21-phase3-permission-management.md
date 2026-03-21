# Phase 3: Auto-Accept Rules + Permission Management — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `--permission-mode acceptEdits` with a hook-based permission system: rule engine auto-decides or forwards to TUI for user approval.

**Architecture:** A hook binary (`clauded-hook`) is invoked by Claude Code for every tool permission request. It connects to the daemon socket, the daemon evaluates rules (accept/deny/prompt), and either responds immediately or publishes a permission prompt to TUI clients and waits for their response.

**Tech Stack:** Go 1.22+, bubbletea, lipgloss, filepath.Match for glob patterns.

**Spec:** `docs/specs/2026-03-21-phase3-permission-management-design.md`

---

## File Structure

```
claude-manager/
├── cmd/
│   └── clauded-hook/
│       └── main.go                  # CREATE: hook binary entry point
├── internal/
│   ├── rules/
│   │   ├── engine.go                # CREATE: rule evaluation engine
│   │   ├── engine_test.go           # CREATE: tests
│   │   └── defaults.go              # CREATE: default rule set
│   ├── agent/
│   │   ├── state.go                 # MODIFY: add waiting_permission state
│   │   ├── state_test.go            # MODIFY: test new transitions
│   │   └── manager.go              # MODIFY: HandlePermissionRequest, remove acceptEdits, pending permissions
│   ├── events/
│   │   └── types.go                 # MODIFY: add permission event types
│   └── transport/
│       ├── protocol.go              # MODIFY: add permission commands
│       └── unix.go                  # MODIFY: handle permission commands
├── pkg/client/
│   └── client.go                    # MODIFY: add RespondPermission method
├── tui/
│   ├── app.go                       # MODIFY: permission prompt view
│   ├── style/style.go               # MODIFY: add WaitingPermission style
│   └── views/
│       ├── agents.go                # MODIFY: waiting_permission styling
│       └── detail.go                # MODIFY: permission prompt display
├── Makefile                         # MODIFY: build clauded-hook
└── CLAUDE.md                        # MODIFY: update permission docs
```

---

## Task 1: Rule Engine

**Files:**
- Create: `internal/rules/engine.go`
- Create: `internal/rules/engine_test.go`
- Create: `internal/rules/defaults.go`

- [ ] **Step 1: Write failing tests**

Create `internal/rules/engine_test.go`:

```go
package rules

import (
	"testing"
)

func TestEvaluateAcceptByToolName(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Read", "Glob", "Grep"}},
	})
	if got := e.Evaluate("Read", nil); got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
}

func TestEvaluateDenyByPattern(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionDeny, Tools: []string{"Bash"}, Pattern: "rm -rf /*"},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "rm -rf /home"})
	if got != ActionDeny {
		t.Errorf("expected deny, got %s", got)
	}
}

func TestEvaluateAcceptByPattern(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git *"},
		{Action: ActionPrompt, Tools: []string{"Bash"}},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "git status"})
	if got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
}

func TestEvaluateFirstMatchWins(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git *"},
		{Action: ActionDeny, Tools: []string{"Bash"}},
	})
	// "git push" matches the first rule
	got := e.Evaluate("Bash", map[string]any{"command": "git push"})
	if got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
	// "echo hello" doesn't match first rule, hits second
	got = e.Evaluate("Bash", map[string]any{"command": "echo hello"})
	if got != ActionDeny {
		t.Errorf("expected deny, got %s", got)
	}
}

func TestEvaluateDefaultPrompt(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Read"}},
	})
	// Bash not in any rule — default is prompt
	got := e.Evaluate("Bash", map[string]any{"command": "ls"})
	if got != ActionPrompt {
		t.Errorf("expected prompt, got %s", got)
	}
}

func TestEvaluateWritePatternMatchesFilePath(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionDeny, Tools: []string{"Write"}, Pattern: "/etc/*"},
		{Action: ActionAccept, Tools: []string{"Write"}},
	})
	got := e.Evaluate("Write", map[string]any{"file_path": "/etc/passwd"})
	if got != ActionDeny {
		t.Errorf("expected deny, got %s", got)
	}
	got = e.Evaluate("Write", map[string]any{"file_path": "/tmp/test.txt"})
	if got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
}
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
go test ./internal/rules/ -v
```

Expected: compilation error.

- [ ] **Step 3: Implement engine**

Create `internal/rules/engine.go`:

```go
package rules

import (
	"fmt"
	"path/filepath"
)

type Action string

const (
	ActionAccept Action = "accept"
	ActionDeny   Action = "deny"
	ActionPrompt Action = "prompt"
)

type Rule struct {
	Action  Action   `json:"action"`
	Tools   []string `json:"tools"`
	Pattern string   `json:"pattern,omitempty"`
}

type Engine struct {
	rules []Rule
}

func NewEngine(rules []Rule) *Engine {
	return &Engine{rules: rules}
}

// Evaluate returns the action for a given tool and input.
// Rules are evaluated in order; first match wins. Default: prompt.
func (e *Engine) Evaluate(toolName string, toolInput map[string]any) Action {
	for _, r := range e.rules {
		if !toolMatches(r.Tools, toolName) {
			continue
		}
		if r.Pattern == "" {
			return r.Action
		}
		if patternMatches(r.Pattern, toolName, toolInput) {
			return r.Action
		}
	}
	return ActionPrompt
}

func toolMatches(tools []string, name string) bool {
	for _, t := range tools {
		if t == name {
			return true
		}
	}
	return false
}

func patternMatches(pattern, toolName string, input map[string]any) string {
	var value string
	switch toolName {
	case "Bash":
		value = fmt.Sprint(input["command"])
	case "Write", "Edit", "Read":
		value = fmt.Sprint(input["file_path"])
	default:
		return false
	}
	matched, _ := filepath.Match(pattern, value)
	return matched
}
```

Note: `patternMatches` return type should be `bool`, not `string`. Fix that.

- [ ] **Step 4: Create defaults**

Create `internal/rules/defaults.go`:

```go
package rules

import (
	"encoding/json"
	"os"
)

var DefaultRules = []Rule{
	{Action: ActionAccept, Tools: []string{"Read", "Glob", "Grep", "LS", "WebSearch"}},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git log*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git diff*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git status*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go test*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go build*"},
	{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "go vet*"},
	{Action: ActionDeny, Tools: []string{"Bash"}, Pattern: "rm -rf /*"},
	{Action: ActionPrompt, Tools: []string{"Bash", "Write", "Edit"}},
}

func LoadRules(path string) ([]Rule, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return DefaultRules, nil
		}
		return nil, err
	}
	var rules []Rule
	if err := json.Unmarshal(data, &rules); err != nil {
		return nil, err
	}
	return rules, nil
}
```

- [ ] **Step 5: Run tests**

```bash
go test ./internal/rules/ -v
```

Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add internal/rules/
git commit -m "feat: rule engine for permission auto-accept/deny/prompt"
```

---

## Task 2: State Machine — Add waiting_permission

**Files:**
- Modify: `internal/agent/state.go`
- Modify: `internal/agent/state_test.go`

- [ ] **Step 1: Add new state and transitions**

Add to `internal/agent/state.go`:

```go
StateWaitingPermission State = "waiting_permission"
```

Add new events:
```go
EventPermissionRequested StateEvent = "permission_requested"
EventPermissionResolved  StateEvent = "permission_resolved"
```

Update transitions:
```go
var transitions = map[State]map[StateEvent]State{
	StateIdle:              {EventStarted: StateRunning},
	StateRunning:           {EventTurnComplete: StateWaitingInput, EventCompleted: StateDone, EventErrored: StateError, EventPermissionRequested: StateWaitingPermission},
	StateWaitingInput:      {EventInputSent: StateRunning, EventCompleted: StateDone, EventErrored: StateError},
	StateWaitingPermission: {EventPermissionResolved: StateRunning, EventErrored: StateError},
}
```

- [ ] **Step 2: Add test cases**

```go
{"running to waiting_permission", agent.StateRunning, agent.EventPermissionRequested, agent.StateWaitingPermission, false},
{"waiting_permission to running", agent.StateWaitingPermission, agent.EventPermissionResolved, agent.StateRunning, false},
{"waiting_permission to error", agent.StateWaitingPermission, agent.EventErrored, agent.StateError, false},
{"waiting_permission completed invalid", agent.StateWaitingPermission, agent.EventCompleted, agent.StateWaitingPermission, true},
```

- [ ] **Step 3: Run tests**

```bash
go test ./internal/agent/ -v -run TestStateTransitions
```

- [ ] **Step 4: Commit**

```bash
git add internal/agent/state.go internal/agent/state_test.go
git commit -m "feat: add waiting_permission state for permission hook flow"
```

---

## Task 3: Event Types + Transport Protocol

**Files:**
- Modify: `internal/events/types.go`
- Modify: `internal/transport/protocol.go`

- [ ] **Step 1: Add permission event types**

In `internal/events/types.go`, add daemon event types:

```go
DaemonEventPermissionPrompt   DaemonEventType = "permission_prompt"
DaemonEventPermissionResolved DaemonEventType = "permission_resolved"
```

Add permission request/decision types:

```go
type PermissionRequest struct {
	ToolName  string         `json:"tool_name"`
	ToolInput map[string]any `json:"tool_input"`
	SessionID string         `json:"session_id"`
	CWD       string         `json:"cwd"`
}

type PermissionDecision struct {
	Behavior string `json:"behavior"` // "allow" or "deny"
}
```

Add fields to Event for permission prompts:

```go
PermissionReq *PermissionRequest `json:"permission_req,omitempty"`
```

- [ ] **Step 2: Add transport commands**

In `internal/transport/protocol.go`:

```go
CmdPermissionRequest  CommandType = "permission_request"
CmdPermissionResponse CommandType = "permission_response"
```

Add to Command struct:

```go
ToolName  string         `json:"tool_name,omitempty"`
ToolInputRaw map[string]any `json:"tool_input,omitempty"`
Decision  string         `json:"decision,omitempty"` // "allow" or "deny"
```

Add response type:

```go
RespPermissionDecision ResponseType = "permission_decision"
```

Add to Response struct:

```go
Decision string `json:"decision,omitempty"`
```

- [ ] **Step 3: Verify build**

```bash
go build ./...
```

- [ ] **Step 4: Commit**

```bash
git add internal/events/types.go internal/transport/protocol.go
git commit -m "feat: add permission event types and transport commands"
```

---

## Task 4: Manager — HandlePermissionRequest

**Files:**
- Modify: `internal/agent/manager.go`

- [ ] **Step 1: Add pending permission tracking to agentEntry**

```go
type pendingPermission struct {
	request  events.PermissionRequest
	response chan events.PermissionDecision
}
```

Add to agentEntry:
```go
pendingPerm *pendingPermission
```

- [ ] **Step 2: Add HandlePermissionRequest method**

```go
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
		// Unknown session — deny by default
		return events.PermissionDecision{Behavior: "deny"}
	}

	// Evaluate rules
	action := m.rules.Evaluate(req.ToolName, req.ToolInput)

	switch action {
	case rules.ActionAccept:
		slog.Info("permission auto-accepted", "agent_id", entry.id, "tool", req.ToolName)
		return events.PermissionDecision{Behavior: "allow"}
	case rules.ActionDeny:
		slog.Info("permission auto-denied", "agent_id", entry.id, "tool", req.ToolName)
		return events.PermissionDecision{Behavior: "deny"}
	case rules.ActionPrompt:
		// Transition to waiting_permission
		_ = entry.state.Transition(EventPermissionRequested)

		respCh := make(chan events.PermissionDecision, 1)
		entry.pendingPerm = &pendingPermission{request: req, response: respCh}

		// Publish prompt to TUI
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

		// Block waiting for TUI response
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
```

- [ ] **Step 3: Add RespondPermission method**

```go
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
```

- [ ] **Step 4: Add rules engine to Manager**

```go
type Manager struct {
	mu       sync.RWMutex
	agents   map[string]*agentEntry
	bus      *events.Bus
	sessions *SessionStore
	rules    *rules.Engine
}

func NewManager(bus *events.Bus, sessions *SessionStore, rulesEngine *rules.Engine) *Manager {
	return &Manager{agents: make(map[string]*agentEntry), bus: bus, sessions: sessions, rules: rulesEngine}
}
```

- [ ] **Step 5: Remove --permission-mode acceptEdits from default spawn args**

In `Spawn`, update the default args:
```go
if len(opts.Args) == 0 && opts.Command == "claude" {
	opts.Args = []string{
		"--output-format", "stream-json",
		"--input-format", "stream-json",
		"--verbose",
	}
}
```

- [ ] **Step 6: Update Shutdown to handle waiting_permission agents**

In `Shutdown`, the state checks need to include `StateWaitingPermission`:
```go
if s := e.state.Current(); s == StateRunning || s == StateWaitingInput || s == StateWaitingPermission {
```

Also unblock any pending permissions on shutdown:
```go
for _, e := range entries {
	if e.pendingPerm != nil {
		e.pendingPerm.response <- events.PermissionDecision{Behavior: "deny"}
	}
}
```

- [ ] **Step 7: Verify build**

```bash
go build ./...
```

- [ ] **Step 8: Commit**

```bash
git add internal/agent/manager.go
git commit -m "feat: permission request handling with rule evaluation and TUI prompting"
```

---

## Task 5: Wire Rules into Daemon

**Files:**
- Modify: `internal/daemon/daemon.go`
- Modify: `internal/agent/manager_test.go`
- Modify: `internal/transport/unix_test.go`

- [ ] **Step 1: Load rules in daemon.New**

```go
func New(cfg Config) *Daemon {
	bus := events.NewBus()
	dir := filepath.Dir(cfg.SocketPath)
	sessPath := filepath.Join(dir, "sessions.json")
	sessions := agent.NewSessionStore(sessPath)
	_ = sessions.Load()
	rulesPath := filepath.Join(dir, "rules.json")
	rulesList, err := rules.LoadRules(rulesPath)
	if err != nil {
		slog.Warn("failed to load rules, using defaults", "error", err)
		rulesList = rules.DefaultRules
	}
	engine := rules.NewEngine(rulesList)
	return &Daemon{config: cfg, bus: bus, mgr: agent.NewManager(bus, sessions, engine)}
}
```

- [ ] **Step 2: Update all NewManager calls in tests**

All tests calling `NewManager(bus, sessions)` need the rules engine:
```go
engine := rules.NewEngine(rules.DefaultRules)
mgr := NewManager(bus, sessions, engine)
```

- [ ] **Step 3: Run tests**

```bash
go test ./... -short -v
```

- [ ] **Step 4: Commit**

```bash
git add internal/daemon/daemon.go internal/agent/manager_test.go internal/transport/unix_test.go
git commit -m "feat: wire rules engine into daemon and fix test signatures"
```

---

## Task 6: Transport — Permission Command Handlers

**Files:**
- Modify: `internal/transport/unix.go`

- [ ] **Step 1: Add permission command handlers**

```go
case CmdPermissionRequest:
	decision := s.mgr.HandlePermissionRequest(cmd.SessionID, events.PermissionRequest{
		ToolName:  cmd.ToolName,
		ToolInput: cmd.ToolInputRaw,
		SessionID: cmd.SessionID,
		CWD:       cmd.WorkDir,
	})
	writeLine(Response{Type: RespPermissionDecision, ID: cmd.ID, Decision: decision.Behavior})

case CmdPermissionResponse:
	if err := s.mgr.RespondPermission(cmd.AgentID, cmd.Decision); err != nil {
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
		return
	}
	writeLine(Response{Type: RespPong, ID: cmd.ID})
```

Note: `CmdPermissionRequest` will BLOCK the connection handler goroutine until the permission is resolved (by a TUI client sending `CmdPermissionResponse` on a different connection). This is fine — each connection has its own goroutine.

- [ ] **Step 2: Verify build**

```bash
go build ./...
```

- [ ] **Step 3: Commit**

```bash
git add internal/transport/unix.go
git commit -m "feat: add permission request/response transport handlers"
```

---

## Task 7: Client + Hook Binary

**Files:**
- Modify: `pkg/client/client.go`
- Create: `cmd/clauded-hook/main.go`
- Modify: `Makefile`

- [ ] **Step 1: Add RespondPermission to client**

```go
func (c *Client) RespondPermission(agentID, decision string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdPermissionResponse, ID: id, AgentID: agentID, Decision: decision}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}
```

- [ ] **Step 2: Create hook binary**

Create `cmd/clauded-hook/main.go`:

```go
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"time"
)

type hookInput struct {
	SessionID string         `json:"session_id"`
	CWD       string         `json:"cwd"`
	ToolName  string         `json:"tool_name"`
	ToolInput map[string]any `json:"tool_input"`
}

type command struct {
	Type      string         `json:"type"`
	ID        string         `json:"id"`
	SessionID string         `json:"session_id,omitempty"`
	ToolName  string         `json:"tool_name,omitempty"`
	ToolInput map[string]any `json:"tool_input,omitempty"`
	WorkDir   string         `json:"working_dir,omitempty"`
}

type response struct {
	Type     string `json:"type"`
	ID       string `json:"id"`
	Decision string `json:"decision,omitempty"`
	Error    string `json:"error,omitempty"`
}

type hookOutput struct {
	HookSpecificOutput struct {
		HookEventName string `json:"hookEventName"`
		Decision      struct {
			Behavior string `json:"behavior"`
		} `json:"decision"`
	} `json:"hookSpecificOutput"`
}

func main() {
	// Read permission request from stdin
	data, err := io.ReadAll(os.Stdin)
	if err != nil {
		os.Exit(1)
	}

	var input hookInput
	if err := json.Unmarshal(data, &input); err != nil {
		os.Exit(1)
	}

	// Connect to daemon
	home, _ := os.UserHomeDir()
	sockPath := filepath.Join(home, ".claude-manager", "clauded.sock")
	conn, err := net.DialTimeout("unix", sockPath, 5*time.Second)
	if err != nil {
		// Daemon not running — exit without output (defer to Claude Code default)
		os.Exit(0)
	}
	defer conn.Close()

	// Set deadline for the entire operation
	conn.SetDeadline(time.Now().Add(290 * time.Second))

	// Send permission request command
	cmd := command{
		Type:      "permission_request",
		ID:        "hook-1",
		SessionID: input.SessionID,
		ToolName:  input.ToolName,
		ToolInput: input.ToolInput,
		WorkDir:   input.CWD,
	}
	cmdData, _ := json.Marshal(cmd)
	cmdData = append(cmdData, '\n')
	conn.Write(cmdData)

	// Read response (scan for our response ID)
	buf := make([]byte, 0, 4096)
	tmp := make([]byte, 4096)
	for {
		n, err := conn.Read(tmp)
		if err != nil {
			os.Exit(0)
		}
		buf = append(buf, tmp[:n]...)
		// Try to find a complete JSON line
		for i := 0; i < len(buf); i++ {
			if buf[i] == '\n' {
				line := buf[:i]
				buf = buf[i+1:]
				i = -1 // reset

				var resp response
				if json.Unmarshal(line, &resp) == nil && resp.ID == "hook-1" {
					if resp.Decision == "" || resp.Error != "" {
						os.Exit(0)
					}
					// Write hook output
					out := hookOutput{}
					out.HookSpecificOutput.HookEventName = "PermissionRequest"
					out.HookSpecificOutput.Decision.Behavior = resp.Decision
					json.NewEncoder(os.Stdout).Encode(out)
					os.Exit(0)
				}
			}
		}
	}
}
```

- [ ] **Step 3: Update Makefile**

Add `clauded-hook` target:

```makefile
all: clauded clauded-tui clauded-hook

clauded-hook:
	go build -ldflags "$(LDFLAGS)" -o clauded-hook ./cmd/clauded-hook/
```

And add to clean:
```makefile
clean:
	rm -f clauded clauded-tui clauded-hook
```

Update .PHONY:
```makefile
.PHONY: all clean clauded clauded-tui clauded-hook
```

- [ ] **Step 4: Build all**

```bash
make
```

- [ ] **Step 5: Commit**

```bash
git add pkg/client/client.go cmd/clauded-hook/main.go Makefile
git commit -m "feat: hook binary and client RespondPermission method"
```

---

## Task 8: TUI — Permission Prompt

**Files:**
- Modify: `tui/style/style.go`
- Modify: `tui/app.go`
- Modify: `tui/views/agents.go`
- Modify: `tui/views/detail.go`

- [ ] **Step 1: Add style**

In `tui/style/style.go`:
```go
WaitingPermission = lipgloss.NewStyle().Bold(true).Foreground(lipgloss.Color("196"))
```

- [ ] **Step 2: Handle permission events in app.go**

In `handleEvent`, add:
```go
case events.DaemonEventPermissionPrompt:
	d.State = "waiting_permission"
	if ev.PermissionReq != nil {
		d.PendingTool = ev.Tool
		d.PendingToolInput = ev.ToolInput
	}
case events.DaemonEventPermissionResolved:
	d.State = ev.State
	d.PendingTool = ""
	d.PendingToolInput = ""
```

Add fields to AgentDetail in `views/detail.go`:
```go
PendingTool      string
PendingToolInput string
```

- [ ] **Step 3: Add permission key handling**

In the detail view key handling, add:
```go
case "a":
	if m.view == viewDetail && m.selected < len(m.agentIDs) {
		if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_permission" {
			_ = m.client.RespondPermission(m.agentIDs[m.selected], "allow")
		}
	}
case "d":
	if m.view == viewDetail && m.selected < len(m.agentIDs) {
		if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_permission" {
			_ = m.client.RespondPermission(m.agentIDs[m.selected], "deny")
		}
	}
```

- [ ] **Step 4: Update agents list for waiting_permission**

In `views/agents.go`, add to state style switch:
```go
case "waiting_permission":
	stateStyle = style.WaitingPermission.Render
```

- [ ] **Step 5: Update detail view for permission prompt**

In `views/detail.go`, add before the help line when in waiting_permission state:
```go
if d.State == "waiting_permission" && d.PendingTool != "" {
	b.WriteString("\n")
	b.WriteString(style.WaitingPermission.Render("Permission needed:"))
	b.WriteString("\n")
	b.WriteString(fmt.Sprintf("  %s: %s", d.PendingTool, d.PendingToolInput))
	b.WriteString("\n")
}
```

Update help text:
```go
if d.State == "waiting_permission" {
	help = "a: accept  d: deny  esc: back  q: quit"
}
```

- [ ] **Step 6: Verify build**

```bash
go build ./...
```

- [ ] **Step 7: Commit**

```bash
git add tui/
git commit -m "feat: TUI permission prompt with accept/deny keybindings"
```

---

## Task 9: Integration Test

**Files:**
- Modify: `internal/daemon/integration_test.go`

- [ ] **Step 1: Write permission integration test**

This test verifies the full flow: spawn agent → hook sends permission request → daemon evaluates rules → for "prompt" actions, daemon publishes event and waits → client responds → hook gets decision.

Since we can't easily test the hook binary in-process, test the Manager.HandlePermissionRequest directly:

```go
func TestIntegrationPermissionRequest(t *testing.T) {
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

	// Spawn a mock agent to get an entry in the manager
	agentID, err := d.Manager().Spawn(ctx, agent.SpawnOptions{
		Prompt:  "test",
		Command: "sleep",
		Args:    []string{"60"},
		WorkDir: tmpDir,
	})
	if err != nil {
		t.Fatalf("spawn: %v", err)
	}
	time.Sleep(200 * time.Millisecond)

	// Get the session ID (it won't have one since sleep doesn't emit init, so we set it directly)
	// Instead, test rule evaluation directly
	// Auto-accept: Read tool should be accepted by default rules
	decision := d.Manager().HandlePermissionRequest("unknown-session", events.PermissionRequest{
		ToolName: "Read",
		ToolInput: map[string]any{"file_path": "/tmp/test"},
	})
	if decision.Behavior != "allow" {
		t.Errorf("expected allow for Read, got %s", decision.Behavior)
	}

	// Auto-deny: rm -rf /* should be denied
	decision = d.Manager().HandlePermissionRequest("unknown-session", events.PermissionRequest{
		ToolName: "Bash",
		ToolInput: map[string]any{"command": "rm -rf /home"},
	})
	if decision.Behavior != "deny" {
		t.Errorf("expected deny for rm -rf, got %s", decision.Behavior)
	}

	// Cleanup
	d.Manager().Kill(agentID)
	cancel()
	<-daemonErr
}
```

- [ ] **Step 2: Run test**

```bash
go test ./internal/daemon/ -v -run TestIntegrationPermission -timeout 30s
```

- [ ] **Step 3: Commit**

```bash
git add internal/daemon/integration_test.go
git commit -m "test: permission request integration test"
```

---

## Task 10: CLAUDE.md + Docs

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update permission docs**

Update CLAUDE.md:
- Change "Phase 1-2: use `--permission-mode acceptEdits`" to "Phase 3: PermissionRequest hook via `clauded-hook` binary"
- Add docs about rules.json format
- Add docs about hook registration in settings.json
- Note: `clauded-hook` must be in PATH or referenced by absolute path in settings.json

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md for Phase 3 permission management"
```

---

## Task 11: Manual Smoke Test

- [ ] **Step 1: Build all binaries**

```bash
make
```

- [ ] **Step 2: Register hook in Claude Code settings**

Add to `~/.claude/settings.json` (or project-level):
```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/absolute/path/to/clauded-hook",
            "timeout": 300
          }
        ]
      }
    ]
  }
}
```

- [ ] **Step 3: Start daemon, connect TUI**

- [ ] **Step 4: Spawn agent with a prompt that triggers a Write/Edit**

- [ ] **Step 5: Verify permission prompt appears in TUI**

- [ ] **Step 6: Accept/deny and verify agent continues/stops**

- [ ] **Step 7: Verify auto-accept rules (Read, git commands) don't prompt**

- [ ] **Step 8: Commit any fixes**
