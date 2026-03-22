import type { ComponentType } from 'react'
import type { DaemonEvent, DaemonEventType } from '../transport/types'

export interface WidgetDefinition<S = unknown, C = unknown> {
  type: string
  name: string
  component: ComponentType<{ instanceId: string; config: C }>
  reducer: (state: S, event: DaemonEvent) => S
  initialState: S
  defaultConfig: C
  minW: number
  minH: number
  eventFilters: DaemonEventType[]
  stateVersion: number
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface WidgetRegistry {
  register: (definition: WidgetDefinition<any, any>) => void
  lookup: (type: string) => WidgetDefinition | undefined
  listAll: () => WidgetDefinition[]
}

export function createRegistry(): WidgetRegistry {
  const store = new Map<string, WidgetDefinition>()

  return {
    register(definition: WidgetDefinition<any, any>): void {
      if (store.has(definition.type)) {
        throw new Error(`Widget type "${definition.type}" is already registered`)
      }
      store.set(definition.type, definition)
    },

    lookup(type: string): WidgetDefinition | undefined {
      return store.get(type)
    },

    listAll(): WidgetDefinition[] {
      return Array.from(store.values())
    },
  }
}

export const registry: WidgetRegistry = createRegistry()
