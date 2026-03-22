import { registry } from '../../registry/registry'
import { AgentOutputWidget } from './AgentOutputWidget'
import { agentOutputReducer, initialState } from './reducer'

registry.register({
  type: 'agent-output',
  name: 'Agent Output',
  component: AgentOutputWidget,
  reducer: agentOutputReducer,
  initialState,
  defaultConfig: { agentId: 'selected' },
  minW: 2,
  minH: 3,
  eventFilters: ['text_delta', 'tool_use', 'tool_result', 'agent_spawned'],
  stateVersion: 1,
})

export { AgentOutputWidget } from './AgentOutputWidget'
export { agentOutputReducer, initialState } from './reducer'
export type { AgentOutputState } from './reducer'
export type { AgentOutputConfig } from './AgentOutputWidget'
