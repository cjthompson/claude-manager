import { describe, it, expect, beforeEach } from 'vitest'
import { useWidgetStore } from './widgets'
import { createRegistry, type WidgetRegistry } from '../registry/registry'
import type { DaemonEvent } from '../transport/types'

interface CounterState {
  count: number
}

function counterReducer(state: CounterState, event: DaemonEvent): CounterState {
  if (event.type === 'tool_use') {
    return { count: state.count + 1 }
  }
  return state
}

const mockComponent = () => null

describe('widgetStore', () => {
  let testRegistry: WidgetRegistry

  beforeEach(() => {
    testRegistry = createRegistry()
    testRegistry.register({
      type: 'counter',
      name: 'Counter',
      component: mockComponent,
      reducer: counterReducer,
      initialState: { count: 0 },
      defaultConfig: {},
      minW: 2,
      minH: 2,
      eventFilters: ['tool_use'],
      stateVersion: 1,
    })
    testRegistry.register({
      type: 'noop',
      name: 'NoOp',
      component: mockComponent,
      reducer: (s: Record<string, never>) => s,
      initialState: {},
      defaultConfig: {},
      minW: 1,
      minH: 1,
      eventFilters: ['agent_spawned'],
      stateVersion: 1,
    })
    useWidgetStore.setState({ instances: new Map() })
  })

  it('creates an instance with initial state from registry', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    const state = useWidgetStore.getState().getInstanceState('w1')
    expect(state).toEqual({ count: 0 })
  })

  it('removes an instance', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    useWidgetStore.getState().removeInstance('w1')
    const state = useWidgetStore.getState().getInstanceState('w1')
    expect(state).toBeUndefined()
  })

  it('dispatches event to matching widget via eventFilters', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    const event: DaemonEvent = {
      type: 'tool_use',
      agent_id: 'a1',
      timestamp: new Date().toISOString(),
      tool: 'Edit',
    }
    useWidgetStore.getState().dispatch(event, testRegistry)
    const state = useWidgetStore.getState().getInstanceState('w1') as CounterState
    expect(state.count).toBe(1)
  })

  it('does not dispatch event to widget when event type not in filters', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    const event: DaemonEvent = {
      type: 'agent_spawned',
      agent_id: 'a1',
      timestamp: new Date().toISOString(),
    }
    useWidgetStore.getState().dispatch(event, testRegistry)
    const state = useWidgetStore.getState().getInstanceState('w1') as CounterState
    expect(state.count).toBe(0)
  })

  it('dispatches to multiple instances of same type', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    useWidgetStore.getState().createInstance('w2', 'counter', testRegistry)
    const event: DaemonEvent = {
      type: 'tool_use',
      agent_id: 'a1',
      timestamp: new Date().toISOString(),
      tool: 'Edit',
    }
    useWidgetStore.getState().dispatch(event, testRegistry)
    expect((useWidgetStore.getState().getInstanceState('w1') as CounterState).count).toBe(1)
    expect((useWidgetStore.getState().getInstanceState('w2') as CounterState).count).toBe(1)
  })

  it('dispatches to correct widget types based on eventFilters', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    useWidgetStore.getState().createInstance('w2', 'noop', testRegistry)

    const toolEvent: DaemonEvent = {
      type: 'tool_use',
      agent_id: 'a1',
      timestamp: new Date().toISOString(),
      tool: 'Edit',
    }
    useWidgetStore.getState().dispatch(toolEvent, testRegistry)

    // counter should increment, noop should be unchanged
    expect((useWidgetStore.getState().getInstanceState('w1') as CounterState).count).toBe(1)
    expect(useWidgetStore.getState().getInstanceState('w2')).toEqual({})
  })

  it('handles dispatch to non-existent widget type gracefully', () => {
    useWidgetStore.getState().createInstance('w1', 'counter', testRegistry)
    // Remove registry entry won't happen, but dispatch with no instances is fine
    const event: DaemonEvent = {
      type: 'text_delta',
      agent_id: 'a1',
      timestamp: new Date().toISOString(),
    }
    // Should not throw
    useWidgetStore.getState().dispatch(event, testRegistry)
  })
})
