import { describe, it, expect, beforeEach } from 'vitest'
import { useAgentStore } from './agents'
import type { AgentSummary, DaemonEvent } from '../transport/types'

// Helper to reset store between tests
function resetStore() {
  useAgentStore.setState({
    agents: new Map(),
    selectedAgentId: null,
  })
}

function makeAgent(overrides: Partial<AgentSummary> = {}): AgentSummary {
  return {
    id: 'agent-1',
    prompt: 'test prompt',
    state: 'running',
    session_id: 'sess-1',
    started: new Date().toISOString(),
    stats: {
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      tool_calls: 0,
      turns: 0,
      duration_seconds: 0,
      cost_usd: 0,
      context_window: 0,
      context_used_tokens: 0,
      context_used_percent: 0,
    },
    ...overrides,
  }
}

describe('useAgentStore', () => {
  beforeEach(() => {
    resetStore()
  })

  // Test 1: hydrates agents from list response
  it('hydrates agents from list response', () => {
    const agent1 = makeAgent({ id: 'agent-1' })
    const agent2 = makeAgent({ id: 'agent-2', prompt: 'second prompt' })

    useAgentStore.getState().hydrateFromList([agent1, agent2])

    const { agents } = useAgentStore.getState()
    expect(agents.size).toBe(2)
    expect(agents.get('agent-1')).toEqual(agent1)
    expect(agents.get('agent-2')).toEqual(agent2)
  })

  // Test 2: updates agent on agent_state_changed event (state + stats)
  it('updates agent state and stats on agent_state_changed event', () => {
    const agent = makeAgent({ id: 'agent-1', state: 'running' })
    useAgentStore.getState().hydrateFromList([agent])

    const event: DaemonEvent = {
      type: 'agent_state_changed',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
      state: 'waiting_input',
      stats: {
        tokens_in: 100,
        tokens_out: 50,
        cache_read_tokens: 10,
        cache_creation_tokens: 5,
        tool_calls: 3,
        turns: 2,
        duration_seconds: 30,
        cost_usd: 0.01,
        context_window: 200000,
        context_used_tokens: 1000,
        context_used_percent: 0.5,
      },
    }

    useAgentStore.getState().handleEvent(event)

    const updated = useAgentStore.getState().agents.get('agent-1')
    expect(updated?.state).toBe('waiting_input')
    expect(updated?.stats.tokens_in).toBe(100)
    expect(updated?.stats.turns).toBe(2)
  })

  // Test 3: adds new agent on agent_spawned event
  it('adds new agent on agent_spawned event', () => {
    const timestamp = new Date().toISOString()
    const event: DaemonEvent = {
      type: 'agent_spawned',
      agent_id: 'agent-new',
      timestamp,
      prompt: 'new agent prompt',
      session_id: 'sess-new',
    }

    useAgentStore.getState().handleEvent(event)

    const { agents } = useAgentStore.getState()
    expect(agents.size).toBe(1)
    const agent = agents.get('agent-new')
    expect(agent).toBeDefined()
    expect(agent?.id).toBe('agent-new')
    expect(agent?.prompt).toBe('new agent prompt')
    expect(agent?.session_id).toBe('sess-new')
    expect(agent?.state).toBe('running')
    expect(agent?.started).toBe(timestamp)
    expect(agent?.stats).toBeDefined()
    expect(agent?.stats.tokens_in).toBe(0)
  })

  // Test 4: marks agent as done on agent_done event
  it('marks agent as done on agent_done event', () => {
    const agent = makeAgent({ id: 'agent-1', state: 'running' })
    useAgentStore.getState().hydrateFromList([agent])

    const event: DaemonEvent = {
      type: 'agent_done',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
      stats: {
        tokens_in: 200,
        tokens_out: 100,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        tool_calls: 5,
        turns: 3,
        duration_seconds: 60,
        cost_usd: 0.02,
        context_window: 200000,
        context_used_tokens: 2000,
        context_used_percent: 1.0,
      },
    }

    useAgentStore.getState().handleEvent(event)

    const updated = useAgentStore.getState().agents.get('agent-1')
    expect(updated?.state).toBe('done')
    expect(updated?.stats.tokens_in).toBe(200)
  })

  // Test 5: marks agent as error on agent_error event
  it('marks agent as error on agent_error event', () => {
    const agent = makeAgent({ id: 'agent-1', state: 'running' })
    useAgentStore.getState().hydrateFromList([agent])

    const event: DaemonEvent = {
      type: 'agent_error',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
      error: 'something went wrong',
    }

    useAgentStore.getState().handleEvent(event)

    const updated = useAgentStore.getState().agents.get('agent-1') as AgentSummary & { lastError?: string }
    expect(updated?.state).toBe('error')
    expect(updated?.lastError).toBe('something went wrong')
  })

  // Test 6: sets waiting_permission on permission_prompt
  it('sets waiting_permission state on permission_prompt event', () => {
    const agent = makeAgent({ id: 'agent-1', state: 'running' })
    useAgentStore.getState().hydrateFromList([agent])

    const event: DaemonEvent = {
      type: 'permission_prompt',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
      permission_req: {
        tool_name: 'Bash',
        tool_input: { command: 'ls' },
        session_id: 'sess-1',
        cwd: '/tmp',
      },
    }

    useAgentStore.getState().handleEvent(event)

    const updated = useAgentStore.getState().agents.get('agent-1')
    expect(updated?.state).toBe('waiting_permission')
  })

  // Test 7: sets running on permission_resolved
  it('sets running state on permission_resolved event', () => {
    const agent = makeAgent({ id: 'agent-1', state: 'waiting_permission' })
    useAgentStore.getState().hydrateFromList([agent])

    const event: DaemonEvent = {
      type: 'permission_resolved',
      agent_id: 'agent-1',
      timestamp: new Date().toISOString(),
    }

    useAgentStore.getState().handleEvent(event)

    const updated = useAgentStore.getState().agents.get('agent-1')
    expect(updated?.state).toBe('running')
  })

  // Test 8: handles unknown agent_id gracefully (no crash)
  it('handles unknown agent_id gracefully without crashing', () => {
    const event: DaemonEvent = {
      type: 'agent_state_changed',
      agent_id: 'nonexistent-agent',
      timestamp: new Date().toISOString(),
      state: 'done',
    }

    // Should not throw
    expect(() => useAgentStore.getState().handleEvent(event)).not.toThrow()

    // Store should still be empty
    expect(useAgentStore.getState().agents.size).toBe(0)
  })

  // Test 9: resets selectedAgentId if agent removed during hydration
  it('resets selectedAgentId if selected agent is not in new hydrated list', () => {
    const agent1 = makeAgent({ id: 'agent-1' })
    useAgentStore.getState().hydrateFromList([agent1])
    useAgentStore.getState().selectAgent('agent-1')

    expect(useAgentStore.getState().selectedAgentId).toBe('agent-1')

    // Hydrate with a different set of agents that doesn't include agent-1
    const agent2 = makeAgent({ id: 'agent-2' })
    useAgentStore.getState().hydrateFromList([agent2])

    expect(useAgentStore.getState().selectedAgentId).toBeNull()
    expect(useAgentStore.getState().agents.size).toBe(1)
  })

  // Additional test: selectAgent works correctly
  it('selectAgent sets and clears selectedAgentId', () => {
    const agent = makeAgent({ id: 'agent-1' })
    useAgentStore.getState().hydrateFromList([agent])

    useAgentStore.getState().selectAgent('agent-1')
    expect(useAgentStore.getState().selectedAgentId).toBe('agent-1')

    useAgentStore.getState().selectAgent(null)
    expect(useAgentStore.getState().selectedAgentId).toBeNull()
  })
})
