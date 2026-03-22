import { useRef, useState, useCallback, useEffect } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { connectionRef } from '../../App'
import { useAgentFilter, passesAgentFilter } from '../../hooks/useAgentFilter'
import { useAgentStore } from '../../store/agents'
import { useWidgetStore } from '../../store/widgets'
import { parseCommand } from './commandParser'
import type { AgentInputState } from './reducer'

interface AgentInputWidgetProps {
  instanceId: string
  config: Record<string, unknown>
}

export function AgentInputWidget({ instanceId }: AgentInputWidgetProps) {
  const [inputText, setInputText] = useState('')
  const lastSentRef = useRef<string>('')

  const agents = useAgentStore(s => s.agents)
  const filter = useAgentFilter()

  // Resolve the filtered agent list
  const filteredAgents = Array.from(agents.values()).filter(a =>
    passesAgentFilter(filter, a.id),
  )

  // Widget reducer state (pending permissions)
  const widgetState = useWidgetStore(
    s => s.getInstanceState(instanceId) as AgentInputState | undefined,
  )
  const pendingPermissions = widgetState?.pendingPermissions ?? {}

  // Build recipient label
  const totalAgentCount = agents.size
  const recipientLabel =
    filteredAgents.length > 0
      ? `→ ${filteredAgents.map(a => a.id).join(', ')}`
      : `→ all agents (${totalAgentCount})`

  // Which agents to actually target for sending
  const targetAgents = filteredAgents.length > 0 ? filteredAgents : Array.from(agents.values())

  const send = useCallback(
    (text: string) => {
      if (!text.trim()) return
      const conn = connectionRef
      if (!conn) return

      const parsed = parseCommand(text)
      lastSentRef.current = text

      switch (parsed.type) {
        case 'text': {
          for (const agent of targetAgents) {
            conn.send({ type: 'input', agent_id: agent.id, text: parsed.text })
          }
          break
        }

        case 'spawn': {
          conn.send({ type: 'spawn', prompt: parsed.prompt })
          break
        }

        case 'kill': {
          const confirmed =
            targetAgents.length <= 1 ||
            window.confirm(
              `Kill ${targetAgents.length} agents: ${targetAgents.map(a => a.id).join(', ')}?`,
            )
          if (confirmed) {
            for (const agent of targetAgents) {
              conn.send({ type: 'kill', agent_id: agent.id })
            }
          }
          break
        }

        case 'accept':
        case 'deny': {
          const decision = parsed.type === 'accept' ? 'accept' : 'deny'
          // Send to filtered agents that have a pending permission
          const pending = targetAgents.filter(a => pendingPermissions[a.id] != null)
          for (const agent of pending) {
            conn.send({ type: 'permission_response', agent_id: agent.id, decision })
          }
          break
        }

        case 'resume': {
          conn.send({ type: 'resume', session_id: parsed.sessionId })
          break
        }
      }

      setInputText('')
    },
    [targetAgents, pendingPermissions],
  )

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        send(inputText)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (lastSentRef.current) {
          setInputText(lastSentRef.current)
        }
      }
    },
    [inputText, send],
  )

  // Inject scrollbar style once
  useEffect(() => {
    const styleId = 'agent-input-style'
    if (typeof document !== 'undefined' && !document.getElementById(styleId)) {
      const style = document.createElement('style')
      style.id = styleId
      style.textContent = `
        .agent-input-field {
          background: var(--bg-main);
          color: var(--fg-main);
          border: 1px solid var(--border);
          border-radius: 3px;
          padding: 4px 8px;
          font-size: 12px;
          font-family: monospace;
          outline: none;
          width: 100%;
          box-sizing: border-box;
          transition: border-color 0.15s;
        }
        .agent-input-field:focus {
          border-color: var(--accent);
        }
        .agent-input-field::placeholder {
          color: var(--fg-ghost);
        }
        .agent-input-btn {
          font-size: 10px;
          padding: 2px 6px;
          border-radius: 3px;
          border: 1px solid var(--border);
          cursor: pointer;
          background: var(--bg-surface);
          color: var(--fg-main);
          transition: background 0.1s;
          flex-shrink: 0;
        }
        .agent-input-btn:hover {
          background: var(--bg-main);
        }
        .agent-input-btn-accept {
          border-color: var(--green, #8ec07c);
          color: var(--green, #8ec07c);
        }
        .agent-input-btn-deny {
          border-color: var(--red);
          color: var(--red);
        }
      `
      document.head.appendChild(style)
    }
  }, [])

  const outerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    padding: '6px 8px',
    gap: '5px',
    boxSizing: 'border-box',
  }

  const recipientStyle: CSSProperties = {
    fontSize: '10px',
    color: 'var(--fg-ghost)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    flexShrink: 0,
  }

  const alertsStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    flexShrink: 0,
  }

  const inputRowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    flexShrink: 0,
  }

  // Agents with pending permissions that are visible (in filter or all if no filter)
  const agentsWithPermissions = targetAgents.filter(a => pendingPermissions[a.id] != null)

  return (
    <div style={outerStyle}>
      {/* Recipient label */}
      <div style={recipientStyle}>{recipientLabel}</div>

      {/* Permission alerts */}
      {agentsWithPermissions.length > 0 && (
        <div style={alertsStyle}>
          {agentsWithPermissions.map(agent => {
            const perm = pendingPermissions[agent.id]
            return (
              <div
                key={agent.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--yellow)',
                  borderRadius: '3px',
                  padding: '3px 6px',
                  fontSize: '10px',
                  overflow: 'hidden',
                }}
              >
                <span style={{ color: 'var(--yellow)', flexShrink: 0 }}>⚠</span>
                <span
                  style={{
                    flex: 1,
                    color: 'var(--fg-dim)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={`${agent.id}: ${perm.tool_name} ${perm.detail}`}
                >
                  <strong style={{ color: 'var(--fg-main)' }}>{agent.id}</strong>
                  {': '}
                  <span style={{ color: 'var(--fg-muted)' }}>{perm.tool_name}</span>
                  {perm.detail ? ` ${perm.detail}` : ''}
                </span>
                <button
                  className="agent-input-btn agent-input-btn-accept"
                  onClick={() => {
                    const conn = connectionRef
                    conn?.send({ type: 'permission_response', agent_id: agent.id, decision: 'accept' })
                  }}
                >
                  Accept
                </button>
                <button
                  className="agent-input-btn agent-input-btn-deny"
                  onClick={() => {
                    const conn = connectionRef
                    conn?.send({ type: 'permission_response', agent_id: agent.id, decision: 'deny' })
                  }}
                >
                  Deny
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Text input row */}
      <div style={inputRowStyle}>
        <input
          className="agent-input-field"
          type="text"
          value={inputText}
          placeholder="Type a message or /command..."
          onChange={e => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
    </div>
  )
}
