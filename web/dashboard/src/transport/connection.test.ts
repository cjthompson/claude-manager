import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createConnection } from './connection'

function mockWebSocket() {
  const ws: Record<string, any> = {
    send: vi.fn(),
    close: vi.fn(),
    readyState: 1, // WebSocket.OPEN
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
  }
  return ws
}

describe('createConnection', () => {
  let mockWs: ReturnType<typeof mockWebSocket>

  beforeEach(() => {
    mockWs = mockWebSocket()
    const WsCtor = vi.fn(() => mockWs) as any
    WsCtor.OPEN = 1
    WsCtor.CLOSED = 3
    vi.stubGlobal('WebSocket', WsCtor)
  })

  it('sends list command on open', () => {
    createConnection('ws://localhost:7483/ws')
    mockWs.onopen?.()

    const sent = JSON.parse(mockWs.send.mock.calls[0][0])
    expect(sent.type).toBe('list')
    expect(sent.id).toBeDefined()
  })

  it('parses incoming events and calls onEvent', () => {
    const events: any[] = []
    createConnection('ws://localhost:7483/ws', {
      onEvent: (e) => events.push(e),
    })

    mockWs.onmessage?.({
      data: JSON.stringify({ type: 'text_delta', agent_id: 'a1', text: 'hello' }),
    })

    expect(events).toHaveLength(1)
    expect(events[0].type).toBe('text_delta')
  })

  it('calls onResponse for response-type messages', () => {
    const responses: any[] = []
    createConnection('ws://localhost:7483/ws', {
      onResponse: (r) => responses.push(r),
    })

    mockWs.onmessage?.({
      data: JSON.stringify({ type: 'list_response', id: '1', agents: '[]' }),
    })

    expect(responses).toHaveLength(1)
    expect(responses[0].type).toBe('list_response')
  })

  it('calls onStatusChange on connect and disconnect', () => {
    const statuses: boolean[] = []
    createConnection('ws://localhost:7483/ws', {
      onStatusChange: (connected) => statuses.push(connected),
    })

    mockWs.onopen?.()
    mockWs.onclose?.()

    expect(statuses).toEqual([true, false])
  })

  it('ignores malformed messages', () => {
    const events: any[] = []
    createConnection('ws://localhost:7483/ws', {
      onEvent: (e) => events.push(e),
    })

    mockWs.onmessage?.({ data: 'not json' })
    expect(events).toHaveLength(0)
  })

  it('reports connected state', () => {
    const conn = createConnection('ws://localhost:7483/ws')
    expect(conn.connected).toBe(false)

    mockWs.onopen?.()
    expect(conn.connected).toBe(true)

    mockWs.onclose?.()
    expect(conn.connected).toBe(false)
  })
})
