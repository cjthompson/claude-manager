import { describe, it, expect } from 'vitest'
import { agentOutputReducer, initialState, MAX_BUFFER } from './reducer'
import type { AgentOutputState } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeTextDelta(agentId: string, text: string): DaemonEvent {
  return {
    type: 'text_delta',
    agent_id: agentId,
    text,
    timestamp: '2026-03-21T14:00:00Z',
  }
}

function makeOtherEvent(type: DaemonEvent['type']): DaemonEvent {
  return {
    type,
    agent_id: 'agent-1',
    timestamp: '2026-03-21T14:00:00Z',
  }
}

describe('agentOutputReducer', () => {
  it('creates a new buffer for an agent on the first text_delta', () => {
    const next = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    expect(next.buffers['a1']).toBe('Hello')
  })

  it('appends subsequent text_delta to the same agent buffer', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    s = agentOutputReducer(s, makeTextDelta('a1', ', world'))
    expect(s.buffers['a1']).toBe('Hello, world')
  })

  it('maintains separate buffers for different agents', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'From agent 1'))
    s = agentOutputReducer(s, makeTextDelta('a2', 'From agent 2'))
    expect(s.buffers['a1']).toBe('From agent 1')
    expect(s.buffers['a2']).toBe('From agent 2')
  })

  it('does not affect other agent buffers when one agent receives text', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'Agent 1'))
    s = agentOutputReducer(s, makeTextDelta('a2', 'Agent 2'))
    s = agentOutputReducer(s, makeTextDelta('a1', ' continues'))
    expect(s.buffers['a1']).toBe('Agent 1 continues')
    expect(s.buffers['a2']).toBe('Agent 2')
  })

  it('returns same state reference for non-text_delta events', () => {
    const events: DaemonEvent['type'][] = [
      'agent_spawned',
      'agent_done',
      'agent_error',
      'agent_state_changed',
      'tool_use',
      'tool_result',
      'api_retry',
    ]
    for (const type of events) {
      const next = agentOutputReducer(initialState, makeOtherEvent(type))
      expect(next).toBe(initialState)
    }
  })

  it('returns same state reference when agent_id is missing', () => {
    const event: DaemonEvent = {
      type: 'text_delta',
      timestamp: '2026-03-21T14:00:00Z',
      text: 'orphaned text',
    }
    const next = agentOutputReducer(initialState, event)
    expect(next).toBe(initialState)
  })

  it('treats missing text field as empty string (no crash)', () => {
    const event: DaemonEvent = {
      type: 'text_delta',
      agent_id: 'a1',
      timestamp: '2026-03-21T14:00:00Z',
    }
    const next = agentOutputReducer(initialState, event)
    expect(next.buffers['a1']).toBe('')
  })

  it('caps buffer at MAX_BUFFER characters by dropping from the front', () => {
    const chunk = 'x'.repeat(MAX_BUFFER)
    let s = agentOutputReducer(initialState, makeTextDelta('a1', chunk))
    expect(s.buffers['a1']).toHaveLength(MAX_BUFFER)

    s = agentOutputReducer(s, makeTextDelta('a1', 'NEW'))
    expect(s.buffers['a1']).toHaveLength(MAX_BUFFER)
    expect(s.buffers['a1'].endsWith('NEW')).toBe(true)
  })

  it('drops exactly the excess from the front after cap', () => {
    const base = 'a'.repeat(MAX_BUFFER - 5)
    let s = agentOutputReducer(initialState, makeTextDelta('a1', base))
    s = agentOutputReducer(s, makeTextDelta('a1', 'bbbbb12345'))
    expect(s.buffers['a1']).toHaveLength(MAX_BUFFER)
    expect(s.buffers['a1'].endsWith('bbbbb12345')).toBe(true)
    expect(s.buffers['a1'].startsWith('a')).toBe(true)
  })

  it('does not mutate previous state', () => {
    const s1 = agentOutputReducer(initialState, makeTextDelta('a1', 'Part 1'))
    const buffersBefore = { ...s1.buffers }
    agentOutputReducer(s1, makeTextDelta('a1', 'Part 2'))
    expect(s1.buffers).toEqual(buffersBefore)
  })

  it('returns a new state reference when text is appended', () => {
    const s1 = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    const s2 = agentOutputReducer(s1, makeTextDelta('a1', ' world'))
    expect(s2).not.toBe(s1)
  })

  it('accumulates a large number of small deltas correctly', () => {
    let s: AgentOutputState = initialState
    for (let i = 0; i < 1000; i++) {
      s = agentOutputReducer(s, makeTextDelta('a1', 'x'))
    }
    expect(s.buffers['a1']).toHaveLength(1000)
    expect(s.buffers['a1']).toBe('x'.repeat(1000))
  })

  it('buffer for one agent is not affected by capping on another agent', () => {
    const bigChunk = 'z'.repeat(MAX_BUFFER + 100)
    let s = agentOutputReducer(initialState, makeTextDelta('a2', bigChunk))
    s = agentOutputReducer(s, makeTextDelta('a1', 'safe'))
    expect(s.buffers['a1']).toBe('safe')
    expect(s.buffers['a2']).toHaveLength(MAX_BUFFER)
  })
})
