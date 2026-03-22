import { useRef, useEffect, useCallback } from 'react'
import type { CSSProperties } from 'react'
import Markdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import { useWidgetStore } from '../../store/widgets'
import { useAgentFilter, passesAgentFilter } from '../../hooks/useAgentFilter'
import type { AgentOutputState, OutputEntry } from './reducer'
import type { AgentListState } from '../agent-list/reducer'

export interface AgentOutputConfig {
  agentId: string
}

interface AgentOutputWidgetProps {
  instanceId: string
  config: AgentOutputConfig
}

const SCROLL_CLASS = 'agent-output-scroll'

if (typeof document !== 'undefined') {
  const styleId = 'agent-output-scrollbar-style'
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style')
    style.id = styleId
    style.textContent = `
      .${SCROLL_CLASS}::-webkit-scrollbar { width: 4px; }
      .${SCROLL_CLASS}::-webkit-scrollbar-track { background: var(--bg-soft); }
      .${SCROLL_CLASS}::-webkit-scrollbar-thumb { background: var(--fg-deep); }
      .${SCROLL_CLASS}::-webkit-scrollbar-thumb:hover { background: var(--fg-ghost); }
      .${SCROLL_CLASS} { scrollbar-width: thin; scrollbar-color: var(--fg-deep) var(--bg-soft); }
      .agent-output-md { font-family: monospace; font-size: 12px; line-height: 1.6; color: var(--fg-dim); }
      .agent-output-md p { margin: 0 0 4px; }
      .agent-output-md p:last-child { margin-bottom: 0; }
      .agent-output-md pre { background: var(--bg-surface); border-radius: 3px; padding: 6px 8px; overflow-x: auto; margin: 4px 0; }
      .agent-output-md code { font-family: monospace; font-size: 11px; }
      .agent-output-md pre code { background: none; padding: 0; }
      .agent-output-md code:not(pre code) { background: var(--bg-surface); padding: 1px 4px; border-radius: 2px; }
      .agent-output-md h1, .agent-output-md h2, .agent-output-md h3 { color: var(--fg); margin: 6px 0 2px; }
      .agent-output-md ul, .agent-output-md ol { padding-left: 18px; margin: 2px 0; }
      .agent-output-md li { margin: 1px 0; }
      .agent-output-md blockquote { border-left: 2px solid var(--border); margin: 4px 0; padding-left: 8px; color: var(--fg-ghost); }
      .agent-output-md a { color: var(--blue); }
      .agent-output-md hr { border: none; border-top: 1px solid var(--border); margin: 4px 0; }
    `
    document.head.appendChild(style)
  }
}

const AGENT_LIST_INSTANCE_ID = 'panel-left'

/**
 * Collapse consecutive text entries into a single string so that markdown
 * is parsed across the whole block rather than per-delta.
 */
type RenderGroup =
  | { kind: 'text'; text: string }
  | { kind: 'tool_start'; entry: OutputEntry }
  | { kind: 'tool_end'; entry: OutputEntry }

function groupEntries(entries: OutputEntry[]): RenderGroup[] {
  const groups: RenderGroup[] = []
  for (const entry of entries) {
    if (entry.type === 'text') {
      const last = groups[groups.length - 1]
      if (last && last.kind === 'text') {
        last.text += entry.text ?? ''
      } else {
        groups.push({ kind: 'text', text: entry.text ?? '' })
      }
    } else if (entry.type === 'tool_start') {
      groups.push({ kind: 'tool_start', entry })
    } else if (entry.type === 'tool_end') {
      groups.push({ kind: 'tool_end', entry })
    }
  }
  return groups
}

const rehypePlugins = [rehypeHighlight]

export function AgentOutputWidget({ instanceId, config }: AgentOutputWidgetProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const userScrolledRef = useRef(false)

  const agentFilter = useAgentFilter()

  const agentListState = useWidgetStore(
    s => s.getInstanceState(AGENT_LIST_INSTANCE_ID) as AgentListState | undefined,
  )
  const resolvedAgentId =
    config.agentId === 'selected'
      ? (agentListState?.selectedAgentId ?? null)
      : config.agentId

  const widgetState = useWidgetStore(
    s => s.getInstanceState(instanceId) as AgentOutputState | undefined,
  )

  const rawEntries = resolvedAgentId != null ? (widgetState?.entries[resolvedAgentId] ?? []) : []

  // Apply agent filter: if a filter is active and this agent doesn't pass, show nothing
  const entries =
    resolvedAgentId != null && !passesAgentFilter(agentFilter, resolvedAgentId)
      ? []
      : rawEntries

  const groups = groupEntries(entries)

  const hasContent = groups.length > 0 && groups.some(g => g.kind !== 'text' || g.text.length > 0)

  // Scroll to bottom whenever entries change
  useEffect(() => {
    if (!userScrolledRef.current && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [entries])

  const handleScroll = useCallback(() => {
    const el = bodyRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 4
    userScrolledRef.current = !atBottom
  }, [])

  const outerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    overflow: 'hidden',
  }

  const headerStyle: CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 10px',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
  }

  const titleStyle: CSSProperties = {
    color: 'var(--blue)',
    fontSize: '10px',
    letterSpacing: '1px',
    textTransform: 'uppercase',
    fontWeight: 'bold',
  }

  const badgeStyle: CSSProperties = {
    fontSize: '9px',
    color: 'var(--fg-deep)',
    background: 'var(--bg-surface)',
    padding: '1px 6px',
    borderRadius: '3px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: '120px',
  }

  const bodyStyle: CSSProperties = {
    flex: 1,
    overflowY: 'auto',
    padding: '8px 10px',
  }

  const emptyStyle: CSSProperties = {
    color: 'var(--fg-ghost)',
    fontSize: '11px',
    fontStyle: 'italic',
    fontFamily: 'monospace',
  }

  const toolStartStyle: CSSProperties = {
    fontSize: '11px',
    fontFamily: 'monospace',
    color: 'var(--fg-ghost)',
    padding: '1px 0',
    display: 'block',
    userSelect: 'none',
  }

  const toolEndSuccessStyle: CSSProperties = {
    fontSize: '11px',
    fontFamily: 'monospace',
    color: 'var(--green)',
    padding: '1px 0',
    display: 'block',
    userSelect: 'none',
  }

  const toolEndErrorStyle: CSSProperties = {
    fontSize: '11px',
    fontFamily: 'monospace',
    color: 'var(--red)',
    padding: '1px 0',
    display: 'block',
    userSelect: 'none',
  }

  const badgeLabel =
    resolvedAgentId != null
      ? resolvedAgentId
      : config.agentId === 'selected'
        ? 'no selection'
        : config.agentId

  return (
    <div style={outerStyle}>
      <div style={headerStyle}>
        <span style={titleStyle}>Agent Output</span>
        <span style={badgeStyle} title={badgeLabel}>{badgeLabel}</span>
      </div>
      <div
        style={bodyStyle}
        className={SCROLL_CLASS}
        ref={bodyRef}
        onScroll={handleScroll}
      >
        {!hasContent ? (
          <span style={emptyStyle}>
            {resolvedAgentId == null ? 'Select an agent to view output.' : 'No output yet.'}
          </span>
        ) : (
          groups.map((group, i) => {
            if (group.kind === 'text') {
              return (
                <div key={i} className="agent-output-md">
                  <Markdown rehypePlugins={rehypePlugins}>{group.text}</Markdown>
                </div>
              )
            }
            if (group.kind === 'tool_start') {
              const { toolName, toolDetail } = group.entry
              const label = toolDetail ? `${toolName} ${toolDetail}` : toolName ?? 'Unknown'
              return (
                <span key={i} style={toolStartStyle} title={toolDetail}>
                  {`\u25B6 ${label}`}
                </span>
              )
            }
            // tool_end
            const { toolName, isError } = group.entry
            const style = isError ? toolEndErrorStyle : toolEndSuccessStyle
            const icon = isError ? '\u2717' : '\u2713'
            return (
              <span key={i} style={style}>
                {`${icon} ${toolName ?? 'Unknown'}`}
              </span>
            )
          })
        )}
      </div>
    </div>
  )
}
