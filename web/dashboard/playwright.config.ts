import { defineConfig } from '@playwright/test'

// Use non-default ports to avoid conflicting with a running daemon/dev server
const DAEMON_PORT = Number(process.env.DAEMON_PORT ?? 17483)
const VITE_PORT = Number(process.env.VITE_PORT ?? 15173)

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${VITE_PORT}`,
    headless: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  webServer: {
    command: `DAEMON_PORT=${DAEMON_PORT} npm run dev -- --port ${VITE_PORT}`,
    port: VITE_PORT,
    reuseExistingServer: !process.env.CI,
  },
})
