import { describe, it, expect } from 'vitest'
import { costsReducer, initialState, totalCost, tokenTotals } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makeEvent(
  agentId: string,
  costUsd: number,
  overrides: Partial<{
    tokens_in: number
    tokens_out: number
    cache_read_tokens: number
    cache_creation_tokens: number
    tool_calls: number
    turns: number
    type: DaemonEvent['type']
  }> = {}
): DaemonEvent {
  return {
    type: overrides.type ?? 'agent_state_changed',
    agent_id: agentId,
    timestamp: new Date().toISOString(),
    stats: {
      cost_usd: costUsd,
      tokens_in: overrides.tokens_in ?? 100,
      tokens_out: overrides.tokens_out ?? 50,
      cache_read_tokens: overrides.cache_read_tokens ?? 10,
      cache_creation_tokens: overrides.cache_creation_tokens ?? 5,
      tool_calls: overrides.tool_calls ?? 3,
      turns: overrides.turns ?? 2,
      duration_seconds: 30,
      context_window: 200000,
      context_used_tokens: 1000,
      context_used_percent: 0.5,
    },
  }
}

describe('costsReducer', () => {
  it('initializes with empty perAgent map', () => {
    expect(initialState.perAgent).toEqual({})
  })

  it('adds a new agent entry on first event', () => {
    const event = makeEvent('agent-1', 0.05)
    const next = costsReducer(initialState, event)
    expect(next.perAgent['agent-1']).toBeDefined()
    expect(next.perAgent['agent-1'].cost_usd).toBe(0.05)
  })

  it('stores latest cost_usd (last-value-wins, NOT accumulated)', () => {
    const event1 = makeEvent('agent-1', 0.05)
    const state1 = costsReducer(initialState, event1)
    expect(state1.perAgent['agent-1'].cost_usd).toBe(0.05)

    const event2 = makeEvent('agent-1', 0.12)
    const state2 = costsReducer(state1, event2)
    expect(state2.perAgent['agent-1'].cost_usd).toBe(0.12)
  })

  it('does NOT accumulate cost across events for the same agent', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.01))
    state = costsReducer(state, makeEvent('agent-1', 0.02))
    state = costsReducer(state, makeEvent('agent-1', 0.03))
    expect(state.perAgent['agent-1'].cost_usd).toBe(0.03)
    expect(state.perAgent['agent-1'].cost_usd).not.toBe(0.06)
  })

  it('tracks multiple agents independently', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.10))
    state = costsReducer(state, makeEvent('agent-2', 0.20))
    state = costsReducer(state, makeEvent('agent-3', 0.05))
    expect(Object.keys(state.perAgent)).toHaveLength(3)
    expect(state.perAgent['agent-1'].cost_usd).toBe(0.10)
    expect(state.perAgent['agent-2'].cost_usd).toBe(0.20)
    expect(state.perAgent['agent-3'].cost_usd).toBe(0.05)
  })

  it('updating one agent does not affect others', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.10))
    state = costsReducer(state, makeEvent('agent-2', 0.20))
    state = costsReducer(state, makeEvent('agent-1', 0.15))
    expect(state.perAgent['agent-1'].cost_usd).toBe(0.15)
    expect(state.perAgent['agent-2'].cost_usd).toBe(0.20)
  })

  it('processes agent_done events', () => {
    const event = makeEvent('agent-1', 0.42, { type: 'agent_done' })
    const state = costsReducer(initialState, event)
    expect(state.perAgent['agent-1'].cost_usd).toBe(0.42)
  })

  it('processes agent_state_changed events', () => {
    const event = makeEvent('agent-1', 0.07, { type: 'agent_state_changed' })
    const state = costsReducer(initialState, event)
    expect(state.perAgent['agent-1'].cost_usd).toBe(0.07)
  })

  it('ignores events with no agent_id', () => {
    const event: DaemonEvent = {
      type: 'agent_state_changed',
      timestamp: new Date().toISOString(),
      stats: {
        cost_usd: 0.99,
        tokens_in: 100, tokens_out: 50, cache_read_tokens: 10,
        cache_creation_tokens: 5, tool_calls: 3, turns: 2,
        duration_seconds: 30, context_window: 200000,
        context_used_tokens: 1000, context_used_percent: 0.5,
      },
    }
    const next = costsReducer(initialState, event)
    expect(next).toBe(initialState)
    expect(Object.keys(next.perAgent)).toHaveLength(0)
  })

  it('ignores events with no stats', () => {
    const event: DaemonEvent = {
      type: 'agent_state_changed',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
    }
    const next = costsReducer(initialState, event)
    expect(next).toBe(initialState)
    expect(Object.keys(next.perAgent)).toHaveLength(0)
  })

  it('returns same reference when stats are identical', () => {
    const event = makeEvent('agent-1', 0.05, {
      tokens_in: 100, tokens_out: 50, cache_read_tokens: 10,
      cache_creation_tokens: 5, tool_calls: 3, turns: 2,
    })
    const state1 = costsReducer(initialState, event)
    const state2 = costsReducer(state1, event)
    expect(state2).toBe(state1)
  })

  it('stores token counts from latest stats (last-value-wins for tokens too)', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.01, { tokens_in: 500, tokens_out: 200 }))
    state = costsReducer(state, makeEvent('agent-1', 0.02, { tokens_in: 1000, tokens_out: 400 }))
    expect(state.perAgent['agent-1'].tokens_in).toBe(1000)
    expect(state.perAgent['agent-1'].tokens_out).toBe(400)
  })
})

describe('totalCost', () => {
  it('returns 0 for empty state', () => {
    expect(totalCost(initialState)).toBe(0)
  })

  it('sums cost_usd across all agents', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.10))
    state = costsReducer(state, makeEvent('agent-2', 0.20))
    state = costsReducer(state, makeEvent('agent-3', 0.05))
    expect(totalCost(state)).toBeCloseTo(0.35)
  })

  it('reflects last-value-wins semantics in total', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.10))
    state = costsReducer(state, makeEvent('agent-1', 0.15))
    expect(totalCost(state)).toBeCloseTo(0.15)
  })
})

describe('tokenTotals', () => {
  it('returns zeros for empty state', () => {
    const totals = tokenTotals(initialState)
    expect(totals.tokens_in).toBe(0)
    expect(totals.tokens_out).toBe(0)
    expect(totals.cache_read_tokens).toBe(0)
    expect(totals.cache_creation_tokens).toBe(0)
    expect(totals.tool_calls).toBe(0)
    expect(totals.turns).toBe(0)
  })

  it('sums latest token counts across all agents', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.10, {
      tokens_in: 1000, tokens_out: 400, cache_read_tokens: 200, cache_creation_tokens: 50,
      tool_calls: 5, turns: 3,
    }))
    state = costsReducer(state, makeEvent('agent-2', 0.05, {
      tokens_in: 500, tokens_out: 200, cache_read_tokens: 100, cache_creation_tokens: 20,
      tool_calls: 2, turns: 1,
    }))
    const totals = tokenTotals(state)
    expect(totals.tokens_in).toBe(1500)
    expect(totals.tokens_out).toBe(600)
    expect(totals.cache_read_tokens).toBe(300)
    expect(totals.cache_creation_tokens).toBe(70)
    expect(totals.tool_calls).toBe(7)
    expect(totals.turns).toBe(4)
  })

  it('uses last token values per agent, not accumulated', () => {
    let state = initialState
    state = costsReducer(state, makeEvent('agent-1', 0.01, { tokens_in: 500 }))
    state = costsReducer(state, makeEvent('agent-1', 0.02, { tokens_in: 1200 }))
    const totals = tokenTotals(state)
    expect(totals.tokens_in).toBe(1200)
  })
})
