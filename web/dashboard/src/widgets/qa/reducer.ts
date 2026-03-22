import type { DaemonEvent } from '../../transport/types'

export type MessageType = 'prompt' | 'assistant' | 'user' | 'waiting'

export interface MessageGroup {
  id: string
  agentId: string
  text: string
  timestamp: string
  type: MessageType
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

      const questionGroup: MessageGroup = {
        id: nextId(),
        agentId,
        text: event.input ?? '',
        timestamp: event.timestamp,
        type: 'waiting',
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
