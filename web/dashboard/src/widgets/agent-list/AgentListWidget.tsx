import type { CSSProperties } from 'react'
import { useAgentStore } from '../../store/agents'
import { useWidgetStore } from '../../store/widgets'
import { initialState, applyAction } from './reducer'
import type { AgentListState } from './reducer'
import type { AgentState } from '../../transport/types'

interface AgentListWidgetProps {
  instanceId: string
  config: unknown
}

function gaugeColor(pct: number): string {
  if (pct >= 75) return 'var(--red)'
  if (pct >= 50) return 'var(--yellow)'
  return 'var(--green)'
}

function dotColor(state: AgentState): string {
  switch (state) {
    case 'running': return 'var(--green)'
    case 'waiting_input':
    case 'waiting_permission': return 'var(--yellow)'
    case 'error': return 'var(--red)'
    default: return 'var(--fg-ghost)'
  }
}

function nameColor(state: AgentState): string {
  switch (state) {
    case 'running': return 'var(--fg-bright)'
    case 'waiting_input':
    case 'waiting_permission': return 'var(--yellow)'
    case 'error': return 'var(--red)'
    default: return 'var(--fg-ghost)'
  }
}

function isWaiting(state: AgentState): boolean {
  return state === 'waiting_input' || state === 'waiting_permission'
}

function formatMeta(agent: { state: AgentState; stats: { tool_calls: number; turns: number; duration_seconds: number } }): string {
  const parts: string[] = [agent.state.replace('_', ' ')]
  if (agent.stats.tool_calls > 0) parts.push(`${agent.stats.tool_calls} tools`)
  if (agent.stats.turns > 0) parts.push(`${agent.stats.turns} turns`)
  if (agent.state === 'done' && agent.stats.duration_seconds > 0) {
    const s = Math.round(agent.stats.duration_seconds)
    parts.push(s >= 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s}s`)
  }
  return parts.join(' · ')
}

let pulseInjected = false
function injectPulse() {
  if (pulseInjected) return
  pulseInjected = true
  const style = document.createElement('style')
  style.textContent = `@keyframes agent-list-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`
  document.head.appendChild(style)
}

export function AgentListWidget({ instanceId, config: _config }: AgentListWidgetProps) {
  injectPulse()

  const agents = useAgentStore(s => s.agents)
  const rawState = useWidgetStore(s => s.getInstanceState(instanceId))
  const widgetState: AgentListState = (rawState as AgentListState) ?? initialState

  const { selectedAgentId, sectionsExpanded } = widgetState

  function dispatch(action: Parameters<typeof applyAction>[1]) {
    useWidgetStore.setState(s => {
      const existing = s.instances.get(instanceId)
      if (!existing) return s
      const newMap = new Map(s.instances)
      newMap.set(instanceId, { ...existing, state: applyAction(widgetState, action) })
      return { instances: newMap }
    })
  }

  const agentList = Array.from(agents.values())
  const activeAgents = agentList.filter(a => a.state !== 'done' && a.state !== 'error' && a.state !== 'idle')
  const finishedAgents = agentList.filter(a => a.state === 'done' || a.state === 'error' || a.state === 'idle')
  const orderedAgents = [...activeAgents, ...finishedAgents]

  const gaugeAgents = agentList.filter(
    a => a.state !== 'done' && a.state !== 'idle' && a.stats.context_window > 0
  )

  const containerStyle: CSSProperties = {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  }

  const sectionTitleStyle: CSSProperties = {
    color: 'var(--fg-ghost)',
    fontSize: '10px',
    letterSpacing: '1.5px',
    textTransform: 'uppercase',
    padding: '10px 14px 6px',
    cursor: 'pointer',
    userSelect: 'none',
    flexShrink: 0,
  }

  const agentScrollStyle: CSSProperties = {
    flex: 1,
    overflowY: 'auto',
    minHeight: 0,
  }

  return (
    <div style={containerStyle}>
      <div
        style={sectionTitleStyle}
        onClick={() => dispatch({ type: 'TOGGLE_SECTION', section: 'agents' })}
        role="button"
        aria-expanded={sectionsExpanded.agents}
      >
        {sectionsExpanded.agents ? '▾' : '▸'} Agents
      </div>

      {sectionsExpanded.agents && (
        <div style={agentScrollStyle}>
          {orderedAgents.length === 0 && (
            <div style={{ color: 'var(--fg-ghost)', fontSize: '11px', padding: '6px 14px' }}>
              No agents
            </div>
          )}
          {orderedAgents.map(agent => {
            const isSelected = selectedAgentId === agent.id
            const waiting = isWaiting(agent.state)

            const rowStyle: CSSProperties = {
              padding: '6px 14px',
              cursor: 'pointer',
              borderLeft: isSelected ? '2px solid var(--accent)' : '2px solid transparent',
              background: isSelected ? 'var(--bg-main)' : 'transparent',
              transition: 'background 0.1s',
            }

            const dotStyle: CSSProperties = {
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              flexShrink: 0,
              background: dotColor(agent.state),
              animation: waiting ? 'agent-list-pulse 1.5s ease-in-out infinite' : undefined,
            }

            const nameRowStyle: CSSProperties = {
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '12px',
            }

            const metaStyle: CSSProperties = {
              fontSize: '10px',
              color: 'var(--fg-ghost)',
              marginTop: '2px',
              paddingLeft: '12px',
            }

            return (
              <div
                key={agent.id}
                style={rowStyle}
                onClick={() => {
                  const nextId = isSelected ? null : agent.id
                  dispatch({ type: 'SELECT_AGENT', agentId: nextId })
                  useAgentStore.getState().selectAgent(nextId)
                }}
              >
                <div style={nameRowStyle}>
                  <span style={dotStyle} />
                  <span style={{ color: nameColor(agent.state), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {agent.id}
                  </span>
                </div>
                <div style={metaStyle}>{formatMeta(agent)}</div>
              </div>
            )
          })}
        </div>
      )}

      {gaugeAgents.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', flexShrink: 0 }}>
          <div
            style={{ ...sectionTitleStyle, padding: '8px 14px 6px' }}
            onClick={() => dispatch({ type: 'TOGGLE_SECTION', section: 'contextGauges' })}
            role="button"
            aria-expanded={sectionsExpanded.contextGauges}
          >
            {sectionsExpanded.contextGauges ? '▾' : '▸'} Context Usage
          </div>

          {sectionsExpanded.contextGauges && (
            <div style={{ padding: '0 14px 10px' }}>
              {gaugeAgents.map(agent => {
                const pct = Math.round(agent.stats.context_used_percent)
                const color = gaugeColor(pct)

                return (
                  <div key={agent.id}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', marginBottom: '3px' }}>
                      <span style={{ color: 'var(--fg-faint)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '65%' }}>
                        {agent.id}
                      </span>
                      <span style={{ color, fontSize: '10px' }}>{pct}%</span>
                    </div>
                    <div style={{ height: '3px', background: 'var(--bg-surface)', borderRadius: '2px', marginBottom: '7px', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${Math.min(pct, 100)}%`, background: color, borderRadius: '2px', transition: 'width 0.3s' }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
