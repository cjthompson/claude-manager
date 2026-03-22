import type { DaemonEvent, AgentStats } from '../../transport/types'

export interface AgentCostEntry {
  cost_usd: number
  tokens_in: number
  tokens_out: number
  cache_read_tokens: number
  cache_creation_tokens: number
  tool_calls: number
  turns: number
}

export interface CostsState {
  perAgent: Record<string, AgentCostEntry>
}

export const initialState: CostsState = {
  perAgent: {},
}

function statsToEntry(stats: AgentStats): AgentCostEntry {
  return {
    cost_usd: stats.cost_usd,
    tokens_in: stats.tokens_in,
    tokens_out: stats.tokens_out,
    cache_read_tokens: stats.cache_read_tokens,
    cache_creation_tokens: stats.cache_creation_tokens,
    tool_calls: stats.tool_calls,
    turns: stats.turns,
  }
}

export function costsReducer(state: CostsState, event: DaemonEvent): CostsState {
  if (!event.agent_id || !event.stats) {
    return state
  }

  const agentId = event.agent_id
  const incoming = statsToEntry(event.stats)

  const existing = state.perAgent[agentId]
  if (
    existing !== undefined &&
    existing.cost_usd === incoming.cost_usd &&
    existing.tokens_in === incoming.tokens_in &&
    existing.tokens_out === incoming.tokens_out &&
    existing.cache_read_tokens === incoming.cache_read_tokens &&
    existing.cache_creation_tokens === incoming.cache_creation_tokens &&
    existing.tool_calls === incoming.tool_calls &&
    existing.turns === incoming.turns
  ) {
    return state
  }

  return {
    perAgent: {
      ...state.perAgent,
      [agentId]: incoming,
    },
  }
}

export function totalCost(state: CostsState): number {
  return Object.values(state.perAgent).reduce((sum, e) => sum + e.cost_usd, 0)
}

export interface TokenTotals {
  tokens_in: number
  tokens_out: number
  cache_read_tokens: number
  cache_creation_tokens: number
  tool_calls: number
  turns: number
}

export function tokenTotals(state: CostsState): TokenTotals {
  return Object.values(state.perAgent).reduce<TokenTotals>(
    (acc, e) => ({
      tokens_in: acc.tokens_in + e.tokens_in,
      tokens_out: acc.tokens_out + e.tokens_out,
      cache_read_tokens: acc.cache_read_tokens + e.cache_read_tokens,
      cache_creation_tokens: acc.cache_creation_tokens + e.cache_creation_tokens,
      tool_calls: acc.tool_calls + e.tool_calls,
      turns: acc.turns + e.turns,
    }),
    {
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      tool_calls: 0,
      turns: 0,
    }
  )
}
