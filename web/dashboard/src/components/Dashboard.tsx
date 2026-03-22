import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { useLayoutStore } from '../store/layout'
import { useAgentStore } from '../store/agents'
import { connectionRef, storageAdapterRef } from '../App'
import { PersistentPanel } from './PersistentPanel'
import { Tabs } from './Tabs'
import { WidgetGrid } from './WidgetGrid'
import { Widget } from './Widget'
import { EditorToolbar } from '../editor/EditorToolbar'

function isTextInputFocused(): boolean {
  const el = document.activeElement
  if (!el) return false
  const tag = el.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if ((el as HTMLElement).isContentEditable) return true
  return false
}

export function Dashboard() {
  const { tabs, activeTab, panels, editorMode, setActiveTab, addTab, removeTab, updateGridLayout, toggleEditorMode } =
    useLayoutStore()
  const { selectedAgentId, agents } = useAgentStore()

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Ctrl+E — toggle editor mode (works even in text inputs)
      if (e.ctrlKey && e.key === 'e') {
        e.preventDefault()
        toggleEditorMode()
        return
      }

      // Ctrl+N — new tab
      if (e.ctrlKey && e.key === 'n') {
        e.preventDefault()
        const { tabs: currentTabs } = useLayoutStore.getState()
        addTab(`Tab ${currentTabs.length + 1}`)
        return
      }

      // Ctrl+W — close current tab (only if more than one tab exists)
      if (e.ctrlKey && e.key === 'w') {
        e.preventDefault()
        const { tabs: currentTabs, activeTab: currentActive } = useLayoutStore.getState()
        if (currentTabs.length <= 1) return
        const currentTabData = currentTabs.find(t => t.id === currentActive)
        if (currentTabData && currentTabData.items.length > 0) {
          if (!window.confirm(`Close tab "${currentTabData.name}"? It has ${currentTabData.items.length} widget(s).`)) return
        }
        removeTab(currentActive)
        return
      }

      // Ctrl+Tab — cycle to next tab
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault()
        const { tabs: currentTabs, activeTab: currentActive } = useLayoutStore.getState()
        if (currentTabs.length < 2) return
        const idx = currentTabs.findIndex(t => t.id === currentActive)
        const nextIdx = (idx + 1) % currentTabs.length
        setActiveTab(currentTabs[nextIdx].id)
        return
      }

      // Guard remaining shortcuts from text inputs
      if (isTextInputFocused()) return

      // Tab — cycle to next tab (when not in text input)
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const { tabs: currentTabs, activeTab: currentActive } = useLayoutStore.getState()
        if (currentTabs.length < 2) return
        const idx = currentTabs.findIndex(t => t.id === currentActive)
        const nextIdx = (idx + 1) % currentTabs.length
        setActiveTab(currentTabs[nextIdx].id)
        return
      }

      // n — spawn new agent
      if (e.key === 'n' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const prompt = window.prompt('Spawn agent — enter prompt:')
        if (!prompt || !prompt.trim()) return
        connectionRef?.send({ type: 'spawn', prompt: prompt.trim() })
        return
      }

      // i — send input to selected agent (only if waiting_input)
      if (e.key === 'i' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!selectedAgentId) return
        const agent = useAgentStore.getState().agents.get(selectedAgentId)
        if (!agent || agent.state !== 'waiting_input') return
        e.preventDefault()
        const text = window.prompt(`Send input to agent ${selectedAgentId}:`)
        if (!text || !text.trim()) return
        connectionRef?.send({ type: 'input', agent_id: selectedAgentId, text: text.trim() })
        return
      }

      // a — accept permission for selected agent (only if waiting_permission)
      if (e.key === 'a' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!selectedAgentId) return
        const agent = useAgentStore.getState().agents.get(selectedAgentId)
        if (!agent || agent.state !== 'waiting_permission') return
        e.preventDefault()
        connectionRef?.send({ type: 'permission_response', agent_id: selectedAgentId, decision: 'accept' })
        return
      }

      // d — deny permission for selected agent (only if waiting_permission)
      if (e.key === 'd' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!selectedAgentId) return
        const agent = useAgentStore.getState().agents.get(selectedAgentId)
        if (!agent || agent.state !== 'waiting_permission') return
        e.preventDefault()
        connectionRef?.send({ type: 'permission_response', agent_id: selectedAgentId, decision: 'deny' })
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleEditorMode, addTab, removeTab, setActiveTab, selectedAgentId, agents])

  const prevEditorMode = useRef(editorMode)
  useEffect(() => {
    if (prevEditorMode.current && !editorMode) {
      // Editor mode just exited — save layout to daemon
      const layout = useLayoutStore.getState().getLayout()
      storageAdapterRef?.saveLayout(layout)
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
        <PersistentPanel key={panel.id} id={panel.id} edge={panel.edge} size={panel.size} minSize={panel.minSize} maxSize={panel.maxSize} editorMode={editorMode}>
          <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
        </PersistentPanel>
      ))}

      <div style={centerStyle}>
        {topPanels.map(panel => (
          <PersistentPanel key={panel.id} id={panel.id} edge={panel.edge} size={panel.size} minSize={panel.minSize} maxSize={panel.maxSize} editorMode={editorMode}>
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
          <PersistentPanel key={panel.id} id={panel.id} edge={panel.edge} size={panel.size} minSize={panel.minSize} maxSize={panel.maxSize} editorMode={editorMode}>
            <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
          </PersistentPanel>
        ))}
      </div>

      {rightPanels.map(panel => (
        <PersistentPanel key={panel.id} id={panel.id} edge={panel.edge} size={panel.size} minSize={panel.minSize} maxSize={panel.maxSize} editorMode={editorMode}>
          <Widget instanceId={panel.id} type={panel.type} config={panel.config} />
        </PersistentPanel>
      ))}
    </div>
  )
}
