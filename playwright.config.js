import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL || 'https://contabilidade-pj.vercel.app'
const productionHost = 'contabilidade-pj.vercel.app'

if (process.env.CI && new URL(baseURL).hostname !== productionHost) {
  throw new Error(`E2E de produção deve apontar exclusivamente para https://${productionHost}.`)
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['html', { outputFolder: 'playwright-report', open: 'never' }], ['list']] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    serviceWorkers: 'allow',
    ...devices['Desktop Chrome'],
  },
})
