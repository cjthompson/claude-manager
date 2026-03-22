import type { DaemonEvent } from '../../transport/types'

export const MAX_ENTRIES = 200

export interface ActivityEntry {
  id: string
  timestamp: string
  agentId: string
  agentName: string
  actionType: string
  action: string
  detail: string
}

export interface ActivityFeedState {
  entries: ActivityEntry[]
  agentNames: Record<string, string>
}

export const initialState: ActivityFeedState = {
  entries: [],
  agentNames: {},
}

let _seq = 0
function nextId(): string {
  return `af-${++_seq}`
}

function deriveAgentName(agentId: string, prompt?: string): string {
  if (prompt) {
    const first = prompt.trim().split(/\s+/)[0]
    if (first && first.length > 0) {
      return first.length > 12 ? first.slice(0, 12) : first
    }
  }
  return agentId.length > 8 ? agentId.slice(-8) : agentId
}

function toolAction(tool: string | undefined): string {
  switch (tool) {
    case 'Write':
      return 'created'
    case 'Edit':
    case 'MultiEdit':
      return 'edited'
    case 'Read':
      return 'read'
    case 'Bash':
      return 'ran'
    case 'Glob':
    case 'Grep':
    case 'LS':
      return 'searched'
    default:
      return 'used tool'
  }
}

function toolDetail(tool: string | undefined, input: string | undefined): string {
  if (!input) return tool ?? ''
  try {
    const parsed = JSON.parse(input) as Record<string, unknown>
    if (typeof parsed.file_path === 'string') return parsed.file_path
    if (typeof parsed.command === 'string') {
      const cmd = parsed.command as string
      return cmd.length > 60 ? cmd.slice(0, 60) + '…' : cmd
    }
    if (typeof parsed.pattern === 'string') return parsed.pattern
    if (typeof parsed.path === 'string') return parsed.path
  } catch {
    return input.length > 60 ? input.slice(0, 60) + '…' : input
  }
  return tool ?? ''
}

function cap(entries: ActivityEntry[]): ActivityEntry[] {
  if (entries.length <= MAX_ENTRIES) return entries
  return entries.slice(entries.length - MAX_ENTRIES)
}

export function activityFeedReducer(
  state: ActivityFeedState,
  event: DaemonEvent,
): ActivityFeedState {
  const agentId = event.agent_id ?? 'unknown'
  const agentNames = state.agentNames

  switch (event.type) {
    case 'agent_spawned': {
      const agentName = deriveAgentName(agentId, event.prompt)
      const newNames = { ...agentNames, [agentId]: agentName }
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'agent_spawned',
        action: 'spawned',
        detail: event.prompt ? (event.prompt.length > 60 ? event.prompt.slice(0, 60) + '…' : event.prompt) : '',
      }
      return { agentNames: newNames, entries: cap([...state.entries, entry]) }
    }

    case 'agent_done': {
      const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'agent_done',
        action: 'completed',
        detail: event.stats ? `${event.stats.turns} turns · $${event.stats.cost_usd.toFixed(4)}` : '',
      }
      return { ...state, entries: cap([...state.entries, entry]) }
    }

    case 'agent_error': {
      const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'agent_error',
        action: 'error',
        detail: event.error ?? 'unknown error',
      }
      return { ...state, entries: cap([...state.entries, entry]) }
    }

    case 'tool_use': {
      const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
      const action = toolAction(event.tool)
      const detail = toolDetail(event.tool, event.input)
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'tool_use',
        action,
        detail,
      }
      return { ...state, entries: cap([...state.entries, entry]) }
    }

    case 'tool_result': {
      const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'tool_result',
        action: 'result',
        detail: event.tool ?? '',
      }
      return { ...state, entries: cap([...state.entries, entry]) }
    }

    case 'api_retry': {
      const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
      const entry: ActivityEntry = {
        id: nextId(),
        timestamp: event.timestamp,
        agentId,
        agentName,
        actionType: 'api_retry',
        action: 'api retry',
        detail: event.attempt !== undefined
          ? `attempt ${event.attempt}${event.delay_seconds !== undefined ? ` · ${event.delay_seconds}s delay` : ''}`
          : '',
      }
      return { ...state, entries: cap([...state.entries, entry]) }
    }

    default:
      return state
  }
}
