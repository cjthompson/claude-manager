import { Component, useEffect } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { registry } from '../registry/registry'
import { useWidgetStore } from '../store/widgets'

interface WidgetProps {
  instanceId: string
  type: string
  config: unknown
}

interface ErrorBoundaryProps {
  children: ReactNode
  instanceId: string
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

class WidgetErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  render() {
    if (this.state.hasError) {
      const fallbackStyle: CSSProperties = {
        height: '100%',
        padding: '10px',
        color: 'var(--red)',
        fontSize: '11px',
        overflow: 'auto',
      }
      return (
        <div style={fallbackStyle}>
          <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Widget error ({this.props.instanceId})</div>
          <div style={{ color: 'var(--fg-muted)', fontFamily: 'monospace' }}>
            {this.state.error?.message ?? 'Unknown error'}
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export function Widget({ instanceId, type, config }: WidgetProps) {
  const createInstance = useWidgetStore(s => s.createInstance)

  useEffect(() => {
    createInstance(instanceId, type, registry)
  }, [instanceId, type, createInstance])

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

  const WidgetComponent = def.component
  return (
    <div style={wrapperStyle}>
      <WidgetErrorBoundary instanceId={instanceId}>
        <WidgetComponent instanceId={instanceId} config={config} />
      </WidgetErrorBoundary>
    </div>
  )
}
