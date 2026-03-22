import { useEffect, useRef, useState } from 'react'
import { createConnection } from './transport/connection'
import type { Connection } from './transport/connection'
import { DaemonStorageAdapter } from './transport/storage'
import type { StorageAdapter } from './transport/storage'
import { useAgentStore } from './store/agents'
import { useConnectionStore } from './store/connection'
import { useLayoutStore } from './store/layout'
import { useWidgetStore } from './store/widgets'
import { registry } from './registry/registry'
import { Dashboard } from './components/Dashboard'
import type { AgentSummary } from './transport/types'
import './widgets/status-bar'

// Export connection ref so widgets can send commands
export let connectionRef: Connection | null = null

// Export storage adapter ref so components can persist layout
export let storageAdapterRef: StorageAdapter | null = null

export function App() {
  const [connected, setConnected] = useState(false)
  const connRef = useRef<Connection | null>(null)

  useEffect(() => {
    const wsUrl = useConnectionStore.getState().wsUrl

    // Restore widget state from localStorage before connecting
    useWidgetStore.getState().restoreFromStorage(wsUrl, registry)

    const conn = createConnection(undefined, {
      onEvent(event) {
        useAgentStore.getState().handleEvent(event)
        useWidgetStore.getState().dispatch(event, registry)

        if (event.type === 'events_dropped') {
          useConnectionStore.getState().setSyncing(true)
          conn.send({ type: 'list' })
        }
      },

      onResponse(response) {
        if (response.type === 'list_response') {
          const agents: AgentSummary[] = JSON.parse(response.agents ?? '[]')
          useAgentStore.getState().hydrateFromList(agents)
          useConnectionStore.getState().setSyncing(false)
        }
        // Forward layout responses to the storage adapter
        ;(storageAdapterRef as DaemonStorageAdapter | null)?.handleResponse(response)
      },

      onStatusChange(isConnected) {
        setConnected(isConnected)
        useConnectionStore.getState().setConnected(isConnected)
        if (isConnected) {
          storageAdapterRef?.loadLayout().then((layout) => {
            if (layout != null) {
              useLayoutStore.getState().loadLayout(layout)
            }
          })
        } else {
          // Persist widget state immediately on disconnect so it survives reconnects
          const wsUrl = useConnectionStore.getState().wsUrl
          useWidgetStore.getState().saveToStorage(wsUrl, registry)
        }
      },
    })

    const adapter = new DaemonStorageAdapter(conn)
    connRef.current = conn
    connectionRef = conn
    storageAdapterRef = adapter

    // Save widget state before the page unloads
    const handleBeforeUnload = () => {
      useWidgetStore.getState().saveToStorage(wsUrl, registry)
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    // Periodic save every 30 seconds
    const saveInterval = setInterval(() => {
      useWidgetStore.getState().saveToStorage(wsUrl, registry)
    }, 30_000)

    return () => {
      conn.close()
      connectionRef = null
      storageAdapterRef = null
      window.removeEventListener('beforeunload', handleBeforeUnload)
      clearInterval(saveInterval)
    }
  }, [])

  return (
    <>
      {!connected && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 1000,
            background: 'var(--red)',
            color: 'var(--bg-hard)',
            padding: '4px 8px',
            fontSize: '11px',
            textAlign: 'center',
            fontWeight: 'bold',
          }}
        >
          Disconnected — reconnecting…
        </div>
      )}
      <Dashboard />
    </>
  )
}
