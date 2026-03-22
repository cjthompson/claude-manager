import { create } from 'zustand'

interface ConnectionStoreState {
  connected: boolean
  wsUrl: string
  setConnected: (connected: boolean) => void
}

function deriveWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws`
}

export const useConnectionStore = create<ConnectionStoreState>((set) => ({
  connected: false,
  wsUrl: typeof window !== 'undefined' ? deriveWsUrl() : 'ws://localhost:7483',
  setConnected: (connected: boolean) => set({ connected }),
}))
