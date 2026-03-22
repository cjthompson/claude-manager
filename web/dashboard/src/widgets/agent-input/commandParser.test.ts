import { describe, it, expect } from 'vitest'
import { parseCommand } from './commandParser'
import type { ParsedCommand } from './commandParser'

describe('parseCommand', () => {
  // Plain text
  it('returns text command for plain text input', () => {
    const result = parseCommand('hello world')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: 'hello world' })
  })

  it('trims whitespace from plain text', () => {
    const result = parseCommand('  hello world  ')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: 'hello world' })
  })

  it('returns text command for empty string', () => {
    const result = parseCommand('')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: '' })
  })

  it('returns text command for whitespace-only input', () => {
    const result = parseCommand('   ')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: '' })
  })

  // /spawn
  it('parses /spawn with a prompt', () => {
    const result = parseCommand('/spawn write a hello world program')
    expect(result).toEqual<ParsedCommand>({ type: 'spawn', prompt: 'write a hello world program' })
  })

  it('parses /spawn with leading/trailing whitespace', () => {
    const result = parseCommand('  /spawn   fix the bug  ')
    expect(result).toEqual<ParsedCommand>({ type: 'spawn', prompt: 'fix the bug' })
  })

  it('parses /spawn with no arguments as empty prompt', () => {
    const result = parseCommand('/spawn')
    expect(result).toEqual<ParsedCommand>({ type: 'spawn', prompt: '' })
  })

  it('parses /SPAWN case-insensitively', () => {
    const result = parseCommand('/SPAWN do something')
    expect(result).toEqual<ParsedCommand>({ type: 'spawn', prompt: 'do something' })
  })

  // /kill
  it('parses /kill', () => {
    const result = parseCommand('/kill')
    expect(result).toEqual<ParsedCommand>({ type: 'kill' })
  })

  it('parses /kill with surrounding whitespace', () => {
    const result = parseCommand('  /kill  ')
    expect(result).toEqual<ParsedCommand>({ type: 'kill' })
  })

  // /accept
  it('parses /accept', () => {
    const result = parseCommand('/accept')
    expect(result).toEqual<ParsedCommand>({ type: 'accept' })
  })

  // /deny
  it('parses /deny', () => {
    const result = parseCommand('/deny')
    expect(result).toEqual<ParsedCommand>({ type: 'deny' })
  })

  // /resume
  it('parses /resume with a session ID', () => {
    const result = parseCommand('/resume abc-123-session')
    expect(result).toEqual<ParsedCommand>({ type: 'resume', sessionId: 'abc-123-session' })
  })

  it('parses /resume with no arguments as empty sessionId', () => {
    const result = parseCommand('/resume')
    expect(result).toEqual<ParsedCommand>({ type: 'resume', sessionId: '' })
  })

  // Unknown commands
  it('treats unknown slash command as plain text', () => {
    const result = parseCommand('/unknowncommand foo bar')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: '/unknowncommand foo bar' })
  })

  it('treats lone unknown slash command as plain text', () => {
    const result = parseCommand('/foobar')
    expect(result).toEqual<ParsedCommand>({ type: 'text', text: '/foobar' })
  })

  // Edge cases
  it('preserves internal whitespace in spawn prompt', () => {
    const result = parseCommand('/spawn  hello   world  ')
    expect(result).toEqual<ParsedCommand>({ type: 'spawn', prompt: 'hello   world' })
  })
})
