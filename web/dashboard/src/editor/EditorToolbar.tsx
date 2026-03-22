import type { CSSProperties } from 'react'
import { useLayoutStore } from '../store/layout'
import { WidgetPicker } from './WidgetPicker'

export function EditorToolbar() {
  const { activeTab, toggleEditorMode } = useLayoutStore(s => ({
    activeTab: s.activeTab,
    toggleEditorMode: s.toggleEditorMode,
  }))

  const toolbarStyle: CSSProperties = {
    position: 'fixed',
    top: '48px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 100,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 12px',
    background: 'var(--bg-surface)',
    border: '1px solid var(--accent)',
    borderRadius: '6px',
    boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
  }

  const labelStyle: CSSProperties = {
    color: 'var(--accent)',
    fontSize: '10px',
    letterSpacing: '1px',
    textTransform: 'uppercase',
    fontWeight: 'bold',
    marginRight: '4px',
  }

  const doneButtonStyle: CSSProperties = {
    background: 'var(--accent)',
    color: 'var(--bg-hard)',
    border: 'none',
    borderRadius: '4px',
    padding: '4px 12px',
    font: 'inherit',
    fontSize: 'inherit',
    fontWeight: 'bold',
    cursor: 'pointer',
    outline: 'none',
  }

  return (
    <div style={toolbarStyle}>
      <span style={labelStyle}>Edit Layout</span>
      <WidgetPicker tabId={activeTab} />
      <button style={doneButtonStyle} onClick={toggleEditorMode}>
        Done
      </button>
    </div>
  )
}
