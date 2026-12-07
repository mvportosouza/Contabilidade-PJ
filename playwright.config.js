import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL || 'https://contabilidade-pj.vercel.app'
const e2eTarget = process.env.E2E_TARGET || 'production'
const productionHost = 'contabilidade-pj.vercel.app'
const parsedBaseURL = new URL(baseURL)

if (process.env.CI && e2eTarget === 'production' && parsedBaseURL.hostname !== productionHost) {
  throw new Error(`E2E de produção deve apontar exclusivamente para https://${productionHost}.`)
}

if (process.env.CI && e2eTarget === 'qa') {
  const isAllowedVercelHost = parsedBaseURL.protocol === 'https:'
    && (parsedBaseURL.hostname === productionHost || parsedBaseURL.hostname.endsWith('.vercel.app'))
  if (!isAllowedVercelHost) {
    throw new Error('E2E QA exige HTTPS no domínio oficial ou em um deployment Vercel.')
  }
  if (parsedBaseURL.hostname !== productionHost && !process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw new Error('Preview protegido exige VERCEL_AUTOMATION_BYPASS_SECRET.')
  }
}

if (process.env.CI && e2eTarget === 'preview') {
  const isVercelPreview = parsedBaseURL.protocol === 'https:'
    && parsedBaseURL.hostname.endsWith('.vercel.app')
    && parsedBaseURL.hostname !== productionHost

  if (!isVercelPreview) {
    throw new Error('E2E Preview exige uma URL HTTPS de deployment Vercel diferente do domínio de produção.')
  }

  if (!process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw new Error('Configure o secret VERCEL_AUTOMATION_BYPASS_SECRET no GitHub Actions para acessar o Preview protegido.')
  }
}

if (!['production', 'preview', 'qa'].includes(e2eTarget)) {
  throw new Error(`E2E_TARGET inválido: ${e2eTarget}. Use production, preview ou qa.`)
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
    ...(e2eTarget === 'preview' || (e2eTarget === 'qa' && parsedBaseURL.hostname !== productionHost)
      ? {
          extraHTTPHeaders: {
            'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
            'x-vercel-set-bypass-cookie': 'true',
          },
        }
      : {}),
    // Preview usa bypass header secreto; não gravar headers/segredos em traces.
    // A coleta de erros do navegador é feita diretamente pela suíte E2E.
    trace: e2eTarget === 'preview' ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    serviceWorkers: 'allow',
    ...devices['Desktop Chrome'],
  },
})
