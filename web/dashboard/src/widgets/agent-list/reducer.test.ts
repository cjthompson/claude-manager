import { describe, it, expect } from 'vitest'
import { agentListReducer, applyAction, initialState } from './reducer'
import type { AgentListState, SubagentInfo } from './reducer'
import type { DaemonEvent } from '../../transport/types'

const BASE_TS = '2026-03-21T00:00:00Z'
const BASE_MS = new Date(BASE_TS).getTime()

function makeEvent(
  type: DaemonEvent['type'],
  agentId = 'agent-1',
  extra: Partial<DaemonEvent> = {},
): DaemonEvent {
  return { type, agent_id: agentId, timestamp: BASE_TS, ...extra }
}

function makeEventAt(
  type: DaemonEvent['type'],
  offsetMs: number,
  agentId = 'agent-1',
  extra: Partial<DaemonEvent> = {},
): DaemonEvent {
  const ts = new Date(BASE_MS + offsetMs).toISOString()
  return { type, agent_id: agentId, timestamp: ts, ...extra }
}

// ─── existing tests ──────────────────────────────────────────────────────────

describe('agentListReducer — existing event passthrough', () => {
  it('returns new state (with timestamp) for agent_spawned', () => {
    const next = agentListReducer(initialState, makeEvent('agent_spawned'))
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS)
  })

  it('returns new state for agent_state_changed', () => {
    const next = agentListReducer(initialState, makeEvent('agent_state_changed'))
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS)
  })

  it('returns new state for agent_done', () => {
    const next = agentListReducer(initialState, makeEvent('agent_done'))
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS)
  })

  it('returns new state for agent_error', () => {
    const next = agentListReducer(initialState, makeEvent('agent_error'))
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS)
  })

  it('returns the same state reference for unrelated event types', () => {
    const next = agentListReducer(initialState, makeEvent('text_delta'))
    expect(next).toBe(initialState)
  })

  it('returns the same state reference if no agent_id on event', () => {
    const event: DaemonEvent = { type: 'agent_spawned', timestamp: BASE_TS }
    const next = agentListReducer(initialState, event)
    expect(next).toBe(initialState)
  })
})

// ─── subagent detection ───────────────────────────────────────────────────────

describe('agentListReducer — subagent detection (tool_use)', () => {
  it('adds a subagent entry on Agent tool_use', () => {
    const event = makeEvent('tool_use', 'agent-1', {
      tool: 'Agent',
      input: JSON.stringify({ prompt: 'Write tests' }),
    })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1']).toHaveLength(1)
    expect(next.subagents['agent-1'][0].name).toBe('Write tests')
    expect(next.subagents['agent-1'][0].status).toBe('active')
  })

  it('adds a subagent entry on Task tool_use', () => {
    const event = makeEvent('tool_use', 'agent-1', {
      tool: 'Task',
      input: JSON.stringify({ description: 'Build a widget' }),
    })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1']).toHaveLength(1)
    expect(next.subagents['agent-1'][0].name).toBe('Build a widget')
    expect(next.subagents['agent-1'][0].status).toBe('active')
  })

  it('prefers prompt over description when both present', () => {
    const event = makeEvent('tool_use', 'agent-1', {
      tool: 'Agent',
      input: JSON.stringify({ prompt: 'Run prompt', description: 'Run desc' }),
    })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1'][0].name).toBe('Run prompt')
  })

  it('uses "unknown" when input is missing', () => {
    const event = makeEvent('tool_use', 'agent-1', { tool: 'Agent' })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1'][0].name).toBe('unknown')
  })

  it('uses "unknown" when input JSON has no prompt or description', () => {
    const event = makeEvent('tool_use', 'agent-1', {
      tool: 'Task',
      input: JSON.stringify({ foo: 'bar' }),
    })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1'][0].name).toBe('unknown')
  })

  it('truncates names longer than 80 characters', () => {
    const longName = 'A'.repeat(120)
    const event = makeEvent('tool_use', 'agent-1', {
      tool: 'Agent',
      input: JSON.stringify({ prompt: longName }),
    })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1'][0].name).toHaveLength(80)
  })

  it('accumulates multiple subagent entries', () => {
    let state = agentListReducer(
      initialState,
      makeEvent('tool_use', 'agent-1', {
        tool: 'Agent',
        input: JSON.stringify({ prompt: 'First task' }),
      }),
    )
    state = agentListReducer(
      state,
      makeEvent('tool_use', 'agent-1', {
        tool: 'Task',
        input: JSON.stringify({ description: 'Second task' }),
      }),
    )
    expect(state.subagents['agent-1']).toHaveLength(2)
  })

  it('does NOT add subagent for non-Agent/Task tool_use', () => {
    const event = makeEvent('tool_use', 'agent-1', { tool: 'Bash', input: 'ls' })
    const next = agentListReducer(initialState, event)
    expect(next.subagents['agent-1']).toBeUndefined()
  })

  it('updates lastEventTimestamp on tool_use', () => {
    const event = makeEvent('tool_use', 'agent-1', { tool: 'Agent', input: '{}' })
    const next = agentListReducer(initialState, event)
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS)
  })
})

// ─── subagent completion (LIFO) ───────────────────────────────────────────────

describe('agentListReducer — subagent completion (tool_result LIFO)', () => {
  function stateWithSubagents(subs: SubagentInfo[]): AgentListState {
    return {
      ...initialState,
      subagents: { 'agent-1': subs },
      lastEventTimestamp: { 'agent-1': BASE_MS },
    }
  }

  it('marks the last active subagent as done on Agent tool_result', () => {
    const state = stateWithSubagents([
      { id: 'sub-1', name: 'First', startedAt: BASE_MS, status: 'active' },
      { id: 'sub-2', name: 'Second', startedAt: BASE_MS, status: 'active' },
    ])
    const event = makeEventAt('tool_result', 1000, 'agent-1', { tool: 'Agent' })
    const next = agentListReducer(state, event)
    expect(next.subagents['agent-1'][0].status).toBe('active')
    expect(next.subagents['agent-1'][1].status).toBe('done')
    expect(next.subagents['agent-1'][1].finishedAt).toBe(BASE_MS + 1000)
  })

  it('marks the last active subagent as done on Task tool_result', () => {
    const state = stateWithSubagents([
      { id: 'sub-1', name: 'Only', startedAt: BASE_MS, status: 'active' },
    ])
    const event = makeEvent('tool_result', 'agent-1', { tool: 'Task' })
    const next = agentListReducer(state, event)
    expect(next.subagents['agent-1'][0].status).toBe('done')
  })

  it('skips already-done entries (LIFO finds last active)', () => {
    const state = stateWithSubagents([
      { id: 'sub-1', name: 'First', startedAt: BASE_MS, status: 'active' },
      { id: 'sub-2', name: 'Second', startedAt: BASE_MS, status: 'done', finishedAt: BASE_MS },
    ])
    const event = makeEvent('tool_result', 'agent-1', { tool: 'Agent' })
    const next = agentListReducer(state, event)
    expect(next.subagents['agent-1'][0].status).toBe('done')
    expect(next.subagents['agent-1'][1].status).toBe('done')
  })

  it('does not change state when all subagents are already done', () => {
    const state = stateWithSubagents([
      { id: 'sub-1', name: 'Done', startedAt: BASE_MS, status: 'done', finishedAt: BASE_MS },
    ])
    const event = makeEvent('tool_result', 'agent-1', { tool: 'Agent' })
    const next = agentListReducer(state, event)
    // No more active subagents — list unchanged (same objects)
    expect(next.subagents['agent-1'][0].status).toBe('done')
    expect(next.subagents['agent-1'][0].finishedAt).toBe(BASE_MS)
  })

  it('does not modify subagent list for non-Agent/Task tool_result', () => {
    const state = stateWithSubagents([
      { id: 'sub-1', name: 'Active', startedAt: BASE_MS, status: 'active' },
    ])
    const event = makeEvent('tool_result', 'agent-1', { tool: 'Bash' })
    // Pass now = BASE_MS so elapsed < thresholds, subagent stays active
    const next = agentListReducer(state, event, BASE_MS)
    expect(next.subagents['agent-1'][0].status).toBe('active')
  })

  it('updates lastEventTimestamp on tool_result', () => {
    const state = stateWithSubagents([])
    const event = makeEventAt('tool_result', 5000, 'agent-1', { tool: 'Bash' })
    const next = agentListReducer(state, event)
    expect(next.lastEventTimestamp['agent-1']).toBe(BASE_MS + 5000)
  })
})

// ─── idle/stuck detection ─────────────────────────────────────────────────────

describe('agentListReducer — idle/stuck detection', () => {
  const TWO_MIN_MS = 2 * 60 * 1000
  const FIVE_MIN_MS = 5 * 60 * 1000

  function stateWithActiveSubagent(lastEventOffsetMs = 0): AgentListState {
    return {
      ...initialState,
      subagents: {
        'agent-1': [{ id: 'sub-1', name: 'Worker', startedAt: BASE_MS, status: 'active' }],
      },
      lastEventTimestamp: { 'agent-1': BASE_MS + lastEventOffsetMs },
    }
  }

  it('subagent stays active when elapsed < 2min', () => {
    const state = stateWithActiveSubagent(0)
    const now = BASE_MS + TWO_MIN_MS - 1000 // just under 2min
    const event = makeEventAt('agent_state_changed', 0)
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('active')
  })

  it('subagent becomes idle when elapsed >= 2min', () => {
    const state = stateWithActiveSubagent(0)
    const now = BASE_MS + TWO_MIN_MS + 1000 // just over 2min
    const event = makeEvent('agent_state_changed', 'agent-1')
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('idle')
  })

  it('subagent becomes stuck when elapsed >= 5min', () => {
    const state = stateWithActiveSubagent(0)
    const now = BASE_MS + FIVE_MIN_MS + 1000 // just over 5min
    const event = makeEvent('agent_state_changed', 'agent-1')
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('stuck')
  })

  it('done subagents are not affected by idle/stuck logic', () => {
    const state: AgentListState = {
      ...initialState,
      subagents: {
        'agent-1': [{ id: 'sub-1', name: 'Done', startedAt: BASE_MS, status: 'done', finishedAt: BASE_MS }],
      },
      lastEventTimestamp: { 'agent-1': BASE_MS },
    }
    const now = BASE_MS + FIVE_MIN_MS + 1000
    const event = makeEvent('agent_state_changed', 'agent-1')
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('done')
  })

  it('idle/stuck is applied on tool_use for non-Agent tools', () => {
    const state = stateWithActiveSubagent(0)
    const now = BASE_MS + TWO_MIN_MS + 1000
    const event = makeEvent('tool_use', 'agent-1', { tool: 'Bash' })
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('idle')
  })

  it('idle/stuck is applied on tool_result for non-Agent/Task tools', () => {
    const state = stateWithActiveSubagent(0)
    const now = BASE_MS + FIVE_MIN_MS + 1000
    const event = makeEvent('tool_result', 'agent-1', { tool: 'Bash' })
    const next = agentListReducer(state, event, now)
    expect(next.subagents['agent-1'][0].status).toBe('stuck')
  })
})

// ─── applyAction — existing tests ─────────────────────────────────────────────

describe('applyAction — SELECT_AGENT', () => {
  it('sets selectedAgentId when an agent is selected', () => {
    const next = applyAction(initialState, { type: 'SELECT_AGENT', agentId: 'agent-1' })
    expect(next.selectedAgentId).toBe('agent-1')
    expect(next.sectionsExpanded).toEqual(initialState.sectionsExpanded)
  })

  it('clears selectedAgentId when null is passed', () => {
    const withSelection: AgentListState = { ...initialState, selectedAgentId: 'agent-1' }
    const next = applyAction(withSelection, { type: 'SELECT_AGENT', agentId: null })
    expect(next.selectedAgentId).toBeNull()
  })

  it('does not mutate existing state', () => {
    const state: AgentListState = { ...initialState, selectedAgentId: 'agent-1' }
    applyAction(state, { type: 'SELECT_AGENT', agentId: 'agent-2' })
    expect(state.selectedAgentId).toBe('agent-1')
  })

  it('replaces selectedAgentId when a different agent is selected', () => {
    const state: AgentListState = { ...initialState, selectedAgentId: 'agent-1' }
    const next = applyAction(state, { type: 'SELECT_AGENT', agentId: 'agent-2' })
    expect(next.selectedAgentId).toBe('agent-2')
  })
})

describe('applyAction — TOGGLE_SECTION', () => {
  it('collapses expanded agents section', () => {
    const next = applyAction(initialState, { type: 'TOGGLE_SECTION', section: 'agents' })
    expect(next.sectionsExpanded.agents).toBe(false)
    expect(next.sectionsExpanded.contextGauges).toBe(true)
  })

  it('expands collapsed agents section', () => {
    const collapsed: AgentListState = {
      ...initialState,
      sectionsExpanded: { agents: false, contextGauges: true },
    }
    const next = applyAction(collapsed, { type: 'TOGGLE_SECTION', section: 'agents' })
    expect(next.sectionsExpanded.agents).toBe(true)
  })

  it('collapses expanded contextGauges section', () => {
    const next = applyAction(initialState, { type: 'TOGGLE_SECTION', section: 'contextGauges' })
    expect(next.sectionsExpanded.contextGauges).toBe(false)
    expect(next.sectionsExpanded.agents).toBe(true)
  })

  it('expands collapsed contextGauges section', () => {
    const collapsed: AgentListState = {
      ...initialState,
      sectionsExpanded: { agents: true, contextGauges: false },
    }
    const next = applyAction(collapsed, { type: 'TOGGLE_SECTION', section: 'contextGauges' })
    expect(next.sectionsExpanded.contextGauges).toBe(true)
  })

  it('does not mutate existing state', () => {
    const state: AgentListState = { ...initialState }
    applyAction(state, { type: 'TOGGLE_SECTION', section: 'agents' })
    expect(state.sectionsExpanded.agents).toBe(true)
  })

  it('only toggles the targeted section, leaves others unchanged', () => {
    const next = applyAction(initialState, { type: 'TOGGLE_SECTION', section: 'agents' })
    expect(next.sectionsExpanded.contextGauges).toBe(initialState.sectionsExpanded.contextGauges)
  })
})

// ─── applyAction — TOGGLE_FILTER ──────────────────────────────────────────────

describe('applyAction — TOGGLE_FILTER', () => {
  it('adds an agent to the filter set when not present', () => {
    const next = applyAction(initialState, { type: 'TOGGLE_FILTER', agentId: 'agent-1' })
    expect(next.filteredAgentIds.has('agent-1')).toBe(true)
    expect(next.filteredAgentIds.size).toBe(1)
  })

  it('removes an agent from the filter set when already present', () => {
    const state: AgentListState = {
      ...initialState,
      filteredAgentIds: new Set(['agent-1', 'agent-2']),
    }
    const next = applyAction(state, { type: 'TOGGLE_FILTER', agentId: 'agent-1' })
    expect(next.filteredAgentIds.has('agent-1')).toBe(false)
    expect(next.filteredAgentIds.has('agent-2')).toBe(true)
  })

  it('does not mutate the original filteredAgentIds set', () => {
    const original = new Set(['agent-1'])
    const state: AgentListState = { ...initialState, filteredAgentIds: original }
    applyAction(state, { type: 'TOGGLE_FILTER', agentId: 'agent-2' })
    expect(original.size).toBe(1)
  })

  it('results in empty set when toggling off the only member', () => {
    const state: AgentListState = {
      ...initialState,
      filteredAgentIds: new Set(['agent-1']),
    }
    const next = applyAction(state, { type: 'TOGGLE_FILTER', agentId: 'agent-1' })
    expect(next.filteredAgentIds.size).toBe(0)
  })
})

// ─── applyAction — TOGGLE_ALL_FILTER ─────────────────────────────────────────

describe('applyAction — TOGGLE_ALL_FILTER', () => {
  it('clears filteredAgentIds (selects all)', () => {
    const state: AgentListState = {
      ...initialState,
      filteredAgentIds: new Set(['agent-1', 'agent-2']),
    }
    const next = applyAction(state, { type: 'TOGGLE_ALL_FILTER' })
    expect(next.filteredAgentIds.size).toBe(0)
  })

  it('is idempotent when set is already empty', () => {
    const next = applyAction(initialState, { type: 'TOGGLE_ALL_FILTER' })
    expect(next.filteredAgentIds.size).toBe(0)
  })

  it('does not affect other state fields', () => {
    const state: AgentListState = {
      ...initialState,
      selectedAgentId: 'agent-1',
      filteredAgentIds: new Set(['agent-2']),
    }
    const next = applyAction(state, { type: 'TOGGLE_ALL_FILTER' })
    expect(next.selectedAgentId).toBe('agent-1')
  })
})

// ─── initialState ─────────────────────────────────────────────────────────────

describe('initialState', () => {
  it('has null selectedAgentId', () => {
    expect(initialState.selectedAgentId).toBeNull()
  })

  it('has both sections expanded', () => {
    expect(initialState.sectionsExpanded.agents).toBe(true)
    expect(initialState.sectionsExpanded.contextGauges).toBe(true)
  })

  it('has empty filteredAgentIds', () => {
    expect(initialState.filteredAgentIds.size).toBe(0)
  })

  it('has empty subagents record', () => {
    expect(Object.keys(initialState.subagents)).toHaveLength(0)
  })

  it('has empty lastEventTimestamp record', () => {
    expect(Object.keys(initialState.lastEventTimestamp)).toHaveLength(0)
  })
})
