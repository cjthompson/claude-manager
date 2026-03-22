import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useLayoutStore } from '../store/layout'

interface PersistentPanelProps {
  id: string
  edge: 'left' | 'right' | 'top' | 'bottom'
  size: number
  minSize?: number
  maxSize?: number
  children: ReactNode
  editorMode?: boolean
}

const DEFAULT_MIN_SIZE = 100
const DEFAULT_MAX_SIZE_FRACTION = 0.5

export function PersistentPanel({
  id,
  edge,
  size,
  minSize = DEFAULT_MIN_SIZE,
  maxSize,
  children,
  editorMode = false,
}: PersistentPanelProps) {
  const isHorizontal = edge === 'left' || edge === 'right'
  const updatePanelSize = useLayoutStore(s => s.updatePanelSize)
  const unpinFromEdge = useLayoutStore(s => s.unpinFromEdge)
  const activeTab = useLayoutStore(s => s.activeTab)

  const [localSize, setLocalSize] = useState(size)
  const dragging = useRef(false)
  const startPos = useRef(0)
  const startSize = useRef(0)

  // Keep local size in sync when the store pushes a new value (e.g. loadLayout)
  useEffect(() => {
    if (!dragging.current) {
      setLocalSize(size)
    }
  }, [size])

  const resolvedMaxSize =
    maxSize ??
    (isHorizontal
      ? window.innerWidth * DEFAULT_MAX_SIZE_FRACTION
      : window.innerHeight * DEFAULT_MAX_SIZE_FRACTION)

  const clamp = useCallback(
    (value: number) => Math.min(resolvedMaxSize, Math.max(minSize, value)),
    [minSize, resolvedMaxSize],
  )

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      dragging.current = true
      startPos.current = isHorizontal ? e.clientX : e.clientY
      startSize.current = localSize

      const onMouseMove = (ev: MouseEvent) => {
        if (!dragging.current) return
        const delta = isHorizontal
          ? ev.clientX - startPos.current
          : ev.clientY - startPos.current
        // For right/bottom panels the handle is on the near edge, so dragging
        // inward shrinks. Flip the delta for those edges.
        const sign = edge === 'right' || edge === 'bottom' ? -1 : 1
        setLocalSize(clamp(startSize.current + sign * delta))
      }

      const onMouseUp = (ev: MouseEvent) => {
        if (!dragging.current) return
        dragging.current = false
        const delta = isHorizontal
          ? ev.clientX - startPos.current
          : ev.clientY - startPos.current
        const sign = edge === 'right' || edge === 'bottom' ? -1 : 1
        const finalSize = clamp(startSize.current + sign * delta)
        setLocalSize(finalSize)
        updatePanelSize(id, finalSize)
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
      }

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
    },
    [id, edge, isHorizontal, localSize, clamp, updatePanelSize],
  )

  const panelStyle: CSSProperties = {
    position: 'relative',
    flexShrink: 0,
    overflowY: 'auto',
    background: 'var(--bg-hard)',
    ...(isHorizontal
      ? {
          width: `${localSize}px`,
          height: '100%',
          borderRight: edge === 'left' ? '1px solid var(--border)' : undefined,
          borderLeft: edge === 'right' ? '1px solid var(--border)' : undefined,
        }
      : {
          height: `${localSize}px`,
          width: '100%',
          borderBottom: edge === 'top' ? '1px solid var(--border)' : undefined,
          borderTop: edge === 'bottom' ? '1px solid var(--border)' : undefined,
        }),
  }

  // Position the handle on the inner edge of the panel.
  const handleStyle: CSSProperties = {
    position: 'absolute',
    zIndex: 10,
    cursor: isHorizontal ? 'col-resize' : 'row-resize',
    background: 'transparent',
    transition: 'background 150ms',
    ...(isHorizontal
      ? {
          top: 0,
          bottom: 0,
          width: '5px',
          ...(edge === 'left' ? { right: 0 } : { left: 0 }),
        }
      : {
          left: 0,
          right: 0,
          height: '5px',
          ...(edge === 'top' ? { bottom: 0 } : { top: 0 }),
        }),
  }

  const unpinBtnStyle: CSSProperties = {
    position: 'absolute',
    top: '4px',
    right: '4px',
    background: 'none',
    border: 'none',
    color: 'var(--fg-muted)',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: '11px',
    lineHeight: 1,
    padding: '2px 4px',
    zIndex: 20,
    outline: 'none',
    borderRadius: '3px',
  }

  return (
    <div style={panelStyle}>
      {editorMode && (
        <button
          style={unpinBtnStyle}
          onClick={() => unpinFromEdge(id, activeTab)}
          title="Unpin to grid"
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'var(--bg-surface)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'none'
          }}
        >
          ↩
        </button>
      )}
      {children}
      <div
        style={handleStyle}
        onMouseDown={onMouseDown}
        onMouseEnter={e => {
          ;(e.currentTarget as HTMLElement).style.background =
            'color-mix(in srgb, var(--accent, #4f9eff) 30%, transparent)'
        }}
        onMouseLeave={e => {
          ;(e.currentTarget as HTMLElement).style.background = 'transparent'
        }}
        aria-hidden="true"
      />
    </div>
  )
}
