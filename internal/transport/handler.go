package transport

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
)

// AgentManager is the interface the command handler needs.
type AgentManager interface {
	Spawn(ctx context.Context, opts agent.SpawnOptions) (string, error)
	Kill(id string) error
	List() []agent.AgentSummary
	SendInput(id, text string) error
	CloseAgent(id string) error
	HandlePermissionRequest(sessionID string, req events.PermissionRequest) events.PermissionDecision
	RespondPermission(agentID, decision string) error
	SaveLayout(data json.RawMessage) error
	LoadLayout() (json.RawMessage, error)
}

// HandleCommand processes a command and writes the response.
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
	case CmdSaveLayout:
		if err := mgr.SaveLayout(cmd.Layout); err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "save_layout_failed"})
			return
		}
		writeLine(Response{Type: RespLayoutResult, ID: cmd.ID})
	case CmdLoadLayout:
		data, err := mgr.LoadLayout()
		if err != nil {
			writeLine(Response{Type: RespError, ID: cmd.ID, Error: err.Error(), Code: "load_layout_failed"})
			return
		}
		writeLine(Response{Type: RespLayoutResult, ID: cmd.ID, Layout: data})
	default:
		writeLine(Response{Type: RespError, ID: cmd.ID, Error: fmt.Sprintf("unknown command: %s", cmd.Type)})
	}
}
