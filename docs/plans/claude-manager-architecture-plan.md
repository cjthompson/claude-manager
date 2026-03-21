# clauded — Claude Code Orchestration Daemon

## Project Plan

### Overview

`clauded` is a headless daemon that manages multiple Claude Code agent processes, exposing a unified event protocol to multiple client frontends. It treats Claude Code CLI instances as black-box worker processes managed via `--output-format stream-json` / `--input-format stream-json` pipes, with Go handling all orchestration above that boundary.

The daemon supports simultaneous TUI, web browser, and Telegram bot clients — all receiving the same real-time event stream.

---

### Architecture

```
┌─────────────────────────────────────────────────┐
│                   clauded daemon                 │
│                                                  │
│  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Agent Manager │  │ Event Bus (broadcast)    │  │
│  │              │──▶│                          │  │
│  │ spawn/kill   │  │ JSON events to all       │  │
│  │ state machines│  │ subscribed clients       │  │
│  └──────┬───────┘  └──────┬───────────────────┘  │
│         │                 │                      │
│  ┌──────▼───────┐  ┌──────▼───────────────────┐  │
│  │ Claude Code  │  │ Transport Layer          │  │
│  │ Subprocess   │  │                          │  │
│  │ Pool         │  │ • Unix socket (local)    │  │
│  │              │  │ • WebSocket (remote)     │  │
│  │ stdin/stdout │  │                          │  │
│  │ stream-json  │  └──────────────────────────┘  │
│  └──────────────┘                                │
└─────────────────────────────────────────────────┘
        ▲               ▲            ▲
        │               │            │
   ┌────┴────┐   ┌──────┴─────┐  ┌──┴──────────┐
   │  TUI    │   │  Web UI    │  │ Telegram Bot │
   │(bubbletea)│ │(browser)   │  │             │
   └─────────┘   └────────────┘  └─────────────┘
```

### Core Decisions (from prior discussion)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Language | **Go** | bubbletea TUI, strong concurrency, single binary |
| TUI framework | **bubbletea** | Elm architecture maps well to streaming state updates |
| Serialization | **Plain JSON** | Low message volume; debuggability > perf |
| Claude Code integration | **CLI subprocess** via stream-json pipes | Rebuilding the full agent (tool execution, agentic loop, system prompts, context mgmt) is not viable; treat CLI as black-box worker |
| Local transport | **Unix socket** | Fast, secure, no network config |
| Remote transport | **WebSocket** | Real-time bidirectional for browser and bot clients |
| State management | **Daemon owns all state** | Clients are stateless viewers; daemon is source of truth |
| Module path | **github.com/cjthompson/claude-manager** | Monorepo; daemon, TUI, and web client share one repo with `cmd/`, `internal/`, `pkg/` boundaries |

---

### Architecture Details

#### Concurrency Model

Each Claude Code subprocess is managed by four goroutines:

```
Per Agent:
┌─────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│ stdout reader    │────▶│ state machine    │────▶│ event publisher  │
│                  │     │ (main goroutine) │     │                  │
│ bufio.Scanner    │     │                  │     │ bus.Publish()    │
│ → parse NDJSON   │     │ receives parsed  │     │                  │
│ → send to chan   │     │ events + commands │     │                  │
└─────────────────┘     └────────┬─────────┘     └──────────────────┘
                                 │
                        ┌────────▼─────────┐
                        │ stdin writer     │
                        │                  │
                        │ receives input   │
                        │ from command chan │
                        │ → write to pipe  │
                        └──────────────────┘
```

**stdout reader goroutine** (`readLoop`):
- Runs `bufio.Scanner` on the subprocess stdout pipe.
- Parses each NDJSON line into a typed event.
- Sends parsed events to a buffered channel (`chan ParsedEvent`, buffer size 256).
- On EOF or read error: sends a sentinel event and exits.

**state machine goroutine** (agent's main `Run` method):
- `select` loop reading from:
  - The parsed event channel (from stdout reader)
  - A command channel (`chan AgentCommand` — for user input, kill requests)
  - A context cancellation (for shutdown)
- Processes events: updates state, publishes to event bus.
- This is the **only goroutine that mutates agent state** — no locking needed on the state struct.

**stdin writer goroutine** (`writeLoop`):
- Reads from a write channel (`chan []byte`, buffer size 16).
- Writes to subprocess stdin pipe, flushing after each write.
- Serializes all writes through a single goroutine to avoid interleaved writes.

**stderr reader goroutine** (optional, for diagnostics):
- Drains stderr into a ring buffer (last 100 lines).
- On process exit, the last stderr lines are included in the `agent_error` event.

**Agent Manager coordination:**
- The manager holds a `map[string]*Agent` protected by a `sync.RWMutex`.
- `Spawn()` creates the agent struct, starts its goroutines, and registers it (write lock).
- `Kill()` cancels the agent's context, triggering graceful shutdown of its goroutines (write lock).
- `List()` reads the registry (read lock).
- `SendInput()` sends to the agent's command channel (non-blocking, returns error if full — no lock needed after retrieving agent reference).

**Agent ID generation:** IDs are `agent-<8-hex-chars>` generated from `crypto/rand`. Collisions are checked against the registry; regenerate on collision. Short enough for TUI display, random enough to avoid predictability.

---

#### Event Bus Backpressure

Each subscriber channel has a fixed buffer of **512 events** (configurable).

On `Publish`:
- Attempt non-blocking send (`select` with `default`)
- If channel full: the bus drops the **oldest** unread event (ring buffer semantics), increments a per-subscriber `dropped` counter, injects a synthetic `events_dropped` event so the client knows it missed something and can request a full state refresh via a `sync` command

**Rationale:** Drop-oldest is correct for real-time UIs. A slow client should miss older events but always see the latest state — showing stale data is worse than gaps.

On reconnect: the client receives a `sync_response` snapshot of current agent states (full state dump of all agents, current state, last N output lines, pending permissions). Missed events are not replayed — the snapshot is the recovery mechanism.

The bus itself never blocks. A slow subscriber degrades its own view, not the daemon.

```go
type Subscriber struct {
    ch       chan Event      // buffered channel, size 512
    dropped  atomic.Int64   // counter for monitoring
    id       string         // for logging
}

func (b *Bus) Publish(event Event) {
    for _, sub := range b.subscribers {
        select {
        case sub.ch <- event:
            // delivered
        default:
            // channel full — drop oldest, push new
            <-sub.ch          // discard oldest
            sub.ch <- event   // push new
            sub.dropped.Add(1)
        }
    }
}
```

---

#### Trust Model and Authentication

| Transport | Auth mechanism | Rationale |
|-----------|---------------|-----------|
| Unix socket (`~/.clauded/clauded.sock`) | File permissions (`chmod 0600`) | OS enforces user isolation; no token needed |
| WebSocket | Configurable (bearer/basic/none) | Network-accessible; must be opt-in secured |

**Unix socket (Phase 1):** No authentication. Unix socket file permissions provide the security boundary — only the user who owns `~/.clauded/clauded.sock` can connect. This is the same trust model as Docker's Unix socket. The socket is created with mode `0600` (owner read/write only).

**WebSocket (Phase 4):** Requires authentication because it's network-accessible. Three options, configured in `config.toml`:

```toml
[websocket]
enabled = true
listen = "127.0.0.1:7483"    # localhost-only by default

# Option 1: Bearer token (simplest, good for single-user)
auth_mode = "bearer"
auth_token = "your-secret-token-here"

# Option 2: Basic auth (if you want username too)
# auth_mode = "basic"
# auth_user = "chris"
# auth_password = "your-password"

# Option 3: No auth (only if listen is 127.0.0.1 — rejected if binding to 0.0.0.0)
# auth_mode = "none"
```

**Enforcement:** If `listen` binds to a non-loopback address and `auth_mode` is `none`, the daemon refuses to start and logs an error: "WebSocket auth required when listening on non-loopback address."

**Token validation:** `Authorization: Bearer <token>` checked on the HTTP upgrade request. Connections rejected with 401 before upgrade if token mismatch. No TLS termination in the daemon — use a reverse proxy (nginx, Caddy) for TLS.

**Telegram bot (Phase 5):** Authenticated via `allowed_user_ids` in config — only messages from listed Telegram user IDs are processed. All others are silently ignored.

---

#### Graceful Shutdown Sequence

On receipt of `SIGINT` or `SIGTERM`:

```
1. Stop accepting new client connections (close listeners).
2. Stop accepting new spawn commands (return error to clients).
3. For each active agent, in parallel:
   a. Send SIGTERM to the Claude Code subprocess.
   b. Start a drain timer (configurable, default 10s).
   c. Continue reading stdout and forwarding events to clients during drain.
   d. If the process exits within the drain period:
      record session ID, persist stats, mark agent as done.
   e. If the process is still alive after drain:
      send SIGKILL, mark agent as error.
4. After all agents are stopped (or killed):
   a. Persist session registry to sessions.json.
   b. Persist stats to stats.json.
   c. Send a "daemon_shutting_down" event to all connected clients.
   d. Close all client connections.
   e. Delete PID file (~/.clauded/clauded.pid) and socket (~/.clauded/clauded.sock).
   f. Exit 0.
```

**Double-signal fast path:** If a second `SIGTERM`/`SIGINT` arrives during drain, skip immediately to step 3e (SIGKILL all remaining subprocesses).

**Drain rationale:** The drain period allows Claude Code to finish writing any partial output and clean up. Claude Code may be mid-tool-execution — SIGTERM gives it a chance to complete the current tool and emit a clean `message_stop`.

**Client behavior during shutdown:** Clients receive the `daemon_shutting_down` event and should display a status message. The TUI shows "Daemon shutting down..." and exits cleanly. Web clients show a disconnection notice.

**Config:**
```toml
[daemon]
shutdown_drain_seconds = 10  # how long to wait for agents after SIGTERM
```

---

#### Session Persistence Schema

Sessions are persisted to `~/.clauded/sessions.json` on every agent completion and during daemon shutdown. The file is the daemon's record of which Claude Code sessions exist and can be resumed.

```json
{
  "version": 1,
  "sessions": [
    {
      "session_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "agent_id": "agent-3f8a1c2d",
      "prompt": "Fix the failing tests in src/auth/",
      "working_dir": "/home/chris/project",
      "started_at": "2026-03-21T10:30:00Z",
      "ended_at": "2026-03-21T10:32:45Z",
      "state": "done",
      "exit_reason": "completed",
      "stats": {
        "tokens_in": 15000,
        "tokens_out": 3200,
        "tool_calls": 12,
        "duration_seconds": 165,
        "estimated_cost_usd": 0.08
      },
      "allowed_tools": ["Read", "Write", "Bash"],
      "tags": ["backend", "tests"]
    }
  ]
}
```

**Key fields:**

- `session_id`: The Claude Code session ID extracted from the stream-json output. Used with `--resume <session_id>` to continue a session.
- `agent_id`: The daemon's internal agent ID (e.g., `agent-3f8a1c2d`). Links the session to the daemon's agent registry.
- `ended_at`: `null` for sessions that were killed or errored before clean completion. These are the best candidates for `--resume`.
- `exit_reason`: `completed` (clean finish), `process_killed` (SIGKILL after drain timeout), `process_exited` (non-zero exit code), `user_cancelled` (user sent kill command).
- `state`: `done`, `error`, or `interrupted` (running/waiting at daemon restart).
- `tags`: User-assigned labels from tab groups — preserved so resumed agents can be placed back in the right group.

**File locking:** The daemon holds an exclusive `flock` on `sessions.json` while running, preventing concurrent daemon instances from corrupting it.

**Resume support:** `--resume <session-id>` passes the `session_id` directly to the `claude` CLI flag. `--continue` passes no session ID and Claude Code resumes the most recent session in the working directory.

---

#### Permission Detection (Phase 3 — pending investigation)

> **Status:** This section describes the intended approach for Phase 3. The exact protocol for `--permission-prompt-tool stdio` has not been verified. See `docs/investigations/permission-prompt-tool-investigation.md` for the investigation plan. **Do not implement Phase 3 until the investigation is complete.**

Claude Code does **not** emit a clean "permission_request" event in its stream-json output. Instead, permission handling depends on how you launch the subprocess.

**Approach: Use `--permission-prompt-tool` with stdin-based protocol**

Claude Code supports `--permission-prompt-tool <tool_name>`, which tells it to call a named MCP tool whenever it needs permission. The VS Code extension uses `--permission-prompt-tool stdio` for this.

The expected flow (to be verified by investigation):

1. Spawn Claude Code with: `claude -p "<prompt>" --output-format stream-json --input-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio --permission-mode default`
2. When Claude Code needs to use a tool that requires approval, it emits a `tool_use` event in the stream where the tool name matches the permission prompt tool. The input contains the tool being requested and its parameters.
3. The daemon intercepts this, checks the rules engine, and either auto-responds or forwards to connected clients as a `permission_request` event.
4. The response is written back via stdin as a `tool_result` with `{"behavior": "allow"}` or `{"behavior": "deny", "message": "reason"}`.

**State machine transitions (Phase 3):**

```
running → waiting_input  (on permission prompt tool_use detected in stream)
waiting_input → running  (on permission response written to stdin)
```

**Fallback detection:** If the investigation reveals no clean protocol signal, the daemon may need to detect permission-waiting via a timing heuristic: no new stdout lines within a configurable timeout (e.g., 500ms) after a `tool_use` event with no immediate `tool_result`. This is fragile and should only be used as a last resort.

**Phase 1 alternative:** Launch all agents with `--permission-mode accept-edits` or explicit `--allowedTools` lists to avoid permission prompts entirely. No `waiting_input` state in Phase 1.

**Default when no clients connected:** If a permission request arrives and no clients are connected, the default is **deny** with a log warning. Never hang indefinitely waiting for a human.

---

#### Recent Output Buffer

The daemon retains a bounded ring buffer of recent output per agent, used for:
- `sync_response` snapshots (so reconnecting clients see context)
- Error diagnostics (last N lines before crash)

**Buffer size:** 200 lines per agent (configurable). Text-only (tool results are summarized, not stored verbatim). The buffer is cleared when the agent completes.

---

### Tech Stack

- **Go 1.22+**
- **bubbletea** — TUI client
- **gorilla/websocket** or **nhooyr.io/websocket** — WebSocket server
- **Claude Code CLI** — `claude` binary with `--output-format stream-json`, `--input-format stream-json`, `-p` flags
- **No protobuf** — plain JSON throughout

---

### Project Structure

```
claude-manager/                   # Repo root (github.com/cjthompson/claude-manager)
├── CLAUDE.md                     # Claude Code project instructions
├── go.mod
├── go.sum
├── cmd/
│   ├── clauded/                  # Daemon entry point
│   │   └── main.go
│   └── clauded-tui/              # TUI client entry point
│       └── main.go
├── internal/
│   ├── daemon/                   # Core daemon logic
│   │   ├── daemon.go             # Main daemon lifecycle (start, shutdown, signal handling)
│   │   └── config.go             # Configuration loading (TOML)
│   ├── agent/                    # Agent process management
│   │   ├── manager.go            # Spawn, kill, list agents; agent registry
│   │   ├── process.go            # Single Claude Code subprocess wrapper (stdin/stdout pipes)
│   │   ├── state.go              # Agent state machine (Phase 1: idle, running, error, done)
│   │   └── session.go            # Session ID tracking, resume/continue support
│   ├── events/                   # Event system
│   │   ├── bus.go                # Fan-out event bus (broadcast to all subscribers)
│   │   ├── types.go              # Event type definitions (AgentStarted, TextDelta, ToolUse, etc.)
│   │   └── parser.go             # Parse Claude Code stream-json NDJSON into typed events
│   ├── transport/                # Client communication
│   │   ├── unix.go               # Unix socket listener + handler
│   │   ├── websocket.go          # WebSocket server + handler (Phase 4)
│   │   └── protocol.go           # Shared client↔daemon message protocol
│   ├── rules/                    # Auto-accept and permission rules (Phase 3)
│   │   ├── engine.go             # Rule matching engine
│   │   └── types.go              # Rule definitions (glob patterns, tool names, etc.)
│   └── stats/                    # Usage statistics
│       └── collector.go          # Token usage, timing, cost estimates per agent
├── pkg/
│   └── client/                   # Shared client library (used by TUI, could be used by web)
│       ├── client.go             # Connect to daemon via Unix socket or WebSocket
│       └── types.go              # Shared types between client and daemon
├── tui/                          # bubbletea TUI implementation
│   ├── app.go                    # Root bubbletea model
│   ├── views/
│   │   ├── agents.go             # Agent list view (with status indicators)
│   │   ├── detail.go             # Single agent detail view (streaming output)
│   │   ├── stats.go              # Statistics dashboard view (Phase 2)
│   │   └── tabs.go               # Tab group management (Phase 2)
│   ├── keys.go                   # Keybinding definitions
│   └── styles.go                 # lipgloss styles
├── web/                          # Web UI (Phase 4)
│   ├── server.go                 # HTTP server for static files + WebSocket upgrade
│   └── static/                   # HTML/JS/CSS (or React SPA)
├── bot/                          # Telegram bot client (Phase 5)
│   └── telegram.go               # Telegram bot using WebSocket to daemon
├── configs/
│   ├── clauded.example.toml      # Example configuration file
│   ├── clauded.service           # systemd unit file template
│   └── com.clauded.plist         # macOS launchd plist template
└── docs/
    ├── plans/                    # Architecture and tech spec documents
    └── investigations/           # Protocol research and findings
```

---

### Phase Plan

#### Phase 1: Foundation — Daemon + Single Agent + TUI (MVP)

**Goal:** Spawn one Claude Code agent, stream its output to a TUI, and send user input back.

**Tasks:**

1. **Project scaffolding**
   - Initialize Go module (`github.com/cjthompson/claude-manager`)
   - Create directory structure
   - Write `CLAUDE.md` with project conventions:
     - Go idioms, no Python scripting
     - Test files adjacent to source
     - Error handling: wrap with `fmt.Errorf("context: %w", err)`
     - Logging: `slog` structured logger

2. **Claude Code subprocess wrapper** (`internal/agent/process.go`)
   - Spawn `claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages` as a child process
   - **Goroutine structure per agent:** stdout reader, state machine (main), stdin writer, stderr drain — see Concurrency Model section above
   - Capture stdout as NDJSON line reader (bufio.Scanner in dedicated goroutine)
   - Write to stdin via dedicated writer goroutine (serialized, no interleaving)
   - Handle process lifecycle: start, graceful stop (SIGTERM → 10s drain → SIGKILL)
   - Capture stderr into ring buffer (last 100 lines) for error diagnostics
   - **Phase 1 simplification:** Use `--permission-mode accept-edits` or broad `--allowedTools` to avoid permission prompts. Full permission interception (via `--permission-prompt-tool`) deferred to Phase 3.

3. **Stream parser** (`internal/events/parser.go`)
   - Parse Claude Code NDJSON lines into typed Go structs
   - Handle event types:
     - `stream_event` with `content_block_delta` → `text_delta` (streaming text)
     - `stream_event` with `content_block_start/stop`
     - `message_start`, `message_stop`
     - `system/api_retry` (retry events)
     - Tool use events (bash, read, write, etc.)
     - Tool result events
   - Emit parsed events onto a Go channel

4. **Event bus** (`internal/events/bus.go`)
   - Simple fan-out: maintain slice of subscriber channels
   - `Subscribe() <-chan Event`, `Unsubscribe()`, `Publish(Event)`
   - Non-blocking publish with ring buffer semantics: if subscriber buffer full (512 events), drop oldest, push newest, increment drop counter
   - Inject synthetic `events_dropped` event so clients can request state resync
   - See Event Bus Backpressure section above for full details

5. **Agent state machine** (`internal/agent/state.go`)
   - **Phase 1 states:** `idle` → `running` → `error` | `done`
   - **Phase 1 simplification:** `waiting_input` is **not** implemented in Phase 1. With `--permission-mode accept-edits` and no `--permission-prompt-tool`, Claude Code handles permission prompts internally and runs to completion without pausing for user input. Full permission-prompt detection added in Phase 3.
   - Transitions triggered by parsed events
   - **Only the state machine goroutine mutates agent state** — no mutex needed on state struct

6. **Agent manager** (`internal/agent/manager.go`)
   - Registry of active agents (`map[string]*Agent` + `sync.RWMutex`)
   - Agent ID generation: `agent-<8-hex-chars>` from `crypto/rand`
   - `Spawn(prompt, opts) → agentID`
   - `SendInput(agentID, input)`
   - `Kill(agentID)`
   - `List() → []AgentSummary`

7. **Unix socket transport** (`internal/transport/unix.go`)
   - Listen on `~/.clauded/clauded.sock`
   - Accept connections, frame JSON messages (newline-delimited)
   - Client→Daemon commands: `spawn`, `input`, `kill`, `list`, `subscribe`
   - Daemon→Client events: the full event stream for subscribed agents

8. **Client library** (`pkg/client/client.go`)
   - Dial Unix socket
   - Send commands, receive event stream
   - Used by TUI (and later by other local clients)

9. **TUI — basic** (`tui/`)
   - bubbletea app with two views:
     - **Agent list**: shows all agents with state, last output snippet
     - **Agent detail**: full streaming output for one agent
   - Keybindings: `n` new agent (prompted for text), `Enter` select agent, `q` quit, `k` kill agent
   - lipgloss styling for status colors (running=green, error=red, done=gray)
   - **No input mode in Phase 1** — agents run to completion without user interaction. Input mode added in Phase 3 alongside `waiting_input` state.

10. **Daemon entry point** (`cmd/clauded/main.go`)
    - Parse config (or sensible defaults)
    - Start Unix socket listener (mode `0600`, owner-only — no auth needed, see Trust Model section)
    - Signal handling (SIGINT, SIGTERM → graceful shutdown with drain period — see Graceful Shutdown Sequence section)
    - PID file at `~/.clauded/clauded.pid`
    - Exclusive `flock` on `sessions.json` to prevent concurrent daemon instances
    - **Deployment modes:** Daemon can be launched:
      - **Ad-hoc:** `clauded` run directly in a terminal (foreground or backgrounded with `clauded &`)
      - **System service:** Registered as a systemd unit or launchd plist (macOS) for auto-start and supervised lifecycle. Templates provided in `configs/`.

11. **TUI entry point** (`cmd/clauded-tui/main.go`)
    - Connect to daemon socket (fail with clear error if daemon not running)
    - Run bubbletea program

**Deliverable:** Can run `clauded` in one terminal, `clauded-tui` in another, spawn a Claude Code agent with a prompt, and watch streaming output to completion. No permission prompts in Phase 1 (all permissions handled by `--permission-mode accept-edits`). Full `waiting_input` state and permission-prompt handling added in Phase 3.

---

#### Phase 2: Multi-Agent + Tab Groups + Statistics

**Goal:** Manage multiple simultaneous agents with organized views and usage tracking.

**Tasks:**

1. **Multi-agent support**
   - Agent manager handles concurrent agents (each in its own goroutine set)
   - Event bus tags events with agent ID
   - TUI agent list shows all agents with real-time status

2. **Tab groups** (`tui/views/tabs.go`)
   - Group agents by user-defined labels (e.g., "frontend", "backend", "tests")
   - Tab bar at top of TUI, switch with number keys or arrow keys
   - Each tab shows only its group's agents

3. **Statistics collector** (`internal/stats/collector.go`)
   - Track per-agent: token usage (input/output), elapsed time, tool calls count, cost estimate
   - Track global: total tokens, total cost, agents spawned, agents completed
   - Stats view in TUI (`tui/views/stats.go`)

4. **Session management** (`internal/agent/session.go`)
   - Track Claude Code session IDs from stream-json output
   - Support `--resume <session-id>` and `--continue` for agent restart
   - Persist session registry to `~/.clauded/sessions.json`

---

#### Phase 3: Auto-Accept Rules + Permission Management

**Prerequisite:** Complete the `--permission-prompt-tool stdio` protocol investigation (see `docs/investigations/permission-prompt-tool-investigation.md`). Do not start Phase 3 until the investigation report is written and the actual protocol is documented.

**Goal:** Configurable rules to automatically approve or deny Claude Code tool-use requests. This phase implements the full `--permission-prompt-tool` integration described in the Permission Detection section above.

**Tasks:**

1. **Add `waiting_input` state to the state machine**
   - Extend states: `idle` → `running` → `waiting_input` | `error` | `done`
   - Add TUI input mode: `i` keybinding enters input mode, permission prompt display
   - Agents in `waiting_input` state float to top of agent list
   - Visual indicator (pulsing/highlighting) for agents needing attention

2. **Rule engine** (`internal/rules/engine.go`)
   - Rules defined in config file:
     ```toml
     [[rules]]
     action = "accept"
     tools = ["Read", "LS", "Grep"]

     [[rules]]
     action = "accept"
     tools = ["Bash"]
     pattern = "git *"  # glob match on command

     [[rules]]
     action = "deny"
     tools = ["Bash"]
     pattern = "rm -rf *"

     [[rules]]
     action = "prompt"  # always ask user
     tools = ["Write", "Edit"]
     ```
   - Rules evaluated in order, first match wins
   - Default: prompt user

3. **Permission prompt forwarding**
   - When Claude Code requests tool approval, parse the request from stream
   - Check against rules engine
   - If `accept`/`deny`: auto-respond via stdin
   - If `prompt`: forward to connected clients as a `permission_request` event
   - TUI shows a focused prompt: "Agent X wants to run `bash: git push`. [a]ccept / [d]eny"

4. **Integration with `--allowedTools` and `--permission-mode`**
   - Use Claude Code's built-in `--allowedTools` flag for static allow-lists
   - Use `--permission-mode accept-edits` where appropriate
   - Rules engine handles the dynamic/contextual cases that static flags can't cover

---

#### Phase 4: WebSocket Transport + Web UI

**Goal:** Access clauded from a browser on the same network or remotely.

**Tasks:**

1. **WebSocket server** (`internal/transport/websocket.go`)
   - HTTP server on configurable port (default: 7483)
   - WebSocket upgrade at `/ws`
   - Same protocol as Unix socket (JSON-framed commands + events)
   - Authentication required — see Trust Model and Authentication section for bearer/basic/none modes
   - Daemon refuses to start if binding to non-loopback without auth

2. **Web UI** (`web/`)
   - Minimal SPA (vanilla JS or lightweight React)
   - Agent list sidebar, streaming output main panel
   - Input field for agent prompts and responses
   - Stats dashboard
   - Responsive for mobile access

3. **Shared protocol** (`internal/transport/protocol.go`)
   - Extract protocol types into shared module
   - Both Unix and WebSocket transports use identical framing
   - Version field on protocol for future compat

---

#### Phase 5: Telegram Bot

**Goal:** Control agents and receive notifications via Telegram.

**Tasks:**

1. **Telegram bot** (`bot/telegram.go`)
   - Connects to daemon via WebSocket (same as web UI)
   - Commands: `/spawn <prompt>`, `/list`, `/input <id> <text>`, `/kill <id>`, `/stats`
   - Forwards `waiting_input` events as Telegram messages with inline keyboard buttons
   - Sends agent completion summaries

---

### Configuration File

```toml
# ~/.clauded/config.toml

[daemon]
socket_path = "~/.clauded/clauded.sock"
pid_file = "~/.clauded/clauded.pid"
log_level = "info"              # debug, info, warn, error
shutdown_drain_seconds = 10     # how long to wait for agents after SIGTERM

[claude]
executable = "claude"           # path to claude CLI
default_model = ""              # leave empty for Claude Code default
max_concurrent_agents = 5
default_working_dir = "~"

[websocket]
enabled = false
listen = "127.0.0.1:7483"
auth_mode = "bearer"            # bearer, basic, none
auth_token = ""                 # required if auth_mode = bearer

[telegram]
enabled = false
bot_token = ""
allowed_user_ids = []           # restrict to specific Telegram user IDs

[stats]
persist = true
file = "~/.clauded/stats.json"

[output]
recent_buffer_lines = 200       # per-agent output ring buffer for sync_response

[[rules]]
action = "accept"
tools = ["Read", "LS", "Grep", "Glob"]

[[rules]]
action = "accept"
tools = ["Bash"]
pattern = "git status*"

[[rules]]
action = "accept"
tools = ["Bash"]
pattern = "git diff*"

[[rules]]
action = "accept"
tools = ["Bash"]
pattern = "git log*"
```

---

### Event Protocol (Client ↔ Daemon)

All messages are newline-delimited JSON. Each message has a `type` field. Request/response pairs are correlated by an `id` field.

#### Client → Daemon (Commands)

```json
{"type": "spawn", "id": "req-1", "prompt": "Fix the failing tests", "working_dir": "/home/chris/project", "allowed_tools": ["Read", "Bash", "Write"]}
{"type": "input", "id": "req-2", "agent_id": "agent-3f8a1c2d", "text": "yes"}
{"type": "kill", "id": "req-3", "agent_id": "agent-3f8a1c2d"}
{"type": "list", "id": "req-4"}
{"type": "subscribe", "id": "req-5", "agent_ids": ["agent-3f8a1c2d"]}
{"type": "subscribe_all", "id": "req-6"}
{"type": "stats", "id": "req-7"}
{"type": "sync", "id": "req-8"}
{"type": "ping", "id": "req-9"}
```

#### Daemon → Client (Events)

```json
{"type": "agent_spawned", "agent_id": "agent-3f8a1c2d", "prompt": "Fix the failing tests", "state": "running"}
{"type": "agent_state_changed", "agent_id": "agent-3f8a1c2d", "state": "done", "reason": "completed"}
{"type": "text_delta", "agent_id": "agent-3f8a1c2d", "text": "I'll start by running the test suite..."}
{"type": "tool_use", "agent_id": "agent-3f8a1c2d", "tool": "Bash", "input": "npm test"}
{"type": "tool_result", "agent_id": "agent-3f8a1c2d", "tool": "Bash", "output": "3 tests failed..."}
{"type": "agent_done", "agent_id": "agent-3f8a1c2d", "session_id": "a1b2c3d4-...", "stats": {"tokens_in": 15000, "tokens_out": 3200, "duration_seconds": 45}}
{"type": "agent_error", "agent_id": "agent-3f8a1c2d", "error": "process exited with code 1"}
{"type": "permission_request", "agent_id": "agent-3f8a1c2d", "request_id": "perm-1", "tool": "Write", "detail": "Write to /home/chris/project/src/app.ts"}
{"type": "list_response", "id": "req-4", "agents": [{"id": "agent-3f8a1c2d", "state": "running", "prompt": "Fix the failing tests"}]}
{"type": "stats_response", "id": "req-7", "global": {"total_tokens": 250000, "total_cost_usd": 1.25}, "agents": {}}
{"type": "api_retry", "agent_id": "agent-3f8a1c2d", "attempt": 2, "delay_seconds": 5}
{"type": "events_dropped", "subscriber_id": "tui-1", "count": 23}
{"type": "sync_response", "id": "req-8", "agents": [{"id": "agent-3f8a1c2d", "state": "running", "prompt": "Fix the failing tests", "recent_output": "...", "pending_permission": null}]}
{"type": "error_response", "id": "req-1", "error": "claude binary not found at configured path", "code": "spawn_failed"}
{"type": "pong", "id": "req-9"}
{"type": "daemon_shutting_down", "reason": "SIGTERM", "drain_seconds": 10}
```

**Keepalive:** Clients should send `ping` periodically (recommended: every 30s). The daemon responds with `pong`. If no `pong` is received within 60s, the client should reconnect. The daemon does not proactively ping clients — it detects dead connections on the next failed write and removes the subscriber.

---

### CLAUDE.md (for Claude Code to use when working on this project)

```markdown
# clauded — Claude Code Orchestration Daemon

## Language & Conventions
- Go 1.22+. No Python scripting.
- Module path: github.com/cjthompson/claude-manager
- Use `slog` for structured logging throughout.
- Error wrapping: `fmt.Errorf("descriptive context: %w", err)`
- Test files adjacent to source: `foo_test.go` next to `foo.go`.
- Use table-driven tests where applicable.
- Run `go vet ./...` and `staticcheck ./...` before committing.

## Architecture Rules
- Claude Code CLI is a BLACK BOX. Never parse its internals or make assumptions about its implementation. Interact only via documented CLI flags and stream-json protocol.
- The daemon is the SINGLE SOURCE OF TRUTH for all agent state. Clients are stateless viewers.
- All client↔daemon communication uses plain JSON, newline-delimited. No protobuf, no msgpack.
- Unix socket for local clients, WebSocket for remote clients. Same protocol on both.
- Events are broadcast via fan-out bus. Non-blocking publish — drop oldest events for slow subscribers rather than blocking the bus.
- Agent state is only mutated by the agent's state machine goroutine. No locking on agent state.

## Claude Code CLI Interface
- Spawn agents with: `claude -p "<prompt>" --output-format stream-json --input-format stream-json --verbose --include-partial-messages`
- Phase 1: add `--permission-mode accept-edits` to skip permission prompts
- Use `--allowedTools` for static tool permissions
- Use `--resume <session-id>` to resume sessions
- Use `--continue` to continue the latest session
- Working directory set with `--cwd` or by setting the subprocess cwd
- Stream-json output is NDJSON (one JSON object per line)

## Key Dependencies
- bubbletea: TUI framework (Elm architecture)
- lipgloss: TUI styling
- gorilla/websocket or nhooyr.io/websocket: WebSocket server
- No ORM, no heavy frameworks. Standard library where possible.

## File Organization
- `cmd/` — entry points only (minimal main.go files)
- `internal/` — daemon internals (not importable externally)
- `pkg/` — shared client library (importable by external tools)
- `tui/` — bubbletea TUI code
- `web/` — web UI static files and server
- `bot/` — Telegram bot

## Testing
- Unit test the event parser thoroughly (it's the most critical path)
- Unit test the state machine transitions
- Integration test: spawn a real `claude` process, verify event flow
- Use `t.Parallel()` where tests are independent
```

---

### Getting Started (for Claude Code)

When starting this project with Claude Code, use this sequence:

1. **Initialize the Go module and create the directory structure**
2. **Write the CLAUDE.md file first** (paste the content from above)
3. **Start with `internal/events/types.go`** — define all event types as Go structs with JSON tags
4. **Build `internal/events/parser.go`** — the NDJSON parser, with thorough tests
5. **Build `internal/agent/process.go`** — subprocess wrapper, tested with a mock command first
6. **Build `internal/agent/state.go`** — state machine, fully unit tested
7. **Build `internal/events/bus.go`** — fan-out bus with tests
8. **Build `internal/agent/manager.go`** — wires it all together
9. **Build `internal/transport/protocol.go`** + `unix.go` — daemon-side transport
10. **Build `pkg/client/client.go`** — client library
11. **Build `cmd/clauded/main.go`** — daemon entry point
12. **Build the TUI** — `tui/` directory, starting with the agent list view
13. **Build `cmd/clauded-tui/main.go`** — TUI entry point
14. **End-to-end test:** run daemon, connect TUI, spawn an agent, verify streaming works

Each step should be a working, testable unit before moving to the next.
