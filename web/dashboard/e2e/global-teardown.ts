import { rmSync } from 'fs'

export default async function globalTeardown() {
  const daemon = globalThis.__daemon
  if (daemon) {
    console.log('[e2e] Stopping daemon...')
    daemon.kill('SIGTERM')

    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        daemon.kill('SIGKILL')
        resolve()
      }, 5000)

      daemon.on('exit', () => {
        clearTimeout(timeout)
        resolve()
      })
    })

    console.log('[e2e] Daemon stopped')
  }

  // Clean up temp HOME directory
  const tempHome = globalThis.__daemonHome
  if (tempHome) {
    rmSync(tempHome, { recursive: true, force: true })
  }
}
