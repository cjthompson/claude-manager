import type { ComponentType } from 'react'
import { registry } from '../../registry/registry'
import type { DaemonEvent } from '../../transport/types'
import { StatusBarWidget } from './StatusBarWidget'

const noopReducer = (state: unknown, _event: DaemonEvent): unknown => state

registry.register({
  type: 'status-bar',
  name: 'Status Bar',
  component: StatusBarWidget as ComponentType<{ instanceId: string; config: unknown }>,
  reducer: noopReducer,
  initialState: {},
  defaultConfig: {},
  minW: 1,
  minH: 1,
  eventFilters: [],
  stateVersion: 1,
})
