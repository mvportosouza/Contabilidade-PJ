import { test, expect } from '@playwright/test'

const email = process.env.E2E_EMAIL
const password = process.env.E2E_PASSWORD

// Bloqueia mutações no backend de dados e no próprio domínio da aplicação.
// A autenticação de leitura exige apenas o POST /auth/v1/token; nenhum endpoint
// de escrita de dados, Storage ou Edge Function é liberado.
async function installReadOnlyGuard(context, attemptedDatabaseWrites) {
  const appOrigin = new URL(process.env.E2E_BASE_URL).origin
  const allowedAuthTokenPath = /^\/auth\/v1\/token$/

  await context.route('**/*', async route => {
    const request = route.request()
    const method = request.method().toUpperCase()
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      await route.continue()
      return
    }
    const url = new URL(request.url())
    const isApplicationRequest = url.origin === appOrigin
    const isSupabaseRequest = url.hostname.endsWith('.supabase.co')
    const isSupabaseDataMutation = isSupabaseRequest && (
      url.pathname.startsWith('/rest/v1/')
      || url.pathname.startsWith('/storage/v1/')
      || url.pathname.startsWith('/functions/v1/')
      || url.pathname.startsWith('/auth/v1/')
    )
    const isAllowedAuthToken = isSupabaseRequest && allowedAuthTokenPath.test(url.pathname) && method === 'POST'
    // The QA analytics export is a single SECURITY INVOKER, stable, read-only RPC.
    // Allow only this exact POST path on the QA project; all other /rest/v1 writes stay blocked.
    const isAllowedAnalyticsExport = isSupabaseRequest
      && url.hostname.toLowerCase() === 'iuthzochhxqhqawvymvu.supabase.co'
      && url.pathname === '/rest/v1/rpc/export_analytics_bundle'
      && method === 'POST'
    // Endpoint interno de observabilidade: aceita apenas eventos sanitizados de telemetria,
    // sem escrita de lançamentos, dados financeiros ou operações no Supabase.
    const isAllowedObservability = isApplicationRequest
      && url.pathname === '/api/observability'
      && method === 'POST'
    if (isAllowedAuthToken || isAllowedAnalyticsExport || isAllowedObservability) {
      await route.continue()
      return
    }
    if (isApplicationRequest || isSupabaseDataMutation) {
      attemptedDatabaseWrites.push(`${method} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
      return
    }
    await route.continue()
  })
}

// Captura falhas de rede, CSP e hidratação quando o HTML chega, mas o React não monta a UI.
function attachBrowserDiagnostics(page) {
  const diagnostics = {
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    scriptResponses: [],
    securityPolicyViolations: [],
  }

  page.addInitScript(() => {
    window.__e2eSecurityPolicyViolations = []
    document.addEventListener('securitypolicyviolation', event => {
      window.__e2eSecurityPolicyViolations.push({
        directive: event.effectiveDirective,
        blockedURI: event.blockedURI,
        disposition: event.disposition,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
      })
    })
  })

  page.on('pageerror', error => diagnostics.pageErrors.push(error?.stack || error?.message || String(error)))
  page.on('console', message => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text())
  })
  page.on('requestfailed', request => {
    const url = new URL(request.url())
    diagnostics.failedRequests.push({
      url: `${url.origin}${url.pathname}`,
      method: request.method(),
      resourceType: request.resourceType(),
      failure: request.failure()?.errorText || 'Falha sem detalhe',
    })
  })
  page.on('response', response => {
    const request = response.request()
    const url = new URL(response.url())
    if (url.pathname.startsWith('/_next/') || request.resourceType() === 'script') {
      diagnostics.scriptResponses.push({
        url: `${url.origin}${url.pathname}`,
        status: response.status(),
        resourceType: request.resourceType(),
        contentType: response.headers()['content-type'] || '',
      })
    }
  })
  return diagnostics
}

async function getBrowserState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#__next')
    const nextData = window.__NEXT_DATA__
    return {
      url: location.href,
      readyState: document.readyState,
      title: document.title,
      bodyText: document.body?.innerText?.slice(0, 1600) ?? '',
      nextRootExists: Boolean(root),
      nextRootChildren: root?.children.length ?? null,
      nextRootText: root?.innerText?.slice(0, 1200) ?? '',
      nextRootHtml: root?.innerHTML?.slice(0, 4000) ?? '',
      scripts: Array.from(document.scripts).map(script => script.src).filter(Boolean),
      nextDataPresent: Boolean(nextData),
      nextBuildId: nextData?.buildId || null,
      nextPage: nextData?.page || null,
      securityPolicyViolations: window.__e2eSecurityPolicyViolations || [],
      performanceResources: performance.getEntriesByType('resource')
        .filter(entry => /\/_next\//.test(entry.name))
        .map(entry => ({ name: (() => { const url = new URL(entry.name); return `${url.origin}${url.pathname}` })(), duration: Math.round(entry.duration), transferSize: entry.transferSize || 0 }))
        .slice(-40),
    }
  }).catch(error => ({ stateReadError: error?.message || String(error) }))
}

async function expectVisibleWithDiagnostics(locator, page, diagnostics, description) {
  try {
    await expect(locator).toBeVisible({ timeout: 15_000 })
  } catch (error) {
    const browserState = await getBrowserState(page)
    throw new Error(`${description}. Diagnóstico do navegador: ${JSON.stringify({ ...diagnostics, browserState })}. Erro original: ${error?.message || error}`)
  }
}

test.describe('E2E produção — somente leitura', () => {
  let attemptedDatabaseWrites = []

  test.beforeEach(async ({ page, context }, testInfo) => {
    attemptedDatabaseWrites = []
    const diagnostics = attachBrowserDiagnostics(page)
    await installReadOnlyGuard(context, attemptedDatabaseWrites)
    if (testInfo.title.startsWith('acesso sem autenticação')) return
    if (!email || !password) throw new Error('Configure os secrets E2E_EMAIL e E2E_PASSWORD no GitHub Actions.')
    await page.goto('/')
    await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)
    const signedOutButton = page.getByRole('button', { name: /^Sair$/i })
    if (await signedOutButton.isVisible().catch(() => false)) return
    const authForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await expectVisibleWithDiagnostics(authForm.locator('input[type="email"]'), page, diagnostics, 'A interface de autenticação não foi montada no navegador')
    await authForm.locator('input[type="email"]').fill(email)
    await authForm.locator('input[type="password"]').fill(password)
    await authForm.locator('button[type="submit"]').click()
    await expect(signedOutButton).toBeVisible({ timeout: 20_000 })
  })

  test.afterEach(async () => {
    expect(attemptedDatabaseWrites, `O E2E read-only tentou realizar operações de escrita: ${attemptedDatabaseWrites.join('; ')}`).toEqual([])
  })

  test('autenticação — sessão permanece válida após atualizar a página', async ({ page }) => {
    const signOut = page.getByRole('button', { name: /^Sair$/i })
    await expect(signOut).toBeVisible()
    await page.reload()
    await expect(signOut).toBeVisible({ timeout: 15_000 })
  })

  test('exportação analítica QA — RPC autenticada baixa as cinco views sem permitir outras escritas', async ({ page }) => {
    await page.goto('/analytics-export')

    await expect(
      page.getByRole('heading', { name: 'Exportação analítica', exact: true })
    ).toBeVisible()
    await expect(
      page.getByText('iuthzochhxqhqawvymvu', { exact: false })
    ).toBeVisible()

    await page.getByRole('button', { name: 'Gerar pacote de exportação', exact: true }).click()
    await expect(
      page.getByText(/Pacote gerado pela sessão autenticada/i)
    ).toBeVisible({ timeout: 20_000 })

    const expectedFiles = [
      'transactions',
      'monthly-financial-summary',
      'monthly-inputs',
      'das-payments',
      'pf-other-income-annual',
    ]

    for (let index = 0; index < expectedFiles.length; index += 1) {
      const downloadPromise = page.waitForEvent('download', { timeout: 10_000 })
      await page.getByRole('button', { name: 'Baixar CSV', exact: true }).nth(index).click()
      const download = await downloadPromise
      expect(download.suggestedFilename()).toMatch(
        new RegExp(`^contabilidade-pj-qa-${expectedFiles[index]}-\\d{4}-\\d{2}-\\d{2}\\.csvimport { test, expect } from '@playwright/test'

const email = process.env.E2E_EMAIL
const password = process.env.E2E_PASSWORD

// Bloqueia mutações no backend de dados e no próprio domínio da aplicação.
// A autenticação de leitura exige apenas o POST /auth/v1/token; nenhum endpoint
// de escrita de dados, Storage ou Edge Function é liberado.
async function installReadOnlyGuard(context, attemptedDatabaseWrites) {
  const appOrigin = new URL(process.env.E2E_BASE_URL).origin
  const allowedAuthTokenPath = /^\/auth\/v1\/token$/

  await context.route('**/*', async route => {
    const request = route.request()
    const method = request.method().toUpperCase()
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      await route.continue()
      return
    }
    const url = new URL(request.url())
    const isApplicationRequest = url.origin === appOrigin
    const isSupabaseRequest = url.hostname.endsWith('.supabase.co')
    const isSupabaseDataMutation = isSupabaseRequest && (
      url.pathname.startsWith('/rest/v1/')
      || url.pathname.startsWith('/storage/v1/')
      || url.pathname.startsWith('/functions/v1/')
      || url.pathname.startsWith('/auth/v1/')
    )
    const isAllowedAuthToken = isSupabaseRequest && allowedAuthTokenPath.test(url.pathname) && method === 'POST'
    // The QA analytics export is a single SECURITY INVOKER, stable, read-only RPC.
    // Allow only this exact POST path on the QA project; all other /rest/v1 writes stay blocked.
    const isAllowedAnalyticsExport = isSupabaseRequest
      && url.hostname.toLowerCase() === 'iuthzochhxqhqawvymvu.supabase.co'
      && url.pathname === '/rest/v1/rpc/export_analytics_bundle'
      && method === 'POST'
    // Endpoint interno de observabilidade: aceita apenas eventos sanitizados de telemetria,
    // sem escrita de lançamentos, dados financeiros ou operações no Supabase.
    const isAllowedObservability = isApplicationRequest
      && url.pathname === '/api/observability'
      && method === 'POST'
    if (isAllowedAuthToken || isAllowedAnalyticsExport || isAllowedObservability) {
      await route.continue()
      return
    }
    if (isApplicationRequest || isSupabaseDataMutation) {
      attemptedDatabaseWrites.push(`${method} ${url.origin}${url.pathname}`)
      await route.abort('blockedbyclient')
      return
    }
    await route.continue()
  })
}

// Captura falhas de rede, CSP e hidratação quando o HTML chega, mas o React não monta a UI.
function attachBrowserDiagnostics(page) {
  const diagnostics = {
    pageErrors: [],
    consoleErrors: [],
    failedRequests: [],
    scriptResponses: [],
    securityPolicyViolations: [],
  }

  page.addInitScript(() => {
    window.__e2eSecurityPolicyViolations = []
    document.addEventListener('securitypolicyviolation', event => {
      window.__e2eSecurityPolicyViolations.push({
        directive: event.effectiveDirective,
        blockedURI: event.blockedURI,
        disposition: event.disposition,
        sourceFile: event.sourceFile,
        lineNumber: event.lineNumber,
      })
    })
  })

  page.on('pageerror', error => diagnostics.pageErrors.push(error?.stack || error?.message || String(error)))
  page.on('console', message => {
    if (message.type() === 'error') diagnostics.consoleErrors.push(message.text())
  })
  page.on('requestfailed', request => {
    const url = new URL(request.url())
    diagnostics.failedRequests.push({
      url: `${url.origin}${url.pathname}`,
      method: request.method(),
      resourceType: request.resourceType(),
      failure: request.failure()?.errorText || 'Falha sem detalhe',
    })
  })
  page.on('response', response => {
    const request = response.request()
    const url = new URL(response.url())
    if (url.pathname.startsWith('/_next/') || request.resourceType() === 'script') {
      diagnostics.scriptResponses.push({
        url: `${url.origin}${url.pathname}`,
        status: response.status(),
        resourceType: request.resourceType(),
        contentType: response.headers()['content-type'] || '',
      })
    }
  })
  return diagnostics
}

async function getBrowserState(page) {
  return page.evaluate(() => {
    const root = document.querySelector('#__next')
    const nextData = window.__NEXT_DATA__
    return {
      url: location.href,
      readyState: document.readyState,
      title: document.title,
      bodyText: document.body?.innerText?.slice(0, 1600) ?? '',
      nextRootExists: Boolean(root),
      nextRootChildren: root?.children.length ?? null,
      nextRootText: root?.innerText?.slice(0, 1200) ?? '',
      nextRootHtml: root?.innerHTML?.slice(0, 4000) ?? '',
      scripts: Array.from(document.scripts).map(script => script.src).filter(Boolean),
      nextDataPresent: Boolean(nextData),
      nextBuildId: nextData?.buildId || null,
      nextPage: nextData?.page || null,
      securityPolicyViolations: window.__e2eSecurityPolicyViolations || [],
      performanceResources: performance.getEntriesByType('resource')
        .filter(entry => /\/_next\//.test(entry.name))
        .map(entry => ({ name: (() => { const url = new URL(entry.name); return `${url.origin}${url.pathname}` })(), duration: Math.round(entry.duration), transferSize: entry.transferSize || 0 }))
        .slice(-40),
    }
  }).catch(error => ({ stateReadError: error?.message || String(error) }))
}

async function expectVisibleWithDiagnostics(locator, page, diagnostics, description) {
  try {
    await expect(locator).toBeVisible({ timeout: 15_000 })
  } catch (error) {
    const browserState = await getBrowserState(page)
    throw new Error(`${description}. Diagnóstico do navegador: ${JSON.stringify({ ...diagnostics, browserState })}. Erro original: ${error?.message || error}`)
  }
}

test.describe('E2E produção — somente leitura', () => {
  let attemptedDatabaseWrites = []

  test.beforeEach(async ({ page, context }, testInfo) => {
    attemptedDatabaseWrites = []
    const diagnostics = attachBrowserDiagnostics(page)
    await installReadOnlyGuard(context, attemptedDatabaseWrites)
    if (testInfo.title.startsWith('acesso sem autenticação')) return
    if (!email || !password) throw new Error('Configure os secrets E2E_EMAIL e E2E_PASSWORD no GitHub Actions.')
    await page.goto('/')
    await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)
    const signedOutButton = page.getByRole('button', { name: /^Sair$/i })
    if (await signedOutButton.isVisible().catch(() => false)) return
    const authForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await expectVisibleWithDiagnostics(authForm.locator('input[type="email"]'), page, diagnostics, 'A interface de autenticação não foi montada no navegador')
    await authForm.locator('input[type="email"]').fill(email)
    await authForm.locator('input[type="password"]').fill(password)
    await authForm.locator('button[type="submit"]').click()
    await expect(signedOutButton).toBeVisible({ timeout: 20_000 })
  })

  test.afterEach(async () => {
    expect(attemptedDatabaseWrites, `O E2E read-only tentou realizar operações de escrita: ${attemptedDatabaseWrites.join('; ')}`).toEqual([])
  })

, 'i')
      )
    }
  })

  test('acesso sem autenticação — aplicação apresenta tela de login', async ({ browser }) => {
    const guestContext = await browser.newContext()
    try {
      await installReadOnlyGuard(guestContext, attemptedDatabaseWrites)
      const guest = await guestContext.newPage()
      const diagnostics = attachBrowserDiagnostics(guest)
      await guest.goto('/')
      await expectVisibleWithDiagnostics(guest.locator('input[type="email"]'), guest, diagnostics, 'A tela de login do visitante não foi montada no navegador')
      await expect(guest.getByRole('button', { name: 'Criar conta', exact: true })).toBeVisible()
    } finally {
      await guestContext.close()
    }
  })

  test('navegação — abas principais carregam sem erro', async ({ page }) => {
    const nav = page.locator('.app-bottom-nav')
    await expect(nav).toBeVisible()
    for (const label of ['Início', 'Lançamentos', 'Dados Mensais', 'Dados Anuais', 'Planejamento PF']) {
      const tab = nav.getByText(label, { exact: true }).locator('..')
      await expect(tab).toBeVisible()
      await tab.click()
      await expect(tab).toBeVisible()
    }
  })

  test('configurações — opções existentes permanecem acessíveis', async ({ page }) => {
    await page.getByRole('button', { name: 'Configurações' }).click()
    await expect(page.getByText('⭐ Favoritos', { exact: true })).toBeVisible()
    await expect(page.getByText('📤 Exportar dados', { exact: true })).toBeVisible()
    await expect(page.getByText('🔑 Alterar Senha', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '✕' }).click()
  })

  test('tributação — painel apresenta os principais indicadores', async ({ page }) => {
    const home = page.locator('.app-bottom-nav').getByText('Início', { exact: true }).locator('..')
    await home.click()
    const taxationButton = page.getByRole('button', { name: /Ver Tributação/i })
    await expect(taxationButton).toBeVisible({ timeout: 15_000 })
    await taxationButton.click()
    await expect(page.getByText('Tributação', { exact: true })).toBeVisible()
    for (const label of [/DAS\s*[—-]\s*Simples Nacional/i, /Pró-labore/i, /INSS do Sócio/i, /Contabilidade/i, /IRRF/i, /Total de Obrigações/i]) {
      await expect(page.getByText(label).first()).toBeVisible({ timeout: 10_000 })
    }
  })

  test('PDF — relatório mensal é gerado sem modificar lançamentos', async ({ page }) => {
    await page.locator('.app-bottom-nav').getByText('Dados Mensais', { exact: true }).locator('..').click()
    const report = page.getByRole('button', { name: /Gerar Relatório \(PDF\)/i })
    await expect(report).toBeVisible()
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await report.click()
    expect((await downloadPromise).suggestedFilename()).toMatch(/\.pdf$/i)
  })

  test('PWA — manifest, Service Worker e assets estão disponíveis', async ({ page }) => {
    const manifestResponse = await page.request.get('/manifest.json', { headers: { 'cache-control': 'no-cache' } })
    expect(manifestResponse.ok()).toBeTruthy()
    const manifest = await manifestResponse.json()
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/')
    expect(manifest.scope).toBe('/')
    expect(manifest.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ src: '/icon-192.png', sizes: '192x192' }),
      expect.objectContaining({ src: '/icon-512.png', sizes: '512x512' }),
    ]))
    await page.reload()
    const serviceWorker = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return null
      const registration = await navigator.serviceWorker.ready
      return registration.active?.scriptURL || null
    })
    expect(serviceWorker).toMatch(/\/sw\.js$/)
    for (const asset of ['/icon-192.png', '/icon-512.png', '/assets/logo-horizontal.jpeg', '/assets/logo-square.png']) {
      expect((await page.request.get(asset)).ok(), `Asset indisponível: ${asset}`).toBeTruthy()
    }
  })

  test('PWA — shell autenticado continua acessível após perda de rede', async ({ page, context }) => {
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 15_000 })
    await context.setOffline(true)
    try {
      await page.reload()
      await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)
      await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 15_000 })
    } finally {
      await context.setOffline(false)
    }
  })

  test('smoke test — não há erros de console na navegação inicial', async ({ page }) => {
    const errors = []
    page.on('console', message => {
      if (message.type() !== 'error') return
      const errorText = message.text()
      const isVercelPreviewFeedbackCsp = process.env.E2E_TARGET === 'preview'
        && errorText.includes("Loading the script 'https://vercel.live/_next-live/feedback/feedback.js' violates the following Content Security Policy directive")
      if (!isVercelPreviewFeedbackCsp) errors.push(errorText)
    })
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 15_000 })
    expect(errors).toEqual([])
  })
})
