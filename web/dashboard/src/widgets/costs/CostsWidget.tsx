import type { CSSProperties } from 'react'
import { useWidgetStore } from '../../store/widgets'
import { useAgentFilter, passesAgentFilter } from '../../hooks/useAgentFilter'
import { initialState } from './reducer'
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

function fmtN(n: number): string {
  return n.toLocaleString()
}

export function CostsWidget({ instanceId, config }: CostsWidgetProps) {
  const showTokens = config.showTokens !== false

  const state = useWidgetStore(
    s => (s.instances.get(instanceId)?.state as CostsState | undefined) ?? initialState
  )

  const agentFilter = useAgentFilter()

  // Only include agents that pass the active filter
  const agentEntries = Object.entries(state.perAgent).filter(
    ([agentId]) => passesAgentFilter(agentFilter, agentId)
  )

  // Compute totals from visible agents only
  const total = agentEntries.reduce((sum, [, e]) => sum + e.cost_usd, 0)
  const tokens = agentEntries.reduce(
    (acc, [, e]) => ({
      tokens_in: acc.tokens_in + e.tokens_in,
      tokens_out: acc.tokens_out + e.tokens_out,
      cache_read_tokens: acc.cache_read_tokens + e.cache_read_tokens,
      cache_creation_tokens: acc.cache_creation_tokens + e.cache_creation_tokens,
      tool_calls: acc.tool_calls + e.tool_calls,
      turns: acc.turns + e.turns,
    }),
    {
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      tool_calls: 0,
      turns: 0,
    }
  )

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

            {agentEntries.length > 0 && (
              <>
                <div style={dividerStyle} />
                <div style={{ fontSize: '10px', color: 'var(--fg-deep)', letterSpacing: '0.5px', textTransform: 'uppercase', marginBottom: '4px' }}>
                  Token Usage by Agent
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', color: 'var(--fg-ghost)', fontWeight: 'normal', paddingBottom: '2px' }}>Agent</th>
                      <th style={{ textAlign: 'right', color: 'var(--fg-ghost)', fontWeight: 'normal', paddingBottom: '2px' }}>In</th>
                      <th style={{ textAlign: 'right', color: 'var(--fg-ghost)', fontWeight: 'normal', paddingBottom: '2px' }}>Out</th>
                      <th style={{ textAlign: 'right', color: 'var(--fg-ghost)', fontWeight: 'normal', paddingBottom: '2px' }}>Cache</th>
                      <th style={{ textAlign: 'right', color: 'var(--fg-ghost)', fontWeight: 'normal', paddingBottom: '2px' }}>Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {agentEntries.map(([agentId, entry]) => (
                      <tr key={agentId}>
                        <td style={{ color: 'var(--fg-faint)', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: '70px' }} title={agentId}>
                          {agentId}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--fg-faint)', paddingLeft: '6px' }}>{fmtN(entry.tokens_in)}</td>
                        <td style={{ textAlign: 'right', color: 'var(--fg-faint)', paddingLeft: '6px' }}>{fmtN(entry.tokens_out)}</td>
                        <td style={{ textAlign: 'right', color: 'var(--fg-faint)', paddingLeft: '6px' }}>{fmtN(entry.cache_read_tokens + entry.cache_creation_tokens)}</td>
                        <td style={{ textAlign: 'right', color: 'var(--fg-faint)', paddingLeft: '6px' }}>{formatCost(entry.cost_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
