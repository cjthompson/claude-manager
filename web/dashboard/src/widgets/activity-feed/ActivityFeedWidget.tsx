import type { CSSProperties } from 'react'
import { useWidgetStore } from '../../store/widgets'
import { useAgentFilter, passesAgentFilter } from '../../hooks/useAgentFilter'
import type { ActivityFeedState, ActivityEntry } from './reducer'

interface ActivityFeedConfig {
  // no config options for v1
}

interface ActivityFeedWidgetProps {
  instanceId: string
  config: ActivityFeedConfig
}

const SCROLL_CLASS = 'activity-feed-scroll'

if (typeof document !== 'undefined') {
  const styleId = 'activity-feed-scrollbar-style'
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

const AGENT_COLORS = [
  'var(--green)',
  'var(--aqua)',
  'var(--blue)',
  'var(--purple)',
  'var(--yellow)',
  'var(--orange)',
]

const agentColorCache = new Map<string, string>()
let colorIndex = 0

function agentColor(agentId: string): string {
  if (!agentColorCache.has(agentId)) {
    agentColorCache.set(agentId, AGENT_COLORS[colorIndex % AGENT_COLORS.length])
    colorIndex++
  }
  return agentColorCache.get(agentId)!
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso)
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    return `${hh}:${mm}`
  } catch {
    return '--:--'
  }
}

function actionColor(actionType: string): string {
  switch (actionType) {
    case 'agent_error':
      return 'var(--red)'
    case 'agent_done':
      return 'var(--green)'
    case 'api_retry':
      return 'var(--yellow)'
    default:
      return 'var(--fg-faint)'
  }
}

function isFilePath(detail: string): boolean {
  return detail.startsWith('/') || detail.startsWith('./')
}

function detailColor(entry: ActivityEntry): string {
  if (entry.isError) return 'var(--red)'
  if (entry.isWarning) return 'var(--yellow)'
  if (entry.actionType === 'tool_use') return 'var(--purple)'
  return 'var(--fg-muted)'
}

function EntryRow({ entry }: { entry: ActivityEntry }) {
  const rowStyle: CSSProperties = {
    display: 'flex',
    gap: '8px',
    padding: '2px 0',
    alignItems: 'baseline',
  }
  const timeStyle: CSSProperties = {
    color: 'var(--fg-deep)',
    fontSize: '10px',
    width: '40px',
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
  }
  const agentStyle: CSSProperties = {
    fontSize: '11px',
    width: '70px',
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: agentColor(entry.agentId),
  }
  const actionStyle: CSSProperties = {
    color: actionColor(entry.actionType),
    fontSize: '11px',
    flexShrink: 0,
  }
  const detailStyle: CSSProperties = {
    color: detailColor(entry),
    fontSize: '11px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
  }

  const warningIcon = entry.isWarning ? (
    <span style={{ color: 'var(--yellow)', flexShrink: 0, fontSize: '11px' }}>⚠</span>
  ) : null

  return (
    <div style={rowStyle}>
      <span style={timeStyle}>{formatTime(entry.timestamp)}</span>
      <span style={agentStyle} title={entry.agentId}>{entry.agentName}</span>
      <span style={actionStyle}>{entry.action}</span>
      {warningIcon}
      {entry.detail && (
        <span style={detailStyle} title={entry.detail}>{entry.detail}</span>
      )}
    </div>
  )
}

export function ActivityFeedWidget({ instanceId }: ActivityFeedWidgetProps) {
  const feedState = useWidgetStore(
    state => state.instances.get(instanceId)?.state as ActivityFeedState | undefined,
  )

  const filter = useAgentFilter()
  const entries = (feedState?.entries ?? []).filter(entry => passesAgentFilter(filter, entry.agentId))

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
  }

  const bodyStyle: CSSProperties = {
    flex: 1,
    overflowY: 'auto',
    padding: '8px 10px',
    fontSize: '12px',
    lineHeight: '1.6',
  }

  const emptyStyle: CSSProperties = {
    color: 'var(--fg-ghost)',
    fontSize: '11px',
    paddingTop: '4px',
  }

  return (
    <div style={outerStyle}>
      <div style={headerStyle}>
        <span style={titleStyle}>Activity</span>
        <span style={badgeStyle}>live</span>
      </div>
      <div style={bodyStyle} className={SCROLL_CLASS}>
        {entries.length === 0 ? (
          <span style={emptyStyle}>no activity yet</span>
        ) : (
          [...entries].reverse().map(entry => (
            <EntryRow key={entry.id} entry={entry} />
          ))
        )}
      </div>
    </div>
  )
}
