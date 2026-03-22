import { describe, it, expect } from 'vitest'
import { agentListReducer, applyAction, initialState } from './reducer'
import type { AgentListState } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeEvent(type: DaemonEvent['type'], agentId = 'agent-1'): DaemonEvent {
  return { type, agent_id: agentId, timestamp: '2026-03-21T00:00:00Z' }
}

describe('agentListReducer', () => {
  it('returns the same state reference for agent_spawned', () => {
    const next = agentListReducer(initialState, makeEvent('agent_spawned'))
    expect(next).toBe(initialState)
  })

  it('returns the same state reference for agent_state_changed', () => {
    const next = agentListReducer(initialState, makeEvent('agent_state_changed'))
    expect(next).toBe(initialState)
  })

  it('returns the same state reference for agent_done', () => {
    const next = agentListReducer(initialState, makeEvent('agent_done'))
    expect(next).toBe(initialState)
  })

  it('returns the same state reference for agent_error', () => {
    const next = agentListReducer(initialState, makeEvent('agent_error'))
    expect(next).toBe(initialState)
  })

  it('returns the same state reference for unrelated event types', () => {
    const next = agentListReducer(initialState, makeEvent('text_delta'))
    expect(next).toBe(initialState)
  })
})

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

describe('initialState', () => {
  it('has null selectedAgentId', () => {
    expect(initialState.selectedAgentId).toBeNull()
  })

  it('has both sections expanded', () => {
    expect(initialState.sectionsExpanded.agents).toBe(true)
    expect(initialState.sectionsExpanded.contextGauges).toBe(true)
  })
})
