import type { DaemonEvent } from '../../transport/types'
import { formatEvent } from './formatEvent'
export type { ActivityEntry } from './formatEvent'

export const MAX_ENTRIES = 200

export interface ActivityFeedState {
  entries: import('./formatEvent').ActivityEntry[]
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

function cap(entries: import('./formatEvent').ActivityEntry[]): import('./formatEvent').ActivityEntry[] {
  if (entries.length <= MAX_ENTRIES) return entries
  return entries.slice(entries.length - MAX_ENTRIES)
}

export function activityFeedReducer(
  state: ActivityFeedState,
  event: DaemonEvent,
): ActivityFeedState {
  const agentId = event.agent_id ?? 'unknown'

  // Track agent names from spawn events
  let agentNames = state.agentNames
  if (event.type === 'agent_spawned') {
    const agentName = deriveAgentName(agentId, event.prompt)
    agentNames = { ...agentNames, [agentId]: agentName }
  }

  const fields = formatEvent(event)
  if (fields === null) return state

  const agentName = agentNames[agentId] ?? deriveAgentName(agentId)
  const entry: import('./formatEvent').ActivityEntry = {
    id: nextId(),
    timestamp: event.timestamp,
    agentId,
    agentName,
    ...fields,
  }

  return { agentNames, entries: cap([...state.entries, entry]) }
}
