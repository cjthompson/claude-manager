import type { DaemonEvent } from '../../transport/types'

export interface PendingPermission {
  agent_id: string
  tool_name: string
  detail: string
}

export interface AgentInputState {
  /**
   * Pending permission prompts keyed by agent_id.
   * A permission_prompt event adds an entry; permission_resolved removes it.
   */
  pendingPermissions: Record<string, PendingPermission>
}

export const initialState: AgentInputState = {
  pendingPermissions: {},
}

export function agentInputReducer(
  state: AgentInputState,
  event: DaemonEvent,
): AgentInputState {
  switch (event.type) {
    case 'permission_prompt': {
      const agentId = event.agent_id
      if (!agentId) return state

      const toolName = event.permission_req?.tool_name ?? ''
      // Build a human-readable detail string from the permission request
      const toolInput = event.permission_req?.tool_input ?? {}
      const detail =
        typeof toolInput === 'object' && toolInput !== null
          ? Object.values(toolInput)
              .filter(v => v !== null && v !== undefined)
              .map(v => String(v))
              .join(' ')
              .slice(0, 200)
          : ''

      return {
        ...state,
        pendingPermissions: {
          ...state.pendingPermissions,
          [agentId]: { agent_id: agentId, tool_name: toolName, detail },
        },
      }
    }

    case 'permission_resolved': {
      const agentId = event.agent_id
      if (!agentId) return state
      if (!(agentId in state.pendingPermissions)) return state

      const { [agentId]: _removed, ...rest } = state.pendingPermissions
      return { ...state, pendingPermissions: rest }
    }

    default:
      return state
  }
}
