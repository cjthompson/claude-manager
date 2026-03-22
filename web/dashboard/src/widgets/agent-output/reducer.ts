import type { DaemonEvent } from '../../transport/types'

export const MAX_BUFFER = 50_000

export type OutputEntryType = 'text' | 'tool_start' | 'tool_end'

export interface OutputEntry {
  type: OutputEntryType
  agentId: string
  timestamp: string
  // For 'text' entries
  text?: string
  // For 'tool_start' / 'tool_end' entries
  toolName?: string
  toolDetail?: string
  isError?: boolean
}

export interface AgentOutputState {
  /** Ordered list of output entries per agent. */
  entries: Record<string, OutputEntry[]>
  /** Initial prompt captured from agent_spawned, keyed by agentId. */
  prompts: Record<string, string>
}

export const initialState: AgentOutputState = {
  entries: {},
  prompts: {},
}

/**
 * Append an entry to the per-agent list, capping total text length at
 * MAX_BUFFER by dropping old text entries from the front when over budget.
 */
function appendEntry(existing: OutputEntry[], entry: OutputEntry): OutputEntry[] {
  const next = [...existing, entry]

  if (entry.type !== 'text') return next

  // Compute total text length
  let total = 0
  for (const e of next) {
    if (e.type === 'text') total += (e.text ?? '').length
  }

  if (total <= MAX_BUFFER) return next

  // Drop text from front until within budget
  let excess = total - MAX_BUFFER
  const trimmed: OutputEntry[] = []
  for (const e of next) {
    if (e.type !== 'text' || excess <= 0) {
      trimmed.push(e)
      continue
    }
    const len = (e.text ?? '').length
    if (excess >= len) {
      // Drop this entry entirely
      excess -= len
    } else {
      // Trim the front of this text entry
      trimmed.push({ ...e, text: (e.text ?? '').slice(excess) })
      excess = 0
    }
  }
  return trimmed
}

export function agentOutputReducer(
  state: AgentOutputState,
  event: DaemonEvent,
): AgentOutputState {
  const agentId = event.agent_id

  switch (event.type) {
    case 'agent_spawned': {
      if (!agentId) return state
      const prompt = event.prompt ?? ''
      return {
        ...state,
        prompts: { ...state.prompts, [agentId]: prompt },
        // Ensure an entry list exists for this agent
        entries: agentId in state.entries
          ? state.entries
          : { ...state.entries, [agentId]: [] },
      }
    }

    case 'text_delta': {
      if (!agentId) return state
      const chunk = event.text ?? ''
      const existing = state.entries[agentId] ?? []

      // Merge into the last text entry if it belongs to the same agent,
      // rather than creating a new entry for every delta.
      const last = existing.length > 0 ? existing[existing.length - 1] : null
      let nextEntries: OutputEntry[]
      if (last && last.type === 'text') {
        const merged: OutputEntry = { ...last, text: (last.text ?? '') + chunk }
        nextEntries = [...existing.slice(0, -1), merged]
        // Cap the merged text entry if needed
        const totalText = nextEntries.reduce(
          (acc, e) => acc + (e.type === 'text' ? (e.text ?? '').length : 0),
          0,
        )
        if (totalText > MAX_BUFFER) {
          let excess = totalText - MAX_BUFFER
          const trimmed: OutputEntry[] = []
          for (const e of nextEntries) {
            if (e.type !== 'text' || excess <= 0) {
              trimmed.push(e)
              continue
            }
            const len = (e.text ?? '').length
            if (excess >= len) {
              excess -= len
            } else {
              trimmed.push({ ...e, text: (e.text ?? '').slice(excess) })
              excess = 0
            }
          }
          nextEntries = trimmed
        }
      } else {
        const newEntry: OutputEntry = {
          type: 'text',
          agentId,
          timestamp: event.timestamp,
          text: chunk,
        }
        nextEntries = appendEntry(existing, newEntry)
      }

      return {
        ...state,
        entries: { ...state.entries, [agentId]: nextEntries },
      }
    }

    case 'tool_use': {
      if (!agentId) return state
      const existing = state.entries[agentId] ?? []
      const toolName = event.tool ?? 'Unknown'
      // Use input as detail (may be JSON string)
      const toolDetail = event.input ?? undefined
      const entry: OutputEntry = {
        type: 'tool_start',
        agentId,
        timestamp: event.timestamp,
        toolName,
        toolDetail,
      }
      return {
        ...state,
        entries: { ...state.entries, [agentId]: [...existing, entry] },
      }
    }

    case 'tool_result': {
      if (!agentId) return state
      const existing = state.entries[agentId] ?? []
      const toolName = event.tool ?? 'Unknown'
      const isError = !!(event.error)
      const entry: OutputEntry = {
        type: 'tool_end',
        agentId,
        timestamp: event.timestamp,
        toolName,
        isError,
      }
      return {
        ...state,
        entries: { ...state.entries, [agentId]: [...existing, entry] },
      }
    }

    default:
      return state
  }
}
