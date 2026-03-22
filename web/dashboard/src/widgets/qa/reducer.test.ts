import { describe, it, expect, beforeEach } from 'vitest'
import { qaReducer, initialQAState, type QAState, type MessageGroup } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeAgentSpawned(agentId: string, prompt: string, timestamp = '2026-03-21T14:00:00Z'): DaemonEvent {
  return {
    type: 'agent_spawned',
    agent_id: agentId,
    prompt,
    timestamp,
  }
}

function makeToolUse(agentId: string, tool: string, input = '', timestamp = '2026-03-21T14:01:00Z'): DaemonEvent {
  return {
    type: 'tool_use',
    agent_id: agentId,
    tool,
    input,
    timestamp,
  }
}

function makeToolResult(agentId: string, output: string, timestamp = '2026-03-21T14:02:00Z'): DaemonEvent {
  return {
    type: 'tool_result',
    agent_id: agentId,
    output,
    timestamp,
  }
}

describe('qaReducer', () => {
  let s: QAState

  beforeEach(() => {
    s = initialQAState
  })

  // --- agent_spawned ---

  it('creates a prompt group on agent_spawned with a prompt', () => {
    s = qaReducer(s, makeAgentSpawned('a1', 'Refactor the auth module'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('prompt')
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[0].text).toBe('Refactor the auth module')
  })

  it('ignores agent_spawned with empty prompt', () => {
    s = qaReducer(s, makeAgentSpawned('a1', ''))
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores agent_spawned without agent_id', () => {
    const event: DaemonEvent = { type: 'agent_spawned', prompt: 'Hello', timestamp: '2026-03-21T10:00:00Z' }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('creates separate prompt groups for multiple agents', () => {
    s = qaReducer(s, makeAgentSpawned('a1', 'Task one'))
    s = qaReducer(s, makeAgentSpawned('a2', 'Task two'))
    expect(s.groups).toHaveLength(2)
    expect(s.groups[0]).toMatchObject({ agentId: 'a1', type: 'prompt', text: 'Task one' })
    expect(s.groups[1]).toMatchObject({ agentId: 'a2', type: 'prompt', text: 'Task two' })
  })

  // --- tool_use AskUserQuestion ---

  it('creates a waiting group on tool_use for AskUserQuestion (plain string input)', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Should I use JWT?'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[0].text).toBe('Should I use JWT?')
    expect(s.groups[0].options).toBeUndefined()
  })

  it('extracts question text from JSON input for AskUserQuestion', () => {
    const jsonInput = JSON.stringify({ question: 'Which DB should I use?', options: ['PostgreSQL', 'MySQL', 'SQLite'] })
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', jsonInput))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].text).toBe('Which DB should I use?')
    expect(s.groups[0].options).toEqual(['PostgreSQL', 'MySQL', 'SQLite'])
  })

  it('stores options as undefined when options array is empty', () => {
    const jsonInput = JSON.stringify({ question: 'Open question', options: [] })
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', jsonInput))
    expect(s.groups[0].text).toBe('Open question')
    expect(s.groups[0].options).toBeUndefined()
  })

  it('uses full input as text when JSON has no question field', () => {
    const jsonInput = JSON.stringify({ something: 'else' })
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', jsonInput))
    expect(s.groups[0].text).toBe(jsonInput)
    expect(s.groups[0].options).toBeUndefined()
  })

  it('falls back to plain text when input is not valid JSON', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'not json at all'))
    expect(s.groups[0].text).toBe('not json at all')
    expect(s.groups[0].options).toBeUndefined()
  })

  it('ignores tool_use for non-AskUserQuestion tools', () => {
    s = qaReducer(s, makeToolUse('a1', 'Bash', 'ls'))
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores tool_use without agent_id', () => {
    const event: DaemonEvent = {
      type: 'tool_use',
      tool: 'AskUserQuestion',
      input: 'A question',
      timestamp: '2026-03-21T10:00:00Z',
    }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('creates a waiting group with empty text when input is missing', () => {
    const event: DaemonEvent = {
      type: 'tool_use',
      agent_id: 'a1',
      tool: 'AskUserQuestion',
      timestamp: '2026-03-21T10:00:00Z',
    }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].text).toBe('')
  })

  // --- tool_result ---

  it('adds a user answer group when a waiting group exists for the agent', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Which DB?'))
    s = qaReducer(s, makeToolResult('a1', 'Use PostgreSQL'))
    expect(s.groups).toHaveLength(2)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[1].type).toBe('user')
    expect(s.groups[1].text).toBe('Use PostgreSQL')
    expect(s.groups[1].agentId).toBe('a1')
  })

  it('ignores tool_result when no waiting group exists for the agent', () => {
    s = qaReducer(s, makeToolResult('a1', 'Some output'))
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores tool_result for a different agent than the waiting group', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Question from a1'))
    s = qaReducer(s, makeToolResult('a2', 'Answer from a2'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].agentId).toBe('a1')
  })

  it('ignores tool_result without agent_id', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Q'))
    const event: DaemonEvent = {
      type: 'tool_result',
      output: 'answer',
      timestamp: '2026-03-21T10:00:00Z',
    }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
  })

  // --- full Q&A cycles ---

  it('handles a full Q&A cycle: prompt → question → answer', () => {
    s = qaReducer(s, makeAgentSpawned('a1', 'Do the thing', '10:00'))
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Should I use JWT?', '10:01'))
    s = qaReducer(s, makeToolResult('a1', 'Yes, use JWT with RS256', '10:02'))

    expect(s.groups).toHaveLength(3)
    expect(s.groups[0]).toMatchObject({ type: 'prompt', text: 'Do the thing', agentId: 'a1' })
    expect(s.groups[1]).toMatchObject({ type: 'waiting', text: 'Should I use JWT?', agentId: 'a1' })
    expect(s.groups[2]).toMatchObject({ type: 'user', text: 'Yes, use JWT with RS256', agentId: 'a1' })
  })

  it('handles multiple Q&A rounds for the same agent', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'First question'))
    s = qaReducer(s, makeToolResult('a1', 'First answer'))
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Second question'))
    s = qaReducer(s, makeToolResult('a1', 'Second answer'))

    expect(s.groups).toHaveLength(4)
    expect(s.groups[0]).toMatchObject({ type: 'waiting', text: 'First question' })
    expect(s.groups[1]).toMatchObject({ type: 'user', text: 'First answer' })
    expect(s.groups[2]).toMatchObject({ type: 'waiting', text: 'Second question' })
    expect(s.groups[3]).toMatchObject({ type: 'user', text: 'Second answer' })
  })

  it('handles interleaved Q&A from two agents independently', () => {
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Question from a1', '10:00'))
    s = qaReducer(s, makeToolUse('a2', 'AskUserQuestion', 'Question from a2', '10:01'))
    s = qaReducer(s, makeToolResult('a1', 'Answer for a1', '10:02'))
    s = qaReducer(s, makeToolResult('a2', 'Answer for a2', '10:03'))

    expect(s.groups).toHaveLength(4)
    expect(s.groups[0]).toMatchObject({ agentId: 'a1', type: 'waiting', text: 'Question from a1' })
    expect(s.groups[1]).toMatchObject({ agentId: 'a2', type: 'waiting', text: 'Question from a2' })
    expect(s.groups[2]).toMatchObject({ agentId: 'a1', type: 'user', text: 'Answer for a1' })
    expect(s.groups[3]).toMatchObject({ agentId: 'a2', type: 'user', text: 'Answer for a2' })
  })

  // --- ignored events ---

  it('ignores text_delta events', () => {
    const event: DaemonEvent = {
      type: 'text_delta',
      agent_id: 'a1',
      text: 'Some text',
      timestamp: '2026-03-21T10:00:00Z',
    }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores agent_state_changed events', () => {
    const event: DaemonEvent = {
      type: 'agent_state_changed',
      agent_id: 'a1',
      state: 'waiting_input',
      timestamp: '2026-03-21T10:00:00Z',
    }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores agent_done and permission_prompt events', () => {
    const events: DaemonEvent[] = [
      { type: 'agent_done', agent_id: 'a1', timestamp: '2026-03-21T10:00:01Z' },
      { type: 'permission_prompt', agent_id: 'a1', timestamp: '2026-03-21T10:00:02Z' },
    ]
    for (const event of events) {
      s = qaReducer(s, event)
    }
    expect(s.groups).toHaveLength(0)
  })

  // --- id uniqueness and immutability ---

  it('assigns unique ids to each group', () => {
    s = qaReducer(s, makeAgentSpawned('a1', 'Task'))
    s = qaReducer(s, makeToolUse('a1', 'AskUserQuestion', 'Question'))
    s = qaReducer(s, makeToolResult('a1', 'Answer'))
    const ids = s.groups.map(g => g.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('returns the same state reference when nothing changes', () => {
    const unchanged = qaReducer(initialQAState, makeToolResult('a1', 'no waiting group'))
    expect(unchanged).toBe(initialQAState)
  })

  it('does not mutate the original state', () => {
    const before = qaReducer(initialQAState, makeToolUse('a1', 'AskUserQuestion', 'Q'))
    const groups = before.groups as MessageGroup[]
    const snapshot = [...groups]
    qaReducer(before, makeToolResult('a1', 'A'))
    expect(groups).toEqual(snapshot)
  })
})
