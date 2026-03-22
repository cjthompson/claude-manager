import { useState } from 'react'
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react'
import { useAgentStore } from '../../store/agents'
import type { AgentEntry } from '../../store/agents'
import { useWidgetStore } from '../../store/widgets'
import { initialState, applyAction } from './reducer'
import type { AgentListState, SubagentInfo } from './reducer'
import type { AgentState } from '../../transport/types'
import { AgentPopover } from './AgentPopover'
import { AgentContextMenu } from './AgentContextMenu'

interface AgentListWidgetProps {
  instanceId: string
  config: unknown
}

// ─── helpers ────────────────────────────────────────────────────────────────

function gaugeColor(pct: number): string {
  if (pct >= 75) return 'var(--red)'
  if (pct >= 50) return 'var(--yellow)'
  return 'var(--green)'
}

function dotColor(state: AgentState): string {
  switch (state) {
    case 'running': return 'var(--green)'
    case 'waiting_input': return 'var(--yellow)'
    case 'waiting_permission': return 'var(--red)'
    case 'error': return 'var(--red)'
    default: return 'var(--fg-ghost)'
  }
}

function nameColor(state: AgentState): string {
  switch (state) {
    case 'running': return 'var(--fg-bright)'
    case 'waiting_input': return 'var(--yellow)'
    case 'waiting_permission': return 'var(--yellow)'
    case 'error': return 'var(--red)'
    default: return 'var(--fg-ghost)'
  }
}

function isPulsingDot(state: AgentState): boolean {
  return state === 'waiting_input' || state === 'waiting_permission'
}

function formatMeta(agent: {
  state: AgentState
  stats: { tool_calls: number; turns: number; duration_seconds: number }
}): string {
  const parts: string[] = [agent.state.replace(/_/g, ' ')]
  if (agent.stats.tool_calls > 0) parts.push(`${agent.stats.tool_calls} tools`)
  if (agent.stats.turns > 0) parts.push(`${agent.stats.turns} turns`)
  if (agent.state === 'done' && agent.stats.duration_seconds > 0) {
    const s = Math.round(agent.stats.duration_seconds)
    parts.push(s >= 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s}s`)
  }
  return parts.join(' · ')
}

function subagentStatusColor(status: SubagentInfo['status']): string {
  switch (status) {
    case 'active': return 'var(--green)'
    case 'idle': return 'var(--yellow)'
    case 'stuck': return 'var(--red)'
    case 'done': return 'var(--fg-ghost)'
  }
}

function subagentStatusLabel(status: SubagentInfo['status']): string {
  switch (status) {
    case 'active': return 'active'
    case 'idle': return 'idle'
    case 'stuck': return 'stuck!'
    case 'done': return 'done'
  }
}

let pulseInjected = false
function injectPulse() {
  if (pulseInjected) return
  pulseInjected = true
  const style = document.createElement('style')
  style.textContent = `@keyframes agent-list-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }`
  document.head.appendChild(style)
}

// ─── subcomponents ────────────────────────────────────────────────────────────

interface SubagentRowProps {
  sub: SubagentInfo
}

function SubagentRow({ sub }: SubagentRowProps) {
  const color = subagentStatusColor(sub.status)
  const label = subagentStatusLabel(sub.status)
  const isPulsing = sub.status === 'active' || sub.status === 'stuck'

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '5px',
        padding: '2px 14px 2px 28px',
      }}
    >
      <span
        style={{
          width: '5px',
          height: '5px',
          borderRadius: '50%',
          flexShrink: 0,
          background: color,
          animation: isPulsing ? 'agent-list-pulse 1.5s ease-in-out infinite' : undefined,
        }}
      />
      <span
        style={{
          fontSize: '10px',
          color: sub.status === 'done' ? 'var(--fg-ghost)' : 'var(--fg-dim)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          flex: 1,
        }}
        title={sub.name}
      >
        {sub.name}
      </span>
      <span
        style={{
          fontSize: '9px',
          color,
          flexShrink: 0,
          opacity: sub.status === 'done' ? 0.5 : 1,
        }}
      >
        {label}
      </span>
    </div>
  )
}

// ─── main component ───────────────────────────────────────────────────────────

interface PopoverState {
  agent: AgentEntry
  anchorRect: DOMRect
}

interface ContextMenuState {
  agent: AgentEntry
  x: number
  y: number
}

export function AgentListWidget({ instanceId, config: _config }: AgentListWidgetProps) {
  injectPulse()

  const agents = useAgentStore(s => s.agents)
  const rawState = useWidgetStore(s => s.getInstanceState(instanceId))
  const widgetState: AgentListState = (rawState as AgentListState) ?? initialState

  const { selectedAgentId, sectionsExpanded, filteredAgentIds, subagents } = widgetState

  const [popover, setPopover] = useState<PopoverState | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)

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
  const activeAgents = agentList.filter(
    a => a.state !== 'done' && a.state !== 'error' && a.state !== 'idle',
  )
  const finishedAgents = agentList.filter(
    a => a.state === 'done' || a.state === 'error' || a.state === 'idle',
  )
  const orderedAgents = [...activeAgents, ...finishedAgents]

  // When filteredAgentIds is non-empty, only those agents are shown
  const visibleAgents =
    filteredAgentIds.size === 0
      ? orderedAgents
      : orderedAgents.filter(a => filteredAgentIds.has(a.id))

  const gaugeAgents = agentList.filter(
    a => a.state !== 'done' && a.state !== 'idle' && a.stats.context_window > 0,
  )

  const allSelected = filteredAgentIds.size === 0
  const hasMultipleAgents = agentList.length > 1

  // ── styles ────────────────────────────────────────────────────────────────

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

  // ── event handlers ────────────────────────────────────────────────────────

  function handleAgentClick(agent: AgentEntry) {
    const nextId = selectedAgentId === agent.id ? null : agent.id
    dispatch({ type: 'SELECT_AGENT', agentId: nextId })
    useAgentStore.getState().selectAgent(nextId)
    setPopover(null)
    setContextMenu(null)
  }

  function handleAgentDoubleClick(agent: AgentEntry, e: ReactMouseEvent<HTMLDivElement>) {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    setContextMenu(null)
    setPopover({ agent, anchorRect: rect })
  }

  function handleAgentContextMenu(agent: AgentEntry, e: ReactMouseEvent<HTMLDivElement>) {
    e.preventDefault()
    setPopover(null)
    setContextMenu({ agent, x: e.clientX, y: e.clientY })
  }

  return (
    <div
      style={containerStyle}
      onContextMenu={e => e.preventDefault()}
    >
      {/* ── Agents section header ─────────────────────────────────────────── */}
      <div
        style={{
          ...sectionTitleStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <span
          onClick={() => dispatch({ type: 'TOGGLE_SECTION', section: 'agents' })}
          role="button"
          aria-expanded={sectionsExpanded.agents}
          style={{ cursor: 'pointer' }}
        >
          {sectionsExpanded.agents ? '▾' : '▸'} Agents
          {agentList.length > 0 && (
            <span style={{ color: 'var(--fg-deep)', marginLeft: '4px' }}>
              ({visibleAgents.length}/{agentList.length})
            </span>
          )}
        </span>

        {/* All / None filter toggle — only shown when there are multiple agents */}
        {hasMultipleAgents && (
          <span
            onClick={() => dispatch({ type: 'TOGGLE_ALL_FILTER' })}
            style={{
              fontSize: '9px',
              letterSpacing: '0.5px',
              color: allSelected ? 'var(--accent)' : 'var(--fg-ghost)',
              cursor: 'pointer',
              paddingRight: '2px',
            }}
            title="Show all agents"
          >
            ALL
          </span>
        )}
      </div>

      {/* ── Filter checkboxes ─────────────────────────────────────────────── */}
      {sectionsExpanded.agents && hasMultipleAgents && (
        <div
          style={{
            padding: '0 14px 6px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4px',
            flexShrink: 0,
            borderBottom: '1px solid var(--border)',
          }}
        >
          {orderedAgents.map(agent => {
            const isChecked = filteredAgentIds.size === 0 || filteredAgentIds.has(agent.id)
            const dot = dotColor(agent.state)
            return (
              <label
                key={agent.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer',
                  fontSize: '10px',
                  color: isChecked ? 'var(--fg-dim)' : 'var(--fg-deep)',
                  background: isChecked ? 'var(--bg-surface)' : 'transparent',
                  border: `1px solid ${isChecked ? 'var(--border-light)' : 'var(--border)'}`,
                  borderRadius: '3px',
                  padding: '1px 5px',
                  userSelect: 'none',
                  transition: 'background 0.1s, color 0.1s',
                }}
                title={agent.id}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => dispatch({ type: 'TOGGLE_FILTER', agentId: agent.id })}
                  style={{ display: 'none' }}
                />
                <span
                  style={{
                    width: '5px',
                    height: '5px',
                    borderRadius: '50%',
                    background: dot,
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    maxWidth: '80px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {agent.id}
                </span>
              </label>
            )
          })}
        </div>
      )}

      {/* ── Agent rows ────────────────────────────────────────────────────── */}
      {sectionsExpanded.agents && (
        <div style={agentScrollStyle}>
          {visibleAgents.length === 0 && (
            <div
              style={{
                color: 'var(--fg-ghost)',
                fontSize: '11px',
                padding: '6px 14px',
              }}
            >
              {agentList.length === 0 ? 'No agents' : 'No agents match filter'}
            </div>
          )}

          {visibleAgents.map(agent => {
            const isSelected = selectedAgentId === agent.id
            const pulsing = isPulsingDot(agent.state)
            const agentSubs = subagents[agent.id] ?? []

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
              animation: pulsing
                ? 'agent-list-pulse 1.5s ease-in-out infinite'
                : undefined,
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
              <div key={agent.id}>
                <div
                  style={rowStyle}
                  onClick={() => handleAgentClick(agent)}
                  onDoubleClick={e => handleAgentDoubleClick(agent, e)}
                  onContextMenu={e => handleAgentContextMenu(agent, e)}
                >
                  <div style={nameRowStyle}>
                    <span style={dotStyle} />
                    <span
                      style={{
                        color: nameColor(agent.state),
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        flex: 1,
                      }}
                    >
                      {agent.id}
                    </span>
                  </div>
                  <div style={metaStyle}>{formatMeta(agent)}</div>
                </div>

                {/* Subagent rows — shown when this agent is selected or has active subs */}
                {agentSubs.length > 0 && (isSelected || agentSubs.some(s => s.status !== 'done')) && (
                  <div style={{ borderLeft: '1px solid var(--border)', marginLeft: '20px' }}>
                    {agentSubs.map(sub => (
                      <SubagentRow key={sub.id} sub={sub} />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ── Context gauges ────────────────────────────────────────────────── */}
      {gaugeAgents.length > 0 && (
        <div style={{ borderTop: '1px solid var(--border)', flexShrink: 0 }}>
          <div
            style={{ ...sectionTitleStyle, padding: '8px 14px 6px' }}
            onClick={() =>
              dispatch({ type: 'TOGGLE_SECTION', section: 'contextGauges' })
            }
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
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '10px',
                        marginBottom: '3px',
                      }}
                    >
                      <span
                        style={{
                          color: 'var(--fg-faint)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '65%',
                        }}
                      >
                        {agent.id}
                      </span>
                      <span style={{ color, fontSize: '10px' }}>{pct}%</span>
                    </div>
                    <div
                      style={{
                        height: '3px',
                        background: 'var(--bg-surface)',
                        borderRadius: '2px',
                        marginBottom: '7px',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(pct, 100)}%`,
                          background: color,
                          borderRadius: '2px',
                          transition: 'width 0.3s',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Popover overlay ───────────────────────────────────────────────── */}
      {popover && (
        <AgentPopover
          agent={popover.agent}
          anchorRect={popover.anchorRect}
          onClose={() => setPopover(null)}
        />
      )}

      {/* ── Context menu ──────────────────────────────────────────────────── */}
      {contextMenu && (
        <AgentContextMenu
          agent={contextMenu.agent}
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  )
}
