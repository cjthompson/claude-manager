import type { DaemonEvent } from '../../transport/types'

export type MessageType = 'prompt' | 'assistant' | 'user' | 'waiting'

export interface MessageGroup {
  id: string
  agentId: string
  text: string
  timestamp: string
  type: MessageType
  /** Populated for 'waiting' groups when AskUserQuestion includes an options array */
  options?: string[]
}

export interface QAState {
  groups: MessageGroup[]
}

export const initialQAState: QAState = {
  groups: [],
}

let _idCounter = 0
function nextId(): string {
  return `qa-${++_idCounter}`
}

export function qaReducer(state: QAState, event: DaemonEvent): QAState {
  switch (event.type) {
    case 'agent_spawned': {
      const agentId = event.agent_id
      if (!agentId) return state
      const prompt = event.prompt ?? ''
      if (!prompt) return state

      const promptGroup: MessageGroup = {
        id: nextId(),
        agentId,
        text: prompt,
        timestamp: event.timestamp,
        type: 'prompt',
      }
      return { groups: [...state.groups, promptGroup] }
    }

    case 'tool_use': {
      const agentId = event.agent_id
      if (!agentId) return state
      if (event.tool !== 'AskUserQuestion') return state

      // The input field may be a JSON string with { question, options } shape
      // or a plain string question. Parse defensively.
      let questionText = event.input ?? ''
      let options: string[] | undefined
      if (event.input) {
        try {
          const parsed = JSON.parse(event.input) as unknown
          if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const obj = parsed as Record<string, unknown>
            if (typeof obj.question === 'string') questionText = obj.question
            if (Array.isArray(obj.options)) {
              options = obj.options.filter((o): o is string => typeof o === 'string')
              if (options.length === 0) options = undefined
            }
          }
        } catch {
          // Not JSON — treat as plain text question
        }
      }

      const questionGroup: MessageGroup = {
        id: nextId(),
        agentId,
        text: questionText,
        timestamp: event.timestamp,
        type: 'waiting',
        ...(options !== undefined ? { options } : {}),
      }
      return { groups: [...state.groups, questionGroup] }
    }

    case 'tool_result': {
      const agentId = event.agent_id
      if (!agentId) return state

      const groups = state.groups
      // Find the last waiting group for this agent — if present, this result answers it.
      const lastWaitingIndex = groups.reduce<number>(
        (found, g, i) => (g.agentId === agentId && g.type === 'waiting' ? i : found),
        -1,
      )
      if (lastWaitingIndex === -1) return state

      const answerGroup: MessageGroup = {
        id: nextId(),
        agentId,
        text: event.output ?? '',
        timestamp: event.timestamp,
        type: 'user',
      }
      return { groups: [...groups, answerGroup] }
    }

    default:
      return state
  }
}
