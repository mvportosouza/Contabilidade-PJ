import { readFile } from 'node:fs/promises'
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
    // Endpoint interno de observabilidade: aceita apenas eventos sanitizados de telemetria,
    // sem escrita de lançamentos, dados financeiros ou operações no Supabase.
    const isAllowedObservability = isApplicationRequest
      && url.pathname === '/api/observability'
      && method === 'POST'
    if (isAllowedAuthToken || isAllowedObservability) {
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
    navigationResponses: [],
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
        originalPolicy: event.originalPolicy,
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
    if (request.isNavigationRequest() && request.resourceType() === 'document') {
      const headers = response.headers()
      diagnostics.navigationResponses.push({
        url: `${url.origin}${url.pathname}`,
        status: response.status(),
        reportOnlyPolicy: headers['content-security-policy-report-only'] || '',
        enforcedPolicy: headers['content-security-policy'] || '',
      })
    }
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

const vaultPassphrase = process.env.E2E_QA_VAULT_PASSPHRASE || 'E2E QA local vault phrase 2026'

async function signInReadOnlyIfNeeded(page) {
  const authForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
  const emailInput = authForm.locator('input[type="email"]')
  const gateTitle = page.getByRole('heading', { name: 'Cofre financeiro local' })
  const appShell = page.locator('.app-bottom-nav')

  // The auth form can remain mounted but disabled while an authenticated
  // session is handing control to the local-vault gate. Do not submit twice.
  await expect.poll(async () => {
    if (
      await gateTitle.isVisible().catch(() => false)
      || await appShell.isVisible().catch(() => false)
    ) return 'authenticated'

    if (
      await authForm.isVisible().catch(() => false)
      && await emailInput.isEnabled().catch(() => false)
    ) return 'login'

    return 'waiting'
  }, {
    timeout: 30_000,
    message: 'A autenticação read-only deve resolver para login ativo ou sessão já autenticada.',
  }).not.toBe('waiting')

  if (await gateTitle.isVisible().catch(() => false) || await appShell.isVisible().catch(() => false)) {
    return
  }

  await expect(emailInput).toBeEnabled({ timeout: 10_000 })
  await emailInput.fill(email)
  await authForm.locator('input[type="password"]').fill(password)
  await authForm.locator('button[type="submit"]').click()
  await expect.poll(async () => (
    await gateTitle.isVisible().catch(() => false)
    || await appShell.isVisible().catch(() => false)
  ), {
    timeout: 30_000,
    message: 'A autenticação read-only deve concluir e apresentar o cofre ou o shell do aplicativo.',
  }).toBe(true)
}

async function ensureVaultUnlocked(page) {
  await signInReadOnlyIfNeeded(page)
  const gateTitle = page.getByRole('heading', { name: 'Cofre financeiro local' })
  const signOut = page.getByRole('button', { name: /^Sair$/i })
  const setupHeading = page.getByRole('heading', { name: 'Configure seu cofre' })
  const unlockHeading = page.getByRole('heading', { name: 'Desbloqueie seu cofre' })
  const appShell = page.locator('.app-bottom-nav')

  await expect.poll(async () => (
    await setupHeading.isVisible().catch(() => false)
    || await unlockHeading.isVisible().catch(() => false)
    || await appShell.isVisible().catch(() => false)
  ), { timeout: 30_000 }).toBe(true)

  if (await appShell.isVisible().catch(() => false)) {
    await expect(signOut).toBeVisible({ timeout: 25_000 })
  } else if (await setupHeading.isVisible().catch(() => false)) {
    const inputs = page.locator('input[type="password"]')
    await inputs.nth(0).fill(vaultPassphrase)
    await inputs.nth(1).fill(vaultPassphrase)
    await page.getByRole('button', { name: 'Criar cofre e gerar recuperação' }).click()
    const recovery = page.locator('textarea[aria-label="Chave de recuperação do cofre"]')
    await expect(recovery).toBeVisible()
    expect(await recovery.inputValue()).toMatch(/^[A-Za-z0-9+/]+=*$/)
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Confirmar e ativar o cofre' }).click()
  } else if (await unlockHeading.isVisible().catch(() => false)) {
    await page.locator('input[type="password"]').fill(vaultPassphrase)
    await page.getByRole('button', { name: 'Desbloquear', exact: true }).click()
  } else {
    throw new Error('Estado inesperado do cofre local durante o E2E read-only.')
  }

  if (!(await appShell.isVisible().catch(() => false))) {
    await expect(gateTitle).toBeHidden({ timeout: 30_000 })
    await expect(appShell).toBeVisible({ timeout: 30_000 })
    await expect(signOut).toBeVisible({ timeout: 25_000 })
  }

  await expect.poll(
    async () => (await readVaultSnapshotMetadata(page))?.hasCache === true,
    { timeout: 30_000, message: 'A hidratação do estado financeiro deve criar o envelope de cache criptografado.' },
  ).toBe(true)
}

async function readVaultSnapshotMetadata(page) {
  return page.evaluate(async () => {
    const openRequest = indexedDB.open('contabilidade-pj-local-vault', 1)
    const database = await new Promise((resolve, reject) => {
      openRequest.onsuccess = () => resolve(openRequest.result)
      openRequest.onerror = () => reject(openRequest.error)
    })

    return new Promise((resolve, reject) => {
      const transaction = database.transaction('snapshots', 'readonly')
      const request = transaction.objectStore('snapshots').getAll()
      let result = null
      request.onsuccess = () => {
        const row = request.result.find(item => item.userId)
        if (!row) return
        result = {
          userId: row.userId,
          hasKeyring: Boolean(row.keyring),
          hasCache: Boolean(row.cacheEnvelope),
          hasQueue: Boolean(row.queueEnvelope),
          serialized: JSON.stringify(row),
        }
      }
      request.onerror = () => reject(request.error)
      transaction.oncomplete = () => {
        database.close()
        resolve(result)
      }
      transaction.onerror = () => {
        database.close()
        reject(transaction.error)
      }
      transaction.onabort = () => {
        database.close()
        reject(transaction.error || new Error('Vault metadata read aborted'))
      }
    })
  })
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
  let browserDiagnostics = null

  test.beforeEach(async ({ page, context }, testInfo) => {
    attemptedDatabaseWrites = []
    browserDiagnostics = attachBrowserDiagnostics(page)
    const diagnostics = browserDiagnostics
    await installReadOnlyGuard(context, attemptedDatabaseWrites)
    if (
      testInfo.title.startsWith('acesso sem autenticação')
      || testInfo.title.startsWith('Argon2id KDF offline')
      || testInfo.title.startsWith('migração inicial sem vínculo')
    ) return
    if (!email || !password) throw new Error('Configure os secrets E2E_EMAIL e E2E_PASSWORD no GitHub Actions.')
    await page.goto('/')
    await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)
    await ensureVaultUnlocked(page)
    const signedOutButton = page.getByRole('button', { name: /^Sair$/i })
    await expect(signedOutButton).toBeVisible({ timeout: 20_000 })
  })

  test.afterEach(async () => {
    expect(attemptedDatabaseWrites, `O E2E read-only tentou realizar operações de escrita: ${attemptedDatabaseWrites.join('; ')}`).toEqual([])
  })

  test('Argon2id KDF offline — Worker e bundle WASM são pré-cacheados e derivam sem rede', async ({ page, context }) => {
    // The encrypted local vault uses Argon2id in Production as well as Preview.
    // This synthetic, read-only check exercises only the Worker and cached WASM bundle;
    // it does not authenticate, write app data, or call the Supabase database.
    test.setTimeout(90_000)

    const requests = []
    page.on('request', request => requests.push({
      url: request.url(),
      method: request.method(),
    }))

    await page.goto('/')
    await page.waitForFunction(async () => {
      if (!('serviceWorker' in navigator)) return false
      const registration = await navigator.serviceWorker.ready
      return Boolean(registration.active)
    })
    await page.reload()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller))

    const cachedAssets = await page.evaluate(async () => {
      const cache = await caches.open('contabilidade-pj-v14')
      return {
        worker: Boolean(await cache.match('/local-vault-kdf.worker.js')),
        wasm: Boolean(await cache.match('/vendor/hash-wasm-4.13.0/argon2.umd.min.js')),
      }
    })
    expect(cachedAssets).toEqual({ worker: true, wasm: true })

    const requestStart = requests.length
    let result
    try {
      await context.setOffline(true)
      result = await page.evaluate(async () => new Promise((resolve, reject) => {
        const worker = new Worker('/local-vault-kdf.worker.js')
        const salt = crypto.getRandomValues(new Uint8Array(16))
        const timeout = setTimeout(() => {
          worker.terminate()
          reject(new Error('KDF offline excedeu o tempo limite.'))
        }, 30_000)

        worker.onmessage = event => {
          clearTimeout(timeout)
          worker.terminate()
          const message = event.data || {}
          if (!message.ok || !(message.keyBuffer instanceof ArrayBuffer)) {
            reject(new Error('Worker Argon2id offline falhou.'))
            return
          }
          resolve({ bytes: message.keyBuffer.byteLength })
        }
        worker.onerror = event => {
          clearTimeout(timeout)
          worker.terminate()
          reject(new Error(event.message || 'Worker Argon2id offline falhou.'))
        }

        worker.postMessage({
          type: 'derive',
          passphrase: 'Senha sintética do teste offline 2026',
          saltBuffer: salt.buffer,
          memoryKiB: 47_104,
          iterations: 1,
          parallelism: 1,
        }, [salt.buffer])
      }))
    } finally {
      await context.setOffline(false)
    }

    expect(result.bytes).toBe(32)
    const offlineRequests = requests.slice(requestStart)
    expect(offlineRequests.filter(request => /supabase\.co/i.test(request.url))).toEqual([])
    const unexpectedMutations = offlineRequests.filter(request => {
      if (['GET', 'HEAD'].includes(request.method)) return false
      const url = new URL(request.url)
      const isLocalObservability = (
        url.origin === new URL(process.env.E2E_BASE_URL).origin
        && url.pathname === '/api/observability'
        && request.method === 'POST'
      )
      return !isLocalObservability
    })
    expect(unexpectedMutations).toEqual([])
    console.log('ARGON2ID_OFFLINE_E2E=' + JSON.stringify({
      cachedAssets,
      result,
      offlineRequestCount: offlineRequests.length,
    }))
  })

  test('autenticação — sessão permanece válida após atualizar a página', async ({ page }) => {
    const signOut = page.getByRole('button', { name: /^Sair$/i })
    await expect(signOut).toBeVisible()
    await page.reload()
    await ensureVaultUnlocked(page)
    await expect(signOut).toBeVisible({ timeout: 15_000 })
  })

  test('cofre existente — permite unlock e avisa quando há dados globais preservados', async ({ page }) => {
    const legacyState = [{ id: 'E2E GLOBAL LEGACY', valor: 900 }]
    await page.evaluate(value => {
      localStorage.setItem('pj_tx2', JSON.stringify(value))
    }, legacyState)

    await page.reload()
    await ensureVaultUnlocked(page)

    await expect(page.locator('[role="status"]').filter({
      hasText: /dados antigos sem identificação de conta/i,
    })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('pj_tx2')))
      .toBe(JSON.stringify(legacyState))
    await expect(page.locator('.app-bottom-nav')).toBeVisible()
    expect(await readVaultSnapshotMetadata(page)).toMatchObject({
      hasKeyring: true,
      hasCache: true,
    })
  })

  test('revisão de cópias antigas — mostra apenas metadados e exporta arquivo criptografado sem removê-las', async ({ page }) => {
    test.setTimeout(90_000)
    const legacyTransactions = [{ id: 'E2E LEGACY ARCHIVE PRIVATE', valor: 4321, nome: 'E2E PRIVATE LEGACY PAYLOAD' }]
    const legacyCompany = { razaoSocial: 'E2E PRIVATE LEGACY COMPANY' }
    const legacyTransactionsRaw = JSON.stringify(legacyTransactions)
    const legacyCompanyRaw = JSON.stringify(legacyCompany)

    await page.evaluate(({ transactions, company }) => {
      localStorage.setItem('pj_tx2', transactions)
      localStorage.setItem('pj_empresa', company)
    }, { transactions: legacyTransactionsRaw, company: legacyCompanyRaw })

    await page.getByRole('button', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: /Revisar cópias antigas deste dispositivo/ }).click()
    await page.getByRole('button', { name: 'Verificar cópias antigas agora' }).click()

    const reviewDialog = page.getByRole('dialog')
    await expect(reviewDialog.getByText('Lançamentos', { exact: true })).toBeVisible()
    await expect(reviewDialog.getByText('Dados da empresa', { exact: true })).toBeVisible()
    await expect(reviewDialog.getByText(/Lista · 1 item\(ns\)/)).toBeVisible()
    await expect(reviewDialog.getByText(/Objeto · 1 item\(ns\)/)).toBeVisible()
    await expect(reviewDialog.getByText(/E2E PRIVATE LEGACY PAYLOAD|E2E PRIVATE LEGACY COMPANY/)).toHaveCount(0)

    page.on('dialog', async dialog => {
      expect(dialog.type()).toBe('prompt')
      await dialog.accept('E2E Legacy Archive Passphrase 2026')
    })
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /Criar arquivo de resgate criptografado/ }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^contabilidade-pj-dados-legados-.*\.json$/i)
    const path = await download.path()
    expect(path).toBeTruthy()
    const encryptedArchive = await readFile(path, 'utf8')
    const envelope = JSON.parse(encryptedArchive)
    expect(envelope).toMatchObject({
      format: 'contabilidade-pj-encrypted-backup',
      version: 2,
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA-256',
      backupVersion: 1,
    })
    expect(encryptedArchive).not.toContain('E2E PRIVATE LEGACY PAYLOAD')
    expect(encryptedArchive).not.toContain('E2E PRIVATE LEGACY COMPANY')

    expect(await page.evaluate(() => localStorage.getItem('pj_tx2'))).toBe(legacyTransactionsRaw)
    expect(await page.evaluate(() => localStorage.getItem('pj_empresa'))).toBe(legacyCompanyRaw)
    await expect(page.getByText(/cópias antigas continuam intactas/i)).toBeVisible()
  })

  test('migração inicial sem vínculo — ativa o cofre e preserva dados globais sem importá-los', async ({ page }) => {
    const legacyState = [{ id: 'E2E GLOBAL UNASSIGNED', valor: 1200 }]
    await page.addInitScript(value => {
      localStorage.setItem('pj_tx2', JSON.stringify(value))
    }, legacyState)

    await page.goto('/')
    await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)
    const authForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await authForm.locator('input[type="email"]').fill(email)
    await authForm.locator('input[type="password"]').fill(password)
    await authForm.locator('button[type="submit"]').click()

    await expect(page.getByRole('heading', { name: 'Configure seu cofre' })).toBeVisible()
    const passphrases = page.locator('input[type="password"]')
    await passphrases.nth(0).fill(vaultPassphrase)
    await passphrases.nth(1).fill(vaultPassphrase)
    await page.getByRole('button', { name: 'Criar cofre e gerar recuperação' }).click()
    await expect(page.locator('textarea[aria-label="Chave de recuperação do cofre"]')).toBeVisible()
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Confirmar e ativar o cofre' }).click()

    await expect(page.getByRole('status').filter({
      hasText: /continuam fora da criptografia do cofre/i,
    })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Guarde sua chave de recuperação' })).toBeHidden()
    await expect(page.locator('.app-bottom-nav')).toBeVisible({ timeout: 30_000 })
    expect(await page.evaluate(() => localStorage.getItem('pj_tx2')))
      .toBe(JSON.stringify(legacyState))
    await expect.poll(
      async () => (await readVaultSnapshotMetadata(page))?.hasKeyring === true,
      { timeout: 15_000 },
    ).toBe(true)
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

    const transactionsTab = nav.getByText('Lançamentos', { exact: true }).locator('..')
    await transactionsTab.click()
    const launchesPdfButton = page.getByRole('button', { name: 'Gerar PDF' })
    await expect(launchesPdfButton).toBeVisible()
    const filtersButton = page.getByRole('button', { name: /Filtros/ })
    const filtersBox = await filtersButton.boundingBox()
    const launchesButtonBox = await launchesPdfButton.boundingBox()
    expect(launchesButtonBox.y).toBeGreaterThan(filtersBox.y + filtersBox.height)
    const readDownloadedPdf = async expectedCount => {
      const downloadPromise = page.waitForEvent('download', { timeout: 20_000 })
      await launchesPdfButton.click()
      const download = await downloadPromise
      expect(download.suggestedFilename()).toBe('contabilidade-pj-lancamentos.pdf')
      const pdfPath = await download.path()
      const pdfText = (await readFile(pdfPath)).toString('latin1')
      expect(pdfText).toContain(`TOTAL DE LANCAMENTOS: ${expectedCount}`)
    }

    const monthlyCount = Number(await page.getByTestId('launches-filtered-count').getAttribute('data-count'))
    await readDownloadedPdf(monthlyCount)

    await filtersButton.click()
    await page.getByRole('combobox', { name: 'Período' }).selectOption('todos')
    const allPeriodsCount = Number(await page.getByTestId('launches-filtered-count').getAttribute('data-count'))
    expect(allPeriodsCount).toBeGreaterThanOrEqual(monthlyCount)
    await readDownloadedPdf(allPeriodsCount)

    if (allPeriodsCount > 0) {
      const firstTransactionCard = page.locator('[data-testid="transaction-card"]').first()
      await expect(firstTransactionCard).toBeVisible()
      const selectedClinicName = (await firstTransactionCard.locator('p').first().innerText()).trim()
      await page.getByRole('textbox', { name: 'Pesquisar Lançamento' }).fill(selectedClinicName)
      const filteredCount = Number(await page.getByTestId('launches-filtered-count').getAttribute('data-count'))
      expect(filteredCount).toBeGreaterThan(0)
      await expect(page.locator('[data-testid="transaction-card"]')).toHaveCount(filteredCount)
      await readDownloadedPdf(filteredCount)
    } else {
      expect(await page.locator('[data-testid="transaction-card"]').count()).toBe(0)
    }

    await page.getByRole('button', { name: /Despesa/ }).first().click()
    const expenseDialog = page.getByRole('dialog')
    const expenseCategorySelect = expenseDialog.locator('select').first()
    const expenseCategoryOptions = (await expenseCategorySelect.locator('option').allTextContents())
      .filter(option => option !== 'Selecione...')
    expect(expenseCategoryOptions).toContain('Conta Bancária')
    expect(expenseCategoryOptions).not.toContain('Conta')

    await expenseDialog.getByRole('button', { name: /Favs/ }).click()
    const expenseFavoritesDialog = page.getByRole('dialog').last()
    const favoriteOptions = (await expenseFavoritesDialog.locator('button').allTextContents())
      .map(option => option.trim())
    expect(favoriteOptions).toEqual(expenseCategoryOptions)

    await expenseFavoritesDialog.getByRole('button', { name: 'Material' }).click()
    await expect(expenseCategorySelect).toHaveValue('Material')
    await expenseDialog.getByRole('button', { name: '✕' }).click()

    const annualTab = nav.getByText('Dados Anuais', { exact: true }).locator('..')
    await annualTab.click()
    const chartExplanationLabels = await page.locator('button[aria-label^="Explicação de "]').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')))
    expect(chartExplanationLabels).toEqual(["Explicação de Receita total","Explicação de Despesas totais","Explicação de Custos operacionais","Explicação de Composição dos custos operacionais","Explicação de Custos operacionais / Receita (%)","Explicação de Margem gerencial (%)","Explicação de Carga tributária estimada / Receita (%)","Explicação de Lucro líquido","Explicação de Impostos pagos","Explicação de Pró-labore","Explicação de INSS","Explicação de IRRF PF","Explicação de Distribuição de lucros","Explicação de Margem líquida","Explicação de Receita média mensal","Explicação de Evolução mês a mês"])

    const compositionChart = page.getByTestId('annual-expense-composition-chart')
    await expect(compositionChart).toBeVisible()
    const compositionTitleBox = await compositionChart.getByTestId('annual-expense-composition-title').boundingBox()
    const compositionTotalBox = await compositionChart.getByTestId('annual-expense-composition-total-value').boundingBox()
    expect(compositionTotalBox.y).toBeGreaterThanOrEqual(compositionTitleBox.y + compositionTitleBox.height)

    const planningTab = nav.getByText('Planejamento PF', { exact: true }).locator('..')
    await planningTab.click()
    await expect(page.getByPlaceholder('Pesquisar despesa...')).toBeVisible()
    await page.getByRole('button', { name: 'Visão anual' }).click()
    await expect(page.getByTestId('pf-expenses-panel')).toHaveAttribute('data-loaded', 'true', { timeout: 15_000 })
    const paymentDates = await page.getByTestId('pf-expense-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-payment-date')).filter(Boolean))
    expect(paymentDates).toEqual([...paymentDates].sort((a, b) => b.localeCompare(a)))
  })

  test('configurações — opções existentes permanecem acessíveis', async ({ page }) => {
    await page.getByRole('button', { name: 'Configurações' }).click()
    await expect(page.getByText('⭐ Favoritos', { exact: true })).toBeVisible()
    await expect(page.getByText('📤 Exportar dados', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sincronizar agora' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Alterar frase-senha do cofre local/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Alterar senha da conta/ })).toBeVisible()
    await page.getByRole('button', { name: '✕' }).click()
  })

  test('tributação — painel apresenta os principais indicadores', async ({ page }) => {
    const home = page.locator('.app-bottom-nav').getByText('Início', { exact: true }).locator('..')
    await home.click()
    const taxationButton = page.getByRole('button', { name: /Ver Tributação/i })
    await expect(taxationButton).toBeVisible({ timeout: 15_000 })
    await taxationButton.click()
    await expect(page.getByText('Tributação', { exact: true })).toBeVisible()
    const taxationDialog = page.getByRole('dialog')
    for (const label of [/DAS\s*[—-]\s*Simples Nacional/i, /Pró-labore/i, /INSS do Sócio/i, /Contabilidade/i, /IRRF/i, /Total de Obrigações/i]) {
      await expect(taxationDialog.getByText(label).first()).toBeVisible({ timeout: 10_000 })
    }
    await expect(taxationDialog).not.toContainText(/DARF|concilia[cç][aã]o/i)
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
    await ensureVaultUnlocked(page)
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

  test('PWA — Dados Anuais e DRE permanecem disponíveis após perda de rede', async ({ page, context }) => {
    await page.reload()
    await ensureVaultUnlocked(page)

    const annualTab = page.locator('.app-bottom-nav').getByText('Dados Anuais', { exact: true }).locator('..')
    await annualTab.click()
    const dreToggle = page.getByRole('button', { name: /DRE gerencial trimestral/ })
    await expect(dreToggle).toBeVisible()
    await expect(dreToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByText('Resultado financeiro líquido', { exact: true })).toHaveCount(0)

    await context.setOffline(true)
    try {
      await page.reload()
      await ensureVaultUnlocked(page)
      await expect(page).toHaveTitle(/Marcus Vinícius Porto Souza LTDA/i)

      const cachedVault = await readVaultSnapshotMetadata(page)
      expect(cachedVault).toMatchObject({ hasKeyring: true, hasCache: true })
      expect(cachedVault.serialized).not.toContain('pj_tx2')

      const annualTabOffline = page.locator('.app-bottom-nav').getByText('Dados Anuais', { exact: true }).locator('..')
      await annualTabOffline.click()
      const offlineDreToggle = page.getByRole('button', { name: /DRE gerencial trimestral/ })
      await expect(offlineDreToggle).toBeVisible()
      await offlineDreToggle.click()
      await expect(offlineDreToggle).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByText('Resultado financeiro líquido', { exact: true })).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
  })

  test('CSP — política sem unsafe-inline é observada em Report-Only sem bloquear o app', async ({ page }) => {
    // Reuse the navigation already performed in beforeEach to avoid an
    // additional auth/session request and keep the production read-only suite
    // below Supabase auth rate limits.
    const navigation = browserDiagnostics?.navigationResponses
      ?.filter(entry => entry.status >= 200 && entry.status < 300 && entry.reportOnlyPolicy)
      .at(-1)
    expect(navigation?.status).toBe(200)

    const reportOnlyPolicy = navigation?.reportOnlyPolicy || ''
    expect(reportOnlyPolicy).toContain("script-src 'self'")
    expect(reportOnlyPolicy).toContain("style-src-elem 'self'")
    expect(reportOnlyPolicy).toContain("style-src-attr 'none'")
    expect(reportOnlyPolicy).not.toMatch(/(?:script-src|style-src(?:-elem|-attr)?)[^;]*unsafe-inline/i)

    // The policy blocks inline scripts and all inline style markup/attributes.
    // The current app must remain fully functional using same-origin bundles and CSS.
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(150)

    const violations = await page.evaluate(() => window.__e2eSecurityPolicyViolations || [])
    const reportOnlyViolations = violations.filter(violation =>
      violation.disposition === 'report'
      && violation.originalPolicy.includes("script-src 'self'")
      && violation.originalPolicy.includes("style-src-elem 'self'")
      && violation.originalPolicy.includes("style-src-attr 'none'")
      && !/(?:script-src|style-src(?:-elem|-attr)?)[^;]*unsafe-inline/i.test(violation.originalPolicy)
    )
    const scriptReportOnlyViolations = reportOnlyViolations.filter(violation =>
      violation.directive.startsWith('script-src')
    )
    const styleElementReportOnlyViolations = reportOnlyViolations.filter(violation =>
      violation.directive.startsWith('style-src-elem')
    )
    const styleAttributeReportOnlyViolations = reportOnlyViolations.filter(violation =>
      violation.directive.startsWith('style-src-attr')
    )
    expect(scriptReportOnlyViolations).toEqual([])
    expect(styleElementReportOnlyViolations).toEqual([])
    expect(styleAttributeReportOnlyViolations).toEqual([])

    const enforcingPolicyViolations = violations.filter(violation =>
      violation.disposition === 'enforce'
      && !(process.env.E2E_TARGET === 'preview' && String(violation.blockedURI).startsWith('https://vercel.live/'))
    )
    expect(enforcingPolicyViolations).toEqual([])
    console.log('CSP_REPORT_ONLY_BASELINE=' + JSON.stringify({
      reportOnlyCount: reportOnlyViolations.length,
      reportOnlyScriptViolationCount: scriptReportOnlyViolations.length,
      reportOnlyStyleElementViolationCount: styleElementReportOnlyViolations.length,
      reportOnlyStyleAttributeViolationCount: styleAttributeReportOnlyViolations.length,
      inlineExecutableScripts: await page.locator('script:not([src])').evaluateAll(nodes =>
        nodes.filter(node => !node.type || /javascript|ecmascript/i.test(node.type))
          .map(node => ({ id: node.id || null, type: node.type || 'classic', bytes: node.textContent?.length || 0 }))
      ),
      reportOnlyDirectives: [...new Set(reportOnlyViolations.map(violation => violation.directive))].sort(),
      reportOnlySamples: reportOnlyViolations.slice(0, 100),
      enforcingPolicyViolationCount: enforcingPolicyViolations.length,
      enforcingPolicyViolations: enforcingPolicyViolations.map(({ directive, blockedURI, sourceFile }) => ({
        directive,
        blockedURI,
        sourceFile,
      })),
    }))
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
    await ensureVaultUnlocked(page)
    expect(errors).toEqual([])
  })
})
