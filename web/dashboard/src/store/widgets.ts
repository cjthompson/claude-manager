import { create } from 'zustand'
import type { DaemonEvent, DaemonEventType } from '../transport/types'
import type { WidgetRegistry } from '../registry/registry'
import { useLayoutStore } from './layout'

interface WidgetInstance {
  type: string
  state: unknown
}

interface StoredInstance {
  type: string
  state: unknown
  stateVersion: number
}

interface StoredWidgetState {
  instances: [string, StoredInstance][]
}

const STORAGE_KEY_PREFIX = 'clauded-widget-state:'

function storageKey(wsUrl: string): string {
  return `${STORAGE_KEY_PREFIX}${wsUrl}`
}

interface WidgetStoreState {
  instances: Map<string, WidgetInstance>
  createInstance: (instanceId: string, type: string, registry: WidgetRegistry) => void
  removeInstance: (instanceId: string) => void
  getInstanceState: (instanceId: string) => unknown | undefined
  dispatch: (event: DaemonEvent, registry: WidgetRegistry) => void
  saveToStorage: (wsUrl: string, registry: WidgetRegistry) => void
  restoreFromStorage: (wsUrl: string, registry: WidgetRegistry) => void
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

    // Build the full set of instances to dispatch to:
    // layout instances (including those on hidden tabs that were never mounted)
    // plus any store instances not yet reflected in the layout (e.g. during tests).
    const layoutInstances = useLayoutStore.getState().allWidgetInstances()
    const seen = new Set<string>()
    const toProcess: Array<{ id: string; type: string }> = []

    for (const { id, type } of layoutInstances) {
      seen.add(id)
      toProcess.push({ id, type })
    }
    // Include store instances not covered by the layout (backwards compat / tests)
    for (const [id, instance] of instances) {
      if (!seen.has(id)) {
        toProcess.push({ id, type: instance.type })
      }
    }

    for (const { id, type } of toProcess) {
      const def = registry.lookup(type)
      if (!def) continue

      // eventFilters is a whitelist — only dispatch matching event types
      const filters = def.eventFilters as DaemonEventType[]
      if (filters.length > 0 && !filters.includes(event.type)) continue

      // Get existing instance or create one on-the-fly from initialState
      const existing = newMap.get(id)
      const instance: WidgetInstance = existing ?? { type, state: def.initialState }

      const newState = def.reducer(instance.state, event)
      if (newState !== instance.state) {
        newMap.set(id, { ...instance, state: newState })
        changed = true
      } else if (!existing) {
        // Persist the newly-created instance even if state didn't change so
        // subsequent getInstanceState calls return a value.
        newMap.set(id, instance)
        changed = true
      }
    }

    if (changed) {
      set({ instances: newMap })
    }
  },

  saveToStorage: (wsUrl: string, registry: WidgetRegistry) => {
    try {
      const { instances } = get()
      const payload: StoredWidgetState = {
        instances: [...instances.entries()].map(([id, inst]) => {
          const def = registry.lookup(inst.type)
          return [
            id,
            {
              type: inst.type,
              state: inst.state,
              stateVersion: def?.stateVersion ?? 0,
            },
          ]
        }),
      }
      localStorage.setItem(storageKey(wsUrl), JSON.stringify(payload))
    } catch {
      // Ignore storage errors (quota exceeded, private browsing, etc.)
    }
  },

  restoreFromStorage: (wsUrl: string, registry: WidgetRegistry) => {
    try {
      const raw = localStorage.getItem(storageKey(wsUrl))
      if (raw == null) return
      const parsed: StoredWidgetState = JSON.parse(raw)
      if (!Array.isArray(parsed.instances)) return
      const newMap = new Map<string, WidgetInstance>()
      for (const [id, stored] of parsed.instances) {
        const def = registry.lookup(stored.type)
        if (!def) continue
        if (stored.stateVersion !== def.stateVersion) continue
        newMap.set(id, { type: stored.type, state: stored.state })
      }
      if (newMap.size > 0) {
        set({ instances: newMap })
      }
    } catch {
      // Corrupted or missing data — fall back to empty initial state
    }
  },
}))
