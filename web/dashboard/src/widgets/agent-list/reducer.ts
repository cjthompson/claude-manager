import type { DaemonEvent } from '../../transport/types'

export interface AgentListState {
  selectedAgentId: string | null
  sectionsExpanded: {
    agents: boolean
    contextGauges: boolean
  }
}

export const initialState: AgentListState = {
  selectedAgentId: null,
  sectionsExpanded: {
    agents: true,
    contextGauges: true,
  },
}

export type AgentListAction =
  | { type: 'SELECT_AGENT'; agentId: string | null }
  | { type: 'TOGGLE_SECTION'; section: keyof AgentListState['sectionsExpanded'] }

export function agentListReducer(state: AgentListState, event: DaemonEvent): AgentListState {
  switch (event.type) {
    case 'agent_spawned':
    case 'agent_state_changed':
    case 'agent_done':
    case 'agent_error':
      return state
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
    default: {
      const _exhaustive: never = action
      return _exhaustive
    }
  }
}
