import { registry } from '../../registry/registry'
import { ActivityFeedWidget } from './ActivityFeedWidget'
import { activityFeedReducer, initialState } from './reducer'

registry.register({
  type: 'activity-feed',
  name: 'Activity Feed',
  component: ActivityFeedWidget,
  reducer: activityFeedReducer,
  initialState,
  defaultConfig: {},
  minW: 2,
  minH: 3,
  eventFilters: [
    'agent_spawned',
    'agent_done',
    'agent_error',
    'tool_use',
    'tool_result',
    'api_retry',
  ],
  stateVersion: 1,
})
