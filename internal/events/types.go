package events

import "time"

// EventType identifies the kind of event from Claude Code's stream-json output.
type EventType string

const (
	EventTypeSystem    EventType = "system"
	EventTypeAssistant EventType = "assistant"
	EventTypeUser      EventType = "user"
	EventTypeResult    EventType = "result"
	EventTypeRateLimit EventType = "rate_limit_event"
)

// SystemSubtype identifies subtypes of system events.
type SystemSubtype string

const (
	SystemSubtypeInit         SystemSubtype = "init"
	SystemSubtypeHookStarted  SystemSubtype = "hook_started"
	SystemSubtypeHookResponse SystemSubtype = "hook_response"
)

// ContentBlockType identifies the kind of content block in an assistant message.
type ContentBlockType string

const (
	ContentTypeText     ContentBlockType = "text"
	ContentTypeThinking ContentBlockType = "thinking"
	ContentTypeToolUse  ContentBlockType = "tool_use"
)

// RawStreamEvent is the top-level JSON object from Claude Code's NDJSON stream.
type RawStreamEvent struct {
	Type    EventType `json:"type"`
	Subtype string    `json:"subtype,omitempty"`

	SessionID string `json:"session_id,omitempty"`
	Model     string `json:"model,omitempty"`

	Message *MessageEnvelope `json:"message,omitempty"`

	IsError           bool               `json:"is_error,omitempty"`
	Result            string             `json:"result,omitempty"`
	StopReason        string             `json:"stop_reason,omitempty"`
	DurationMS        int                `json:"duration_ms,omitempty"`
	Usage             *UsageInfo         `json:"usage,omitempty"`
	PermissionDenials []PermissionDenial `json:"permission_denials,omitempty"`

	RateLimitInfo *RateLimitInfo `json:"rate_limit_info,omitempty"`

	TotalCostUSD float64                    `json:"total_cost_usd,omitempty"`
	ModelUsage   map[string]ModelUsageEntry `json:"modelUsage,omitempty"`
}

type MessageEnvelope struct {
	ID      string         `json:"id,omitempty"`
	Model   string         `json:"model,omitempty"`
	Role    string         `json:"role,omitempty"`
	Content []ContentBlock `json:"content,omitempty"`
}

type ContentBlock struct {
	Type ContentBlockType `json:"type"`

	Text     string `json:"text,omitempty"`
	Thinking string `json:"thinking,omitempty"`

	ID    string         `json:"id,omitempty"`
	Name  string         `json:"name,omitempty"`
	Input map[string]any `json:"input,omitempty"`

	ToolUseID string `json:"tool_use_id,omitempty"`
	Content   any    `json:"content,omitempty"`
	IsError   bool   `json:"is_error,omitempty"`
}

type UsageInfo struct {
	InputTokens              int `json:"input_tokens"`
	OutputTokens             int `json:"output_tokens"`
	CacheReadInputTokens     int `json:"cache_read_input_tokens,omitempty"`
	CacheCreationInputTokens int `json:"cache_creation_input_tokens,omitempty"`
}

type RateLimitInfo struct {
	Status        string `json:"status"`
	RateLimitType string `json:"rateLimitType,omitempty"`
}

type ModelUsageEntry struct {
	InputTokens              int     `json:"inputTokens"`
	OutputTokens             int     `json:"outputTokens"`
	CacheReadInputTokens     int     `json:"cacheReadInputTokens"`
	CacheCreationInputTokens int     `json:"cacheCreationInputTokens"`
	ContextWindow            int     `json:"contextWindow"`
	MaxOutputTokens          int     `json:"maxOutputTokens"`
	CostUSD                  float64 `json:"costUSD"`
}

type PermissionDenial struct {
	ToolName  string         `json:"tool_name"`
	ToolUseID string         `json:"tool_use_id"`
	ToolInput map[string]any `json:"tool_input,omitempty"`
}

// --- Daemon-level events (what the bus broadcasts) ---

type DaemonEventType string

const (
	DaemonEventAgentSpawned       DaemonEventType = "agent_spawned"
	DaemonEventAgentStateChanged  DaemonEventType = "agent_state_changed"
	DaemonEventAgentDone          DaemonEventType = "agent_done"
	DaemonEventAgentError         DaemonEventType = "agent_error"
	DaemonEventTextDelta          DaemonEventType = "text_delta"
	DaemonEventToolUse            DaemonEventType = "tool_use"
	DaemonEventToolResult         DaemonEventType = "tool_result"
	DaemonEventEventsDropped      DaemonEventType = "events_dropped"
	DaemonEventAPIRetry           DaemonEventType = "api_retry"
	DaemonEventDaemonShuttingDown  DaemonEventType = "daemon_shutting_down"
	DaemonEventPermissionPrompt    DaemonEventType = "permission_prompt"
	DaemonEventPermissionResolved  DaemonEventType = "permission_resolved"
)

type PermissionRequest struct {
	ToolName  string         `json:"tool_name"`
	ToolInput map[string]any `json:"tool_input"`
	SessionID string         `json:"session_id"`
	CWD       string         `json:"cwd"`
}

type PermissionDecision struct {
	Behavior string `json:"behavior"`
}

type Event struct {
	Type      DaemonEventType `json:"type"`
	AgentID   string          `json:"agent_id,omitempty"`
	Timestamp time.Time       `json:"timestamp"`

	Text       string `json:"text,omitempty"`
	Tool       string `json:"tool,omitempty"`
	ToolInput  string `json:"input,omitempty"`
	ToolOutput string `json:"output,omitempty"`

	State  string `json:"state,omitempty"`
	Reason string `json:"reason,omitempty"`
	Prompt string `json:"prompt,omitempty"`

	SessionID string      `json:"session_id,omitempty"`
	Stats     *AgentStats `json:"stats,omitempty"`

	PermissionReq *PermissionRequest `json:"permission_req,omitempty"`

	Error string `json:"error,omitempty"`
	Count int    `json:"count,omitempty"`

	Attempt      int `json:"attempt,omitempty"`
	DelaySeconds int `json:"delay_seconds,omitempty"`
}

type AgentStats struct {
	TokensIn            int     `json:"tokens_in"`
	TokensOut           int     `json:"tokens_out"`
	CacheReadTokens     int     `json:"cache_read_tokens"`
	CacheCreationTokens int     `json:"cache_creation_tokens"`
	ToolCalls           int     `json:"tool_calls"`
	Turns               int     `json:"turns"`
	DurationSeconds     float64 `json:"duration_seconds"`
	CostUSD             float64 `json:"cost_usd"`
	ContextWindow       int     `json:"context_window"`
	ContextUsedTokens   int     `json:"context_used_tokens"`
	ContextUsedPercent  float64 `json:"context_used_percent"`
}
