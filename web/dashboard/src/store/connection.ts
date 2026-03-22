import { create } from 'zustand'

interface ConnectionStoreState {
  connected: boolean
  wsUrl: string
  syncing: boolean
  setConnected: (connected: boolean) => void
  setSyncing: (syncing: boolean) => void
}

function deriveWsUrl(): string {
  // VITE_WS_URL allows overriding the WebSocket endpoint (e.g. for Wails v3 compatibility)
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL as string
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws`
}

export const useConnectionStore = create<ConnectionStoreState>((set) => ({
  connected: false,
  wsUrl: typeof window !== 'undefined' ? deriveWsUrl() : 'ws://localhost:7483',
  syncing: false,
  setConnected: (connected: boolean) => set({ connected }),
  setSyncing: (syncing: boolean) => set({ syncing }),
}))
