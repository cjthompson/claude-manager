import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { AgentEntry } from '../../store/agents'

interface AgentPopoverProps {
  agent: AgentEntry
  anchorRect: DOMRect
  onClose: () => void
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return '—'
  const s = Math.round(seconds)
  if (s >= 3600) return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m`
  if (s >= 60) return `${Math.floor(s / 60)}m${s % 60}s`
  return `${s}s`
}

function formatCost(usd: number): string {
  if (usd <= 0) return '—'
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(3)}`
}

function formatNumber(n: number): string {
  if (n <= 0) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

const ROW_STYLE: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  gap: '16px',
  padding: '2px 0',
  fontSize: '11px',
}

const LABEL_STYLE: CSSProperties = {
  color: 'var(--fg-ghost)',
  whiteSpace: 'nowrap',
  flexShrink: 0,
}

const VALUE_STYLE: CSSProperties = {
  color: 'var(--fg-main)',
  textAlign: 'right',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: '220px',
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={ROW_STYLE}>
      <span style={LABEL_STYLE}>{label}</span>
      <span style={VALUE_STYLE}>{value}</span>
    </div>
  )
}

export function AgentPopover({ agent, anchorRect, onClose }: AgentPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    function handleMouseDown(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleMouseDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleMouseDown)
    }
  }, [onClose])

  // Position the popover near the anchor, keeping it on screen
  const POPOVER_WIDTH = 320
  const POPOVER_MAX_HEIGHT = 400
  const MARGIN = 8

  const viewportW = window.innerWidth
  const viewportH = window.innerHeight

  let left = anchorRect.right + MARGIN
  if (left + POPOVER_WIDTH > viewportW - MARGIN) {
    left = anchorRect.left - POPOVER_WIDTH - MARGIN
  }
  if (left < MARGIN) left = MARGIN

  let top = anchorRect.top
  if (top + POPOVER_MAX_HEIGHT > viewportH - MARGIN) {
    top = viewportH - POPOVER_MAX_HEIGHT - MARGIN
  }
  if (top < MARGIN) top = MARGIN

  const { stats } = agent
  const contextPct = stats.context_window > 0
    ? Math.round(stats.context_used_percent)
    : null

  const permReq = (agent as AgentEntry & { permission_req?: { tool_name?: string; cwd?: string } }).permission_req

  return (
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        top,
        left,
        width: POPOVER_WIDTH,
        zIndex: 9999,
        background: 'var(--bg-soft)',
        border: '1px solid var(--border-light)',
        borderRadius: '6px',
        padding: '12px 14px',
        boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
        fontFamily: 'inherit',
        color: 'var(--fg-main)',
      }}
      onMouseDown={e => e.stopPropagation()}
    >
      {/* Header */}
      <div style={{ marginBottom: '10px' }}>
        <div style={{ fontSize: '11px', color: 'var(--fg-ghost)', marginBottom: '2px' }}>
          Agent ID
        </div>
        <div
          style={{
            fontSize: '12px',
            color: 'var(--fg-bright)',
            fontFamily: 'monospace',
            wordBreak: 'break-all',
          }}
        >
          {agent.id}
        </div>
        {agent.session_id && (
          <>
            <div style={{ fontSize: '11px', color: 'var(--fg-ghost)', marginTop: '6px', marginBottom: '2px' }}>
              Session ID
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--fg-dim)',
                fontFamily: 'monospace',
                wordBreak: 'break-all',
              }}
            >
              {agent.session_id}
            </div>
          </>
        )}
      </div>

      {/* Prompt */}
      {agent.prompt && (
        <div style={{ marginBottom: '10px' }}>
          <div style={{ fontSize: '11px', color: 'var(--fg-ghost)', marginBottom: '2px' }}>
            Prompt
          </div>
          <div
            style={{
              fontSize: '11px',
              color: 'var(--fg-dim)',
              lineHeight: '1.4',
              maxHeight: '72px',
              overflow: 'hidden',
              display: '-webkit-box',
              WebkitLineClamp: 4,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {agent.prompt}
          </div>
        </div>
      )}

      {/* Divider */}
      <div style={{ borderTop: '1px solid var(--border)', margin: '8px 0' }} />

      {/* Stats */}
      <div>
        <StatRow label="State" value={agent.state.replace(/_/g, ' ')} />
        <StatRow label="Duration" value={formatDuration(stats.duration_seconds)} />
        <StatRow label="Turns" value={stats.turns > 0 ? String(stats.turns) : '—'} />
        <StatRow label="Tool calls" value={stats.tool_calls > 0 ? String(stats.tool_calls) : '—'} />
        <StatRow label="Tokens in" value={formatNumber(stats.tokens_in)} />
        <StatRow label="Tokens out" value={formatNumber(stats.tokens_out)} />
        {stats.cache_read_tokens > 0 && (
          <StatRow label="Cache read" value={formatNumber(stats.cache_read_tokens)} />
        )}
        {contextPct !== null && (
          <StatRow
            label="Context"
            value={`${formatNumber(stats.context_used_tokens)} / ${formatNumber(stats.context_window)} (${contextPct}%)`}
          />
        )}
        <StatRow label="Cost" value={formatCost(stats.cost_usd)} />
      </div>

      {/* Error message */}
      {agent.lastError && (
        <>
          <div style={{ borderTop: '1px solid var(--border)', margin: '8px 0' }} />
          <div>
            <div style={{ fontSize: '11px', color: 'var(--red)', marginBottom: '2px' }}>
              Error
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--red)',
                lineHeight: '1.4',
                maxHeight: '60px',
                overflow: 'hidden',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                opacity: 0.85,
              }}
            >
              {agent.lastError}
            </div>
          </div>
        </>
      )}

      {/* Permission details */}
      {permReq && (
        <>
          <div style={{ borderTop: '1px solid var(--border)', margin: '8px 0' }} />
          <div>
            <div style={{ fontSize: '11px', color: 'var(--yellow)', marginBottom: '4px' }}>
              Pending Permission
            </div>
            {permReq.tool_name && (
              <StatRow label="Tool" value={permReq.tool_name} />
            )}
            {permReq.cwd && (
              <StatRow label="CWD" value={permReq.cwd} />
            )}
          </div>
        </>
      )}

      {/* Close hint */}
      <div
        style={{
          marginTop: '10px',
          fontSize: '10px',
          color: 'var(--fg-deep)',
          textAlign: 'right',
        }}
      >
        Esc or click outside to close
      </div>
    </div>
  )
}
