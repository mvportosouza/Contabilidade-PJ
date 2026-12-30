import { defineConfig } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL
const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
const productionHosts = new Set([
  'contabilidade-pj.vercel.app',
  'contabilidade-pj-mvportosouza.vercel.app',
  'contabilidade-pj-git-main-mvportosouza.vercel.app',
])

if (process.env.CI) {
  if (!baseURL || !bypassSecret) {
    throw new Error('O teste WebKit exige E2E_BASE_URL e VERCEL_AUTOMATION_BYPASS_SECRET.')
  }
  const parsed = new URL(baseURL)
  if (
    parsed.protocol !== 'https:'
    || !parsed.hostname.endsWith('.vercel.app')
    || productionHosts.has(parsed.hostname.toLowerCase())
  ) {
    throw new Error('O teste WebKit só pode acessar um Preview HTTPS, nunca Production.')
  }
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'list',
  use: {
    baseURL: baseURL || 'http://127.0.0.1:3000',
    browserName: 'webkit',
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: process.env.CI ? {
      'x-vercel-protection-bypass': bypassSecret,
      'x-vercel-set-bypass-cookie': 'true',
    } : {},
    serviceWorkers: 'allow',
    screenshot: 'only-on-failure',
  },
})
