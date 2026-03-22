import type { DaemonEvent, Command, Response } from './types'

const RESPONSE_TYPES: Set<string> = new Set([
  'spawn_result', 'list_response', 'sync_response', 'stats_response',
  'error_response', 'pong', 'permission_decision', 'layout_result',
])

export interface ConnectionOptions {
  onEvent?: (event: DaemonEvent) => void
  onResponse?: (response: Response) => void
  onStatusChange?: (connected: boolean) => void
  reconnectDelay?: number
}

export interface Connection {
  send: (command: Command) => void
  close: () => void
  readonly connected: boolean
}

function buildWsUrl(): string {
  // VITE_WS_URL allows overriding the WebSocket endpoint (e.g. for Wails v3 compatibility)
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL as string
  }
  const params = new URLSearchParams(window.location.search)
  const token = params.get('token') || ''
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws${token ? '?token=' + encodeURIComponent(token) : ''}`
}

export function createConnection(url?: string, opts: ConnectionOptions = {}): Connection {
  let ws: WebSocket
  let reqId = 0
  let closed = false
  let isConnected = false

  function connect() {
    ws = new WebSocket(url ?? buildWsUrl())

    ws.onopen = () => {
      isConnected = true
      opts.onStatusChange?.(true)
      send({ type: 'list', id: String(++reqId) })
    }

    ws.onclose = () => {
      isConnected = false
      opts.onStatusChange?.(false)
      if (!closed) {
        setTimeout(connect, opts.reconnectDelay ?? 3000)
      }
    }

    ws.onerror = () => {
      isConnected = false
      opts.onStatusChange?.(false)
    }

    ws.onmessage = (e: MessageEvent) => {
      try {
        const msg = JSON.parse(e.data)
        if (RESPONSE_TYPES.has(msg.type)) {
          opts.onResponse?.(msg as Response)
        } else {
          opts.onEvent?.(msg as DaemonEvent)
        }
      } catch {
        // Ignore malformed messages
      }
    }
  }

  connect()

  function send(command: Command) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(command))
    }
  }

  function close() {
    closed = true
    ws.close()
  }

  return {
    send,
    close,
    get connected() { return isConnected },
  }
}
