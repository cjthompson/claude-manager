import { useEffect, useRef, useState } from 'react'
import { createConnection } from './transport/connection'
import type { Connection } from './transport/connection'
import { useAgentStore } from './store/agents'
import { useConnectionStore } from './store/connection'
import { useLayoutStore } from './store/layout'
import type { DashboardLayout } from './store/layout'
import { useWidgetStore } from './store/widgets'
import { registry } from './registry/registry'
import { Dashboard } from './components/Dashboard'
import type { AgentSummary } from './transport/types'
import './widgets/status-bar'

// Export connection ref so widgets can send commands
export let connectionRef: Connection | null = null

export function App() {
  const [connected, setConnected] = useState(false)
  const connRef = useRef<Connection | null>(null)

  useEffect(() => {
    const conn = createConnection(undefined, {
      onEvent(event) {
        useAgentStore.getState().handleEvent(event)
        useWidgetStore.getState().dispatch(event, registry)

        if (event.type === 'events_dropped') {
          conn.send({ type: 'list' })
        }
      },

      onResponse(response) {
        if (response.type === 'list_response') {
          const agents: AgentSummary[] = JSON.parse(response.agents ?? '[]')
          useAgentStore.getState().hydrateFromList(agents)
        }
        if (response.type === 'layout_result' && response.layout != null) {
          useLayoutStore.getState().loadLayout(response.layout as DashboardLayout)
        }
      },

      onStatusChange(isConnected) {
        setConnected(isConnected)
        useConnectionStore.getState().setConnected(isConnected)
        if (isConnected) {
          conn.send({ type: 'load_layout' })
        }
      },
    })

    connRef.current = conn
    connectionRef = conn

    return () => {
      conn.close()
      connectionRef = null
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
            background: 'var(--bg-surface)',
            color: 'var(--fg-muted)',
            padding: '4px 8px',
            fontSize: '11px',
            textAlign: 'center',
            borderBottom: '1px solid var(--border)',
          }}
        >
          connecting…
        </div>
      )}
      <Dashboard />
    </>
  )
}
