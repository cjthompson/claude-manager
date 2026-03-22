import { useState, useEffect, useRef, type CSSProperties } from 'react'
import type { Tab } from '../store/layout'
import { useLayoutStore } from '../store/layout'

interface TabsProps {
  tabs: Tab[]
  activeTab: string
  onSwitch: (id: string) => void
  onAdd: () => void
}

interface ContextMenuState {
  tabId: string
  x: number
  y: number
}

export function Tabs({ tabs, activeTab, onSwitch, onAdd }: TabsProps) {
  const renameTab = useLayoutStore(s => s.renameTab)
  const removeTab = useLayoutStore(s => s.removeTab)

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Close menu on outside click or Escape
  useEffect(() => {
    if (!contextMenu) return

    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null)
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setContextMenu(null)
    }

    document.addEventListener('mousedown', handleClick)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClick)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [contextMenu])

  function handleContextMenu(e: React.MouseEvent, tabId: string) {
    e.preventDefault()
    setContextMenu({ tabId, x: e.clientX, y: e.clientY })
  }

  function handleRename() {
    if (!contextMenu) return
    const tab = tabs.find(t => t.id === contextMenu.tabId)
    if (!tab) return
    setContextMenu(null)
    const newName = window.prompt('Rename tab:', tab.name)
    if (newName && newName.trim() && newName.trim() !== tab.name) {
      renameTab(tab.id, newName.trim())
    }
  }

  function handleDelete() {
    if (!contextMenu) return
    const tab = tabs.find(t => t.id === contextMenu.tabId)
    if (!tab) return
    setContextMenu(null)
    if (tabs.length <= 1) return
    if (tab.items.length > 0) {
      const ok = window.confirm(`Delete tab "${tab.name}"? It contains ${tab.items.length} widget(s).`)
      if (!ok) return
    }
    removeTab(tab.id)
  }

  const containerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'stretch',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
  }

  const tabButtonStyle = (isActive: boolean): CSSProperties => ({
    padding: '8px 16px',
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
    color: isActive ? 'var(--accent)' : 'var(--fg-ghost)',
    font: 'inherit',
    fontSize: 'inherit',
    outline: 'none',
  })

  const addButtonStyle: CSSProperties = {
    padding: '8px 12px',
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    color: 'var(--fg-ghost)',
    font: 'inherit',
    fontSize: 'inherit',
    outline: 'none',
    marginLeft: 'auto',
  }

  const menuStyle: CSSProperties = {
    position: 'fixed',
    top: contextMenu?.y ?? 0,
    left: contextMenu?.x ?? 0,
    zIndex: 1000,
    background: 'var(--bg-surface)',
    border: '1px solid var(--border)',
    borderRadius: '4px',
    boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
    minWidth: '140px',
    overflow: 'hidden',
  }

  const menuItemStyle: CSSProperties = {
    display: 'block',
    width: '100%',
    padding: '8px 14px',
    background: 'none',
    border: 'none',
    color: 'var(--fg-main)',
    font: 'inherit',
    fontSize: 'inherit',
    textAlign: 'left',
    cursor: 'pointer',
  }

  const menuItemDangerStyle: CSSProperties = {
    ...menuItemStyle,
    color: 'var(--error, #e05252)',
  }

  const contextTabId = contextMenu?.tabId
  const isLastTab = tabs.length <= 1

  return (
    <>
      <div style={containerStyle}>
        {tabs.map(tab => (
          <button
            key={tab.id}
            style={tabButtonStyle(tab.id === activeTab)}
            onClick={() => onSwitch(tab.id)}
            onContextMenu={e => handleContextMenu(e, tab.id)}
          >
            {tab.name}
          </button>
        ))}
        <button style={addButtonStyle} onClick={onAdd}>
          +
        </button>
      </div>

      {contextMenu && (
        <div ref={menuRef} style={menuStyle}>
          <button
            style={menuItemStyle}
            onClick={handleRename}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'var(--bg-hover, rgba(255,255,255,0.07))' }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'none' }}
          >
            Rename
          </button>
          <button
            style={isLastTab ? { ...menuItemDangerStyle, opacity: 0.4, cursor: 'not-allowed' } : menuItemDangerStyle}
            onClick={isLastTab ? undefined : handleDelete}
            disabled={isLastTab}
            title={isLastTab ? 'Cannot delete the last tab' : undefined}
            onMouseEnter={e => {
              if (!isLastTab) (e.currentTarget as HTMLButtonElement).style.background = 'var(--bg-hover, rgba(255,255,255,0.07))'
            }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'none' }}
          >
            Delete
          </button>
        </div>
      )}
    </>
  )
}
