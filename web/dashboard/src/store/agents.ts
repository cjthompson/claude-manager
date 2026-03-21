import { create } from 'zustand'
import type { AgentSummary, AgentStats, DaemonEvent } from '../transport/types'

// Extended AgentSummary with optional lastError field
export interface AgentEntry extends AgentSummary {
  lastError?: string
}

interface AgentStoreState {
  agents: Map<string, AgentEntry>
  selectedAgentId: string | null
  hydrateFromList: (agents: AgentSummary[]) => void
  handleEvent: (event: DaemonEvent) => void
  selectAgent: (agentId: string | null) => void
}

function emptyStats(): AgentStats {
  return {
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_creation_tokens: 0,
    tool_calls: 0,
    turns: 0,
    duration_seconds: 0,
    cost_usd: 0,
    context_window: 0,
    context_used_tokens: 0,
    context_used_percent: 0,
  }
}

export const useAgentStore = create<AgentStoreState>((set, get) => ({
  agents: new Map(),
  selectedAgentId: null,

  hydrateFromList: (agentList: AgentSummary[]) => {
    const newMap = new Map<string, AgentEntry>()
    for (const agent of agentList) {
      newMap.set(agent.id, agent)
    }
    set((state) => ({
      agents: newMap,
      // Reset selectedAgentId if the selected agent is no longer in the new map
      selectedAgentId:
        state.selectedAgentId !== null && newMap.has(state.selectedAgentId)
          ? state.selectedAgentId
          : null,
    }))
  },

  handleEvent: (event: DaemonEvent) => {
    const agentId = event.agent_id
    if (!agentId) return

    const { agents } = get()

    switch (event.type) {
      case 'agent_spawned': {
        const newMap = new Map(agents)
        newMap.set(agentId, {
          id: agentId,
          prompt: event.prompt ?? '',
          session_id: event.session_id ?? '',
          state: 'running',
          started: event.timestamp,
          stats: emptyStats(),
        })
        set({ agents: newMap })
        break
      }

      case 'agent_state_changed': {
        const existing = agents.get(agentId)
        if (!existing) return
        const newMap = new Map(agents)
        newMap.set(agentId, {
          ...existing,
          state: (event.state as AgentEntry['state']) ?? existing.state,
          ...(event.stats ? { stats: event.stats } : {}),
        })
        set({ agents: newMap })
        break
      }

      case 'agent_done': {
        const existing = agents.get(agentId)
        if (!existing) return
        const newMap = new Map(agents)
        newMap.set(agentId, {
          ...existing,
          state: 'done',
          ...(event.stats ? { stats: event.stats } : {}),
        })
        set({ agents: newMap })
        break
      }

      case 'agent_error': {
        const existing = agents.get(agentId)
        if (!existing) return
        const newMap = new Map(agents)
        newMap.set(agentId, {
          ...existing,
          state: 'error',
          lastError: event.error,
        })
        set({ agents: newMap })
        break
      }

      case 'permission_prompt': {
        const existing = agents.get(agentId)
        if (!existing) return
        const newMap = new Map(agents)
        newMap.set(agentId, {
          ...existing,
          state: 'waiting_permission',
        })
        set({ agents: newMap })
        break
      }

      case 'permission_resolved': {
        const existing = agents.get(agentId)
        if (!existing) return
        const newMap = new Map(agents)
        newMap.set(agentId, {
          ...existing,
          state: 'running',
        })
        set({ agents: newMap })
        break
      }

      default:
        // Unknown event types are ignored
        break
    }
  },

  selectAgent: (agentId: string | null) => {
    set({ selectedAgentId: agentId })
  },
}))
