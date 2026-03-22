import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { AgentEntry } from '../../store/agents'
import { connectionRef } from '../../App'

interface AgentContextMenuProps {
  agent: AgentEntry
  x: number
  y: number
  onClose: () => void
}

interface MenuItemProps {
  label: string
  danger?: boolean
  onClick: () => void
}

function MenuItem({ label, danger, onClick }: MenuItemProps) {
  const [hovered, setHovered] = useState(false)

  const style: CSSProperties = {
    padding: '6px 14px',
    fontSize: '12px',
    cursor: 'pointer',
    color: danger ? 'var(--red)' : hovered ? 'var(--fg-bright)' : 'var(--fg-main)',
    background: hovered ? 'var(--bg-hover)' : 'transparent',
    userSelect: 'none',
    whiteSpace: 'nowrap',
  }

  return (
    <div
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={e => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
    >
      {label}
    </div>
  )
}

function MenuDivider() {
  return (
    <div
      style={{
        height: '1px',
        background: 'var(--border)',
        margin: '3px 0',
      }}
    />
  )
}

export function AgentContextMenu({ agent, x, y, onClose }: AgentContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [inputMode, setInputMode] = useState(false)
  const [inputText, setInputText] = useState('')

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    function handleMouseDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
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

  // Position menu, keeping it on screen
  const MENU_WIDTH = 200
  const MARGIN = 8
  const viewportW = window.innerWidth
  const viewportH = window.innerHeight

  let left = x
  if (left + MENU_WIDTH > viewportW - MARGIN) {
    left = viewportW - MENU_WIDTH - MARGIN
  }
  if (left < MARGIN) left = MARGIN

  // Estimate menu height for vertical positioning
  const approxHeight = inputMode ? 120 : 200
  let top = y
  if (top + approxHeight > viewportH - MARGIN) {
    top = viewportH - approxHeight - MARGIN
  }
  if (top < MARGIN) top = MARGIN

  const { state } = agent
  const isActive = state === 'running' || state === 'waiting_input' || state === 'waiting_permission'
  const isWaitingInput = state === 'waiting_input'
  const isWaitingPermission = state === 'waiting_permission'
  const isFinished = state === 'done' || state === 'error'

  function sendKill() {
    connectionRef?.send({ type: 'kill', agent_id: agent.id })
    onClose()
  }

  function sendAcceptPermission() {
    connectionRef?.send({
      type: 'permission_response',
      agent_id: agent.id,
      decision: 'allow',
    })
    onClose()
  }

  function sendDenyPermission() {
    connectionRef?.send({
      type: 'permission_response',
      agent_id: agent.id,
      decision: 'deny',
    })
    onClose()
  }

  function sendClose() {
    connectionRef?.send({ type: 'close', agent_id: agent.id })
    onClose()
  }

  function copySessionId() {
    if (agent.session_id) {
      navigator.clipboard.writeText(agent.session_id).catch(() => {})
    }
    onClose()
  }

  function sendInput() {
    if (inputText.trim()) {
      connectionRef?.send({ type: 'input', agent_id: agent.id, text: inputText.trim() })
    }
    onClose()
  }

  const menuStyle: CSSProperties = {
    position: 'fixed',
    top,
    left,
    width: MENU_WIDTH,
    zIndex: 9999,
    background: 'var(--bg-soft)',
    border: '1px solid var(--border-light)',
    borderRadius: '6px',
    padding: '4px 0',
    boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
    fontFamily: 'inherit',
  }

  if (inputMode) {
    return (
      <div
        ref={menuRef}
        style={{ ...menuStyle, padding: '10px 12px', width: 240 }}
        onMouseDown={e => e.stopPropagation()}
      >
        <div style={{ fontSize: '11px', color: 'var(--fg-ghost)', marginBottom: '6px' }}>
          Send input to agent
        </div>
        <textarea
          autoFocus
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              sendInput()
            } else if (e.key === 'Escape') {
              onClose()
            }
          }}
          style={{
            width: '100%',
            minHeight: '60px',
            resize: 'vertical',
            background: 'var(--bg-main)',
            border: '1px solid var(--border-light)',
            borderRadius: '4px',
            color: 'var(--fg-main)',
            fontSize: '12px',
            fontFamily: 'inherit',
            padding: '6px 8px',
            boxSizing: 'border-box',
            outline: 'none',
          }}
          placeholder="Enter text (Enter to send, Shift+Enter for newline)"
        />
        <div style={{ display: 'flex', gap: '6px', marginTop: '8px', justifyContent: 'flex-end' }}>
          <button
            onClick={() => setInputMode(false)}
            style={{
              background: 'transparent',
              border: '1px solid var(--border-light)',
              color: 'var(--fg-ghost)',
              borderRadius: '4px',
              padding: '3px 10px',
              fontSize: '11px',
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Cancel
          </button>
          <button
            onClick={sendInput}
            disabled={!inputText.trim()}
            style={{
              background: inputText.trim() ? 'var(--accent)' : 'var(--bg-surface)',
              border: 'none',
              color: inputText.trim() ? 'var(--bg-hard)' : 'var(--fg-ghost)',
              borderRadius: '4px',
              padding: '3px 10px',
              fontSize: '11px',
              cursor: inputText.trim() ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit',
            }}
          >
            Send
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={menuRef}
      style={menuStyle}
      onMouseDown={e => e.stopPropagation()}
    >
      {/* Permission actions — only when waiting for permission */}
      {isWaitingPermission && (
        <>
          <MenuItem label="Accept Permission" onClick={sendAcceptPermission} />
          <MenuItem label="Deny Permission" danger onClick={sendDenyPermission} />
          <MenuDivider />
        </>
      )}

      {/* Send Input — only when waiting for input or running */}
      {(isWaitingInput || state === 'running') && (
        <MenuItem
          label="Send Input…"
          onClick={() => setInputMode(true)}
        />
      )}

      {/* Kill — only for active agents */}
      {isActive && (
        <MenuItem label="Kill Agent" danger onClick={sendKill} />
      )}

      {/* Close — only for finished agents */}
      {isFinished && (
        <MenuItem label="Close Agent" onClick={sendClose} />
      )}

      {/* Always available */}
      {(isActive || isFinished) && <MenuDivider />}

      {agent.session_id && (
        <MenuItem label="Copy Session ID" onClick={copySessionId} />
      )}
    </div>
  )
}
