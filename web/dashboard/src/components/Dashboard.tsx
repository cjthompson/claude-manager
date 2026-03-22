import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { useLayoutStore } from '../store/layout'
import { connectionRef } from '../App'
import { PersistentPanel } from './PersistentPanel'
import { Tabs } from './Tabs'
import { WidgetGrid } from './WidgetGrid'
import { Widget } from './Widget'
import { EditorToolbar } from '../editor/EditorToolbar'

export function Dashboard() {
  const { tabs, activeTab, panels, editorMode, setActiveTab, addTab, updateGridLayout, toggleEditorMode } =
    useLayoutStore()

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey && e.key === 'e') {
        e.preventDefault()
        toggleEditorMode()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleEditorMode])

  const prevEditorMode = useRef(editorMode)
  useEffect(() => {
    if (prevEditorMode.current && !editorMode) {
      // Editor mode just exited — save layout to daemon
      const layout = useLayoutStore.getState().getLayout()
      connectionRef?.send({ type: 'save_layout', layout })
    }
    prevEditorMode.current = editorMode
  }, [editorMode])

  const activeTabData = tabs.find(t => t.id === activeTab)

  const leftPanels = panels.filter(p => p.edge === 'left')
  const rightPanels = panels.filter(p => p.edge === 'right')
  const topPanels = panels.filter(p => p.edge === 'top')
  const bottomPanels = panels.filter(p => p.edge === 'bottom')

  const outerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'row',
    height: '100vh',
    overflow: 'hidden',
  }

  const centerStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    overflow: 'hidden',
  }

  const gridAreaStyle: CSSProperties = {
    flex: 1,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  }

  function handleAddTab() {
    const name = `Tab ${tabs.length + 1}`
    addTab(name)
  }

  return (
    <div style={outerStyle}>
      {leftPanels.map(panel => (
        <PersistentPanel key={panel.id} edge={panel.edge} size={panel.size}>
          <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
        </PersistentPanel>
      ))}

      <div style={centerStyle}>
        {topPanels.map(panel => (
          <PersistentPanel key={panel.id} edge={panel.edge} size={panel.size}>
            <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
          </PersistentPanel>
        ))}

        <Tabs
          tabs={tabs}
          activeTab={activeTab}
          onSwitch={setActiveTab}
          onAdd={handleAddTab}
        />

        {editorMode && <EditorToolbar />}

        <div style={gridAreaStyle}>
          {activeTabData && (
            <WidgetGrid
              items={activeTabData.items}
              tabId={activeTab}
              editorMode={editorMode}
              onLayoutChange={items => updateGridLayout(activeTab, items)}
            />
          )}
        </div>

        {bottomPanels.map(panel => (
          <PersistentPanel key={panel.id} edge={panel.edge} size={panel.size}>
            <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
          </PersistentPanel>
        ))}
      </div>

      {rightPanels.map(panel => (
        <PersistentPanel key={panel.id} edge={panel.edge} size={panel.size}>
          <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
        </PersistentPanel>
      ))}
    </div>
  )
}
