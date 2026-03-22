import type { CSSProperties } from 'react'
import { registry } from '../registry/registry'
import { useLayoutStore } from '../store/layout'

interface WidgetPickerProps {
  tabId: string
}

export function WidgetPicker({ tabId }: WidgetPickerProps) {
  const addWidget = useLayoutStore(s => s.addWidget)
  const widgetDefs = registry.listAll()

  const selectStyle: CSSProperties = {
    background: 'var(--bg-hard)',
    color: 'var(--fg-main)',
    border: '1px solid var(--border-light)',
    borderRadius: '4px',
    padding: '4px 8px',
    font: 'inherit',
    fontSize: 'inherit',
    cursor: 'pointer',
    outline: 'none',
  }

  function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const type = e.target.value
    if (!type) return
    const def = registry.lookup(type)
    if (!def) return
    addWidget(tabId, { type, config: def.defaultConfig })
    e.target.value = ''
  }

  return (
    <select style={selectStyle} defaultValue="" onChange={handleChange}>
      <option value="" disabled>
        Add widget…
      </option>
      {widgetDefs.map(def => (
        <option key={def.type} value={def.type}>
          {def.name}
        </option>
      ))}
    </select>
  )
}
