// Types mirroring Go daemon protocol structs.
// Source: internal/events/types.go, internal/transport/protocol.go, internal/agent/manager.go

export type DaemonEventType =
  | 'agent_spawned'
  | 'agent_state_changed'
  | 'agent_done'
  | 'agent_error'
  | 'text_delta'
  | 'tool_use'
  | 'tool_result'
  | 'permission_prompt'
  | 'permission_resolved'
  | 'api_retry'
  | 'events_dropped'
  | 'daemon_shutting_down'

export interface AgentStats {
  tokens_in: number
  tokens_out: number
  cache_read_tokens: number
  cache_creation_tokens: number
  tool_calls: number
  turns: number
  duration_seconds: number
  cost_usd: number
  context_window: number
  context_used_tokens: number
  context_used_percent: number
}

export interface PermissionRequest {
  tool_name: string
  tool_input: Record<string, unknown>
  session_id: string
  cwd: string
}

export interface DaemonEvent {
  type: DaemonEventType
  agent_id?: string
  timestamp: string

  text?: string
  tool?: string
  input?: string
  output?: string

  state?: string
  reason?: string
  prompt?: string

  session_id?: string
  stats?: AgentStats

  permission_req?: PermissionRequest

  error?: string
  count?: number

  attempt?: number
  delay_seconds?: number
}

export type CommandType =
  | 'list'
  | 'spawn'
  | 'input'
  | 'close'
  | 'resume'
  | 'kill'
  | 'subscribe_all'
  | 'sync'
  | 'ping'
  | 'stats'
  | 'permission_request'
  | 'permission_response'
  | 'save_layout'
  | 'load_layout'

export interface Command {
  type: CommandType
  id?: string
  agent_id?: string
  session_id?: string
  prompt?: string
  working_dir?: string
  allowed_tools?: string[]
  text?: string
  tool_name?: string
  tool_input?: Record<string, unknown>
  decision?: string
  layout?: unknown
}

export type ResponseType =
  | 'spawn_result'
  | 'list_response'
  | 'sync_response'
  | 'stats_response'
  | 'error_response'
  | 'pong'
  | 'permission_decision'
  | 'layout_result'

export interface Response {
  type: ResponseType
  id?: string
  agent_id?: string
  error?: string
  code?: string
  agents?: string // Double-encoded JSON — must JSON.parse() before use
  decision?: string
  layout?: unknown
}

export type AgentState = 'idle' | 'running' | 'waiting_input' | 'waiting_permission' | 'done' | 'error'

// Matches Go AgentSummary in internal/agent/manager.go
export interface AgentSummary {
  id: string
  prompt: string
  state: AgentState
  session_id: string
  started: string // ISO timestamp from Go time.Time
  stats: AgentStats
}
