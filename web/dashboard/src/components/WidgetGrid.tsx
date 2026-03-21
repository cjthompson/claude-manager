import { Responsive, WidthProvider } from 'react-grid-layout'
import type { Layout } from 'react-grid-layout'
import 'react-grid-layout/css/styles.css'
import 'react-resizable/css/styles.css'
import type { LayoutItem } from '../store/layout'
import { registry } from '../registry/registry'
import { Widget } from './Widget'

const ResponsiveGridLayout = WidthProvider(Responsive)

interface WidgetGridProps {
  items: LayoutItem[]
  editorMode: boolean
  onLayoutChange: (items: LayoutItem[]) => void
}

export function WidgetGrid({ items, editorMode, onLayoutChange }: WidgetGridProps) {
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
        onLayoutChange={handleLayoutChange}
      >
        {items.map(item => (
          <div key={item.i}>
            <Widget instanceId={item.i} type={item.type} config={item.config} />
          </div>
        ))}
      </ResponsiveGridLayout>
    </div>
  )
}
