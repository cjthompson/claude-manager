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
  eventFilters: ['text_delta', 'agent_state_changed'],
})

export { QAWidget } from './QAWidget'
export { qaReducer, initialQAState } from './reducer'
export type { QAState, MessageGroup, MessageType } from './reducer'
