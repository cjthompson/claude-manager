import { useLayoutStore } from '../store/layout'
import { useWidgetStore } from '../store/widgets'

/**
 * Returns the set of agent IDs currently selected for filtering in the
 * agent-list widget. An empty Set means "no filter — show all agents".
 *
 * The hook locates the agent-list panel dynamically from the layout store so
 * it works regardless of which instance ID was assigned at layout creation
 * time.  It gracefully handles the case where `filteredAgentIds` does not yet
 * exist on the reducer state (returns an empty Set as fallback).
 */
export function useAgentFilter(): Set<string> {
  // Find the first panel whose type is 'agent-list'.
  const agentListPanelId = useLayoutStore(
    state => state.panels.find(p => p.type === 'agent-list')?.id ?? null,
  )

  // Read the raw instance state for that panel.
  const instanceState = useWidgetStore(
    state => agentListPanelId != null ? state.instances.get(agentListPanelId)?.state : undefined,
  )

  // Cast to a partial shape so we can safely probe for filteredAgentIds without
  // requiring the reducer to expose it yet.
  const raw = instanceState as { filteredAgentIds?: string[] } | null | undefined

  if (raw?.filteredAgentIds != null && raw.filteredAgentIds.length > 0) {
    return new Set(raw.filteredAgentIds)
  }

  return new Set<string>()
}

/**
 * Returns true when `agentId` passes the given filter.
 * An empty filter Set means all agents pass (i.e., no filtering is active).
 */
export function passesAgentFilter(filter: Set<string>, agentId: string): boolean {
  if (filter.size === 0) return true
  return filter.has(agentId)
}
