import { describe, it, expect, beforeEach } from 'vitest'
import type { ComponentType } from 'react'
import { createRegistry } from './registry'
import type { WidgetDefinition } from './registry'
import type { DaemonEvent } from '../transport/types'

// Mock component satisfying ComponentType<{ instanceId: string; config: unknown }>
const MockComponent: ComponentType<{ instanceId: string; config: unknown }> = () => null

// Mock reducer that is identity
const mockReducer = (s: unknown, _event: DaemonEvent): unknown => s

function makeDefinition(overrides: Partial<WidgetDefinition> = {}): WidgetDefinition {
  return {
    type: 'test-widget',
    name: 'Test Widget',
    component: MockComponent,
    reducer: mockReducer,
    initialState: {},
    defaultConfig: { someOption: true },
    minW: 2,
    minH: 2,
    eventFilters: ['text_delta', 'agent_state_changed'],
    stateVersion: 1,
    ...overrides,
  }
}

describe('WidgetRegistry', () => {
  let registry: ReturnType<typeof createRegistry>

  beforeEach(() => {
    registry = createRegistry()
  })

  it('registers a widget and looks it up by type', () => {
    const def = makeDefinition()
    registry.register(def)
    const result = registry.lookup('test-widget')
    expect(result).toBe(def)
  })

  it('returns undefined for unknown type', () => {
    const result = registry.lookup('nonexistent-widget')
    expect(result).toBeUndefined()
  })

  it('lists all registered widgets', () => {
    const def1 = makeDefinition({ type: 'widget-a', name: 'Widget A' })
    const def2 = makeDefinition({ type: 'widget-b', name: 'Widget B' })
    registry.register(def1)
    registry.register(def2)
    const all = registry.listAll()
    expect(all).toHaveLength(2)
    expect(all).toContain(def1)
    expect(all).toContain(def2)
  })

  it('throws on duplicate type registration', () => {
    const def = makeDefinition()
    registry.register(def)
    expect(() => registry.register(def)).toThrow('Widget type "test-widget" is already registered')
  })

  it('registered widget has all required fields accessible', () => {
    const def = makeDefinition({
      type: 'full-widget',
      name: 'Full Widget',
      initialState: { count: 0 },
      defaultConfig: { title: 'hello' },
      minW: 3,
      minH: 4,
      eventFilters: ['agent_spawned', 'agent_done'],
    })
    registry.register(def)
    const result = registry.lookup('full-widget')
    expect(result).toBeDefined()
    expect(result!.type).toBe('full-widget')
    expect(result!.name).toBe('Full Widget')
    expect(result!.component).toBe(MockComponent)
    expect(result!.reducer).toBe(mockReducer)
    expect(result!.initialState).toEqual({ count: 0 })
    expect(result!.defaultConfig).toEqual({ title: 'hello' })
    expect(result!.minW).toBe(3)
    expect(result!.minH).toBe(4)
    expect(result!.eventFilters).toEqual(['agent_spawned', 'agent_done'])
  })
})
