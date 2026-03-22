import { describe, it, expect } from 'vitest'
import { agentOutputReducer, initialState, MAX_BUFFER } from './reducer'
import type { AgentOutputState, OutputEntry } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeTextDelta(agentId: string, text: string): DaemonEvent {
  return {
    type: 'text_delta',
    agent_id: agentId,
    text,
    timestamp: '2026-03-21T14:00:00Z',
  }
}

function makeToolUse(agentId: string, tool: string, input?: string): DaemonEvent {
  return {
    type: 'tool_use',
    agent_id: agentId,
    tool,
    input,
    timestamp: '2026-03-21T14:00:00Z',
  }
}

function makeToolResult(agentId: string, tool: string, error?: string): DaemonEvent {
  return {
    type: 'tool_result',
    agent_id: agentId,
    tool,
    error,
    timestamp: '2026-03-21T14:00:00Z',
  }
}

function makeAgentSpawned(agentId: string, prompt: string): DaemonEvent {
  return {
    type: 'agent_spawned',
    agent_id: agentId,
    prompt,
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

/** Extract the concatenated text for an agent from its entries. */
function getText(state: AgentOutputState, agentId: string): string {
  return (state.entries[agentId] ?? [])
    .filter(e => e.type === 'text')
    .map(e => e.text ?? '')
    .join('')
}

/** Get non-text entries for an agent. */
function getToolEntries(state: AgentOutputState, agentId: string): OutputEntry[] {
  return (state.entries[agentId] ?? []).filter(e => e.type !== 'text')
}

describe('agentOutputReducer', () => {
  // --- text_delta ---

  it('creates a new entry for an agent on the first text_delta', () => {
    const next = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    expect(getText(next, 'a1')).toBe('Hello')
  })

  it('appends subsequent text_delta to the same agent buffer', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    s = agentOutputReducer(s, makeTextDelta('a1', ', world'))
    expect(getText(s, 'a1')).toBe('Hello, world')
  })

  it('merges consecutive text deltas into a single text entry', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'Hello'))
    s = agentOutputReducer(s, makeTextDelta('a1', ', world'))
    const textEntries = (s.entries['a1'] ?? []).filter(e => e.type === 'text')
    expect(textEntries).toHaveLength(1)
    expect(textEntries[0].text).toBe('Hello, world')
  })

  it('maintains separate entries for different agents', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'From agent 1'))
    s = agentOutputReducer(s, makeTextDelta('a2', 'From agent 2'))
    expect(getText(s, 'a1')).toBe('From agent 1')
    expect(getText(s, 'a2')).toBe('From agent 2')
  })

  it('does not affect other agent entries when one agent receives text', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'Agent 1'))
    s = agentOutputReducer(s, makeTextDelta('a2', 'Agent 2'))
    s = agentOutputReducer(s, makeTextDelta('a1', ' continues'))
    expect(getText(s, 'a1')).toBe('Agent 1 continues')
    expect(getText(s, 'a2')).toBe('Agent 2')
  })

  it('returns same state reference for unhandled events', () => {
    const events: DaemonEvent['type'][] = [
      'agent_done',
      'agent_error',
      'agent_state_changed',
      'api_retry',
    ]
    for (const type of events) {
      const next = agentOutputReducer(initialState, makeOtherEvent(type))
      expect(next).toBe(initialState)
    }
  })

  it('returns same state reference when agent_id is missing on text_delta', () => {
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
    expect(getText(next, 'a1')).toBe('')
  })

  it('caps total text at MAX_BUFFER characters by dropping from the front', () => {
    const chunk = 'x'.repeat(MAX_BUFFER)
    let s = agentOutputReducer(initialState, makeTextDelta('a1', chunk))
    expect(getText(s, 'a1')).toHaveLength(MAX_BUFFER)

    s = agentOutputReducer(s, makeTextDelta('a1', 'NEW'))
    expect(getText(s, 'a1')).toHaveLength(MAX_BUFFER)
    expect(getText(s, 'a1').endsWith('NEW')).toBe(true)
  })

  it('drops exactly the excess from the front after cap', () => {
    const base = 'a'.repeat(MAX_BUFFER - 5)
    let s = agentOutputReducer(initialState, makeTextDelta('a1', base))
    s = agentOutputReducer(s, makeTextDelta('a1', 'bbbbb12345'))
    expect(getText(s, 'a1')).toHaveLength(MAX_BUFFER)
    expect(getText(s, 'a1').endsWith('bbbbb12345')).toBe(true)
    expect(getText(s, 'a1').startsWith('a')).toBe(true)
  })

  it('does not mutate previous state', () => {
    const s1 = agentOutputReducer(initialState, makeTextDelta('a1', 'Part 1'))
    const entriesBefore = [...(s1.entries['a1'] ?? [])]
    agentOutputReducer(s1, makeTextDelta('a1', 'Part 2'))
    expect(s1.entries['a1']).toEqual(entriesBefore)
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
    expect(getText(s, 'a1')).toHaveLength(1000)
    expect(getText(s, 'a1')).toBe('x'.repeat(1000))
  })

  it('buffer for one agent is not affected by capping on another agent', () => {
    const bigChunk = 'z'.repeat(MAX_BUFFER + 100)
    let s = agentOutputReducer(initialState, makeTextDelta('a2', bigChunk))
    s = agentOutputReducer(s, makeTextDelta('a1', 'safe'))
    expect(getText(s, 'a1')).toBe('safe')
    expect(getText(s, 'a2')).toHaveLength(MAX_BUFFER)
  })

  // --- tool_use ---

  it('adds a tool_start entry on tool_use', () => {
    const s = agentOutputReducer(initialState, makeToolUse('a1', 'Read', '/foo/bar'))
    const tools = getToolEntries(s, 'a1')
    expect(tools).toHaveLength(1)
    expect(tools[0].type).toBe('tool_start')
    expect(tools[0].toolName).toBe('Read')
    expect(tools[0].toolDetail).toBe('/foo/bar')
    expect(tools[0].agentId).toBe('a1')
  })

  it('adds a tool_start entry without detail when input is missing', () => {
    const s = agentOutputReducer(initialState, makeToolUse('a1', 'Glob'))
    const tools = getToolEntries(s, 'a1')
    expect(tools[0].toolDetail).toBeUndefined()
  })

  it('returns same state when tool_use has no agent_id', () => {
    const event: DaemonEvent = {
      type: 'tool_use',
      tool: 'Read',
      timestamp: '2026-03-21T14:00:00Z',
    }
    expect(agentOutputReducer(initialState, event)).toBe(initialState)
  })

  // --- tool_result ---

  it('adds a tool_end entry on tool_result (success)', () => {
    const s = agentOutputReducer(initialState, makeToolResult('a1', 'Read'))
    const tools = getToolEntries(s, 'a1')
    expect(tools).toHaveLength(1)
    expect(tools[0].type).toBe('tool_end')
    expect(tools[0].toolName).toBe('Read')
    expect(tools[0].isError).toBe(false)
  })

  it('adds a tool_end entry with isError=true on tool_result with error', () => {
    const s = agentOutputReducer(initialState, makeToolResult('a1', 'Bash', 'permission denied'))
    const tools = getToolEntries(s, 'a1')
    expect(tools[0].isError).toBe(true)
  })

  it('returns same state when tool_result has no agent_id', () => {
    const event: DaemonEvent = {
      type: 'tool_result',
      tool: 'Read',
      timestamp: '2026-03-21T14:00:00Z',
    }
    expect(agentOutputReducer(initialState, event)).toBe(initialState)
  })

  // --- agent_spawned ---

  it('captures the initial prompt on agent_spawned', () => {
    const s = agentOutputReducer(initialState, makeAgentSpawned('a1', 'do the thing'))
    expect(s.prompts['a1']).toBe('do the thing')
  })

  it('initializes an empty entry list for the agent on agent_spawned', () => {
    const s = agentOutputReducer(initialState, makeAgentSpawned('a1', 'hello'))
    expect(s.entries['a1']).toEqual([])
  })

  it('does not overwrite existing entries on agent_spawned', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'existing'))
    s = agentOutputReducer(s, makeAgentSpawned('a1', 'new prompt'))
    // Entries remain, prompt updated
    expect(getText(s, 'a1')).toBe('existing')
    expect(s.prompts['a1']).toBe('new prompt')
  })

  it('returns same state when agent_spawned has no agent_id', () => {
    const event: DaemonEvent = {
      type: 'agent_spawned',
      prompt: 'hello',
      timestamp: '2026-03-21T14:00:00Z',
    }
    expect(agentOutputReducer(initialState, event)).toBe(initialState)
  })

  // --- interleaved entries ---

  it('interleaves text and tool entries in order', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'thinking...'))
    s = agentOutputReducer(s, makeToolUse('a1', 'Read', '/file'))
    s = agentOutputReducer(s, makeToolResult('a1', 'Read'))
    s = agentOutputReducer(s, makeTextDelta('a1', 'done'))

    const entries = s.entries['a1']
    expect(entries).toHaveLength(4)
    expect(entries[0].type).toBe('text')
    expect(entries[1].type).toBe('tool_start')
    expect(entries[2].type).toBe('tool_end')
    expect(entries[3].type).toBe('text')
  })

  it('does not merge text entries that are separated by a tool entry', () => {
    let s = agentOutputReducer(initialState, makeTextDelta('a1', 'before'))
    s = agentOutputReducer(s, makeToolUse('a1', 'Grep'))
    s = agentOutputReducer(s, makeTextDelta('a1', 'after'))

    const textEntries = (s.entries['a1'] ?? []).filter(e => e.type === 'text')
    expect(textEntries).toHaveLength(2)
    expect(textEntries[0].text).toBe('before')
    expect(textEntries[1].text).toBe('after')
  })
})
