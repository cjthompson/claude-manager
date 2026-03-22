/**
 * Parses raw input text into typed commands for the Agent Input widget.
 *
 * Supported commands:
 *   /spawn <prompt>   → { type: 'spawn', prompt }
 *   /kill             → { type: 'kill' }
 *   /accept           → { type: 'accept' }
 *   /deny             → { type: 'deny' }
 *   /resume <session> → { type: 'resume', sessionId }
 *   plain text        → { type: 'text', text }
 *   unknown /command  → { type: 'text', text }  (treated as plain text)
 */

export type ParsedCommand =
  | { type: 'text'; text: string }
  | { type: 'spawn'; prompt: string }
  | { type: 'kill' }
  | { type: 'accept' }
  | { type: 'deny' }
  | { type: 'resume'; sessionId: string }

export function parseCommand(raw: string): ParsedCommand {
  const trimmed = raw.trim()

  if (!trimmed.startsWith('/')) {
    return { type: 'text', text: trimmed }
  }

  // Split on the first whitespace to separate the command word from arguments
  const spaceIdx = trimmed.search(/\s/)
  const commandWord = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)
  const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim()

  switch (commandWord.toLowerCase()) {
    case '/spawn': {
      return { type: 'spawn', prompt: rest }
    }
    case '/kill': {
      return { type: 'kill' }
    }
    case '/accept': {
      return { type: 'accept' }
    }
    case '/deny': {
      return { type: 'deny' }
    }
    case '/resume': {
      return { type: 'resume', sessionId: rest }
    }
    default:
      // Unknown slash command — treat as plain text
      return { type: 'text', text: trimmed }
  }
}
