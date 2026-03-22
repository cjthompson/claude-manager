import type { DaemonEvent } from '../../transport/types'

export interface ActivityEntry {
  id: string
  timestamp: string
  agentId: string
  agentName: string
  actionType: string
  action: string
  detail: string
  isError?: boolean
  isWarning?: boolean
}

function truncate(s: string, max = 60): string {
  return s.length > max ? s.slice(0, max) + '…' : s
}

function toolUseAction(tool: string | undefined): string {
  switch (tool) {
    case 'Read':
      return 'read'
    case 'Write':
      return 'wrote'
    case 'Edit':
    case 'MultiEdit':
      return 'edited'
    case 'Bash':
      return 'ran'
    case 'Glob':
    case 'Grep':
    case 'LS':
      return 'searched'
    case 'Agent':
    case 'Task':
      return 'spawned subagent'
    default:
      return tool ? tool.toLowerCase() : 'tool'
  }
}

function toolUseDetail(_tool: string | undefined, input: string | undefined): string {
  if (!input) return ''
  try {
    const parsed = JSON.parse(input) as Record<string, unknown>
    if (typeof parsed.file_path === 'string') return parsed.file_path
    if (typeof parsed.command === 'string') {
      const firstLine = (parsed.command as string).split('\n')[0]
      return truncate(firstLine)
    }
    if (typeof parsed.pattern === 'string') return parsed.pattern
    if (typeof parsed.path === 'string') return parsed.path
    if (typeof parsed.prompt === 'string') return truncate(parsed.prompt as string)
    if (typeof parsed.description === 'string') return truncate(parsed.description as string)
  } catch {
    // ignore parse errors
  }
  return ''
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return s > 0 ? `${m}m${s}s` : `${m}m`
}

/**
 * Pure function: converts a DaemonEvent into an ActivityEntry fragment (without id/agentName).
 * Returns null for events that should not appear in the activity feed (e.g. text_delta).
 *
 * The caller is responsible for providing id, agentId, agentName, and timestamp.
 */
export type ActivityEntryFields = Pick<ActivityEntry, 'actionType' | 'action' | 'detail'> &
  Partial<Pick<ActivityEntry, 'isError' | 'isWarning'>>

export function formatEvent(event: DaemonEvent): ActivityEntryFields | null {
  switch (event.type) {
    case 'agent_spawned': {
      return {
        actionType: 'agent_spawned',
        action: 'spawned',
        detail: event.prompt ? truncate(event.prompt) : '',
      }
    }

    case 'agent_done': {
      let detail = ''
      if (event.stats) {
        const dur = formatDuration(event.stats.duration_seconds)
        const cost = `$${event.stats.cost_usd.toFixed(2)}`
        detail = `${dur}, ${cost}`
      }
      return {
        actionType: 'agent_done',
        action: 'completed',
        detail,
      }
    }

    case 'agent_error': {
      return {
        actionType: 'agent_error',
        action: 'error',
        detail: event.error ?? 'unknown error',
        isError: true,
      }
    }

    case 'agent_state_changed': {
      return {
        actionType: 'agent_state_changed',
        action: `→ ${event.state ?? 'unknown'}`,
        detail: '',
      }
    }

    case 'tool_use': {
      return {
        actionType: 'tool_use',
        action: toolUseAction(event.tool),
        detail: toolUseDetail(event.tool, event.input),
      }
    }

    case 'tool_result': {
      const toolName = event.tool ?? 'tool'
      const isError =
        (event.output !== undefined && event.output.startsWith('error:')) ||
        false
      if (isError) {
        return {
          actionType: 'tool_result',
          action: `${toolName} failed`,
          detail: event.output ?? '',
          isError: true,
        }
      }
      return {
        actionType: 'tool_result',
        action: `${toolName} complete`,
        detail: '',
      }
    }

    case 'permission_prompt': {
      const req = event.permission_req
      let detail = ''
      if (req) {
        const fileOrCmd =
          (req.tool_input['file_path'] as string | undefined) ??
          (req.tool_input['command'] as string | undefined) ??
          ''
        detail = fileOrCmd ? `${req.tool_name} ${fileOrCmd}` : req.tool_name
      }
      return {
        actionType: 'permission_prompt',
        action: 'waiting permission',
        detail,
      }
    }

    case 'permission_resolved': {
      return {
        actionType: 'permission_resolved',
        action: 'permission resolved',
        detail: '',
      }
    }

    case 'api_retry': {
      const attempt = event.attempt ?? 1
      const delay = event.delay_seconds !== undefined ? `, retry in ${event.delay_seconds}s` : ''
      return {
        actionType: 'api_retry',
        action: 'rate limited',
        detail: `attempt ${attempt}${delay}`,
      }
    }

    case 'events_dropped': {
      return {
        actionType: 'events_dropped',
        action: 'events dropped',
        detail: event.count !== undefined ? `${event.count} events lost` : '',
        isWarning: true,
      }
    }

    case 'daemon_shutting_down': {
      return {
        actionType: 'daemon_shutting_down',
        action: 'daemon shutting down',
        detail: '',
        isWarning: true,
      }
    }

    case 'text_delta':
      return null

    default:
      return null
  }
}
