import { describe, it, expect, beforeEach } from 'vitest'
import { qaReducer, initialQAState, type QAState, type MessageGroup } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeTextDelta(agentId: string, text: string, timestamp = '2026-03-21T14:00:00Z'): DaemonEvent {
  return {
    type: 'text_delta',
    agent_id: agentId,
    text,
    timestamp,
  }
}

function makeStateChanged(agentId: string, state: string, timestamp = '2026-03-21T14:01:00Z'): DaemonEvent {
  return {
    type: 'agent_state_changed',
    agent_id: agentId,
    state,
    timestamp,
  }
}

describe('qaReducer', () => {
  let s: QAState

  beforeEach(() => {
    s = initialQAState
  })

  it('creates a new assistant group on first text_delta', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Hello'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('assistant')
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[0].text).toBe('Hello')
  })

  it('appends text_delta to existing assistant group for same agent', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Hello'))
    s = qaReducer(s, makeTextDelta('a1', ', world'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].text).toBe('Hello, world')
  })

  it('starts a new group when a different agent sends text_delta', () => {
    s = qaReducer(s, makeTextDelta('a1', 'From agent 1'))
    s = qaReducer(s, makeTextDelta('a2', 'From agent 2'))
    expect(s.groups).toHaveLength(2)
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[1].agentId).toBe('a2')
  })

  it('uses the timestamp of the first text_delta as group timestamp', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Part 1', '2026-03-21T10:00:00Z'))
    s = qaReducer(s, makeTextDelta('a1', 'Part 2', '2026-03-21T10:00:01Z'))
    expect(s.groups[0].timestamp).toBe('2026-03-21T10:00:00Z')
  })

  it('ignores text_delta with missing agent_id', () => {
    const event: DaemonEvent = { type: 'text_delta', timestamp: '2026-03-21T10:00:00Z' }
    s = qaReducer(s, event)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('promotes last assistant group to waiting on waiting_input', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Should I do X or Y?'))
    s = qaReducer(s, makeStateChanged('a1', 'waiting_input'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].text).toBe('Should I do X or Y?')
  })

  it('adds a bare waiting marker when agent goes to waiting_input with no prior text', () => {
    s = qaReducer(s, makeStateChanged('a1', 'waiting_input'))
    expect(s.groups).toHaveLength(1)
    expect(s.groups[0].type).toBe('waiting')
    expect(s.groups[0].text).toBe('')
  })

  it('does not promote a different agent\'s group to waiting', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Agent 1 speaking'))
    s = qaReducer(s, makeStateChanged('a2', 'waiting_input'))
    expect(s.groups).toHaveLength(2)
    expect(s.groups[0].type).toBe('assistant')
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[1].type).toBe('waiting')
    expect(s.groups[1].agentId).toBe('a2')
  })

  it('adds a user entry when agent transitions from waiting to running', () => {
    s = qaReducer(s, makeTextDelta('a1', 'What database should I use?'))
    s = qaReducer(s, makeStateChanged('a1', 'waiting_input'))
    s = qaReducer(s, makeStateChanged('a1', 'running'))
    expect(s.groups).toHaveLength(2)
    expect(s.groups[1].type).toBe('user')
    expect(s.groups[1].agentId).toBe('a1')
    expect(s.groups[1].text).toBe('(input sent)')
  })

  it('does not add user entry when running state change has no preceding waiting group', () => {
    s = qaReducer(s, makeStateChanged('a1', 'running'))
    expect(s.groups).toHaveLength(0)
  })

  it('ignores tool_use events entirely', () => {
    const toolEvent: DaemonEvent = {
      type: 'tool_use',
      agent_id: 'a1',
      timestamp: '2026-03-21T10:00:00Z',
      tool: 'Bash',
      input: 'ls',
    }
    s = qaReducer(s, toolEvent)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores tool_result events entirely', () => {
    const toolResultEvent: DaemonEvent = {
      type: 'tool_result',
      agent_id: 'a1',
      timestamp: '2026-03-21T10:00:00Z',
      tool: 'Bash',
      output: 'file.txt',
    }
    s = qaReducer(s, toolResultEvent)
    expect(s.groups).toHaveLength(0)
    expect(s).toBe(initialQAState)
  })

  it('ignores unrelated events (agent_spawned, agent_done, permission_prompt)', () => {
    const events: DaemonEvent[] = [
      { type: 'agent_spawned', agent_id: 'a1', timestamp: '2026-03-21T10:00:00Z' },
      { type: 'agent_done', agent_id: 'a1', timestamp: '2026-03-21T10:00:01Z' },
      { type: 'permission_prompt', agent_id: 'a1', timestamp: '2026-03-21T10:00:02Z' },
    ]
    for (const event of events) {
      s = qaReducer(s, event)
    }
    expect(s.groups).toHaveLength(0)
  })

  it('correctly groups interleaved text_delta events from two agents', () => {
    s = qaReducer(s, makeTextDelta('a1', 'I am agent 1, '))
    s = qaReducer(s, makeTextDelta('a1', 'still speaking.'))
    s = qaReducer(s, makeTextDelta('a2', 'I am agent 2.'))
    s = qaReducer(s, makeTextDelta('a1', 'Agent 1 again.'))

    expect(s.groups).toHaveLength(3)
    expect(s.groups[0].agentId).toBe('a1')
    expect(s.groups[0].text).toBe('I am agent 1, still speaking.')
    expect(s.groups[1].agentId).toBe('a2')
    expect(s.groups[1].text).toBe('I am agent 2.')
    expect(s.groups[2].agentId).toBe('a1')
    expect(s.groups[2].text).toBe('Agent 1 again.')
  })

  it('handles full Q&A cycle for two agents independently', () => {
    s = qaReducer(s, makeTextDelta('a1', 'Should I use JWT?', '10:00'))
    s = qaReducer(s, makeStateChanged('a1', 'waiting_input', '10:01'))
    s = qaReducer(s, makeTextDelta('a2', 'Which database?', '10:02'))
    s = qaReducer(s, makeStateChanged('a2', 'waiting_input', '10:03'))
    s = qaReducer(s, makeStateChanged('a1', 'running', '10:04'))
    s = qaReducer(s, makeStateChanged('a2', 'running', '10:05'))

    expect(s.groups).toHaveLength(4)
    expect(s.groups[0]).toMatchObject({ agentId: 'a1', type: 'waiting', text: 'Should I use JWT?' })
    expect(s.groups[1]).toMatchObject({ agentId: 'a2', type: 'waiting', text: 'Which database?' })
    expect(s.groups[2]).toMatchObject({ agentId: 'a1', type: 'user', text: '(input sent)' })
    expect(s.groups[3]).toMatchObject({ agentId: 'a2', type: 'user', text: '(input sent)' })
  })

  it('assigns unique ids to each group', () => {
    s = qaReducer(s, makeTextDelta('a1', 'First'))
    s = qaReducer(s, makeTextDelta('a2', 'Second'))
    const ids = s.groups.map(g => g.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('returns the same state reference when nothing changes', () => {
    const unchanged = qaReducer(initialQAState, makeStateChanged('a1', 'running'))
    expect(unchanged).toBe(initialQAState)
  })

  it('does not mutate the original state', () => {
    const before = qaReducer(initialQAState, makeTextDelta('a1', 'Hello'))
    const groups = before.groups as MessageGroup[]
    const snapshot = [...groups]
    qaReducer(before, makeTextDelta('a1', ' world'))
    expect(groups).toEqual(snapshot)
  })
})
