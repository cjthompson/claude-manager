import { execFileSync, spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdtempSync } from 'fs'
import { dirname, join } from 'path'
import { tmpdir } from 'os'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..', '..')
const DAEMON_BIN = join(REPO_ROOT, 'clauded')
const DAEMON_PORT = Number(process.env.DAEMON_PORT ?? 17483)
const STARTUP_TIMEOUT = 10_000

declare global {
  var __daemon: ChildProcess | undefined
  var __daemonHome: string | undefined
}

async function waitForDaemon(port: number, timeoutMs: number): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/dashboard/`)
      if (res.ok) return
    } catch {
      // not ready yet
    }
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error(`Daemon did not start within ${timeoutMs}ms on port ${port}`)
}

export default async function globalSetup() {
  // Build the daemon if the binary doesn't exist
  if (!existsSync(DAEMON_BIN)) {
    console.log('[e2e] Building daemon...')
    execFileSync('go', ['build', '-o', 'clauded', './cmd/clauded/'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    })
  }

  // Use a temp HOME so the daemon writes state to an isolated directory
  const tempHome = mkdtempSync(join(tmpdir(), 'clauded-e2e-'))
  globalThis.__daemonHome = tempHome

  console.log(`[e2e] Starting daemon on port ${DAEMON_PORT} (home: ${tempHome})...`)
  const daemon = spawn(DAEMON_BIN, ['-ws', `127.0.0.1:${DAEMON_PORT}`], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
    env: { ...process.env, HOME: tempHome },
  })

  daemon.stderr?.on('data', (data: Buffer) => {
    if (process.env.DEBUG_DAEMON) {
      process.stderr.write(`[daemon] ${data}`)
    }
  })

  daemon.on('error', (err) => {
    console.error(`[e2e] Failed to start daemon: ${err.message}`)
  })

  globalThis.__daemon = daemon

  await waitForDaemon(DAEMON_PORT, STARTUP_TIMEOUT)
  console.log('[e2e] Daemon is ready')
}
