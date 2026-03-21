package transport

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"os"
	"sync"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
)

type UnixServer struct {
	sockPath string
	listener net.Listener
	bus      *events.Bus
	mgr      *agent.Manager
}

func NewUnixServer(sockPath string, bus *events.Bus, mgr *agent.Manager) (*UnixServer, error) {
	os.Remove(sockPath)
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		return nil, fmt.Errorf("listen: %w", err)
	}
	if err := os.Chmod(sockPath, 0600); err != nil {
		ln.Close()
		return nil, fmt.Errorf("chmod: %w", err)
	}
	return &UnixServer{sockPath: sockPath, listener: ln, bus: bus, mgr: mgr}, nil
}

func (s *UnixServer) Serve(ctx context.Context) {
	go func() { <-ctx.Done(); s.listener.Close() }()
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			slog.Warn("accept error", "error", err)
			continue
		}
		go s.handleConn(ctx, conn)
	}
}

func (s *UnixServer) Close() error {
	s.listener.Close()
	return os.Remove(s.sockPath)
}

func (s *UnixServer) handleConn(ctx context.Context, conn net.Conn) {
	defer conn.Close()
	ch, subID := s.bus.Subscribe(512)
	defer s.bus.Unsubscribe(subID)
	connCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	var writeMu sync.Mutex
	writeLine := func(v any) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		data, err := json.Marshal(v)
		if err != nil {
			return err
		}
		data = append(data, '\n')
		_, err = conn.Write(data)
		return err
	}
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
					slog.Debug("write event error", "error", err)
					cancel()
					return
				}
			}
		}
	}()
	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		if connCtx.Err() != nil {
			return
		}
		var cmd Command
		if err := json.Unmarshal(scanner.Bytes(), &cmd); err != nil {
			slog.Debug("malformed command", "error", err)
			continue
		}
		s.handleCommand(connCtx, cmd, writeLine)
	}
}

func (s *UnixServer) handleCommand(ctx context.Context, cmd Command, writeLine func(any) error) {
	switch cmd.Type {
	case CmdPing:
		writeLine(Response{Type: RespPong, ID: cmd.ID})
	case CmdList:
		agents := s.mgr.List()
		agentsJSON, _ := json.Marshal(agents)
		writeLine(Response{Type: RespListResult, ID: cmd.ID, Agents: agentsJSON})
	case CmdSpawn:
		id, err := s.mgr.Spawn(ctx, agent.SpawnOptions{Prompt: cmd.Prompt, WorkDir: cmd.WorkDir})
		if err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "spawn_failed"})
			return
		}
		writeLine(Response{Type: RespSpawnResult, ID: cmd.ID, AgentID: id})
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
	case CmdKill:
		if err := s.mgr.Kill(cmd.AgentID); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error()})
			return
		}
		writeLine(Response{Type: RespPong, ID: cmd.ID})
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
	default:
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: fmt.Sprintf("unknown command: %s", cmd.Type)})
	}
}
