import type { CSSProperties } from 'react'
import type { Tab } from '../store/layout'

interface TabsProps {
  tabs: Tab[]
  activeTab: string
  onSwitch: (id: string) => void
  onAdd: () => void
}

export function Tabs({ tabs, activeTab, onSwitch, onAdd }: TabsProps) {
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

  return (
    <div style={containerStyle}>
      {tabs.map(tab => (
        <button
          key={tab.id}
          style={tabButtonStyle(tab.id === activeTab)}
          onClick={() => onSwitch(tab.id)}
        >
          {tab.name}
        </button>
      ))}
      <button style={addButtonStyle} onClick={onAdd}>
        +
      </button>
    </div>
  )
}
