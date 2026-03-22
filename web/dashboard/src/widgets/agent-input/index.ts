import { registry } from '../../registry/registry'
import { AgentInputWidget } from './AgentInputWidget'
import { agentInputReducer, initialState } from './reducer'

registry.register({
  type: 'agent-input',
  name: 'Agent Input',
  component: AgentInputWidget,
  reducer: agentInputReducer,
  initialState,
  defaultConfig: {},
  minW: 2,
  minH: 1,
  eventFilters: ['permission_prompt', 'permission_resolved'],
  stateVersion: 1,
})

export { AgentInputWidget } from './AgentInputWidget'
export { agentInputReducer, initialState } from './reducer'
export type { AgentInputState, PendingPermission } from './reducer'
export { parseCommand } from './commandParser'
export type { ParsedCommand } from './commandParser'
