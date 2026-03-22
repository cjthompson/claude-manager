import { registry } from '../../registry/registry'
import { CostsWidget } from './CostsWidget'
import { costsReducer, initialState } from './reducer'

registry.register({
  type: 'costs',
  name: 'Costs',
  component: CostsWidget,
  reducer: costsReducer,
  initialState,
  defaultConfig: { showTokens: true },
  minW: 2,
  minH: 2,
  eventFilters: ['agent_state_changed', 'agent_done'],
  stateVersion: 1,
})
