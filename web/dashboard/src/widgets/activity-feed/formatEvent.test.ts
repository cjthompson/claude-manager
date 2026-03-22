import { describe, it, expect } from 'vitest'
import { formatEvent } from './formatEvent'
import type { DaemonEvent } from '../../transport/types'

function makeEvent(overrides: Partial<DaemonEvent>): DaemonEvent {
  return {
    type: 'tool_use',
    agent_id: 'agent-1',
    timestamp: '2026-03-21T14:30:00Z',
    ...overrides,
  }
}

const baseStats = {
  tokens_in: 100,
  tokens_out: 50,
  cache_read_tokens: 0,
  cache_creation_tokens: 0,
  tool_calls: 5,
  turns: 3,
  duration_seconds: 133,
  cost_usd: 0.32,
  context_window: 200000,
  context_used_tokens: 5000,
  context_used_percent: 2.5,
}

describe('formatEvent', () => {
  // ── agent_spawned ─────────────────────────────────────────────────────────
  describe('agent_spawned', () => {
    it('returns action spawned with prompt as detail', () => {
      const result = formatEvent(makeEvent({ type: 'agent_spawned', prompt: 'refactor auth module' }))
      expect(result).not.toBeNull()
      expect(result!.actionType).toBe('agent_spawned')
      expect(result!.action).toBe('spawned')
      expect(result!.detail).toBe('refactor auth module')
    })

    it('truncates prompt longer than 60 chars', () => {
      const longPrompt = 'a'.repeat(80)
      const result = formatEvent(makeEvent({ type: 'agent_spawned', prompt: longPrompt }))
      expect(result!.detail).toBe('a'.repeat(60) + '…')
    })

    it('returns empty detail when no prompt', () => {
      const result = formatEvent(makeEvent({ type: 'agent_spawned' }))
      expect(result!.detail).toBe('')
    })
  })

  // ── agent_done ────────────────────────────────────────────────────────────
  describe('agent_done', () => {
    it('formats duration and cost from stats', () => {
      const result = formatEvent(makeEvent({ type: 'agent_done', stats: { ...baseStats, duration_seconds: 133, cost_usd: 0.32 } }))
      expect(result!.action).toBe('completed')
      expect(result!.detail).toBe('2m13s, $0.32')
    })

    it('formats duration under 60 seconds', () => {
      const result = formatEvent(makeEvent({ type: 'agent_done', stats: { ...baseStats, duration_seconds: 45, cost_usd: 0.01 } }))
      expect(result!.detail).toBe('45s, $0.01')
    })

    it('formats duration with zero seconds remainder', () => {
      const result = formatEvent(makeEvent({ type: 'agent_done', stats: { ...baseStats, duration_seconds: 120, cost_usd: 0.05 } }))
      expect(result!.detail).toBe('2m, $0.05')
    })

    it('formats cost to 2 decimal places', () => {
      const result = formatEvent(makeEvent({ type: 'agent_done', stats: { ...baseStats, duration_seconds: 10, cost_usd: 0.1234 } }))
      expect(result!.detail).toBe('10s, $0.12')
    })

    it('returns empty detail with no stats', () => {
      const result = formatEvent(makeEvent({ type: 'agent_done' }))
      expect(result!.detail).toBe('')
    })
  })

  // ── agent_error ───────────────────────────────────────────────────────────
  describe('agent_error', () => {
    it('returns error action with message and isError flag', () => {
      const result = formatEvent(makeEvent({ type: 'agent_error', error: 'permission denied' }))
      expect(result!.action).toBe('error')
      expect(result!.detail).toBe('permission denied')
      expect(result!.isError).toBe(true)
    })

    it('uses fallback message when error field absent', () => {
      const result = formatEvent(makeEvent({ type: 'agent_error' }))
      expect(result!.detail).toBe('unknown error')
    })
  })

  // ── agent_state_changed ───────────────────────────────────────────────────
  describe('agent_state_changed', () => {
    it('returns arrow-prefixed state as action', () => {
      const result = formatEvent(makeEvent({ type: 'agent_state_changed', state: 'running' }))
      expect(result!.action).toBe('→ running')
      expect(result!.detail).toBe('')
    })

    it('handles missing state field', () => {
      const result = formatEvent(makeEvent({ type: 'agent_state_changed' }))
      expect(result!.action).toBe('→ unknown')
    })
  })

  // ── tool_use ──────────────────────────────────────────────────────────────
  describe('tool_use - Read', () => {
    it('returns "read" action with file_path', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Read', input: JSON.stringify({ file_path: 'src/main.ts' }) }))
      expect(result!.action).toBe('read')
      expect(result!.detail).toBe('src/main.ts')
    })
  })

  describe('tool_use - Write', () => {
    it('returns "wrote" action with file_path', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Write', input: JSON.stringify({ file_path: 'src/new.ts' }) }))
      expect(result!.action).toBe('wrote')
      expect(result!.detail).toBe('src/new.ts')
    })
  })

  describe('tool_use - Edit', () => {
    it('returns "edited" action with file_path', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Edit', input: JSON.stringify({ file_path: 'src/edit.ts' }) }))
      expect(result!.action).toBe('edited')
      expect(result!.detail).toBe('src/edit.ts')
    })

    it('MultiEdit also maps to "edited"', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'MultiEdit', input: JSON.stringify({ file_path: 'src/multi.ts' }) }))
      expect(result!.action).toBe('edited')
    })
  })

  describe('tool_use - Bash', () => {
    it('returns "ran" action with first line of command', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Bash', input: JSON.stringify({ command: 'go test ./...\necho done' }) }))
      expect(result!.action).toBe('ran')
      expect(result!.detail).toBe('go test ./...')
    })

    it('truncates command first line to 60 chars', () => {
      const longCmd = 'x'.repeat(80)
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Bash', input: JSON.stringify({ command: longCmd }) }))
      expect(result!.detail).toBe('x'.repeat(60) + '…')
    })
  })

  describe('tool_use - Glob/Grep', () => {
    it('Glob returns "searched" action with pattern', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Glob', input: JSON.stringify({ pattern: '**/*.ts' }) }))
      expect(result!.action).toBe('searched')
      expect(result!.detail).toBe('**/*.ts')
    })

    it('Grep returns "searched" action with pattern', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Grep', input: JSON.stringify({ pattern: 'TODO' }) }))
      expect(result!.action).toBe('searched')
      expect(result!.detail).toBe('TODO')
    })

    it('LS returns "searched" action with path', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'LS', input: JSON.stringify({ path: 'src/' }) }))
      expect(result!.action).toBe('searched')
      expect(result!.detail).toBe('src/')
    })
  })

  describe('tool_use - Agent/Task (subagent)', () => {
    it('Agent returns "spawned subagent" with prompt', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Agent', input: JSON.stringify({ prompt: 'write tests' }) }))
      expect(result!.action).toBe('spawned subagent')
      expect(result!.detail).toBe('write tests')
    })

    it('Task returns "spawned subagent" with description', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'Task', input: JSON.stringify({ description: 'lint the project' }) }))
      expect(result!.action).toBe('spawned subagent')
      expect(result!.detail).toBe('lint the project')
    })
  })

  describe('tool_use - unknown tool', () => {
    it('lowercases the tool name as action', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: 'CustomTool', input: undefined }))
      expect(result!.action).toBe('customtool')
      expect(result!.detail).toBe('')
    })

    it('uses "tool" when tool is undefined', () => {
      const result = formatEvent(makeEvent({ type: 'tool_use', tool: undefined }))
      expect(result!.action).toBe('tool')
    })
  })

  // ── tool_result ───────────────────────────────────────────────────────────
  describe('tool_result', () => {
    it('returns "{tool} complete" on success', () => {
      const result = formatEvent(makeEvent({ type: 'tool_result', tool: 'Edit', output: 'ok' }))
      expect(result!.action).toBe('Edit complete')
      expect(result!.detail).toBe('')
      expect(result!.isError).toBeUndefined()
    })

    it('returns "{tool} failed" when output starts with "error:"', () => {
      const result = formatEvent(makeEvent({ type: 'tool_result', tool: 'Bash', output: 'error: command not found' }))
      expect(result!.action).toBe('Bash failed')
      expect(result!.detail).toBe('error: command not found')
      expect(result!.isError).toBe(true)
    })

    it('does NOT treat output containing "error" mid-string as failure', () => {
      const result = formatEvent(makeEvent({ type: 'tool_result', tool: 'Read', output: 'file has no error handling' }))
      expect(result!.action).toBe('Read complete')
      expect(result!.isError).toBeUndefined()
    })

    it('handles undefined tool name', () => {
      const result = formatEvent(makeEvent({ type: 'tool_result', tool: undefined }))
      expect(result!.action).toBe('tool complete')
    })
  })

  // ── permission_prompt ─────────────────────────────────────────────────────
  describe('permission_prompt', () => {
    it('returns "waiting permission" with tool and file_path detail', () => {
      const result = formatEvent(makeEvent({
        type: 'permission_prompt',
        permission_req: {
          tool_name: 'Write',
          tool_input: { file_path: 'src/secret.ts' },
          session_id: 'sess-1',
          cwd: '/home/user',
        },
      }))
      expect(result!.action).toBe('waiting permission')
      expect(result!.detail).toBe('Write src/secret.ts')
    })

    it('uses command when no file_path', () => {
      const result = formatEvent(makeEvent({
        type: 'permission_prompt',
        permission_req: {
          tool_name: 'Bash',
          tool_input: { command: 'rm -rf /tmp/test' },
          session_id: 'sess-1',
          cwd: '/home/user',
        },
      }))
      expect(result!.detail).toBe('Bash rm -rf /tmp/test')
    })

    it('falls back to just tool_name when no file or command', () => {
      const result = formatEvent(makeEvent({
        type: 'permission_prompt',
        permission_req: {
          tool_name: 'WebFetch',
          tool_input: { url: 'https://example.com' },
          session_id: 'sess-1',
          cwd: '/home/user',
        },
      }))
      expect(result!.detail).toBe('WebFetch')
    })

    it('returns empty detail with no permission_req', () => {
      const result = formatEvent(makeEvent({ type: 'permission_prompt' }))
      expect(result!.detail).toBe('')
    })
  })

  // ── permission_resolved ───────────────────────────────────────────────────
  describe('permission_resolved', () => {
    it('returns "permission resolved" action', () => {
      const result = formatEvent(makeEvent({ type: 'permission_resolved' }))
      expect(result!.action).toBe('permission resolved')
      expect(result!.detail).toBe('')
    })
  })

  // ── api_retry ─────────────────────────────────────────────────────────────
  describe('api_retry', () => {
    it('returns "rate limited" with attempt and retry delay', () => {
      const result = formatEvent(makeEvent({ type: 'api_retry', attempt: 3, delay_seconds: 10 }))
      expect(result!.action).toBe('rate limited')
      expect(result!.detail).toBe('attempt 3, retry in 10s')
    })

    it('omits retry delay when delay_seconds absent', () => {
      const result = formatEvent(makeEvent({ type: 'api_retry', attempt: 1 }))
      expect(result!.detail).toBe('attempt 1')
    })

    it('defaults to attempt 1 when attempt field absent', () => {
      const result = formatEvent(makeEvent({ type: 'api_retry' }))
      expect(result!.detail).toContain('attempt 1')
    })
  })

  // ── events_dropped ────────────────────────────────────────────────────────
  describe('events_dropped', () => {
    it('returns "events dropped" with count and isWarning', () => {
      const result = formatEvent(makeEvent({ type: 'events_dropped', count: 42 }))
      expect(result!.action).toBe('events dropped')
      expect(result!.detail).toBe('42 events lost')
      expect(result!.isWarning).toBe(true)
    })

    it('returns empty detail when count absent', () => {
      const result = formatEvent(makeEvent({ type: 'events_dropped' }))
      expect(result!.detail).toBe('')
    })
  })

  // ── daemon_shutting_down ──────────────────────────────────────────────────
  describe('daemon_shutting_down', () => {
    it('returns "daemon shutting down" with isWarning', () => {
      const result = formatEvent(makeEvent({ type: 'daemon_shutting_down' }))
      expect(result!.action).toBe('daemon shutting down')
      expect(result!.isWarning).toBe(true)
    })
  })

  // ── text_delta ────────────────────────────────────────────────────────────
  describe('text_delta', () => {
    it('returns null (excluded from activity feed)', () => {
      const result = formatEvent(makeEvent({ type: 'text_delta', text: 'hello world' }))
      expect(result).toBeNull()
    })
  })
})
