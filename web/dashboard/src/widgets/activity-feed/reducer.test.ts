import { describe, it, expect, beforeEach } from 'vitest'
import { activityFeedReducer, MAX_ENTRIES } from './reducer'
import type { ActivityFeedState } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeEvent(overrides: Partial<DaemonEvent>): DaemonEvent {
  return {
    type: 'tool_use',
    agent_id: 'agent-1',
    timestamp: '2026-03-21T14:30:00Z',
    ...overrides,
  }
}

describe('activityFeedReducer', () => {
  let state: ActivityFeedState

  beforeEach(() => {
    state = { entries: [], agentNames: {} }
  })

  it('appends an entry on agent_spawned', () => {
    const event = makeEvent({ type: 'agent_spawned', prompt: 'refactor auth module', session_id: 'sess-1' })
    const next = activityFeedReducer(state, event)
    expect(next.entries).toHaveLength(1)
    expect(next.entries[0].actionType).toBe('agent_spawned')
    expect(next.entries[0].action).toBe('spawned')
    expect(next.entries[0].agentId).toBe('agent-1')
    expect(next.entries[0].timestamp).toBe('2026-03-21T14:30:00Z')
  })

  it('stores agent name from prompt on agent_spawned', () => {
    const event = makeEvent({ type: 'agent_spawned', prompt: 'refactor auth module' })
    const next = activityFeedReducer(state, event)
    expect(next.agentNames['agent-1']).toBe('refactor')
    expect(next.entries[0].agentName).toBe('refactor')
  })

  it('truncates detail to 60 chars + ellipsis on agent_spawned', () => {
    const longPrompt = 'a'.repeat(80)
    const event = makeEvent({ type: 'agent_spawned', prompt: longPrompt })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].detail).toBe('a'.repeat(60) + '…')
  })

  it('appends an entry on agent_done with completed action', () => {
    const event = makeEvent({
      type: 'agent_done',
      stats: { turns: 5, cost_usd: 0.0123, tokens_in: 0, tokens_out: 0, cache_read_tokens: 0, cache_creation_tokens: 0, tool_calls: 0, duration_seconds: 0, context_window: 0, context_used_tokens: 0, context_used_percent: 0 },
    })
    const next = activityFeedReducer(state, event)
    expect(next.entries).toHaveLength(1)
    expect(next.entries[0].actionType).toBe('agent_done')
    expect(next.entries[0].action).toBe('completed')
    // duration_seconds: 0 → "0s", cost_usd: 0.0123 → "$0.01"
    expect(next.entries[0].detail).toContain('0s')
    expect(next.entries[0].detail).toContain('$0.01')
  })

  it('appends agent_done entry without stats', () => {
    const event = makeEvent({ type: 'agent_done' })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('completed')
    expect(next.entries[0].detail).toBe('')
  })

  it('appends an entry on agent_error with error message', () => {
    const event = makeEvent({ type: 'agent_error', error: 'permission denied on schema' })
    const next = activityFeedReducer(state, event)
    expect(next.entries).toHaveLength(1)
    expect(next.entries[0].actionType).toBe('agent_error')
    expect(next.entries[0].action).toBe('error')
    expect(next.entries[0].detail).toBe('permission denied on schema')
  })

  it('uses fallback error message when error field is absent', () => {
    const event = makeEvent({ type: 'agent_error' })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].detail).toBe('unknown error')
  })

  it('maps Write tool to "wrote" action', () => {
    const event = makeEvent({ type: 'tool_use', tool: 'Write', input: JSON.stringify({ file_path: 'src/foo.ts' }) })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('wrote')
    expect(next.entries[0].detail).toBe('src/foo.ts')
  })

  it('maps Edit tool to "edited" action', () => {
    const event = makeEvent({ type: 'tool_use', tool: 'Edit', input: JSON.stringify({ file_path: 'src/bar.ts' }) })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('edited')
    expect(next.entries[0].detail).toBe('src/bar.ts')
  })

  it('maps Bash tool to "ran" action with command detail', () => {
    const event = makeEvent({ type: 'tool_use', tool: 'Bash', input: JSON.stringify({ command: 'go test ./...' }) })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('ran')
    expect(next.entries[0].detail).toBe('go test ./...')
  })

  it('maps Glob tool to "searched" action', () => {
    const event = makeEvent({ type: 'tool_use', tool: 'Glob', input: JSON.stringify({ pattern: '**/*.ts' }) })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('searched')
    expect(next.entries[0].detail).toBe('**/*.ts')
  })

  it('maps unknown tool to lowercased tool name as action', () => {
    const event = makeEvent({ type: 'tool_use', tool: 'CustomTool', input: undefined })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].action).toBe('customtool')
  })

  it('truncates Bash command longer than 60 chars', () => {
    const longCmd = 'x'.repeat(80)
    const event = makeEvent({ type: 'tool_use', tool: 'Bash', input: JSON.stringify({ command: longCmd }) })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].detail).toBe('x'.repeat(60) + '…')
  })

  it('appends an entry on tool_result with "{tool} complete" action', () => {
    const event = makeEvent({ type: 'tool_result', tool: 'Edit' })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].actionType).toBe('tool_result')
    expect(next.entries[0].action).toBe('Edit complete')
    expect(next.entries[0].detail).toBe('')
  })

  it('appends an entry on api_retry with "rate limited" action', () => {
    const event = makeEvent({ type: 'api_retry', attempt: 2, delay_seconds: 5 })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].actionType).toBe('api_retry')
    expect(next.entries[0].action).toBe('rate limited')
    expect(next.entries[0].detail).toContain('attempt 2')
    expect(next.entries[0].detail).toContain('retry in 5s')
  })

  it('uses stored agent name for subsequent events', () => {
    const spawnEvent = makeEvent({ type: 'agent_spawned', prompt: 'deploy staging' })
    const stateWithName = activityFeedReducer(state, spawnEvent)
    const toolEvent = makeEvent({ type: 'tool_use', tool: 'Read', input: JSON.stringify({ file_path: 'Makefile' }) })
    const next = activityFeedReducer(stateWithName, toolEvent)
    expect(next.entries[1].agentName).toBe('deploy')
  })

  it('derives agent name from agentId tail when no prompt', () => {
    const event = makeEvent({ type: 'agent_done' })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].agentName).toBe('agent-1')
  })

  it('truncates agentId to last 8 chars when longer than 8', () => {
    const event = makeEvent({ type: 'agent_error', agent_id: 'abcdefghij', error: 'oops' })
    const next = activityFeedReducer(state, event)
    expect(next.entries[0].agentName).toBe('cdefghij')
  })

  it('caps entries at MAX_ENTRIES (200) dropping the oldest', () => {
    let s = state
    for (let i = 0; i < MAX_ENTRIES; i++) {
      s = activityFeedReducer(s, makeEvent({
        type: 'tool_use',
        tool: 'Read',
        input: JSON.stringify({ file_path: `file-${i}.ts` }),
        timestamp: `2026-03-21T00:${String(i).padStart(2, '0')}:00Z`,
      }))
    }
    expect(s.entries).toHaveLength(MAX_ENTRIES)
    expect(s.entries[0].detail).toBe('file-0.ts')

    const event201 = makeEvent({
      type: 'tool_use',
      tool: 'Write',
      input: JSON.stringify({ file_path: 'new-file.ts' }),
      timestamp: '2026-03-21T03:21:00Z',
    })
    const next = activityFeedReducer(s, event201)
    expect(next.entries).toHaveLength(MAX_ENTRIES)
    expect(next.entries[0].detail).toBe('file-1.ts')
    expect(next.entries[MAX_ENTRIES - 1].detail).toBe('new-file.ts')
  })

  it('returns same reference when event type is not handled', () => {
    const event = makeEvent({ type: 'text_delta', text: 'hello' })
    const next = activityFeedReducer(state, event)
    expect(next).toBe(state)
  })

  it('returns new state reference on mutation', () => {
    const event = makeEvent({ type: 'agent_done' })
    const next = activityFeedReducer(state, event)
    expect(next).not.toBe(state)
  })

  it('assigns unique ids to all entries', () => {
    let s = state
    for (let i = 0; i < 5; i++) {
      s = activityFeedReducer(s, makeEvent({ type: 'tool_use', tool: 'Read', input: JSON.stringify({ file_path: `f${i}.ts` }) }))
    }
    const ids = s.entries.map(e => e.id)
    expect(new Set(ids).size).toBe(5)
  })
})
