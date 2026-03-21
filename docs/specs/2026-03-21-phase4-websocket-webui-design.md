# Phase 4: WebSocket Transport + Web UI

**Goal:** Access clauded from a browser — agent list, streaming output, input for follow-ups and permission prompts, stats dashboard. Same protocol as Unix socket, delivered over WebSocket.

**Prerequisite:** Phase 3 (permission management, rule engine, all agent states).

---

## Architecture

```
clauded daemon
├── Unix socket transport (existing, local clients)
└── WebSocket transport (new, browser/remote clients)
    ├── HTTP server on configurable port (default 7483)
    ├── /ws — WebSocket upgrade, same NDJSON protocol
    ├── / — serves embedded web UI static files
    └── Auth: bearer token on upgrade request
```

Both transports share the same protocol (`internal/transport/protocol.go`). The WebSocket server is a thin adapter that translates WebSocket frames to the same command/event JSON used by the Unix socket.

---

## 1. WebSocket Server

### 1.1 `internal/transport/websocket.go`

An HTTP server that:
1. Serves static web UI files at `/`
2. Upgrades `/ws` to WebSocket
3. Authenticates via `Authorization: Bearer <token>` header on upgrade
4. Once connected, runs the same command/event loop as `unix.go`

Use `nhooyr.io/websocket` (already in the architecture plan's dependency list) — it's simpler than gorilla/websocket and has better context support.

### 1.2 Config

Add WebSocket fields to `daemon.Config`:

```go
type Config struct {
	// ... existing fields ...
	WSEnabled   bool
	WSListen    string // e.g., "127.0.0.1:7483"
	WSAuthMode  string // "bearer", "none"
	WSAuthToken string
}
```

Default: `WSEnabled: false`, `WSListen: "127.0.0.1:7483"`, `WSAuthMode: "bearer"`.

### 1.3 Safety Check

If `WSListen` binds to a non-loopback address and `WSAuthMode` is "none", the daemon refuses to start:

```go
if ws.enabled && ws.authMode == "none" && !isLoopback(ws.listen) {
	return fmt.Errorf("WebSocket auth required when listening on non-loopback address")
}
```

### 1.4 Connection Handler

Each WebSocket connection gets the same treatment as a Unix socket connection:
- Subscribe to the event bus
- Forward events as JSON messages over WebSocket
- Read commands from WebSocket, dispatch to `handleCommand`
- Clean up on disconnect

The existing `handleCommand` function in `unix.go` can be extracted to a shared function that both transports call.

---

## 2. Web UI

### 2.1 Technology

Vanilla JS + HTML + CSS. No build step, no npm, no React. The UI is simple enough that a single HTML file with embedded JS works. This keeps the project pure Go with no Node.js toolchain.

Files embedded in the Go binary via `//go:embed`.

### 2.2 Structure

```
web/
├── index.html     # Main SPA shell
├── app.js         # WebSocket client, state management, rendering
└── style.css      # Styling
```

### 2.3 Features

**Agent list sidebar:**
- Shows all agents with state, context %, cost
- Color-coded states (running=green, waiting_input=yellow, waiting_permission=red, done=gray)
- Click to select, shows detail in main panel

**Main panel:**
- Streaming output for selected agent
- Auto-scroll to bottom
- Stats footer (context %, tokens, cost, turns, duration)

**Input bar:**
- Text input at bottom
- When agent is `waiting_input`: type follow-up, press Enter to send
- When agent is `waiting_permission`: shows tool name + input, Accept/Deny buttons
- When agent is `running`: input disabled

**Spawn form:**
- "New Agent" button opens a simple form
- Prompt text field + working directory + Submit

**Header:**
- Connection status indicator
- Agent count badges (running, waiting, done)

### 2.4 WebSocket Client Protocol

Same NDJSON as Unix socket. The JS client:
1. Connects to `ws://host:port/ws`
2. Sends commands as JSON: `{"type":"spawn","id":"req-1","prompt":"...","working_dir":"."}`
3. Receives events as JSON lines
4. Dispatches events to update UI state

---

## 3. Shared Command Handler

### 3.1 Refactor

Extract the command handling logic from `unix.go` into a shared function that both transports can call:

```go
// internal/transport/handler.go
type CommandHandler struct {
	bus *events.Bus
	mgr AgentManager
}

func (h *CommandHandler) Handle(ctx context.Context, cmd Command, writeLine func(any) error)
```

The `AgentManager` interface captures what the handler needs from the manager:

```go
type AgentManager interface {
	Spawn(ctx context.Context, opts agent.SpawnOptions) (string, error)
	Kill(id string) error
	List() []agent.AgentSummary
	SendInput(id, text string) error
	CloseAgent(id string) error
	HandlePermissionRequest(sessionID string, req events.PermissionRequest) events.PermissionDecision
	RespondPermission(agentID, decision string) error
}
```

Both `unix.go` and `websocket.go` use `CommandHandler`.

---

## 4. Daemon Integration

### 4.1 Startup

In `daemon.Run`, after starting the Unix socket server, optionally start the WebSocket server:

```go
if d.config.WSEnabled {
	ws, err := transport.NewWebSocketServer(d.config.WSListen, d.config.WSAuthMode, d.config.WSAuthToken, d.bus, d.mgr, webFS)
	if err != nil {
		return fmt.Errorf("websocket server: %w", err)
	}
	go ws.Serve(ctx)
	defer ws.Close()
	slog.Info("websocket server started", "listen", d.config.WSListen)
}
```

### 4.2 CLI Flag

Add `-ws` flag to enable WebSocket without a config file:

```bash
./clauded -ws 127.0.0.1:7483 -ws-token mysecret
```

---

## 5. File Changes Summary

### New Files

| File | Purpose |
|------|---------|
| `internal/transport/websocket.go` | WebSocket server |
| `internal/transport/handler.go` | Shared command handler (extracted from unix.go) |
| `web/index.html` | Web UI shell |
| `web/app.js` | WebSocket client + UI logic |
| `web/style.css` | Styling |

### Modified Files

| File | Changes |
|------|---------|
| `internal/daemon/config.go` | Add WS config fields |
| `internal/daemon/daemon.go` | Start WS server, add -ws flags |
| `internal/transport/unix.go` | Use shared CommandHandler |
| `cmd/clauded/main.go` | Add -ws and -ws-token flags |
| `go.mod` | Add nhooyr.io/websocket dependency |
| `CLAUDE.md` | Document WebSocket transport |

---

## 6. Testing Strategy

- **Unit test**: WebSocket auth (reject without token, accept with valid token)
- **Unit test**: Command handler (extracted, testable without transport)
- **Integration test**: Start WSocket server, connect from test client, spawn agent, verify events flow
- **Manual smoke test**: Open browser, connect to WebSocket, interact with agents
