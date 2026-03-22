import type { CSSProperties } from 'react'
import { useConnectionStore } from '../../store/connection'
import { useAgentStore } from '../../store/agents'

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

const centerStyle: CSSProperties = {
  display: 'flex',
  gap: '8px',
  color: 'var(--fg-ghost)',
  alignItems: 'center',
  flexShrink: 1,
  overflow: 'hidden',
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

const separatorStyle: CSSProperties = {
  color: 'var(--fg-ghost)',
  opacity: 0.4,
}

const STATIC_KEYBINDINGS: Array<{ key: string; label: string }> = [
  { key: 'Ctrl+E', label: 'Edit layout' },
  { key: 'Tab',    label: 'Switch tabs' },
  { key: 'Ctrl+N', label: 'New tab' },
  { key: 'n',      label: 'New agent' },
]

export function StatusBarWidget({ instanceId: _instanceId }: StatusBarWidgetProps) {
  const connected = useConnectionStore(s => s.connected)
  const wsUrl = useConnectionStore(s => s.wsUrl)
  const syncing = useConnectionStore(s => s.syncing)

  const agents = useAgentStore(s => s.agents)

  // Compute agent summary counts
  let total = 0
  let running = 0
  let waiting = 0
  let waitingPermission = 0
  let done = 0
  let error = 0

  for (const agent of agents.values()) {
    total++
    switch (agent.state) {
      case 'running':     running++;           break
      case 'waiting_input': waiting++;         break
      case 'waiting_permission': waitingPermission++; break
      case 'done':        done++;              break
      case 'error':       error++;             break
    }
  }

  const hasWaiting = waiting > 0
  const hasWaitingPermission = waitingPermission > 0
  const totalWaiting = waiting + waitingPermission

  // Build summary string parts
  const summaryParts: string[] = []
  if (total > 0) {
    summaryParts.push(`${total} agent${total !== 1 ? 's' : ''}`)
    if (running > 0) summaryParts.push(`${running} running`)
    if (totalWaiting > 0) summaryParts.push(`${totalWaiting} waiting`)
    if (error > 0) summaryParts.push(`${error} error${error !== 1 ? 's' : ''}`)
    if (done > 0) summaryParts.push(`${done} done`)
  }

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
        {STATIC_KEYBINDINGS.map(({ key, label }) => (
          <span key={key}>
            <span style={keyStyle}>{key}</span>
            {' '}
            {label}
          </span>
        ))}
        {hasWaiting && (
          <span>
            <span style={keyStyle}>i</span>
            {' '}
            Send input
          </span>
        )}
        {hasWaitingPermission && (
          <span>
            <span style={keyStyle}>a</span>
            {' Accept / '}
            <span style={keyStyle}>d</span>
            {' Deny'}
          </span>
        )}
      </div>
      {summaryParts.length > 0 && (
        <div style={centerStyle}>
          {summaryParts.map((part, i) => (
            <span key={part}>
              {i > 0 && <span style={separatorStyle}> · </span>}
              {part}
            </span>
          ))}
        </div>
      )}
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
