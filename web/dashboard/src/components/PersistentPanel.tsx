import type { CSSProperties, ReactNode } from 'react'

interface PersistentPanelProps {
  edge: 'left' | 'right' | 'top' | 'bottom'
  size: number
  children: ReactNode
}

export function PersistentPanel({ edge, size, children }: PersistentPanelProps) {
  const isHorizontal = edge === 'left' || edge === 'right'

  const style: CSSProperties = {
    flexShrink: 0,
    overflowY: 'auto',
    background: 'var(--bg-hard)',
    ...(isHorizontal
      ? {
          width: `${size}px`,
          height: '100%',
          borderRight: edge === 'left' ? '1px solid var(--border)' : undefined,
          borderLeft: edge === 'right' ? '1px solid var(--border)' : undefined,
        }
      : {
          height: `${size}px`,
          width: '100%',
          borderBottom: edge === 'top' ? '1px solid var(--border)' : undefined,
          borderTop: edge === 'bottom' ? '1px solid var(--border)' : undefined,
        }),
  }

  return <div style={style}>{children}</div>
}
