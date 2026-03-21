import { describe, it, expect, beforeEach } from 'vitest'
import { useLayoutStore, defaultLayout } from './layout'

describe('layoutStore', () => {
  beforeEach(() => {
    useLayoutStore.setState(defaultLayout())
  })

  it('initializes with default layout', () => {
    const state = useLayoutStore.getState()
    expect(state.tabs.length).toBeGreaterThan(0)
    expect(state.panels.length).toBeGreaterThan(0)
    expect(state.activeTab).toBe(state.tabs[0].id)
  })

  it('switches active tab', () => {
    useLayoutStore.getState().addTab('Test', 'test-tab')
    useLayoutStore.getState().setActiveTab('test-tab')
    expect(useLayoutStore.getState().activeTab).toBe('test-tab')
  })

  it('adds a new tab', () => {
    const before = useLayoutStore.getState().tabs.length
    useLayoutStore.getState().addTab('New Tab')
    expect(useLayoutStore.getState().tabs.length).toBe(before + 1)
  })

  it('removes a tab', () => {
    useLayoutStore.getState().addTab('Temp', 'temp-id')
    const before = useLayoutStore.getState().tabs.length
    useLayoutStore.getState().removeTab('temp-id')
    expect(useLayoutStore.getState().tabs.length).toBe(before - 1)
  })

  it('switches activeTab when active tab is removed', () => {
    useLayoutStore.getState().addTab('Temp', 'temp-id')
    useLayoutStore.getState().setActiveTab('temp-id')
    useLayoutStore.getState().removeTab('temp-id')
    const state = useLayoutStore.getState()
    expect(state.activeTab).toBe(state.tabs[0].id)
  })

  it('adds widget to a tab', () => {
    const tabId = useLayoutStore.getState().tabs[0].id
    useLayoutStore.getState().addWidget(tabId, { type: 'costs', config: {} })
    const tab = useLayoutStore.getState().tabs.find(t => t.id === tabId)!
    expect(tab.items.some(i => i.type === 'costs')).toBe(true)
  })

  it('removes widget from a tab', () => {
    const tabId = useLayoutStore.getState().tabs[0].id
    useLayoutStore.getState().addWidget(tabId, { type: 'costs', config: {} })
    const tab = useLayoutStore.getState().tabs.find(t => t.id === tabId)!
    const widgetId = tab.items.find(i => i.type === 'costs')!.i
    useLayoutStore.getState().removeWidget(tabId, widgetId)
    const updated = useLayoutStore.getState().tabs.find(t => t.id === tabId)!
    expect(updated.items.some(i => i.i === widgetId)).toBe(false)
  })

  it('toggles editor mode', () => {
    expect(useLayoutStore.getState().editorMode).toBe(false)
    useLayoutStore.getState().toggleEditorMode()
    expect(useLayoutStore.getState().editorMode).toBe(true)
    useLayoutStore.getState().toggleEditorMode()
    expect(useLayoutStore.getState().editorMode).toBe(false)
  })

  it('updates grid layout for a tab', () => {
    const tabId = useLayoutStore.getState().tabs[0].id
    const items = useLayoutStore.getState().tabs[0].items
    const updated = items.map(item => ({ ...item, x: item.x + 1 }))
    useLayoutStore.getState().updateGridLayout(tabId, updated)
    const tab = useLayoutStore.getState().tabs.find(t => t.id === tabId)!
    expect(tab.items[0].x).toBe(items[0].x + 1)
  })

  it('default layout has Overview tab with 4 widgets', () => {
    const state = useLayoutStore.getState()
    const overview = state.tabs[0]
    expect(overview.name).toBe('Overview')
    expect(overview.items.length).toBe(4)
  })

  it('default layout has left panel (agent-list) and bottom panel (status-bar)', () => {
    const state = useLayoutStore.getState()
    const left = state.panels.find(p => p.edge === 'left')
    const bottom = state.panels.find(p => p.edge === 'bottom')
    expect(left?.type).toBe('agent-list')
    expect(left?.size).toBe(230)
    expect(bottom?.type).toBe('status-bar')
    expect(bottom?.size).toBe(30)
  })

  it('replaces layout via loadLayout', () => {
    const custom = {
      activeTab: 'custom',
      tabs: [{ id: 'custom', name: 'Custom', items: [] }],
      panels: [],
    }
    useLayoutStore.getState().loadLayout(custom)
    expect(useLayoutStore.getState().activeTab).toBe('custom')
    expect(useLayoutStore.getState().tabs.length).toBe(1)
  })
})
