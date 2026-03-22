import { registry } from '../../registry/registry'
import { QAWidget } from './QAWidget'
import { qaReducer, initialQAState } from './reducer'

registry.register({
  type: 'qa',
  name: 'Q&A',
  component: QAWidget,
  reducer: qaReducer,
  initialState: initialQAState,
  defaultConfig: {},
  minW: 2,
  minH: 2,
  eventFilters: ['tool_use', 'tool_result', 'agent_spawned'],
  stateVersion: 1,
})

export { QAWidget } from './QAWidget'
export { qaReducer, initialQAState } from './reducer'
export type { QAState, MessageGroup, MessageType } from './reducer'
