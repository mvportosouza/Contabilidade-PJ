import { defineConfig, devices } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL || 'https://contabilidade-pj.vercel.app'
const e2eTarget = process.env.E2E_TARGET || 'production'
const productionHosts = new Set([
  'contabilidade-pj.vercel.app',
  'contabilidade-pj-mvportosouza.vercel.app',
  'contabilidade-pj-git-main-mvportosouza.vercel.app',
])
const approvedQaBackendId = 'iuthzochhxqhqawvymvu'
const approvedQaHost = 'contabilidade-pj-git-qa-mvportosouza.vercel.app'
const parsedBaseURL = new URL(baseURL)
const isProductionHost = productionHosts.has(parsedBaseURL.hostname.toLowerCase())

if (!['production', 'preview', 'qa'].includes(e2eTarget)) {
  throw new Error(`E2E_TARGET inválido: ${e2eTarget}. Use production, preview ou qa.`)
}

if (process.env.CI && e2eTarget === 'production') {
  if (parsedBaseURL.protocol !== 'https:' || parsedBaseURL.hostname.toLowerCase() !== 'contabilidade-pj.vercel.app') {
    throw new Error('E2E de produção deve apontar exclusivamente para https://contabilidade-pj.vercel.app.')
  }
}

if (process.env.CI && e2eTarget === 'preview') {
  const isVercelPreview = parsedBaseURL.protocol === 'https:'
    && parsedBaseURL.hostname.endsWith('.vercel.app')
    && !isProductionHost
  if (!isVercelPreview) {
    throw new Error('E2E Preview exige URL HTTPS de deployment Vercel que não seja alias de produção.')
  }
  if (!process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw new Error('Configure VERCEL_AUTOMATION_BYPASS_SECRET no GitHub Actions para acessar Preview protegido.')
  }
}

if (process.env.CI && e2eTarget === 'qa') {
  const suppliedHost = parsedBaseURL.hostname.toLowerCase()
  const qaPreviewMode = process.env.E2E_QA_PREVIEW_MODE === 'true'
  const approvedQaPreviewHosts = [
    /^contabilidade-pj-git-security-vault-idb-mig-[a-z0-9-]+-mvportosouza\.vercel\.app$/,
    /^contabilidade-pj-git-fix-fiscal-precision-c-[a-z0-9-]+-mvportosouza\.vercel\.app$/,
  ]
  const validQaHost = qaPreviewMode
    ? approvedQaPreviewHosts.some(pattern => pattern.test(suppliedHost))
    : suppliedHost === approvedQaHost

  if (parsedBaseURL.protocol !== 'https:' || !validQaHost) {
    throw new Error(qaPreviewMode
      ? 'E2E QA Preview exige o alias da branch de integração do cofre.'
      : 'E2E QA exige HTTPS e o hostname QA previamente aprovado.')
  }
  if (isProductionHost) throw new Error('BLOQUEADO: nenhum alias conhecido de produção pode ser usado pelo E2E QA.')
  if (!process.env.E2E_QA_BACKEND_ID || !process.env.E2E_QA_EXPECTED_BACKEND_ID) {
    throw new Error('Os identificadores do backend QA são obrigatórios.')
  }
  if (
    process.env.E2E_QA_BACKEND_ID !== approvedQaBackendId ||
    process.env.E2E_QA_EXPECTED_BACKEND_ID !== approvedQaBackendId
  ) {
    throw new Error('BLOQUEADO: identificador não corresponde ao projeto Supabase QA aprovado.')
  }
  if (!process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    throw new Error('Configure VERCEL_AUTOMATION_BYPASS_SECRET no GitHub Actions para acessar QA protegido.')
  }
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
    ...(e2eTarget === 'preview' || e2eTarget === 'qa' ? {
      extraHTTPHeaders: {
        'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
        'x-vercel-set-bypass-cookie': 'true',
      },
    } : {}),
    trace: e2eTarget === 'preview' || e2eTarget === 'qa' ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    serviceWorkers: 'allow',
    ...devices['Desktop Chrome'],
  },
})
