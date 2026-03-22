import { create } from 'zustand'

export interface LayoutItem {
  i: string
  type: string
  x: number
  y: number
  w: number
  h: number
  config: unknown
}

export interface Tab {
  id: string
  name: string
  items: LayoutItem[]
}

export interface PersistentPanel {
  id: string
  type: string
  edge: 'top' | 'bottom' | 'left' | 'right'
  size: number
  minSize?: number
  maxSize?: number
  config: unknown
}

export interface DashboardLayout {
  activeTab: string
  tabs: Tab[]
  panels: PersistentPanel[]
}

export interface WidgetInstanceRef {
  id: string
  type: string
}

interface LayoutStoreState extends DashboardLayout {
  editorMode: boolean
  setActiveTab: (tabId: string) => void
  addTab: (name: string, id?: string) => void
  removeTab: (tabId: string) => void
  renameTab: (tabId: string, name: string) => void
  addWidget: (tabId: string, widget: { type: string; config: unknown }) => void
  removeWidget: (tabId: string, widgetId: string) => void
  toggleEditorMode: () => void
  updateGridLayout: (tabId: string, items: LayoutItem[]) => void
  updatePanelSize: (panelId: string, size: number) => void
  loadLayout: (layout: DashboardLayout) => void
  getLayout: () => DashboardLayout
  allWidgetInstances: () => WidgetInstanceRef[]
  pinToEdge: (tabId: string, widgetId: string, edge: 'left' | 'right' | 'top' | 'bottom') => void
  unpinFromEdge: (panelId: string, tabId: string) => void
}

let idCounter = 0
function genId(): string {
  return `w-${Date.now()}-${++idCounter}`
}

export function defaultLayout(): LayoutStoreState & { editorMode: boolean } {
  return {
    activeTab: 'overview',
    tabs: [
      {
        id: 'overview',
        name: 'Overview',
        items: [
          { i: 'default-output', type: 'agent-output', x: 0, y: 0, w: 3, h: 6, config: { agentId: 'selected' } },
          { i: 'default-qa', type: 'qa', x: 3, y: 0, w: 3, h: 6, config: {} },
          { i: 'default-activity', type: 'activity-feed', x: 0, y: 6, w: 3, h: 6, config: {} },
          { i: 'default-costs', type: 'costs', x: 3, y: 6, w: 3, h: 6, config: {} },
        ],
      },
    ],
    panels: [
      { id: 'panel-left', type: 'agent-list', edge: 'left', size: 230, minSize: 150, maxSize: 400, config: {} },
      { id: 'panel-bottom', type: 'status-bar', edge: 'bottom', size: 30, config: {} },
    ],
    editorMode: false,
  } as any
}

export const useLayoutStore = create<LayoutStoreState>((set, get) => ({
  ...defaultLayout(),

  setActiveTab: (tabId: string) => set({ activeTab: tabId }),

  addTab: (name: string, id?: string) => {
    const tabId = id ?? genId()
    set(state => ({
      tabs: [...state.tabs, { id: tabId, name, items: [] }],
    }))
  },

  removeTab: (tabId: string) => {
    set(state => {
      const tabs = state.tabs.filter(t => t.id !== tabId)
      const activeTab = state.activeTab === tabId
        ? (tabs[0]?.id ?? '')
        : state.activeTab
      return { tabs, activeTab }
    })
  },

  renameTab: (tabId: string, name: string) => {
    set(state => ({
      tabs: state.tabs.map(tab => tab.id === tabId ? { ...tab, name } : tab),
    }))
  },

  addWidget: (tabId: string, widget: { type: string; config: unknown }) => {
    set(state => ({
      tabs: state.tabs.map(tab => {
        if (tab.id !== tabId) return tab
        const maxY = tab.items.reduce((max, item) => Math.max(max, item.y + item.h), 0)
        const newItem: LayoutItem = {
          i: genId(),
          type: widget.type,
          x: 0,
          y: maxY,
          w: 3,
          h: 4,
          config: widget.config,
        }
        return { ...tab, items: [...tab.items, newItem] }
      }),
    }))
  },

  removeWidget: (tabId: string, widgetId: string) => {
    set(state => ({
      tabs: state.tabs.map(tab => {
        if (tab.id !== tabId) return tab
        return { ...tab, items: tab.items.filter(item => item.i !== widgetId) }
      }),
    }))
  },

  toggleEditorMode: () => set(state => ({ editorMode: !state.editorMode })),

  updateGridLayout: (tabId: string, items: LayoutItem[]) => {
    set(state => ({
      tabs: state.tabs.map(tab => {
        if (tab.id !== tabId) return tab
        return { ...tab, items }
      }),
    }))
  },

  updatePanelSize: (panelId: string, size: number) => {
    set(state => ({
      panels: state.panels.map(panel => {
        if (panel.id !== panelId) return panel
        return { ...panel, size }
      }),
    }))
  },

  loadLayout: (layout: DashboardLayout) => {
    set({
      activeTab: layout.activeTab,
      tabs: layout.tabs,
      panels: layout.panels,
    })
  },

  getLayout: (): DashboardLayout => {
    const { activeTab, tabs, panels } = get()
    return { activeTab, tabs, panels }
  },

  allWidgetInstances: (): WidgetInstanceRef[] => {
    const { tabs, panels } = get()
    const refs: WidgetInstanceRef[] = []
    for (const tab of tabs) {
      for (const item of tab.items) {
        refs.push({ id: item.i, type: item.type })
      }
    }
    for (const panel of panels) {
      refs.push({ id: panel.id, type: panel.type })
    }
    return refs
  },

  pinToEdge: (tabId: string, widgetId: string, edge: 'left' | 'right' | 'top' | 'bottom') => {
    set(state => {
      const tab = state.tabs.find(t => t.id === tabId)
      if (!tab) return state
      const item = tab.items.find(i => i.i === widgetId)
      if (!item) return state
      const defaultSize = edge === 'left' || edge === 'right' ? 230 : 200
      const newPanel: PersistentPanel = {
        id: `panel-${Date.now()}`,
        type: item.type,
        edge,
        size: defaultSize,
        config: item.config,
      }
      return {
        tabs: state.tabs.map(t =>
          t.id === tabId ? { ...t, items: t.items.filter(i => i.i !== widgetId) } : t,
        ),
        panels: [...state.panels, newPanel],
      }
    })
  },

  unpinFromEdge: (panelId: string, tabId: string) => {
    set(state => {
      const panel = state.panels.find(p => p.id === panelId)
      if (!panel) return state
      const targetTab = state.tabs.find(t => t.id === tabId) ?? state.tabs[0]
      if (!targetTab) return state
      const maxY = targetTab.items.reduce((max, item) => Math.max(max, item.y + item.h), 0)
      const newItem: LayoutItem = {
        i: genId(),
        type: panel.type,
        x: 0,
        y: maxY,
        w: 3,
        h: 4,
        config: panel.config,
      }
      return {
        panels: state.panels.filter(p => p.id !== panelId),
        tabs: state.tabs.map(t =>
          t.id === targetTab.id ? { ...t, items: [...t.items, newItem] } : t,
        ),
      }
    })
  },
}))
