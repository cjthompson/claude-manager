import { useState, useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Responsive, WidthProvider } from 'react-grid-layout'
import type { Layout } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import type { LayoutItem } from '../store/layout'
import { useLayoutStore } from '../store/layout'
import { registry } from '../registry/registry'
import { Widget } from './Widget'

const ResponsiveGridLayout = WidthProvider(Responsive)

type Edge = 'left' | 'right' | 'top' | 'bottom'

interface WidgetGridProps {
  items: LayoutItem[]
  tabId: string
  editorMode: boolean
  onLayoutChange: (items: LayoutItem[]) => void
}

interface EdgePickerProps {
  onSelect: (edge: Edge) => void
  onClose: () => void
}

function EdgePicker({ onSelect, onClose }: EdgePickerProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [onClose])

  const pickerStyle: CSSProperties = {
    position: 'absolute',
    top: '22px',
    right: '4px',
    background: 'var(--bg-surface)',
    border: '1px solid var(--border)',
    borderRadius: '4px',
    padding: '4px',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    zIndex: 100,
    minWidth: '80px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
  }

  const edgeBtnStyle: CSSProperties = {
    background: 'none',
    border: 'none',
    color: 'var(--fg)',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: '11px',
    padding: '3px 6px',
    textAlign: 'left',
    borderRadius: '3px',
    whiteSpace: 'nowrap',
  }

  const edges: { edge: Edge; label: string }[] = [
    { edge: 'left', label: 'Left' },
    { edge: 'right', label: 'Right' },
    { edge: 'top', label: 'Top' },
    { edge: 'bottom', label: 'Bottom' },
  ]

  return (
    <div ref={ref} style={pickerStyle}>
      {edges.map(({ edge, label }) => (
        <button
          key={edge}
          style={edgeBtnStyle}
          onMouseEnter={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'var(--bg-hard)'
          }}
          onMouseLeave={e => {
            ;(e.currentTarget as HTMLElement).style.background = 'none'
          }}
          onClick={e => {
            e.stopPropagation()
            onSelect(edge)
          }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export function WidgetGrid({ items, tabId, editorMode, onLayoutChange }: WidgetGridProps) {
  const layouts: Layout[] = items.map(item => {
    const def = registry.lookup(item.type)
    return {
      i: item.i,
      x: item.x,
      y: item.y,
      w: item.w,
      h: item.h,
      minW: def?.minW ?? 1,
      minH: def?.minH ?? 1,
    }
  })

  function handleLayoutChange(newLayout: Layout[]) {
    const updated: LayoutItem[] = items.map(item => {
      const rglItem = newLayout.find(l => l.i === item.i)
      if (!rglItem) return item
      return {
        ...item,
        x: rglItem.x,
        y: rglItem.y,
        w: rglItem.w,
        h: rglItem.h,
      }
    })
    onLayoutChange(updated)
  }

  const removeWidget = useLayoutStore(s => s.removeWidget)
  const pinToEdge = useLayoutStore(s => s.pinToEdge)

  const [openPickerFor, setOpenPickerFor] = useState<string | null>(null)

  const cellStyle: CSSProperties = {
    position: 'relative',
    height: '100%',
  }

  const dragHandleStyle: CSSProperties = {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '20px',
    background: 'var(--bg-surface)',
    borderBottom: '1px solid var(--border-light)',
    borderRadius: '6px 6px 0 0',
    cursor: 'grab',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  }

  const dragDotsStyle: CSSProperties = {
    color: 'var(--fg-ghost)',
    fontSize: '10px',
    letterSpacing: '3px',
    userSelect: 'none',
  }

  const removeBtnStyle: CSSProperties = {
    position: 'absolute',
    top: '2px',
    right: '4px',
    background: 'none',
    border: 'none',
    color: 'var(--red)',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: '13px',
    lineHeight: 1,
    padding: '0 2px',
    zIndex: 11,
    outline: 'none',
  }

  const pinBtnStyle: CSSProperties = {
    position: 'absolute',
    top: '2px',
    right: '22px',
    background: 'none',
    border: 'none',
    color: 'var(--fg-muted)',
    cursor: 'pointer',
    font: 'inherit',
    fontSize: '11px',
    lineHeight: 1,
    padding: '0 2px',
    zIndex: 11,
    outline: 'none',
  }

  const widgetContentStyle = (editMode: boolean): CSSProperties => ({
    position: 'absolute',
    top: editMode ? '20px' : '0',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  })

  return (
    <div style={{ flex: 1, overflowY: 'auto' }}>
      <ResponsiveGridLayout
        layouts={{ lg: layouts, md: layouts, sm: layouts, xs: layouts }}
        cols={{ lg: 6, md: 4, sm: 2, xs: 1 }}
        compactType="vertical"
        containerPadding={[8, 8]}
        margin={[6, 6]}
        isDraggable={editorMode}
        isResizable={editorMode}
        draggableHandle=".drag-handle"
        onLayoutChange={handleLayoutChange}
      >
        {items.map(item => (
          <div key={item.i} style={cellStyle}>
            {editorMode && (
              <div className="drag-handle" style={dragHandleStyle}>
                <span style={dragDotsStyle}>· · · · ·</span>
                <button
                  style={pinBtnStyle}
                  onClick={e => {
                    e.stopPropagation()
                    setOpenPickerFor(prev => (prev === item.i ? null : item.i))
                  }}
                  title="Pin to edge"
                >
                  📌
                </button>
                {openPickerFor === item.i && (
                  <EdgePicker
                    onSelect={edge => {
                      pinToEdge(tabId, item.i, edge)
                      setOpenPickerFor(null)
                    }}
                    onClose={() => setOpenPickerFor(null)}
                  />
                )}
                <button
                  style={removeBtnStyle}
                  onClick={() => removeWidget(tabId, item.i)}
                  title="Remove widget"
                >
                  ×
                </button>
              </div>
            )}
            <div style={widgetContentStyle(editorMode)}>
              <Widget instanceId={item.i} type={item.type} config={item.config} />
            </div>
          </div>
        ))}
      </ResponsiveGridLayout>
    </div>
  )
}
