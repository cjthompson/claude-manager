import { describe, it, expect } from 'vitest'
import { agentInputReducer, initialState } from './reducer'
import type { AgentInputState } from './reducer'
import type { DaemonEvent } from '../../transport/types'

function makePermissionPrompt(agentId: string, toolName: string, toolInput?: Record<string, unknown>): DaemonEvent {
  return {
    type: 'permission_prompt',
    agent_id: agentId,
    timestamp: '2026-03-21T14:00:00Z',
    permission_req: {
      tool_name: toolName,
      tool_input: toolInput ?? {},
      session_id: 'sess-1',
      cwd: '/tmp',
    },
  }
}

function makePermissionResolved(agentId: string): DaemonEvent {
  return {
    type: 'permission_resolved',
    agent_id: agentId,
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

describe('agentInputReducer', () => {
  it('returns the same state reference for unrelated event types', () => {
    const events: DaemonEvent['type'][] = [
      'agent_spawned',
      'agent_done',
      'agent_error',
      'agent_state_changed',
      'text_delta',
      'tool_use',
      'tool_result',
    ]
    for (const type of events) {
      const next = agentInputReducer(initialState, makeOtherEvent(type))
      expect(next).toBe(initialState)
    }
  })

  it('adds a pending permission entry on permission_prompt', () => {
    const next = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Bash'))
    expect(next.pendingPermissions['agent-1']).toBeDefined()
    expect(next.pendingPermissions['agent-1'].agent_id).toBe('agent-1')
    expect(next.pendingPermissions['agent-1'].tool_name).toBe('Bash')
  })

  it('stores tool_name from permission_req', () => {
    const next = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Write', { file_path: '/tmp/out.txt' }))
    expect(next.pendingPermissions['agent-1'].tool_name).toBe('Write')
  })

  it('builds detail from tool_input values', () => {
    const next = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Bash', { command: 'ls -la' }))
    expect(next.pendingPermissions['agent-1'].detail).toContain('ls -la')
  })

  it('removes the pending permission entry on permission_resolved', () => {
    let state = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Bash'))
    state = agentInputReducer(state, makePermissionResolved('agent-1'))
    expect(state.pendingPermissions['agent-1']).toBeUndefined()
  })

  it('does not mutate state when removing a non-existent agent permission', () => {
    const result = agentInputReducer(initialState, makePermissionResolved('no-such-agent'))
    expect(result).toBe(initialState)
  })

  it('handles multiple agents with independent pending permissions', () => {
    let state: AgentInputState = initialState
    state = agentInputReducer(state, makePermissionPrompt('agent-1', 'Bash'))
    state = agentInputReducer(state, makePermissionPrompt('agent-2', 'Write'))
    expect(state.pendingPermissions['agent-1'].tool_name).toBe('Bash')
    expect(state.pendingPermissions['agent-2'].tool_name).toBe('Write')

    state = agentInputReducer(state, makePermissionResolved('agent-1'))
    expect(state.pendingPermissions['agent-1']).toBeUndefined()
    expect(state.pendingPermissions['agent-2']).toBeDefined()
  })

  it('overwrites an existing pending permission for the same agent on new prompt', () => {
    let state = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Bash'))
    state = agentInputReducer(state, makePermissionPrompt('agent-1', 'Write'))
    expect(state.pendingPermissions['agent-1'].tool_name).toBe('Write')
    expect(Object.keys(state.pendingPermissions)).toHaveLength(1)
  })

  it('ignores permission_prompt when agent_id is missing', () => {
    const event: DaemonEvent = {
      type: 'permission_prompt',
      timestamp: '2026-03-21T14:00:00Z',
      permission_req: {
        tool_name: 'Bash',
        tool_input: {},
        session_id: '',
        cwd: '',
      },
    }
    const next = agentInputReducer(initialState, event)
    expect(next).toBe(initialState)
  })

  it('ignores permission_resolved when agent_id is missing', () => {
    const event: DaemonEvent = {
      type: 'permission_resolved',
      timestamp: '2026-03-21T14:00:00Z',
    }
    const next = agentInputReducer(initialState, event)
    expect(next).toBe(initialState)
  })

  it('does not mutate previous state object', () => {
    const s1 = agentInputReducer(initialState, makePermissionPrompt('agent-1', 'Bash'))
    const permsBefore = { ...s1.pendingPermissions }
    agentInputReducer(s1, makePermissionPrompt('agent-2', 'Write'))
    expect(s1.pendingPermissions).toEqual(permsBefore)
  })
})
