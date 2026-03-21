# Phase 4: WebSocket Transport + Web UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Access clauded from a browser with real-time streaming output, agent management, and permission handling — same protocol as Unix socket, delivered over WebSocket.

**Architecture:** HTTP server serves embedded static files at `/`, upgrades `/ws` to WebSocket with bearer auth. Shared command handler extracted from Unix transport. Vanilla JS web UI with no build step.

**Tech Stack:** Go 1.22+, nhooyr.io/websocket, go:embed, vanilla JS/HTML/CSS.

**Spec:** `docs/specs/2026-03-21-phase4-websocket-webui-design.md`

---

## File Structure

```
claude-manager/
├── internal/
│   ├── daemon/
│   │   ├── config.go             # MODIFY: add WS config fields
│   │   └── daemon.go             # MODIFY: start WS server, add flags
│   └── transport/
│       ├── handler.go            # CREATE: shared command handler
│       ├── handler_test.go       # CREATE: tests
│       ├── unix.go               # MODIFY: use shared handler
│       ├── websocket.go          # CREATE: WebSocket server
│       └── websocket_test.go     # CREATE: tests
├── web/
│   ├── index.html                # CREATE: SPA shell
│   ├── app.js                    # CREATE: WebSocket client + UI
│   ├── style.css                 # CREATE: styling
│   └── embed.go                  # CREATE: go:embed directive
├── cmd/clauded/
│   └── main.go                   # MODIFY: add -ws and -ws-token flags
└── CLAUDE.md                     # MODIFY: document WebSocket
```

---

## Task 1: Add WebSocket Dependency

**Files:**
- Modify: `go.mod`

- [ ] **Step 1: Add dependency**

```bash
go get nhooyr.io/websocket
```

- [ ] **Step 2: Tidy**

```bash
go mod tidy
```

- [ ] **Step 3: Commit**

```bash
git add go.mod go.sum
git commit -m "chore: add nhooyr.io/websocket dependency"
```

---

## Task 2: Config + CLI Flags

**Files:**
- Modify: `internal/daemon/config.go`
- Modify: `cmd/clauded/main.go`

- [ ] **Step 1: Add WS fields to Config**

```go
type Config struct {
	SocketPath          string
	PIDFile             string
	ShutdownDrainSec    int
	ClaudeExecutable    string
	MaxConcurrentAgents int
	OutputBufferLines   int
	WSEnabled           bool
	WSListen            string
	WSAuthMode          string
	WSAuthToken         string
}
```

Update `DefaultConfig`:
```go
WSEnabled:  false,
WSListen:   "127.0.0.1:7483",
WSAuthMode: "bearer",
```

- [ ] **Step 2: Add CLI flags in main.go**

```go
wsAddr := flag.String("ws", "", "enable WebSocket server on addr:port (e.g., 127.0.0.1:7483)")
wsToken := flag.String("ws-token", "", "bearer token for WebSocket auth")
```

After `flag.Parse()`:
```go
if *wsAddr != "" {
	cfg.WSEnabled = true
	cfg.WSListen = *wsAddr
	cfg.WSAuthToken = *wsToken
	if *wsToken == "" {
		cfg.WSAuthMode = "none"
	}
}
```

- [ ] **Step 3: Verify build**

```bash
go build ./...
```

- [ ] **Step 4: Commit**

```bash
git add internal/daemon/config.go cmd/clauded/main.go
git commit -m "feat: add WebSocket config fields and CLI flags"
```

---

## Task 3: Extract Shared Command Handler

**Files:**
- Create: `internal/transport/handler.go`
- Create: `internal/transport/handler_test.go`
- Modify: `internal/transport/unix.go`

- [ ] **Step 1: Define AgentManager interface and CommandHandler**

Create `internal/transport/handler.go`:

```go
package transport

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
)

// AgentManager is the interface the command handler needs from the agent manager.
type AgentManager interface {
	Spawn(ctx context.Context, opts agent.SpawnOptions) (string, error)
	Kill(id string) error
	List() []agent.AgentSummary
	SendInput(id, text string) error
	CloseAgent(id string) error
	HandlePermissionRequest(sessionID string, req events.PermissionRequest) events.PermissionDecision
	RespondPermission(agentID, decision string) error
}

// HandleCommand processes a single command and writes the response.
func HandleCommand(ctx context.Context, mgr AgentManager, cmd Command, writeLine func(any) error) {
	switch cmd.Type {
	case CmdPing:
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	case CmdList:
		agents := mgr.List()
		agentsJSON, _ := json.Marshal(agents)
		writeLine(Response{Type: RespListResult, ID: cmd.ID, Agents: agentsJSON})
	case CmdSpawn:
		id, err := mgr.Spawn(ctx, agent.SpawnOptions{Prompt: cmd.Prompt, WorkDir: cmd.WorkDir})
		if err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "spawn_failed"})
			return
		}
		writeLine(Response{Type: RespSpawnResult, ID: cmd.ID, AgentID: id})
	case CmdKill:
		if err := mgr.Kill(cmd.AgentID); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
			return
		}
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	case CmdInput:
		if err := mgr.SendInput(cmd.AgentID, cmd.Text); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
			return
		}
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	case CmdClose:
		if err := mgr.CloseAgent(cmd.AgentID); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
			return
		}
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	case CmdResume:
		id, err := mgr.Spawn(ctx, agent.SpawnOptions{
			Prompt:  "",
			Command: "claude",
			Args:    []string{"--resume", cmd.SessionID, "--output-format", "stream-json", "--input-format", "stream-json", "--verbose"},
			WorkDir: cmd.WorkDir,
		})
		if err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "resume_failed"})
			return
		}
		writeLine(Response{Type: RespSpawnResult, ID: cmd.ID, AgentID: id})
	case CmdPermissionRequest:
		decision := mgr.HandlePermissionRequest(cmd.SessionID, events.PermissionRequest{
			ToolName:  cmd.ToolName,
			ToolInput: cmd.ToolInputRaw,
			SessionID: cmd.SessionID,
			CWD:       cmd.WorkDir,
		})
		writeLine(Response{Type: RespPermissionDecision, ID: cmd.ID, Decision: decision.Behavior})
	case CmdPermissionResponse:
		if err := mgr.RespondPermission(cmd.AgentID, cmd.Decision); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
			return
		}
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	default:
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: fmt.Sprintf("unknown command: %s", cmd.Type)})
	}
}
```

- [ ] **Step 2: Update unix.go to use HandleCommand**

Replace the `handleCommand` method on `UnixServer` to delegate:

```go
func (s *UnixServer) handleCommand(ctx context.Context, cmd Command, writeLine func(any) error) {
	HandleCommand(ctx, s.mgr, cmd, writeLine)
}
```

Change the `mgr` field type from `*agent.Manager` to `AgentManager`.
Update `NewUnixServer` signature accordingly.

- [ ] **Step 3: Verify all tests pass**

```bash
go test ./... -short -v
```

- [ ] **Step 4: Commit**

```bash
git add internal/transport/handler.go internal/transport/unix.go
git commit -m "refactor: extract shared command handler for Unix and WebSocket transports"
```

---

## Task 4: WebSocket Server

**Files:**
- Create: `internal/transport/websocket.go`
- Create: `internal/transport/websocket_test.go`

- [ ] **Step 1: Implement WebSocket server**

Create `internal/transport/websocket.go`:

```go
package transport

import (
	"context"
	"encoding/json"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"

	"nhooyr.io/websocket"

	"github.com/cjthompson/claude-manager/internal/events"
)

type WebSocketServer struct {
	httpServer *http.Server
	bus        *events.Bus
	mgr        AgentManager
	authMode   string
	authToken  string
}

func NewWebSocketServer(listen, authMode, authToken string, bus *events.Bus, mgr AgentManager, webFS fs.FS) (*WebSocketServer, error) {
	// Safety check
	if authMode == "none" {
		host, _, _ := net.SplitHostPort(listen)
		ip := net.ParseIP(host)
		if ip != nil && !ip.IsLoopback() {
			return nil, fmt.Errorf("WebSocket auth required when listening on non-loopback address %s", host)
		}
	}

	ws := &WebSocketServer{
		bus:       bus,
		mgr:       mgr,
		authMode:  authMode,
		authToken: authToken,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", ws.handleWS)
	if webFS != nil {
		mux.Handle("/", http.FileServer(http.FS(webFS)))
	}

	ws.httpServer = &http.Server{
		Addr:    listen,
		Handler: mux,
	}

	return ws, nil
}

func (ws *WebSocketServer) Serve(ctx context.Context) {
	go func() {
		<-ctx.Done()
		ws.httpServer.Close()
	}()
	if err := ws.httpServer.ListenAndServe(); err != http.ErrServerClosed {
		slog.Error("websocket server error", "error", err)
	}
}

func (ws *WebSocketServer) Close() error {
	return ws.httpServer.Close()
}

func (ws *WebSocketServer) handleWS(w http.ResponseWriter, r *http.Request) {
	// Auth check
	if ws.authMode == "bearer" && ws.authToken != "" {
		auth := r.Header.Get("Authorization")
		if !strings.HasPrefix(auth, "Bearer ") || strings.TrimPrefix(auth, "Bearer ") != ws.authToken {
			// Also check query param for browser clients
			if r.URL.Query().Get("token") != ws.authToken {
				http.Error(w, "Unauthorized", http.StatusUnauthorized)
				return
			}
		}
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true, // Allow cross-origin for local dev
	})
	if err != nil {
		slog.Debug("websocket accept error", "error", err)
		return
	}
	defer conn.CloseNow()

	ctx := r.Context()

	// Subscribe to event bus
	ch, subID := ws.bus.Subscribe(512)
	defer ws.bus.Unsubscribe(subID)

	var writeMu sync.Mutex
	writeLine := func(v any) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		data, err := json.Marshal(v)
		if err != nil {
			return err
		}
		return conn.Write(ctx, websocket.MessageText, data)
	}

	// Forward events to WebSocket
	connCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	go func() {
		for {
			select {
			case <-connCtx.Done():
				return
			case ev, ok := <-ch:
				if !ok {
					return
				}
				if err := writeLine(ev); err != nil {
					slog.Debug("websocket write error", "error", err)
					cancel()
					return
				}
			}
		}
	}()

	// Read commands from WebSocket
	for {
		_, data, err := conn.Read(connCtx)
		if err != nil {
			return
		}
		var cmd Command
		if err := json.Unmarshal(data, &cmd); err != nil {
			slog.Debug("websocket malformed command", "error", err)
			continue
		}
		HandleCommand(connCtx, ws.mgr, cmd, writeLine)
	}
}
```

Add `"fmt"` to imports.

- [ ] **Step 2: Write test**

Create `internal/transport/websocket_test.go`:

```go
package transport_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"nhooyr.io/websocket"
)

func TestWebSocketAuthRejectsWithoutToken(t *testing.T) {
	// This test would require starting a real WS server
	// For now, test the safety check
	_, err := transport.NewWebSocketServer("0.0.0.0:0", "none", "", nil, nil, nil)
	if err == nil {
		t.Error("expected error for non-loopback with no auth")
	}
}

func TestWebSocketAuthAllowsLoopbackNoAuth(t *testing.T) {
	_, err := transport.NewWebSocketServer("127.0.0.1:0", "none", "", nil, nil, nil)
	if err != nil {
		t.Errorf("unexpected error for loopback with no auth: %v", err)
	}
}
```

- [ ] **Step 3: Verify build and tests**

```bash
go build ./...
go test ./internal/transport/ -v
```

- [ ] **Step 4: Commit**

```bash
git add internal/transport/websocket.go internal/transport/websocket_test.go
git commit -m "feat: WebSocket server with bearer auth and event streaming"
```

---

## Task 5: Web UI

**Files:**
- Create: `web/embed.go`
- Create: `web/index.html`
- Create: `web/app.js`
- Create: `web/style.css`

- [ ] **Step 1: Create embed.go**

```go
package web

import "embed"

//go:embed index.html app.js style.css
var FS embed.FS
```

- [ ] **Step 2: Create index.html**

A single-page app shell with sidebar (agent list) and main panel (agent detail/output). Includes app.js and style.css. No framework — vanilla DOM manipulation.

Key elements:
- `#agent-list` sidebar
- `#agent-detail` main panel with `#output` div for streaming text
- `#stats-bar` footer with context %, cost, etc.
- `#input-bar` at bottom with text input and send button
- `#permission-bar` with Accept/Deny buttons (shown when waiting_permission)
- `#spawn-form` modal/section for spawning new agents
- Connection status indicator in header

- [ ] **Step 3: Create app.js**

WebSocket client that:
- Connects to `ws://${location.host}/ws?token=<token>` (token from URL param or prompt)
- Maintains state: `{agents: {}, selectedAgent: null}`
- On message: parse JSON, dispatch by event type
- Renders agent list, detail panel, stats
- Sends commands: spawn, input, kill, close, permission_response
- Auto-reconnects on disconnect with exponential backoff

Key functions:
```js
function connect(token) { /* WebSocket setup */ }
function handleEvent(event) { /* dispatch by type */ }
function renderAgentList() { /* DOM update */ }
function renderDetail(agentId) { /* DOM update */ }
function sendCommand(cmd) { /* ws.send(JSON.stringify(cmd)) */ }
function spawnAgent(prompt, workDir) { /* sendCommand */ }
function sendInput(agentId, text) { /* sendCommand */ }
function respondPermission(agentId, decision) { /* sendCommand */ }
```

- [ ] **Step 4: Create style.css**

Clean, dark-theme styling matching the TUI aesthetic:
- Dark background (#1e1e2e), light text (#cdd6f4)
- Sidebar: fixed width, scrollable agent list
- State colors: running=#a6e3a1, waiting_input=#f9e2af, waiting_permission=#f38ba8, done=#6c7086
- Monospace font for output
- Responsive: sidebar collapses on mobile

- [ ] **Step 5: Verify build**

```bash
go build ./...
```

- [ ] **Step 6: Commit**

```bash
git add web/
git commit -m "feat: embedded web UI with agent management and streaming output"
```

---

## Task 6: Daemon Integration

**Files:**
- Modify: `internal/daemon/daemon.go`

- [ ] **Step 1: Start WebSocket server in daemon.Run**

After the Unix socket server starts:

```go
if d.config.WSEnabled {
	ws, err := transport.NewWebSocketServer(d.config.WSListen, d.config.WSAuthMode, d.config.WSAuthToken, d.bus, d.mgr, web.FS)
	if err != nil {
		return fmt.Errorf("websocket server: %w", err)
	}
	go ws.Serve(ctx)
	defer ws.Close()
	slog.Info("websocket server started", "listen", d.config.WSListen, "auth", d.config.WSAuthMode)
}
```

Add imports for `transport` and `web` packages.

- [ ] **Step 2: Verify build**

```bash
go build ./...
```

- [ ] **Step 3: Commit**

```bash
git add internal/daemon/daemon.go
git commit -m "feat: start WebSocket server in daemon when enabled"
```

---

## Task 7: Integration Test

**Files:**
- Create: `internal/transport/websocket_integration_test.go`

- [ ] **Step 1: Write WebSocket integration test**

Test that connects via WebSocket, sends ping, receives pong:

```go
func TestWebSocketIntegration(t *testing.T) {
	// Start a WS server with no auth on localhost
	// Connect via nhooyr.io/websocket client
	// Send ping command
	// Verify pong response
}
```

- [ ] **Step 2: Run tests**

```bash
go test ./internal/transport/ -v -run TestWebSocket
```

- [ ] **Step 3: Commit**

```bash
git add internal/transport/websocket_integration_test.go
git commit -m "test: WebSocket integration test"
```

---

## Task 8: CLAUDE.md + Smoke Test

- [ ] **Step 1: Update CLAUDE.md**

Add WebSocket section:
```
## WebSocket Transport (Phase 4)
- Enable with `-ws 127.0.0.1:7483 -ws-token <secret>`
- Web UI served at http://127.0.0.1:7483/
- WebSocket endpoint at ws://127.0.0.1:7483/ws
- Same JSON protocol as Unix socket
- Bearer token auth on upgrade request (or ?token= query param for browsers)
```

- [ ] **Step 2: Build and test**

```bash
make
./clauded -debug -ws 127.0.0.1:7483 -ws-token test123
```

Open browser to http://127.0.0.1:7483/?token=test123. Verify:
- Agent list renders
- Can spawn an agent
- Streaming output appears
- Stats update
- Input works for follow-up messages

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: update CLAUDE.md for Phase 4 WebSocket transport"
```
