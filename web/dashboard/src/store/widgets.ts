import { create } from 'zustand'
import type { DaemonEvent, DaemonEventType } from '../transport/types'
import type { WidgetRegistry } from '../registry/registry'

interface WidgetInstance {
  type: string
  state: unknown
}

interface WidgetStoreState {
  instances: Map<string, WidgetInstance>
  createInstance: (instanceId: string, type: string, registry: WidgetRegistry) => void
  removeInstance: (instanceId: string) => void
  getInstanceState: (instanceId: string) => unknown | undefined
  dispatch: (event: DaemonEvent, registry: WidgetRegistry) => void
}

export const useWidgetStore = create<WidgetStoreState>((set, get) => ({
  instances: new Map(),

  createInstance: (instanceId: string, type: string, registry: WidgetRegistry) => {
    if (get().instances.has(instanceId)) return
    const def = registry.lookup(type)
    if (!def) return
    const newMap = new Map(get().instances)
    newMap.set(instanceId, { type, state: def.initialState })
    set({ instances: newMap })
  },

  removeInstance: (instanceId: string) => {
    const newMap = new Map(get().instances)
    newMap.delete(instanceId)
    set({ instances: newMap })
  },

  getInstanceState: (instanceId: string) => {
    return get().instances.get(instanceId)?.state
  },

  dispatch: (event: DaemonEvent, registry: WidgetRegistry) => {
    const { instances } = get()
    let changed = false
    const newMap = new Map(instances)

    for (const [id, instance] of instances) {
      const def = registry.lookup(instance.type)
      if (!def) continue

      // eventFilters is a whitelist — only dispatch matching event types
      const filters = def.eventFilters as DaemonEventType[]
      if (filters.length > 0 && !filters.includes(event.type)) continue

      const newState = def.reducer(instance.state, event)
      if (newState !== instance.state) {
        newMap.set(id, { ...instance, state: newState })
        changed = true
      }
    }

    if (changed) {
      set({ instances: newMap })
    }
  },
}))
