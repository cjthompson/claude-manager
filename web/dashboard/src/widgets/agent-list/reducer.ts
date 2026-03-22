import type { DaemonEvent } from '../../transport/types'

export type SubagentStatus = 'active' | 'idle' | 'stuck' | 'done'

export interface SubagentInfo {
  id: string
  name: string
  startedAt: number // ms since epoch
  finishedAt?: number // ms since epoch
  status: SubagentStatus
}

export interface AgentListState {
  selectedAgentId: string | null
  sectionsExpanded: {
    agents: boolean
    contextGauges: boolean
  }
  filteredAgentIds: Set<string>
  subagents: Record<string, SubagentInfo[]>
  lastEventTimestamp: Record<string, number>
}

export const initialState: AgentListState = {
  selectedAgentId: null,
  sectionsExpanded: {
    agents: true,
    contextGauges: true,
  },
  filteredAgentIds: new Set(),
  subagents: {},
  lastEventTimestamp: {},
}

export type AgentListAction =
  | { type: 'SELECT_AGENT'; agentId: string | null }
  | { type: 'TOGGLE_SECTION'; section: keyof AgentListState['sectionsExpanded'] }
  | { type: 'TOGGLE_FILTER'; agentId: string }
  | { type: 'TOGGLE_ALL_FILTER' }

// Thresholds for idle/stuck detection (in ms)
const IDLE_THRESHOLD_MS = 2 * 60 * 1000 // 2 minutes
const STUCK_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes

function parseTimestamp(ts: string): number {
  return new Date(ts).getTime()
}

function extractSubagentName(input: string | undefined): string {
  if (!input) return 'unknown'
  try {
    const parsed = JSON.parse(input)
    if (typeof parsed === 'object' && parsed !== null) {
      if (typeof parsed.prompt === 'string' && parsed.prompt.trim()) {
        return parsed.prompt.slice(0, 80)
      }
      if (typeof parsed.description === 'string' && parsed.description.trim()) {
        return parsed.description.slice(0, 80)
      }
    }
  } catch {
    // input is not JSON — use as-is (truncated)
    if (typeof input === 'string' && input.trim()) {
      return input.slice(0, 80)
    }
  }
  return 'unknown'
}

function computeSubagentStatus(sub: SubagentInfo, now: number): SubagentStatus {
  if (sub.status === 'done') return 'done'
  // status is 'active', 'idle', or 'stuck' — re-evaluate based on parent event time
  // (caller handles idle/stuck based on parent's lastEventTimestamp)
  return sub.status
}

function applyIdleStuckToSubagents(
  subs: SubagentInfo[],
  lastEventMs: number,
  now: number,
): SubagentInfo[] {
  const elapsed = now - lastEventMs
  let changed = false
  const updated = subs.map((sub) => {
    if (sub.status === 'done') return sub
    let newStatus: SubagentStatus
    if (elapsed >= STUCK_THRESHOLD_MS) {
      newStatus = 'stuck'
    } else if (elapsed >= IDLE_THRESHOLD_MS) {
      newStatus = 'idle'
    } else {
      newStatus = 'active'
    }
    if (newStatus !== sub.status) {
      changed = true
      return { ...sub, status: newStatus }
    }
    return sub
  })
  return changed ? updated : subs
}

export function agentListReducer(
  state: AgentListState,
  event: DaemonEvent,
  now: number = Date.now(),
): AgentListState {
  const agentId = event.agent_id
  if (!agentId) return state

  const eventMs = parseTimestamp(event.timestamp)

  switch (event.type) {
    case 'agent_spawned':
    case 'agent_state_changed':
    case 'agent_done':
    case 'agent_error':
    case 'permission_prompt':
    case 'permission_resolved': {
      // Update lastEventTimestamp and re-evaluate idle/stuck for any existing subagents
      const prevLastMs = state.lastEventTimestamp[agentId] ?? eventMs
      const newLastMs = Math.max(prevLastMs, eventMs)
      const currentSubs = state.subagents[agentId] ?? []
      const updatedSubs = applyIdleStuckToSubagents(currentSubs, newLastMs, now)

      if (
        newLastMs === state.lastEventTimestamp[agentId] &&
        updatedSubs === currentSubs
      ) {
        return state
      }

      return {
        ...state,
        lastEventTimestamp: {
          ...state.lastEventTimestamp,
          [agentId]: newLastMs,
        },
        subagents: updatedSubs !== currentSubs
          ? { ...state.subagents, [agentId]: updatedSubs }
          : state.subagents,
      }
    }

    case 'tool_use': {
      const tool = event.tool
      const newLastMs = Math.max(state.lastEventTimestamp[agentId] ?? eventMs, eventMs)
      let newSubagents = state.subagents

      if (tool === 'Agent' || tool === 'Task') {
        const name = extractSubagentName(event.input)
        const subId = `${agentId}-sub-${now}-${Math.random().toString(36).slice(2, 8)}`
        const newSub: SubagentInfo = {
          id: subId,
          name,
          startedAt: eventMs,
          status: 'active',
        }
        const existing = state.subagents[agentId] ?? []
        newSubagents = { ...state.subagents, [agentId]: [...existing, newSub] }
      } else {
        // Re-evaluate idle/stuck for existing subagents
        const currentSubs = state.subagents[agentId]
        if (currentSubs && currentSubs.length > 0) {
          const updatedSubs = applyIdleStuckToSubagents(currentSubs, newLastMs, now)
          if (updatedSubs !== currentSubs) {
            newSubagents = { ...state.subagents, [agentId]: updatedSubs }
          }
        }
      }

      return {
        ...state,
        lastEventTimestamp: { ...state.lastEventTimestamp, [agentId]: newLastMs },
        subagents: newSubagents,
      }
    }

    case 'tool_result': {
      const tool = event.tool
      const newLastMs = Math.max(state.lastEventTimestamp[agentId] ?? eventMs, eventMs)
      let newSubagents = state.subagents

      if (tool === 'Agent' || tool === 'Task') {
        // LIFO: find the last active subagent and mark it done
        const currentSubs = state.subagents[agentId] ?? []
        let markedDone = false
        const updatedSubs = [...currentSubs]
        for (let i = updatedSubs.length - 1; i >= 0; i--) {
          if (updatedSubs[i].status !== 'done') {
            updatedSubs[i] = { ...updatedSubs[i], status: 'done', finishedAt: eventMs }
            markedDone = true
            break
          }
        }
        if (markedDone) {
          newSubagents = { ...state.subagents, [agentId]: updatedSubs }
        }
      } else {
        // Re-evaluate idle/stuck for existing subagents
        const currentSubs = state.subagents[agentId]
        if (currentSubs && currentSubs.length > 0) {
          const updatedSubs = applyIdleStuckToSubagents(currentSubs, newLastMs, now)
          if (updatedSubs !== currentSubs) {
            newSubagents = { ...state.subagents, [agentId]: updatedSubs }
          }
        }
      }

      return {
        ...state,
        lastEventTimestamp: { ...state.lastEventTimestamp, [agentId]: newLastMs },
        subagents: newSubagents,
      }
    }

    default:
      return state
  }
}

export function applyAction(state: AgentListState, action: AgentListAction): AgentListState {
  switch (action.type) {
    case 'SELECT_AGENT':
      return { ...state, selectedAgentId: action.agentId }

    case 'TOGGLE_SECTION':
      return {
        ...state,
        sectionsExpanded: {
          ...state.sectionsExpanded,
          [action.section]: !state.sectionsExpanded[action.section],
        },
      }

    case 'TOGGLE_FILTER': {
      const next = new Set(state.filteredAgentIds)
      if (next.has(action.agentId)) {
        next.delete(action.agentId)
      } else {
        next.add(action.agentId)
      }
      return { ...state, filteredAgentIds: next }
    }

    case 'TOGGLE_ALL_FILTER':
      return { ...state, filteredAgentIds: new Set() }

    default: {
      const _exhaustive: never = action
      return _exhaustive
    }
  }
}
