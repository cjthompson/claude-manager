# Phase 2: Multi-Turn Agents + Statistics

**Goal:** Transform agents from one-shot prompt executors into persistent multi-turn conversations with usage tracking and session persistence.

**Prerequisite:** Phase 1 foundation (daemon, single-agent spawn, TUI, Unix socket transport).

---

## Context & Lessons from Phase 1

Phase 1 shipped with agents that spawn, run a single prompt, and exit. During smoke testing we discovered:

1. **`--permission-mode accept-edits` is wrong** — CLI expects `acceptEdits` (camelCase). All flag values must be verified against `claude --help` before hardcoding.
2. **`--input-format stream-json` with `-p` causes a hang** — Claude processes the `-p` prompt, then blocks waiting for stdin input that never comes. The fix: don't use `-p` at all for multi-turn agents. Send the initial prompt via stdin in stream-json format.
3. **Stderr not logged on agent failure** — Fixed in Phase 1; stderr is now included in error logs and events.
4. **No build versioning** — Fixed in Phase 1; `buildinfo` package with ldflags injection via Makefile.

These inform Phase 2's approach: stdin-driven prompts, no `-p` flag, proper stream-json input protocol.

---

## Prerequisite Validation

Before implementation, confirm that `claude --output-format stream-json --input-format stream-json --verbose --permission-mode acceptEdits` (without `-p`) starts successfully, emits `system/init`, and waits for the first stdin message. If claude requires `-p` to enter prompt mode, the multi-turn approach needs adjustment (e.g., use `-p` for the first message, then `--input-format stream-json` for follow-ups, or use `--resume` for subsequent turns).

---

## Config Path Change

All daemon/client state moves from `~/.clauded/` to `~/.claude-manager/`:

```
~/.claude-manager/
  clauded.sock          # Unix socket
  clauded.pid           # PID file
  sessions.json         # Session persistence
  config.toml           # Future: daemon config
  tui.toml              # Future: TUI config
  web.toml              # Future: web UI config
```

This is a breaking change from Phase 1. Update `daemon.DefaultConfig()` and `cmd/clauded-tui/main.go` socket path.

---

## 1. Multi-Turn Agent Lifecycle

### 1.1 Spawn Args

Remove `-p` and `--max-turns 1`. New default args for `claude`:

```go
[]string{
    "--output-format", "stream-json",
    "--input-format", "stream-json",
    "--verbose",
    "--permission-mode", "acceptEdits",
}
```

Note: `--include-partial-messages` is omitted — it produces high-volume partial content block events that are not needed for the daemon's event model (we use complete `assistant` messages). If streaming partial text to the TUI proves too laggy, this flag can be added back.

The initial prompt is sent via stdin after the process starts, not as a CLI argument.

### 1.2 Stream-JSON Input Protocol

Messages written to claude's stdin are NDJSON (one JSON object per `\n`):

```json
{"type":"user","session_id":"","message":{"role":"user","content":"<prompt text>"},"parent_tool_use_id":null}
```

For follow-up messages after the first turn, include the session ID from the `system/init` event:

```json
{"type":"user","session_id":"<session-id>","message":{"role":"user","content":"<follow-up>"},"parent_tool_use_id":null}
```

### 1.3 State Machine

Expand from Phase 1's `idle → running → done | error` to:

```
idle → running → waiting_input ⇄ running → done | error
```

New state: **`waiting_input`** — the agent finished a turn and is waiting for the user to send another message.

**Transitions:**

| From | Event | To |
|------|-------|----|
| `idle` | `started` | `running` |
| `running` | `turn_complete` | `waiting_input` |
| `running` | `errored` | `error` |
| `running` | `completed` | `done` |
| `waiting_input` | `input_sent` | `running` |
| `waiting_input` | `completed` | `done` |
| `waiting_input` | `errored` | `error` |

The `waiting_input + completed → done` transition is triggered when the process exits cleanly while waiting for input (e.g., after `CloseStdin` sends EOF, or if claude decides to exit on its own). No new stream event arrives — it is the process exit that triggers this.

**Turn detection:** A `result` event in the stream-json output signals the end of a turn. When `processStreamEvent` receives a `result` event:
- Transition to `waiting_input`, publish `agent_state_changed` event
- If the process then exits (e.g., after stdin was closed), `runAgent` handles the transition to `done`

**Input delivery:** When a client sends an `input` command, the daemon:
1. Validates the agent is in `waiting_input` state
2. Writes the message to stdin via `entry.process.SendMessage(entry.sessionID, text)`
3. Transitions to `running`, publishes `agent_state_changed` event

**Close handling:** When a client sends a `close` command, the daemon:
1. Calls `Process.CloseStdin()` — sends EOF to claude
2. Does NOT immediately transition state — waits for the process to exit naturally
3. When `runAgent` sees process exit, it transitions from current state to `done`

### 1.4 Agent Entry Changes

```go
type agentEntry struct {
    id        string
    prompt    string
    workDir   string          // preserved for session persistence
    state     *StateMachine
    process   *Process
    cancel    context.CancelFunc
    started   time.Time
    sessionID string          // captured from system/init
    stats     AgentStats      // cumulative across turns
}
```

Stats accumulate across turns rather than being computed once at the end.

`AgentSummary` (the read-only snapshot returned by `List()`) is expanded to include stats and session ID so clients can render cost in list views:

```go
type AgentSummary struct {
    ID        string     `json:"id"`
    Prompt    string     `json:"prompt"`
    State     string     `json:"state"`
    Started   time.Time  `json:"started"`
    SessionID string     `json:"session_id,omitempty"`
    Stats     AgentStats `json:"stats"`
}
```

### 1.5 Process Changes

`Process.Run` signature stays the same, but the caller (manager) now sends the initial prompt after `Run` starts and the `ready` channel closes:

```go
go func() { errCh <- entry.process.Run(ctx, eventCh); close(eventCh) }()

// Send initial prompt via stdin immediately after process starts.
// WriteStdin blocks on <-p.ready (which closes after cmd.Start).
// The initial message is buffered by the OS pipe; claude reads it
// after its own init phase. If this proves unreliable for very large
// prompts, fall back to waiting for the system/init event first.
msg := formatUserMessage("", opts.Prompt)
entry.process.WriteStdin(msg)
```

New method on Process — the canonical way to write user messages to stdin (used for both initial prompts and follow-ups):

```go
// SendMessage formats a stream-json user message and writes it to stdin.
// It constructs the NDJSON line: {"type":"user","session_id":"...","message":{"role":"user","content":"..."},"parent_tool_use_id":null}\n
func (p *Process) SendMessage(sessionID, text string) error
```

The initial prompt code simplifies to:

```go
entry.process.SendMessage("", opts.Prompt)
```

### 1.6 Ending a Conversation

Two ways an agent conversation ends:

1. **User closes it** — client sends a `close` command. Daemon calls `Process.CloseStdin()`, which sends EOF to claude. Claude finishes and exits. Agent transitions to `done`.
2. **Claude exits on its own** — e.g., if it hits an error or decides it's done. Agent transitions to `done` or `error`.

### 1.7 Process Cleanup and Daemon Shutdown

**Problem:** Phase 1 uses `exec.CommandContext` which sends SIGKILL on context cancel. This is insufficient:
- SIGKILL gives claude no chance to clean up (save session state, etc.)
- Only kills the direct child, not grandchildren (claude's bash subprocesses become orphans)
- If the daemon itself is SIGKILLed or crashes, context cancel never fires

**Solution — process groups + graceful shutdown:**

1. **Process groups:** Set `cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}` so each agent subprocess runs in its own process group. On kill, send signals to the entire group (`-pgid`) to catch grandchildren.

2. **Graceful shutdown sequence** (on SIGINT/SIGTERM to daemon):
   - Close stdin on all agents (EOF signals claude to finish)
   - Wait up to `ShutdownDrainSec` (default 10s) for agents to exit
   - SIGTERM the process group of any agents still running
   - Wait 5s more
   - SIGKILL the process group of any agents still alive

3. **Kill method upgrade:** `Manager.Kill` sends SIGTERM to the process group first, then SIGKILL after a timeout, instead of just cancelling the context.

4. **Crash safety:** Set `cmd.Cancel` on the `exec.Cmd` to send SIGTERM to the process group instead of the default SIGKILL to the process. This is Go 1.20+'s `exec.Cmd.Cancel` field.

5. **Manager.Shutdown method:**

```go
func (m *Manager) Shutdown(ctx context.Context) {
    // Close stdin on all running agents
    // Wait for agents to exit or context deadline
    // SIGTERM remaining process groups
    // Wait briefly, then SIGKILL stragglers
}
```

Called from `daemon.Run` after the signal context cancels, before returning.

**Note on macOS:** There is no `Pdeathsig` equivalent on macOS. If the daemon is SIGKILLed (not SIGTERM), orphaned claude processes will continue running. This is an accepted limitation — the sessions file allows them to be discovered and resumed or killed on next daemon start.

---

## 2. Transport & Client Changes

### 2.1 Protocol Commands

New constants in `protocol.go`:

```go
CmdClose  CommandType = "close"
CmdResume CommandType = "resume"
```

The `Command` struct needs a new field for resume:

```go
SessionID string `json:"session_id,omitempty"`
```

Note: `CmdInput` already exists in Phase 1's `protocol.go` but has no handler in `unix.go`. Phase 2 adds the handler.

**`input` command** — send a follow-up message to a running agent:

```json
{"type":"input","id":"req-5","agent_id":"agent-abc123","text":"now refactor the tests"}
```

Server validates agent is in `waiting_input`, writes the message to stdin, returns:

```json
{"type":"pong","id":"req-5"}
```

**`close` command** — end a conversation:

```json
{"type":"close","id":"req-6","agent_id":"agent-abc123"}
```

Server closes the agent's stdin pipe. Returns pong.

### 2.2 New Client Methods

```go
func (c *Client) SendInput(agentID, text string) error
func (c *Client) CloseAgent(agentID string) error
```

### 2.3 Agent State in Events

`agent_state_changed` events now include `waiting_input` as a possible state. Clients use this to know when an agent is ready for input.

---

## 3. TUI Changes

### 3.1 Input Mode

From the agent detail view, press `i` to enter input mode:

- A text input area appears at the bottom of the screen
- Typing adds to the input buffer
- `Enter` sends the message via `client.SendInput(agentID, text)`
- `Esc` cancels and returns to view mode
- Multi-line input not needed for Phase 2 (single line is fine)

### 3.2 Visual Indicators

- **`waiting_input` state**: yellow/amber color in agent list and detail view
- Agents in `waiting_input` state sort to the top of the list
- Help text updates contextually: shows `i: input` when viewing an agent in `waiting_input` state

### 3.3 Stats Display

Agent detail view gets a stats footer:

```
── stats ──────────────────────────────
context: 12% (120k/1M)  tokens: 1,234 in / 567 out  cost: $0.12  tools: 15  turns: 3  duration: 45.2s
```

Agent list view shows context usage and cost next to each agent:

```
> agent-abc123 [waiting_input] refactor the auth module  12% ctx  $0.12
  agent-def456 [running] fix the CI pipeline  8% ctx  $0.08
  agent-ghi789 [done] update README  3% ctx  $0.03
```

Context percentage is the primary stat — it tells you at a glance how much runway an agent has left before context compaction. Color-code it: green (<50%), yellow (50-80%), red (>80%).

---

## 4. Statistics

### 4.1 Data Collection

The `result` event from claude already contains `total_cost_usd`. Use this directly instead of computing cost from token counts:

In the `EventTypeAssistant` handler, tool calls accumulate on the entry directly (replacing the Phase 1 local variable):

```go
case events.ContentTypeToolUse:
    entry.stats.ToolCalls++
```

In the `EventTypeResult` handler, tokens and cost are updated per turn:

```go
case events.EventTypeResult:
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
    // Context window usage from modelUsage in result event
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
```

**Cost validation note:** Verify during smoke testing whether `total_cost_usd` in multi-turn sessions is per-turn or cumulative across all turns. The code above assumes per-turn (`+=`). If it is cumulative, change to simple assignment (`=`).

**Context window note:** The `modelUsage` field in result events provides `contextWindow` (e.g., 1000000) and per-model token counts. Context usage percentage is computed from total input tokens (including cache) relative to the context window. This is the most important stat for multi-turn agents — it tells you how close the agent is to needing context compaction.

### 4.2 AgentStats Expansion

Rename `EstimatedCostUSD` → `CostUSD` (breaking JSON change: `estimated_cost_usd` → `cost_usd`) since we now use the actual cost from the CLI rather than an estimate. Add cache token fields and turn counter:

```go
type AgentStats struct {
    TokensIn             int     `json:"tokens_in"`
    TokensOut            int     `json:"tokens_out"`
    CacheReadTokens      int     `json:"cache_read_tokens"`
    CacheCreationTokens  int     `json:"cache_creation_tokens"`
    ToolCalls            int     `json:"tool_calls"`
    Turns                int     `json:"turns"`
    DurationSeconds      float64 `json:"duration_seconds"`
    CostUSD              float64 `json:"cost_usd"`
    ContextWindow        int     `json:"context_window"`
    ContextUsedTokens    int     `json:"context_used_tokens"`
    ContextUsedPercent   float64 `json:"context_used_percent"`
}
```

### 4.3 Stats on Events

Every `agent_state_changed` and `agent_done`/`agent_error` event includes the current cumulative `Stats`. This way clients always have up-to-date stats without polling.

### 4.4 RawStreamEvent Changes

Add fields to `RawStreamEvent` to capture cost and context window from result events:

```go
TotalCostUSD float64                    `json:"total_cost_usd,omitempty"`
ModelUsage   map[string]ModelUsageEntry `json:"modelUsage,omitempty"`
```

New type for model usage:

```go
type ModelUsageEntry struct {
    InputTokens              int `json:"inputTokens"`
    OutputTokens             int `json:"outputTokens"`
    CacheReadInputTokens     int `json:"cacheReadInputTokens"`
    CacheCreationInputTokens int `json:"cacheCreationInputTokens"`
    ContextWindow            int `json:"contextWindow"`
    MaxOutputTokens          int `json:"maxOutputTokens"`
}
```

---

## 5. Session Persistence

### 5.1 Session File

`~/.claude-manager/sessions.json` — a JSON object mapping agent IDs to session metadata:

```json
{
  "agent-abc123": {
    "session_id": "dabe1d97-18cc-4d8b-8bc7-aaf9a8cedca2",
    "prompt": "refactor the auth module",
    "working_dir": "/Users/chris/dev/myproject",
    "started": "2026-03-21T02:50:08Z",
    "state": "waiting_input"
  }
}
```

### 5.2 Lifecycle

- **Write**: on `system/init` (session ID captured), and on state changes
- **Read**: on daemon startup, to show resumable sessions
- **Delete**: when an agent is explicitly removed by the user. Sessions for `done`/`error` agents are kept (they may be useful for `--resume`). TTL-based cleanup deferred to a later phase; for now, users clean up manually or sessions accumulate

### 5.3 Resume Command

New protocol command:

```json
{"type":"resume","id":"req-7","session_id":"dabe1d97-...","working_dir":"/Users/chris/dev/myproject"}
```

Daemon spawns claude with `--resume <session-id>` instead of sending an initial prompt via stdin. The agent picks up where it left off.

### 5.4 Client Method

```go
func (c *Client) Resume(sessionID, workDir string) (string, error)
```

### 5.5 TUI Integration

A "sessions" view (press `s` from list view) shows saved sessions that can be resumed. Select one and press Enter to resume it.

---

## 6. File Changes Summary

### Modified Files

| File | Changes |
|------|---------|
| `internal/daemon/config.go` | `~/.clauded/` → `~/.claude-manager/` |
| `internal/agent/manager.go` | Remove `-p`/`--max-turns`, stdin-driven prompts, cumulative stats, session tracking, add `Shutdown` method |
| `internal/agent/process.go` | Add `SendMessage` method, process groups (`Setpgid`), graceful kill (SIGTERM → SIGKILL) |
| `internal/daemon/daemon.go` | Call `Manager.Shutdown` on signal, before returning |
| `internal/agent/state.go` | Add `waiting_input` state, new transitions |
| `internal/agent/state_test.go` | Test new transitions |
| `internal/events/types.go` | Expand `AgentStats`, add `TotalCostUSD` to `RawStreamEvent` |
| `internal/transport/protocol.go` | Add `close`, `resume` commands (`input` already exists, needs handler) |
| `internal/transport/unix.go` | Handle new commands |
| `pkg/client/client.go` | Add `SendInput`, `CloseAgent`, `Resume` methods |
| `tui/app.go` | Input mode, stats display, sessions view routing |
| `tui/views/agents.go` | Cost display, `waiting_input` styling, sort order |
| `tui/views/detail.go` | Stats footer, input area |
| `tui/style/style.go` | Add `WaitingInput` style (yellow/amber) |
| `cmd/clauded-tui/main.go` | Update socket path |
| `CLAUDE.md` | Update flag docs, add stream-json input protocol notes |

### New Files

| File | Purpose |
|------|---------|
| `internal/agent/session.go` | Session persistence (read/write `sessions.json`) |
| `internal/agent/session_test.go` | Tests |
| `tui/views/sessions.go` | Sessions list view for resume |

---

## 7. Testing Strategy

- **Unit tests**: state machine transitions for `waiting_input`, session file read/write, stats accumulation
- **Parser test**: add test case for `result` event with `total_cost_usd` field to verify deserialization
- **Integration test**: spawn agent, send input, verify multi-turn flow, verify stats, verify session persistence
- **Manual smoke test**: TUI input mode end-to-end, resume a saved session, verify cost tracking across turns
