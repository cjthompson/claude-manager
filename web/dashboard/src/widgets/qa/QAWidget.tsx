import { useRef, useEffect } from 'react'
import type { CSSProperties } from 'react'
import Markdown from 'react-markdown'
import { useWidgetStore } from '../../store/widgets'
import { useAgentFilter, passesAgentFilter } from '../../hooks/useAgentFilter'
import { connectionRef } from '../../App'
import type { QAState, MessageGroup } from './reducer'

interface QAWidgetProps {
  instanceId: string
  config: Record<string, unknown>
}

const styles: Record<string, CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    overflow: 'hidden',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 10px',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
  },
  title: {
    color: 'var(--blue)',
    fontSize: '10px',
    letterSpacing: '1px',
    textTransform: 'uppercase' as const,
    fontWeight: 'bold',
  },
  badge: {
    fontSize: '9px',
    color: 'var(--fg-deep)',
    background: 'var(--bg-surface)',
    padding: '1px 6px',
    borderRadius: '3px',
  },
  body: {
    flex: 1,
    overflowY: 'auto' as const,
    padding: '8px 10px',
    fontSize: '12px',
    lineHeight: '1.6',
  },
  emptyState: {
    color: 'var(--fg-ghost)',
    fontSize: '11px',
    fontStyle: 'italic',
  },
  item: {
    marginBottom: '10px',
  },
  questionText: {
    color: 'var(--blue)',
    marginBottom: '2px',
  },
  promptText: {
    color: 'var(--fg-faint)',
  },
  promptLabel: {
    color: 'var(--fg-ghost)',
    fontSize: '10px',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.5px',
    marginBottom: '2px',
  },
  answerText: {
    color: 'var(--fg-dim)',
  },
  waitingText: {
    color: 'var(--yellow)',
    fontStyle: 'italic' as const,
  },
  userText: {
    color: 'var(--fg-muted)',
    fontStyle: 'italic' as const,
  },
  footer: {
    color: 'var(--fg-ghost)',
    fontSize: '10px',
    marginTop: '2px',
  },
  time: {
    color: 'var(--fg-deep)',
    fontSize: '10px',
    float: 'right' as const,
  },
  optionsRow: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: '4px',
    marginTop: '6px',
  },
  optionButton: {
    padding: '3px 10px',
    fontSize: '11px',
    cursor: 'pointer',
    background: 'var(--bg-surface)',
    color: 'var(--blue)',
    border: '1px solid var(--blue)',
    borderRadius: '3px',
    lineHeight: '1.4',
  },
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return iso
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  } catch {
    return iso
  }
}

interface GroupRowProps {
  group: MessageGroup
  onOptionClick?: (agentId: string, text: string) => void
}

function GroupRow({ group, onOptionClick }: GroupRowProps) {
  const time = formatTime(group.timestamp)

  if (group.type === 'prompt') {
    return (
      <div style={styles.item}>
        <div style={styles.promptLabel}>Tasked</div>
        <div style={styles.promptText}>
          <Markdown>{group.text}</Markdown>
        </div>
        <div style={styles.footer}>
          <span style={styles.time}>{time}</span>
          {group.agentId}
        </div>
      </div>
    )
  }

  if (group.type === 'waiting') {
    return (
      <div style={styles.item}>
        {group.text && (
          <div style={styles.questionText}>
            <Markdown>{group.text}</Markdown>
          </div>
        )}
        <div style={styles.waitingText}>Waiting for your input...</div>
        {group.options && group.options.length > 0 && (
          <div style={styles.optionsRow}>
            {group.options.map(opt => (
              <button
                key={opt}
                style={styles.optionButton}
                onClick={() => onOptionClick?.(group.agentId, opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        )}
        <div style={styles.footer}>
          <span style={styles.time}>{time}</span>
          {group.agentId}
        </div>
      </div>
    )
  }

  return (
    <div style={styles.item}>
      <div style={styles.userText}>
        <Markdown>{group.text}</Markdown>
      </div>
      <div style={styles.footer}>
        <span style={styles.time}>{time}</span>
        {group.agentId}
      </div>
    </div>
  )
}

export function QAWidget({ instanceId }: QAWidgetProps) {
  const state = useWidgetStore(s => s.getInstanceState(instanceId)) as QAState | undefined
  const allGroups = state?.groups ?? []
  const agentFilter = useAgentFilter()
  const groups = agentFilter.size > 0
    ? allGroups.filter(g => passesAgentFilter(agentFilter, g.agentId))
    : allGroups
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [groups.length])

  function handleOptionClick(agentId: string, text: string) {
    connectionRef?.send({ type: 'input', agent_id: agentId, text })
  }

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <span style={styles.title}>Q&amp;A</span>
        <span style={styles.badge}>{agentFilter.size > 0 ? 'filtered' : 'across all agents'}</span>
      </div>
      <div style={styles.body} ref={bodyRef}>
        {groups.length === 0 ? (
          <div style={styles.emptyState}>No conversation yet.</div>
        ) : (
          groups.map(group => (
            <GroupRow key={group.id} group={group} onOptionClick={handleOptionClick} />
          ))
        )}
      </div>
    </div>
  )
}
