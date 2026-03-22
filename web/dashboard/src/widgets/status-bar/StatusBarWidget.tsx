import type { CSSProperties } from 'react'
import { useConnectionStore } from '../../store/connection'

interface StatusBarConfig {
  // no config fields needed
}

interface StatusBarWidgetProps {
  instanceId: string
  config: StatusBarConfig
}

const containerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  height: '100%',
  padding: '0 16px',
  background: 'var(--bg-hard)',
  fontSize: '11px',
  overflow: 'hidden',
}

const leftStyle: CSSProperties = {
  display: 'flex',
  gap: '16px',
  color: 'var(--fg-ghost)',
  alignItems: 'center',
  flexShrink: 0,
}

const rightStyle: CSSProperties = {
  display: 'flex',
  gap: '12px',
  color: 'var(--fg-ghost)',
  alignItems: 'center',
  flexShrink: 0,
}

const keyStyle: CSSProperties = {
  color: 'var(--fg-deep)',
  background: 'var(--bg-surface)',
  padding: '0 4px',
  borderRadius: '2px',
  fontSize: '10px',
}

const KEYBINDINGS: Array<{ key: string; label: string }> = [
  { key: 'Ctrl+E', label: 'Edit layout' },
  { key: 'Tab',    label: 'Switch tabs' },
  { key: 'Ctrl+N', label: 'New tab' },
  { key: 'n',      label: 'New agent' },
  { key: 'i',      label: 'Send input' },
]

export function StatusBarWidget({ instanceId: _instanceId }: StatusBarWidgetProps) {
  const connected = useConnectionStore(s => s.connected)
  const wsUrl = useConnectionStore(s => s.wsUrl)
  const syncing = useConnectionStore(s => s.syncing)

  const dotColor = syncing ? 'var(--yellow)' : connected ? 'var(--green)' : 'var(--red)'

  const dotStyle: CSSProperties = {
    display: 'inline-block',
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    background: dotColor,
    flexShrink: 0,
  }

  const connectedTextStyle: CSSProperties = {
    color: dotColor,
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
  }

  const statusLabel = syncing ? 're-syncing…' : connected ? 'connected' : 'disconnected'

  return (
    <div style={containerStyle}>
      <div style={leftStyle}>
        {KEYBINDINGS.map(({ key, label }) => (
          <span key={key}>
            <span style={keyStyle}>{key}</span>
            {' '}
            {label}
          </span>
        ))}
      </div>
      <div style={rightStyle}>
        <span style={connectedTextStyle}>
          <span style={dotStyle} />
          {statusLabel}
        </span>
        <span>{wsUrl}</span>
      </div>
    </div>
  )
}
