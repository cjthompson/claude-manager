import { registry } from '../../registry/registry'
import { AgentListWidget } from './AgentListWidget'
import { agentListReducer, initialState } from './reducer'

registry.register({
  type: 'agent-list',
  name: 'Agent List',
  component: AgentListWidget,
  reducer: agentListReducer,
  initialState,
  defaultConfig: {},
  minW: 1,
  minH: 4,
  eventFilters: [
    'agent_spawned',
    'agent_state_changed',
    'agent_done',
    'agent_error',
    'tool_use',
    'tool_result',
    'permission_prompt',
    'permission_resolved',
  ],
  stateVersion: 1,
})
