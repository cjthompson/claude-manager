import type { CSSProperties } from 'react'
import { registry } from '../registry/registry'

interface WidgetProps {
  instanceId: string
  type: string
  config: unknown
}

export function Widget({ instanceId, type, config }: WidgetProps) {
  const wrapperStyle: CSSProperties = {
    height: '100%',
    overflow: 'hidden',
    background: 'var(--bg-main)',
    borderRadius: '6px',
    border: '1px solid var(--border)',
  }

  const def = registry.lookup(type)

  if (!def) {
    return (
      <div style={{ ...wrapperStyle, padding: '8px', color: 'var(--red)', fontSize: '11px' }}>
        Unknown widget: {type}
      </div>
    )
  }

  const Component = def.component
  return (
    <div style={wrapperStyle}>
      <Component instanceId={instanceId} config={config} />
    </div>
  )
}
