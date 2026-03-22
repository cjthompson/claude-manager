import type { DaemonEvent } from '../../transport/types'

export type MessageType = 'assistant' | 'user' | 'waiting'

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
    case 'text_delta': {
      const agentId = event.agent_id
      if (!agentId) return state

      const text = event.text ?? ''
      const groups = state.groups
      const last = groups.length > 0 ? groups[groups.length - 1] : null

      if (last && last.type === 'assistant' && last.agentId === agentId) {
        const updatedGroup: MessageGroup = { ...last, text: last.text + text }
        return {
          groups: [...groups.slice(0, -1), updatedGroup],
        }
      }

      const newGroup: MessageGroup = {
        id: nextId(),
        agentId,
        text,
        timestamp: event.timestamp,
        type: 'assistant',
      }
      return { groups: [...groups, newGroup] }
    }

    case 'agent_state_changed': {
      const agentId = event.agent_id
      if (!agentId) return state

      const newState = event.state

      if (newState === 'waiting_input') {
        const groups = state.groups
        const last = groups.length > 0 ? groups[groups.length - 1] : null

        if (last && last.agentId === agentId && last.type === 'assistant') {
          const updatedGroup: MessageGroup = { ...last, type: 'waiting' }
          return { groups: [...groups.slice(0, -1), updatedGroup] }
        }

        const waitingGroup: MessageGroup = {
          id: nextId(),
          agentId,
          text: '',
          timestamp: event.timestamp,
          type: 'waiting',
        }
        return { groups: [...state.groups, waitingGroup] }
      }

      if (newState === 'running') {
        const groups = state.groups
        const lastWaitingIndex = [...groups].reverse().findIndex(
          g => g.agentId === agentId && g.type === 'waiting'
        )
        if (lastWaitingIndex !== -1) {
          const actualIndex = groups.length - 1 - lastWaitingIndex
          if (groups[actualIndex].type === 'waiting') {
            const userGroup: MessageGroup = {
              id: nextId(),
              agentId,
              text: '(input sent)',
              timestamp: event.timestamp,
              type: 'user',
            }
            return { groups: [...groups, userGroup] }
          }
        }
        return state
      }

      return state
    }

    default:
      return state
  }
}
