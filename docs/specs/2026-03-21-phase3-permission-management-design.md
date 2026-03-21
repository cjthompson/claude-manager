# Phase 3: Auto-Accept Rules + Permission Management

**Goal:** Replace `--permission-mode acceptEdits` with configurable permission rules. A hook binary intercepts Claude Code's PermissionRequest events, evaluates them against a rule engine, and either auto-decides or forwards to the user via the TUI.

**Prerequisite:** Phase 2 (multi-turn agents, `waiting_input` state, TUI input mode).

---

## Context

Phase 2 agents run with `--permission-mode acceptEdits` which auto-approves everything. This is fine for development but dangerous for production use. Phase 3 adds:

1. A **hook binary** (`clauded-hook`) that Claude Code invokes for every tool permission request
2. A **rule engine** that evaluates requests against configurable rules (accept/deny/prompt)
3. A **permission prompt** in the TUI when the rule engine says "ask the user"
4. A new agent state `waiting_permission` for when an agent is blocked on a permission decision

### How PermissionRequest Hooks Work

From the investigation (`docs/investigations/permission-prompt-tool-investigation.md`):

- Claude Code calls the hook binary synchronously, blocking until it responds
- Hook receives JSON on stdin with `tool_name`, `tool_input`, `session_id`, `cwd`, etc.
- Hook returns JSON on stdout: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}`
- Returning empty stdout (or exiting without output) defers to Claude Code's default behavior
- Hook timeout is configurable (default 300s)

---

## Architecture

```
Claude Code subprocess
    │
    ├── PermissionRequest hook fires
    │   └── clauded-hook binary invoked
    │       ├── Reads JSON from stdin
    │       ├── Connects to daemon via Unix socket
    │       ├── Sends permission_request command
    │       ├── Daemon evaluates rules:
    │       │   ├── "accept" → immediate response
    │       │   ├── "deny" → immediate response
    │       │   └── "prompt" → publish event, wait for client response
    │       ├── Receives decision
    │       └── Writes allow/deny JSON to stdout
    │
    └── Claude Code continues/fails based on decision
```

The hook binary is a thin client — it connects to the daemon socket, sends the request, waits for the decision, and relays it back. All logic lives in the daemon.

---

## 1. Hook Binary

### 1.1 `cmd/clauded-hook/main.go`

A standalone Go binary, as small and fast as possible:

1. Read JSON from stdin (the PermissionRequest payload)
2. Connect to daemon Unix socket at `~/.claude-manager/clauded.sock`
3. Send a `permission_request` command with the full payload
4. Wait for a `permission_response` from the daemon
5. Write the response JSON to stdout
6. Exit

If the daemon is unreachable or times out, the hook exits without output (defer to Claude Code default behavior — which denies in non-interactive mode).

### 1.2 Wire Format

Hook stdin (from Claude Code):
```json
{
  "session_id": "uuid",
  "cwd": "/path",
  "hook_event_name": "PermissionRequest",
  "tool_name": "Bash",
  "tool_input": {"command": "git push"},
  "permission_suggestions": [...]
}
```

Hook stdout (to Claude Code):
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PermissionRequest",
    "decision": {"behavior": "allow"}
  }
}
```

Or for deny: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny"}}}`

---

## 2. Rule Engine

### 2.1 `internal/rules/engine.go`

Rules are evaluated in order; first match wins. Default action: `prompt`.

```go
type Action string

const (
    ActionAccept Action = "accept"
    ActionDeny   Action = "deny"
    ActionPrompt Action = "prompt"
)

type Rule struct {
    Action  Action   `json:"action"`
    Tools   []string `json:"tools"`
    Pattern string   `json:"pattern,omitempty"` // glob match on tool input
}

type Engine struct {
    rules []Rule
}

func (e *Engine) Evaluate(toolName string, toolInput map[string]any) Action
```

### 2.2 Pattern Matching

For `Bash` tools, `pattern` matches against the `command` field using filepath.Match-style globs:
- `"git *"` matches `git push`, `git status`, etc.
- `"rm -rf *"` matches destructive commands

For `Write`/`Edit` tools, `pattern` matches against `file_path`.

For other tools, `pattern` is ignored (match on tool name only).

### 2.3 Default Rules

Ship with sensible defaults that can be overridden:

```json
[
    {"action": "accept", "tools": ["Read", "Glob", "Grep", "LS", "WebSearch"]},
    {"action": "accept", "tools": ["Bash"], "pattern": "git log*"},
    {"action": "accept", "tools": ["Bash"], "pattern": "git diff*"},
    {"action": "accept", "tools": ["Bash"], "pattern": "git status*"},
    {"action": "accept", "tools": ["Bash"], "pattern": "go test*"},
    {"action": "accept", "tools": ["Bash"], "pattern": "go build*"},
    {"action": "accept", "tools": ["Bash"], "pattern": "go vet*"},
    {"action": "deny", "tools": ["Bash"], "pattern": "rm -rf /*"},
    {"action": "prompt", "tools": ["Bash", "Write", "Edit"]}
]
```

### 2.4 Rules Storage

Rules stored in `~/.claude-manager/rules.json`. Loaded on daemon startup, reloaded on SIGHUP. No TOML parsing yet — JSON is simpler and already used everywhere.

---

## 3. Daemon Permission Handling

### 3.1 New Transport Commands

**`permission_request`** — sent by hook binary:
```json
{
  "type": "permission_request",
  "id": "req-1",
  "agent_id": "",
  "tool_name": "Bash",
  "tool_input": {"command": "git push"},
  "session_id": "uuid",
  "cwd": "/path"
}
```

The daemon looks up the agent by `session_id`, evaluates rules, and responds:

**`permission_response`** — sent by daemon to hook, or by TUI client to daemon:
```json
{
  "type": "permission_response",
  "id": "req-1",
  "decision": "allow"
}
```

### 3.2 Agent State: `waiting_permission`

New state distinct from `waiting_input`:

```
running → waiting_permission → running (on allow/deny decision)
```

The agent's claude process is blocked (the hook binary is blocking), so the agent doesn't produce any output while in this state.

### 3.3 Permission Event for TUI

When a rule evaluates to `prompt`, the daemon publishes:

```json
{
  "type": "permission_prompt",
  "agent_id": "agent-abc123",
  "tool_name": "Bash",
  "tool_input": "git push origin main",
  "timestamp": "..."
}
```

The TUI displays this as a focused prompt. The user responds with accept/deny.

### 3.4 Permission Flow in Manager

```go
func (m *Manager) HandlePermissionRequest(sessionID string, req PermissionRequest) PermissionDecision {
    // Find agent by session ID
    // Evaluate rules
    // If accept/deny: return immediately
    // If prompt:
    //   - Transition agent to waiting_permission
    //   - Publish permission_prompt event
    //   - Block on a response channel
    //   - When client sends permission_response, unblock
    //   - Transition back to running
    //   - Return decision
}
```

The hook binary blocks while this executes. The daemon must respond within the hook timeout (default 300s).

### 3.5 Pending Permission Tracking

Each agent needs a way to track a pending permission request and a channel to receive the decision:

```go
type pendingPermission struct {
    request  PermissionRequest
    response chan PermissionDecision
}
```

Store on `agentEntry`. When the TUI sends `permission_response`, the daemon writes to this channel.

---

## 4. TUI Changes

### 4.1 Permission Prompt View

When an agent enters `waiting_permission`, the TUI shows a focused prompt:

```
agent-abc123 wants to run:
  Bash: git push origin main

  [a]ccept  [d]eny  [A]ccept always  [enter] view details
```

- `a` — allow this one request
- `d` — deny this one request
- `A` — allow and add a rule for this tool+pattern
- Enter on "view details" shows the full tool input

### 4.2 Visual Indicators

- `waiting_permission` state: red/orange pulsing in agent list
- Agents waiting for permission sort to the very top (above `waiting_input`)
- Badge/count in the header: "2 agents need permission"

### 4.3 State Color

Add `WaitingPermission` style (red background or bold orange) — more urgent than `waiting_input`.

---

## 5. Spawn Args Change

Remove `--permission-mode acceptEdits` from default spawn args. The hook handles all permission decisions now.

New default args:
```go
[]string{
    "--output-format", "stream-json",
    "--input-format", "stream-json",
    "--verbose",
}
```

---

## 6. Hook Registration

### 6.1 Automatic Registration

On daemon startup, register the PermissionRequest hook in Claude Code's settings. Two approaches:

**Recommendation: per-project `.claude/settings.local.json`** — this avoids modifying the user's global settings. The daemon writes a hook entry pointing to `clauded-hook` when spawning agents in a specific working directory.

Actually, simpler: use `--hooks` CLI flag if available, or set the hook in `~/.claude/settings.json` once during setup. For Phase 3, manual registration is acceptable:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/path/to/clauded-hook",
            "timeout": 300
          }
        ]
      }
    ]
  }
}
```

A `clauded setup` command can be added later to automate this.

---

## 7. File Changes Summary

### New Files

| File | Purpose |
|------|---------|
| `cmd/clauded-hook/main.go` | Hook binary entry point |
| `internal/rules/engine.go` | Rule evaluation engine |
| `internal/rules/engine_test.go` | Tests |
| `internal/rules/defaults.go` | Default rule set |

### Modified Files

| File | Changes |
|------|---------|
| `internal/agent/state.go` | Add `StateWaitingPermission` and transitions |
| `internal/agent/state_test.go` | Test new transitions |
| `internal/agent/manager.go` | `HandlePermissionRequest`, pending permission tracking, remove `acceptEdits` from args |
| `internal/events/types.go` | Add `DaemonEventPermissionPrompt`, `PermissionRequest`/`PermissionDecision` types |
| `internal/transport/protocol.go` | Add `CmdPermissionRequest`, `CmdPermissionResponse`, `RespPermissionDecision` |
| `internal/transport/unix.go` | Handle permission commands |
| `pkg/client/client.go` | Add `RespondPermission` method |
| `tui/app.go` | Permission prompt view, keybindings |
| `tui/views/detail.go` | Permission prompt display |
| `tui/views/agents.go` | `waiting_permission` styling and sort order |
| `tui/style/style.go` | Add `WaitingPermission` style |
| `Makefile` | Build `clauded-hook` binary |
| `CLAUDE.md` | Update permission docs |

---

## 8. Testing Strategy

- **Unit tests**: rule engine evaluation (accept, deny, prompt, pattern matching, first-match-wins, default prompt)
- **Integration test**: mock hook binary, spawn agent, trigger permission request, verify prompt event, send response, verify agent continues
- **Manual smoke test**: real claude agent, trigger a Write, verify TUI permission prompt, accept/deny
