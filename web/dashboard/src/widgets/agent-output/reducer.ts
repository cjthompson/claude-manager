import type { DaemonEvent } from '../../transport/types'

export const MAX_BUFFER = 50_000

export interface AgentOutputState {
  buffers: Record<string, string>
}

export const initialState: AgentOutputState = {
  buffers: {},
}

function capBuffer(text: string): string {
  if (text.length <= MAX_BUFFER) return text
  return text.slice(text.length - MAX_BUFFER)
}

export function agentOutputReducer(
  state: AgentOutputState,
  event: DaemonEvent,
): AgentOutputState {
  if (event.type !== 'text_delta') return state

  const agentId = event.agent_id
  if (!agentId) return state

  const chunk = event.text ?? ''
  const existing = state.buffers[agentId] ?? ''
  const combined = existing + chunk

  return {
    buffers: {
      ...state.buffers,
      [agentId]: capBuffer(combined),
    },
  }
}
