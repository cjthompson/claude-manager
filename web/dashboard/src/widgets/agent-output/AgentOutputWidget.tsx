import { useRef, useEffect, useCallback } from 'react'
import type { CSSProperties } from 'react'
import { useWidgetStore } from '../../store/widgets'
import type { AgentOutputState } from './reducer'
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
    `
    document.head.appendChild(style)
  }
}

const AGENT_LIST_INSTANCE_ID = 'panel-left'

export function AgentOutputWidget({ instanceId, config }: AgentOutputWidgetProps) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const userScrolledRef = useRef(false)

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
  const text = resolvedAgentId != null ? (widgetState?.buffers[resolvedAgentId] ?? '') : ''

  useEffect(() => {
    if (!userScrolledRef.current && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [text])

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
    fontSize: '12px',
    lineHeight: '1.6',
    fontFamily: 'monospace',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    color: 'var(--fg-dim)',
  }

  const emptyStyle: CSSProperties = {
    color: 'var(--fg-ghost)',
    fontSize: '11px',
    fontStyle: 'italic',
    fontFamily: 'inherit',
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
        {text.length === 0 ? (
          <span style={emptyStyle}>
            {resolvedAgentId == null ? 'Select an agent to view output.' : 'No output yet.'}
          </span>
        ) : (
          text
        )}
      </div>
    </div>
  )
}
