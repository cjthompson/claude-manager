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
- Multi-turn agents: `claude --output-format stream-json --input-format stream-json --verbose --permission-mode acceptEdits`
- One-shot agents (Phase 1): `claude -p "<prompt>" --output-format stream-json --verbose --max-turns 1 --permission-mode acceptEdits`
- Send prompts via stdin as NDJSON: `{"type":"user","session_id":"","message":{"role":"user","content":"..."},"parent_tool_use_id":null}`
- Do NOT combine `-p` with `--input-format stream-json` (causes hang — stdin never closes)
- Phase 1-2: used `--permission-mode acceptEdits` (no longer default in Phase 3)
- Phase 3: PermissionRequest hook via `clauded-hook` binary
  - Hook registered in `~/.claude/settings.json` under `hooks.PermissionRequest`
  - Rules configured in `~/.claude-manager/rules.json` (JSON array of rules)
  - Default rules: auto-accept Read/Glob/Grep/LS, auto-deny `rm -rf /*`, prompt for Bash/Write/Edit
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

## Config Path
- All daemon state stored in `~/.claude-manager/` (socket, PID file, sessions.json)

## Permission Rules
- Rules stored in `~/.claude-manager/rules.json`
- Format: `[{"action": "accept|deny|prompt", "tools": ["ToolName"], "pattern": "glob"}]`
- Rules evaluated in order, first match wins, default: prompt user
- Pattern matches `command` for Bash, `file_path` for Write/Edit/Read

## WebSocket Transport (Phase 4)
- Enable with `-ws 127.0.0.1:7483 -ws-token <secret>`
- Web UI at `http://<host>:<port>/`
- WebSocket endpoint at `ws://<host>:<port>/ws`
- Same JSON protocol as Unix socket
- Auth: bearer token via `Authorization: Bearer <token>` header or `?token=<token>` query param
- Non-loopback binding requires auth (daemon refuses to start without it)

## Telegram Bot (Phase 5)
- Run: `clauded-bot -token <TELEGRAM_BOT_TOKEN> -daemon ws://127.0.0.1:7483/ws -daemon-token <secret>`
- Or set TELEGRAM_BOT_TOKEN env var
- Commands: /spawn, /list, /input, /kill, /close, /stats, /help
- Restrict access: `-users 12345,67890` (Telegram user IDs)
- Permission prompts sent as inline keyboard buttons (Accept/Deny)
