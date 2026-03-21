package transport

import "encoding/json"

type CommandType string

const (
	CmdSpawn        CommandType = "spawn"
	CmdInput        CommandType = "input"
	CmdClose        CommandType = "close"
	CmdResume       CommandType = "resume"
	CmdKill         CommandType = "kill"
	CmdList         CommandType = "list"
	CmdSubscribeAll CommandType = "subscribe_all"
	CmdSync         CommandType = "sync"
	CmdPing               CommandType = "ping"
	CmdStats              CommandType = "stats"
	CmdPermissionRequest  CommandType = "permission_request"
	CmdPermissionResponse CommandType = "permission_response"
	CmdSaveLayout         CommandType = "save_layout"
	CmdLoadLayout         CommandType = "load_layout"
)

type Command struct {
	Type         CommandType     `json:"type"`
	ID           string          `json:"id,omitempty"`
	AgentID      string          `json:"agent_id,omitempty"`
	SessionID    string          `json:"session_id,omitempty"`
	Prompt       string          `json:"prompt,omitempty"`
	WorkDir      string          `json:"working_dir,omitempty"`
	AllowedTools []string        `json:"allowed_tools,omitempty"`
	Text         string          `json:"text,omitempty"`
	ToolName     string          `json:"tool_name,omitempty"`
	ToolInputRaw map[string]any  `json:"tool_input,omitempty"`
	Decision     string          `json:"decision,omitempty"`
	Layout       json.RawMessage `json:"layout,omitempty"`
}

type ResponseType string

const (
	RespSpawnResult ResponseType = "spawn_result"
	RespListResult  ResponseType = "list_response"
	RespSyncResult  ResponseType = "sync_response"
	RespStatsResult ResponseType = "stats_response"
	RespError              ResponseType = "error_response"
	RespPong               ResponseType = "pong"
	RespPermissionDecision ResponseType = "permission_decision"
	RespLayoutResult       ResponseType = "layout_result"
)

type Response struct {
	Type     ResponseType    `json:"type"`
	ID       string          `json:"id,omitempty"`
	AgentID  string          `json:"agent_id,omitempty"`
	Error    string          `json:"error,omitempty"`
	Code     string          `json:"code,omitempty"`
	Agents   json.RawMessage `json:"agents,omitempty"`
	Decision string          `json:"decision,omitempty"`
	Layout   json.RawMessage `json:"layout,omitempty"`
}
