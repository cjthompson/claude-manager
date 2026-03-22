import type { CSSProperties } from 'react'
import { useWidgetStore } from '../../store/widgets'
import { initialState, totalCost, tokenTotals } from './reducer'
import type { CostsState } from './reducer'

const BAR_COLORS = [
  'var(--accent)',
  'var(--green)',
  'var(--yellow)',
  'var(--blue)',
  'var(--purple)',
  'var(--aqua)',
]

interface CostsConfig {
  showTokens?: boolean
}

interface CostsWidgetProps {
  instanceId: string
  config: CostsConfig
}

function formatCost(usd: number): string {
  if (usd === 0) return '$0.00'
  if (usd < 0.01) return `$${usd.toFixed(4)}`
  return `$${usd.toFixed(2)}`
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(n)
}

export function CostsWidget({ instanceId, config }: CostsWidgetProps) {
  const showTokens = config.showTokens !== false

  const state = useWidgetStore(
    s => (s.instances.get(instanceId)?.state as CostsState | undefined) ?? initialState
  )

  const total = totalCost(state)
  const tokens = tokenTotals(state)
  const agentEntries = Object.entries(state.perAgent)

  const containerStyle: CSSProperties = {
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

  const totalStyle: CSSProperties = {
    color: 'var(--yellow)',
    fontWeight: 'bold',
    fontSize: '18px',
    marginBottom: '8px',
  }

  const dividerStyle: CSSProperties = {
    borderTop: '1px solid var(--border)',
    margin: '8px 0',
  }

  return (
    <div style={containerStyle}>
      <div style={headerStyle}>
        <span style={titleStyle}>Costs</span>
        <span style={badgeStyle}>session total</span>
      </div>

      <div style={bodyStyle}>
        <div style={totalStyle}>{formatCost(total)}</div>

        {agentEntries.length === 0 ? (
          <div style={{ color: 'var(--fg-ghost)', fontSize: '11px', fontStyle: 'italic' }}>
            No agent data yet
          </div>
        ) : (
          agentEntries.map(([agentId, entry], idx) => {
            const barPct = total > 0 ? (entry.cost_usd / total) * 100 : 0
            const barColor = BAR_COLORS[idx % BAR_COLORS.length]

            return (
              <div key={agentId} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{ color: 'var(--fg-faint)', fontSize: '11px', width: '80px', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', flexShrink: 0 }} title={agentId}>
                  {agentId}
                </span>
                <div style={{ flex: 1, height: '6px', background: 'var(--bg-surface)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', borderRadius: '3px', width: `${barPct}%`, background: barColor, transition: 'width 0.3s' }} />
                </div>
                <span style={{ color: 'var(--fg-faint)', fontSize: '11px', width: '50px', textAlign: 'right', flexShrink: 0 }}>{formatCost(entry.cost_usd)}</span>
              </div>
            )
          })
        )}

        {showTokens && (
          <>
            <div style={dividerStyle} />
            {[
              { label: 'Tokens in', value: formatTokens(tokens.tokens_in) },
              { label: 'Tokens out', value: formatTokens(tokens.tokens_out) },
              { label: 'Cache read', value: formatTokens(tokens.cache_read_tokens) },
              { label: 'Cache create', value: formatTokens(tokens.cache_creation_tokens) },
              { label: 'Total tools', value: String(tokens.tool_calls) },
              { label: 'Total turns', value: String(tokens.turns) },
            ].map(({ label, value }) => (
              <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                <span style={{ color: 'var(--fg-ghost)', fontSize: '11px' }}>{label}</span>
                <span style={{ color: 'var(--fg-ghost)', fontSize: '11px' }}>{value}</span>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
