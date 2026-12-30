import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const email = process.env.E2E_QA_EMAIL
const password = process.env.E2E_QA_PASSWORD
const backupPassword = process.env.E2E_QA_BACKUP_PASSWORD
const productionHosts = new Set([
  'contabilidade-pj.vercel.app',
  'contabilidade-pj-mvportosouza.vercel.app',
  'contabilidade-pj-git-main-mvportosouza.vercel.app',
])
const approvedQaBackendId = 'iuthzochhxqhqawvymvu'
const approvedQaHost = 'contabilidade-pj-git-qa-mvportosouza.vercel.app'

function assertQaTarget() {
  if (process.env.E2E_TARGET !== 'qa') {
    throw new Error('BLOQUEADO: a suíte de escrita só pode rodar com E2E_TARGET=qa.')
  }
  const configuredUrl = process.env.E2E_BASE_URL
  if (!configuredUrl) throw new Error('Configure E2E_BASE_URL.')
  const url = new URL(configuredUrl)
  const previewMode = process.env.E2E_QA_PREVIEW_MODE === 'true'
  const suppliedHost = url.hostname.toLowerCase()
  const approvedPreviewHost = /^contabilidade-[a-z0-9-]+-mvportosouza\.vercel\.app$/
  const validHost = previewMode
    ? approvedPreviewHost.test(suppliedHost)
    : suppliedHost === approvedQaHost

  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !validHost) {
    throw new Error(previewMode
      ? 'BLOQUEADO: URL não corresponde ao Preview de integração aprovado.'
      : 'BLOQUEADO: URL de execução não corresponde ao host QA aprovado.')
  }
  if (productionHosts.has(suppliedHost)) throw new Error('BLOQUEADO: a suíte não pode operar em produção.')
  if (previewMode && (!/^[0-9a-f]{40}$/.test(process.env.E2E_QA_EXPECTED_SHA || '') || process.env.E2E_QA_EXPECTED_SHA !== process.env.GITHUB_SHA)) {
    throw new Error('BLOQUEADO: o SHA do Preview não corresponde à revisão do workflow.')
  }
  if (
    process.env.E2E_QA_BACKEND_ID !== approvedQaBackendId ||
    process.env.E2E_QA_EXPECTED_BACKEND_ID !== approvedQaBackendId
  ) {
    throw new Error('BLOQUEADO: projeto Supabase não corresponde ao backend QA aprovado.')
  }
}

const vaultPassphrase = process.env.E2E_QA_VAULT_PASSPHRASE || 'E2E QA local vault phrase 2026'

async function signInQaIfNeeded(page) {
  const loginForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
  const gateTitle = page.getByRole('heading', { name: 'Cofre financeiro local' })
  const setupHeading = page.getByRole('heading', { name: 'Configure seu cofre' })
  const unlockHeading = page.getByRole('heading', { name: 'Desbloqueie seu cofre' })
  const signOut = page.getByRole('button', { name: /^Sair$/i })

  // The app shell can briefly remain mounted behind AuthGate after logout.
  // Only the login form, vault gate, or authenticated sign-out control proves
  // which state is active; the shell alone is not an authentication signal.
  await expect.poll(async () => (
    await loginForm.isVisible().catch(() => false)
    || await gateTitle.isVisible().catch(() => false)
    || await setupHeading.isVisible().catch(() => false)
    || await unlockHeading.isVisible().catch(() => false)
    || await signOut.isVisible().catch(() => false)
  ), {
    timeout: 30_000,
    message: 'Após navegação/reload, o login, o cofre ou a sessão autenticada deve estar montado.',
  }).toBe(true)

  if (!(await loginForm.isVisible().catch(() => false))) return

  const emailInput = loginForm.locator('input[type="email"]')
  await expect(emailInput).toBeEnabled({ timeout: 15_000 })
  await emailInput.fill(email)
  await loginForm.locator('input[type="password"]').fill(password)
  await loginForm.locator('button[type="submit"]').click()
  await expect(loginForm).toBeHidden({
    timeout: 30_000,
    message: 'O formulário de login deve desaparecer após o envio das credenciais QA.',
  })
  await expect.poll(async () => (
    await gateTitle.isVisible().catch(() => false)
    || await setupHeading.isVisible().catch(() => false)
    || await unlockHeading.isVisible().catch(() => false)
    || await signOut.isVisible().catch(() => false)
  ), {
    timeout: 30_000,
    message: 'A autenticação QA deve estabelecer a sessão antes de continuar.',
  }).toBe(true)
}

async function settleQaStorage(page) {
  const conflict = page.locator('[role="alert"]').filter({
    hasText: /Há uma versão mais recente na nuvem\. Seus dados locais foram preservados\./,
  })
  const pending = page.locator('[role="alert"]').filter({
    hasText: /Sincronizando seus dados com segurança|Alteração salva neste dispositivo\. Sincronizando/,
  })

  // The QA account contains synthetic data only. When a previous local
  // write is newer than the cloud snapshot, keep that local copy, let it sync,
  // and re-check instead of allowing the conflict banner to intercept clicks.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await conflict.isVisible().catch(() => false)) {
      const keepLocal = conflict.getByRole('button', { name: 'Manter dados deste dispositivo' })
      await expect(keepLocal).toBeEnabled({ timeout: 10_000 })
      await keepLocal.click()
      await expect(conflict).toBeHidden({ timeout: 30_000 })
    }

    await expect(pending).toBeHidden({ timeout: 30_000 })
    if (!(await conflict.isVisible().catch(() => false))) return
  }

  await expect(conflict).toBeHidden({ timeout: 10_000 })
}

async function ensureVaultUnlocked(page, localVaultPassphrase = vaultPassphrase) {
  await signInQaIfNeeded(page)
  const gateTitle = page.getByRole('heading', { name: 'Cofre financeiro local' })
  const signOut = page.getByRole('button', { name: /^Sair$/i })
  const setupHeading = page.getByRole('heading', { name: 'Configure seu cofre' })
  const unlockHeading = page.getByRole('heading', { name: 'Desbloqueie seu cofre' })
  const appShell = page.locator('.app-bottom-nav')

  await expect.poll(async () => (
    await setupHeading.isVisible().catch(() => false)
    || await unlockHeading.isVisible().catch(() => false)
    || (
      await signOut.isVisible().catch(() => false)
      && await appShell.isVisible().catch(() => false)
    )
  ), {
    timeout: 30_000,
    message: 'O cofre deve estar configurável/desbloqueável ou o shell deve pertencer a uma sessão autenticada.',
  }).toBe(true)

  if (await appShell.isVisible().catch(() => false)) {
    await expect(signOut).toBeVisible({ timeout: 25_000 })
  } else if (await setupHeading.isVisible().catch(() => false)) {
    const inputs = page.locator('input[type="password"]')
    await inputs.nth(0).fill(localVaultPassphrase)
    await inputs.nth(1).fill(localVaultPassphrase)
    await page.getByRole('button', { name: 'Criar cofre e gerar recuperação' }).click()

    const recovery = page.locator('textarea[aria-label="Chave de recuperação do cofre"]')
    await expect(recovery).toBeVisible()
    expect(await recovery.inputValue()).toMatch(/^[A-Za-z0-9+/]+=*$/)

    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Confirmar e ativar o cofre' }).click()
  } else if (await unlockHeading.isVisible().catch(() => false)) {
    await page.locator('input[type="password"]').fill(localVaultPassphrase)
    await page.getByRole('button', { name: 'Desbloquear', exact: true }).click()
  } else {
    throw new Error('Estado inesperado do cofre local durante o E2E QA.')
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
          schemaVersion: row.schemaVersion,
          hasKeyring: Boolean(row.keyring),
          hasCache: Boolean(row.cacheEnvelope),
          hasQueue: Boolean(row.queueEnvelope),
          keyringSerialized: JSON.stringify(row.keyring),
          cacheEnvelopeSerialized: JSON.stringify(row.cacheEnvelope),
          queueEnvelopeSerialized: JSON.stringify(row.queueEnvelope),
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

async function clearVaultPayloadsPreservingKeyring(page) {
  return page.evaluate(async () => {
    const openRequest = indexedDB.open('contabilidade-pj-local-vault', 1)
    const database = await new Promise((resolve, reject) => {
      openRequest.onsuccess = () => resolve(openRequest.result)
      openRequest.onerror = () => reject(openRequest.error)
    })

    return new Promise((resolve, reject) => {
      const transaction = database.transaction('snapshots', 'readwrite')
      const store = transaction.objectStore('snapshots')
      const request = store.getAll()
      let found = false
      request.onsuccess = () => {
        const row = request.result.find(item => item.userId)
        if (!row?.keyring) return
        found = true
        row.cacheEnvelope = null
        row.queueEnvelope = null
        store.put(row)
      }
      request.onerror = () => {
        database.close()
        reject(request.error)
      }
      transaction.oncomplete = () => {
        database.close()
        resolve(found)
      }
      transaction.onerror = () => {
        database.close()
        reject(transaction.error)
      }
      transaction.onabort = () => {
        database.close()
        reject(transaction.error || new Error('Vault snapshot clear aborted'))
      }
    })
  })
}

async function openTransactions(page) {
  const nav = page.locator('.app-bottom-nav')
  await expect(nav).toBeVisible()
  await nav.getByRole('button', { name: 'Lançamentos' }).click()
}

async function openNewRevenue(page) {
  const button = page.getByRole('button', { name: /\+ Receita/ }).first()
  await expect(button).toBeVisible()
  await button.click()
  const dialog = page.getByRole('dialog').last()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Nome da Clínica *', { exact: true })).toBeVisible()
  return dialog
}

async function submitRevenueForm(page, dialog, name) {
  const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: name })
  const submit = dialog.getByRole('button', { name: 'Registrar Receita', exact: true })
  const click = submit.click({ timeout: 8_000 }).catch(async error => {
    // Saving closes the modal after persistence. Some Chromium runs report the
    // click target detached while React removes that modal; accept that only
    // when the exact newly-created transaction is visible and the dialog closed.
    const saved = await card.count().catch(() => 0)
    const closed = await dialog.isHidden().catch(() => false)
    if (saved === 1 && closed) return
    throw error
  })

  await Promise.all([
    click,
    expect(card).toHaveCount(1, { timeout: 20_000 }),
    expect(dialog).toBeHidden({ timeout: 20_000 }),
  ])
  await settleQaStorage(page)
}

async function fillRevenueForm(page, dialog, name, amount, { submit = true } = {}) {
  await dialog.getByPlaceholder('Ex: Clínica OralMax').fill(name)
  await dialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10))
  await dialog.locator('input[placeholder="0,00"]').first().fill(amount)

  if (submit) await submitRevenueForm(page, dialog, name)
}

async function openCardActions(page, card) {
  await settleQaStorage(page)
  // Keep transaction actions clear of the fixed bottom navigation on smaller viewports.
  await card.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
  const edit = card.getByRole('button', { name: /Editar/i })
  if (!(await edit.isVisible().catch(() => false))) {
    const toggle = card.getByRole('button', { name: '▾', exact: true })
    await toggle.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest' }))
    await toggle.click()
  }
}

test.describe('E2E QA — conta isolada (operações sintéticas)', () => {
  test.beforeEach(async ({ page }) => {
    assertQaTarget()
    if (!email || !password) throw new Error('Configure E2E_QA_EMAIL e E2E_QA_PASSWORD.')
    if (!backupPassword || backupPassword.length < 8) throw new Error('Configure E2E_QA_BACKUP_PASSWORD com pelo menos 8 caracteres.')

    const expectedSupabaseHost = `${approvedQaBackendId}.supabase.co`
    const observedSupabaseHosts = new Set()
    page.on('request', request => {
      try {
        const hostname = new URL(request.url()).hostname.toLowerCase()
        if (hostname.endsWith('.supabase.co')) observedSupabaseHosts.add(hostname)
      } catch {
        // Ignore non-URL requests; only Supabase hosts are relevant here.
      }
    })

    await page.goto('/')
    const form = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await ensureVaultUnlocked(page)
    await expect.poll(
      () => observedSupabaseHosts.has(expectedSupabaseHost),
      { timeout: 10_000, message: `O navegador deve se conectar ao Supabase QA ${expectedSupabaseHost}.` }
    ).toBe(true)
    expect([...observedSupabaseHosts].filter(host => host !== expectedSupabaseHost)).toEqual([])
  })

  test('cria, edita e exclui somente um lançamento sintético', async ({ page }) => {
    const marker = `E2E QA ${Date.now()}`
    const transactionName = `${marker} Clínica`
    await openTransactions(page)
    const dialog = await openNewRevenue(page)
    await dialog.getByPlaceholder('Ex: Clínica OralMax').fill(transactionName)
    await dialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10))
    await dialog.locator('input[placeholder="0,00"]').first().fill('12345')
    await dialog.getByRole('button', { name: 'Registrar Receita', exact: true }).click()
    const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(card).toHaveCount(1, { timeout: 15_000 })
    try {
      await openCardActions(page, card)
      const editButton = card.getByRole('button', { name: /Editar/i })
      await expect(editButton).toBeVisible()
      await editButton.click()
      const editDialog = page.getByRole('dialog').last()
      await expect(editDialog).toBeVisible()
      await editDialog.getByPlaceholder('Ex: Clínica OralMax').fill(`${transactionName} Editada`)
      await editDialog.getByRole('button', { name: 'Salvar Alterações', exact: true }).click()
      const editedName = `${transactionName} Editada`
      const editedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: editedName })
      await expect(editedCard).toHaveCount(1, { timeout: 15_000 })
      await openCardActions(page, editedCard)
      const deleteButton = editedCard.getByRole('button', { name: /Excluir/i })
      await expect(deleteButton).toBeVisible()
      await deleteButton.click()
      await expect(page.getByText(editedName, { exact: true })).toHaveCount(0)
      await settleQaStorage(page)
    } finally {
      if (!page.isClosed()) {
        const remaining = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker }).first()
        if (await remaining.count().catch(() => 0)) {
          await openCardActions(page, remaining).catch(() => {})
          await remaining.getByRole('button', { name: /Excluir/i }).click().catch(() => {})
        }
      }
    }
  })

  test('logout bloqueia a chave em memória mas preserva o cofre e exige só um desbloqueio no login seguinte', async ({ page }) => {
    const initial = await readVaultSnapshotMetadata(page)
    expect(initial).toMatchObject({ hasKeyring: true })
    const initialSerialized = initial.serialized

    await page.getByRole('button', { name: /^Sair$/i }).click()
    const loginForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await expect(loginForm.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 })

    const afterLogout = await readVaultSnapshotMetadata(page)
    expect(afterLogout).not.toBeNull()
    expect(afterLogout.hasKeyring).toBe(true)
    expect(afterLogout.serialized).toBe(initialSerialized)

    await ensureVaultUnlocked(page)

    const afterUnlock = await readVaultSnapshotMetadata(page)
    expect(afterUnlock).toMatchObject({ hasKeyring: true })
    await expect(page.getByRole('heading', { name: 'Cofre financeiro local' })).toBeHidden()

    // Repeated saves/syncs inside the unlocked session must not return to the
    // unlock screen or ask for the local passphrase again.
    await openTransactions(page)
    for (let index = 0; index < 2; index += 1) {
      const marker = `E2E QA SESSION ${Date.now()} ${index}`
      const dialog = await openNewRevenue(page)
      await fillRevenueForm(page, dialog, marker, String(1000 + index))
      await expect(page.locator('[data-testid="transaction-card"]').filter({ hasText: marker }))
        .toHaveCount(1, { timeout: 15_000 })
      await expect(page.getByRole('heading', { name: 'Cofre financeiro local' })).toBeHidden()
      const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
      await openCardActions(page, card)
      await card.getByRole('button', { name: /Excluir/i }).click()
      await settleQaStorage(page)
      await expect(page.getByText(marker, { exact: true })).toHaveCount(0)
      await expect(page.getByRole('heading', { name: 'Cofre financeiro local' })).toBeHidden()
    }
  })

  test('recuperação por chave — migrações e nova frase-senha são validadas antes de desbloquear', async ({ browser }) => {
    // Argon2id recovery performs a full memory-hard derivation in Chromium.
    test.setTimeout(90_000)
    // Use a fresh browser profile so the test creates a synthetic device-local
    // vault and can safely retain the one-time recovery key only in test memory.
    const context = await browser.newContext({
      baseURL: process.env.E2E_BASE_URL,
      extraHTTPHeaders: {
        'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
        'x-vercel-set-bypass-cookie': 'true',
      },
    })
    try {
      const page = await context.newPage()
      const observedSupabaseHosts = new Set()
      page.on('request', request => {
        try {
          const hostname = new URL(request.url()).hostname.toLowerCase()
          if (hostname.endsWith('.supabase.co')) observedSupabaseHosts.add(hostname)
        } catch {}
      })

      await page.goto('/')
      const loginForm = page.locator('form').filter({ has: page.locator('input[type="email"]') })
      await expect(loginForm.locator('input[type="email"]')).toBeVisible({ timeout: 20_000 })
      await loginForm.locator('input[type="email"]').fill(email)
      await loginForm.locator('input[type="password"]').fill(password)
      await loginForm.locator('button[type="submit"]').click()

      const setupHeading = page.getByRole('heading', { name: 'Configure seu cofre' })
      await expect(setupHeading).toBeVisible({ timeout: 30_000 })
      const initialPassphrase = 'E2E QA recovery phrase before 2026'
      const nextPassphrase = 'E2E QA recovery phrase after 2026'
      const setupInputs = page.locator('input[type="password"]')
      await setupInputs.nth(0).fill(initialPassphrase)
      await setupInputs.nth(1).fill(initialPassphrase)
      await page.getByRole('button', { name: 'Criar cofre e gerar recuperação' }).click()

      const recoveryLocator = page.locator('textarea[aria-label="Chave de recuperação do cofre"]')
      await expect(recoveryLocator).toBeVisible()
      const recoveryKey = await recoveryLocator.inputValue()
      expect(recoveryKey).toMatch(/^[A-Za-z0-9+/]+=*$/)
      await page.getByRole('checkbox').check()
      await page.getByRole('button', { name: 'Confirmar e ativar o cofre' }).click()
      await expect(page.locator('.app-bottom-nav')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
      await expect.poll(
        () => observedSupabaseHosts.has(`${approvedQaBackendId}.supabase.co`),
        { timeout: 15_000 },
      ).toBe(true)

      await page.getByRole('button', { name: /^Sair$/i }).click()
      await expect(loginForm.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 })
      await loginForm.locator('input[type="email"]').fill(email)
      await loginForm.locator('input[type="password"]').fill(password)
      await loginForm.locator('button[type="submit"]').click()

      const unlockHeading = page.getByRole('heading', { name: 'Desbloqueie seu cofre' })
      await expect(unlockHeading).toBeVisible({ timeout: 30_000 })
      await page.getByRole('button', { name: 'Esqueci a frase-senha' }).click()
      await expect(page.getByRole('heading', { name: 'Recuperar acesso' })).toBeVisible()
      await page.locator('textarea').fill(recoveryKey)
      const recoveryInputs = page.locator('input[type="password"]')
      await recoveryInputs.nth(0).fill(nextPassphrase)
      await recoveryInputs.nth(1).fill(nextPassphrase)
      await page.getByRole('button', { name: 'Recuperar e definir nova senha' }).click()

      await expect(page.locator('.app-bottom-nav')).toBeVisible({ timeout: 30_000 })
      const recoveryNotice = page.locator('[role="status"]').filter({ hasText: /Acesso recuperado/i })
      await expect(recoveryNotice).toBeVisible()
      const noticeDismiss = recoveryNotice.getByRole('button', { name: 'Fechar aviso do cofre' })
      const signOutAfterRecovery = page.getByRole('button', { name: /^Sair$/i })
      const [dismissBox, signOutBox] = await Promise.all([
        noticeDismiss.boundingBox(),
        signOutAfterRecovery.boundingBox(),
      ])
      expect(dismissBox).toBeTruthy()
      expect(signOutBox).toBeTruthy()
      expect(
        dismissBox.x + dismissBox.width <= signOutBox.x
        || signOutBox.x + signOutBox.width <= dismissBox.x
        || dismissBox.y + dismissBox.height <= signOutBox.y
        || signOutBox.y + signOutBox.height <= dismissBox.y,
        'O botão de fechar o aviso não pode sobrepor o botão Sair.',
      ).toBe(true)
      const recoveredVault = await readVaultSnapshotMetadata(page)
      expect(recoveredVault).toMatchObject({ hasKeyring: true })
      expect(recoveredVault.serialized).not.toContain(recoveryKey)

      await signOutAfterRecovery.click()
      await expect(loginForm.locator('input[type="email"]')).toBeVisible({ timeout: 15_000 })
      await loginForm.locator('input[type="email"]').fill(email)
      await loginForm.locator('input[type="password"]').fill(password)
      await loginForm.locator('button[type="submit"]').click()
      await expect(unlockHeading).toBeVisible({ timeout: 30_000 })
      await page.locator('input[type="password"]').fill(nextPassphrase)
      await page.getByRole('button', { name: 'Desbloquear', exact: true }).click()
      await expect(page.locator('.app-bottom-nav')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole('heading', { name: 'Cofre financeiro local' })).toBeHidden()

      expect([...observedSupabaseHosts].filter(host => host !== `${approvedQaBackendId}.supabase.co`)).toEqual([])
      console.log('LOCAL_VAULT_RECOVERY_E2E=' + JSON.stringify({
        recoveryKeyLength: recoveryKey.length,
        recoveredKeyring: recoveredVault.hasKeyring,
        verifiedNewPassphrase: true,
      }))
    } finally {
      await context.close()
    }
  })

  test('CORS QA — preflight delete-account aceita somente a origem oficial QA', async ({ page }) => {
    const origin = 'https://contabilidade-pj-git-qa-mvportosouza.vercel.app'
    const response = await page.request.fetch(
      `https://${approvedQaBackendId}.supabase.co/functions/v1/delete-account`,
      {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization, x-client-info, apikey, content-type',
        },
      },
    )

    expect(response.status()).toBe(204)
    expect(response.headers()['access-control-allow-origin']).toBe(origin)
    expect(response.headers()['access-control-allow-methods']).toContain('POST')
    expect(response.headers()['access-control-allow-methods']).toContain('OPTIONS')
    expect(response.headers()['access-control-allow-headers']).toContain('authorization')
    expect(response.headers()['access-control-allow-headers']).toContain('content-type')
  })

  test('exporta, importa e recupera backup fiscal e despesas PF criptografadas sem expor plaintext no IndexedDB', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `E2E QA BACKUP ${Date.now()}`
    const transactionName = `${marker} Clínica`
    const fiscal = {
      notaGerada: true,
      numeroNota: `NF-E2E-${Date.now()}`,
      dataEmissao: new Date().toISOString().slice(0, 10),
      taxaISS: '2,00',
      informadoContab: true,
      recebido: true,
      municipioPrestacao: 'Aracaju/SE',
      cnae: '8630-5/04',
      codigoServico: '04.12.01',
      nbs: '1.2301.23.00',
      indOp: '030102',
      descontoAtivo: true,
      descontoTipo: 'percentual',
      descontoValor: '10,00',
      issMunicipal: true,
      descricaoServico: `Prestação odontológica ${marker}`,
    }

    await page.addInitScript(() => {
      try {
        Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: undefined })
        Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: () => false })
      } catch {}
    })
    await page.reload()
    await ensureVaultUnlocked(page)

    // Remove only synthetic leftovers from interrupted backup-v12 test runs.
    // The QA account is isolated; no customer or production records match these prefixes.
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    const stalePfRows = page.locator('[data-testid="pf-expense-row"]').filter({
      hasText: /E2E QA PF \d+ consulta/,
    })
    for (let index = await stalePfRows.count() - 1; index >= 0; index -= 1) {
      await stalePfRows.nth(index).getByRole('button', { name: 'Excluir', exact: true }).click()
    }
    await settleQaStorage(page)

    await openTransactions(page)
    const staleBackupCards = page.locator('[data-testid="transaction-card"]').filter({
      hasText: /E2E QA BACKUP \d+ Clínica/,
    })
    for (let index = await staleBackupCards.count() - 1; index >= 0; index -= 1) {
      const staleCard = staleBackupCards.nth(index)
      await openCardActions(page, staleCard)
      await staleCard.getByRole('button', { name: /Excluir/i }).click()
    }
    await settleQaStorage(page)

    const dialog = await openNewRevenue(page)
    await fillRevenueForm(page, dialog, transactionName, '12345', { submit: false })
    await dialog.getByPlaceholder('Descreva o serviço prestado e o período correspondente')
      .fill(fiscal.descricaoServico)
    const clickToggleAndConfirm = async (locator, expectedBorderColor = 'rgb(39, 174, 96)') => {
      const click = locator.click({ timeout: 8_000 }).catch(async error => {
        // A React state update may replace a toggle during the click. Ignore
        // the detached-target result only when the requested state is visible.
        const current = locator
        if (await current.isVisible().catch(() => false)
          && await current.evaluate(element => getComputedStyle(element).borderTopColor).catch(() => '') === expectedBorderColor) {
          return
        }
        throw error
      })
      await Promise.all([
        click,
        expect.poll(
          () => locator.evaluate(element => getComputedStyle(element).borderTopColor).catch(() => ''),
          { timeout: 8_000 },
        ).toBe(expectedBorderColor),
      ])
    }

    await clickToggleAndConfirm(dialog.getByText('✅ Sim', { exact: true }).first())
    await dialog.getByText('Informar desconto', { exact: true }).click()
    await dialog.locator('select').last().selectOption('percentual')
    await dialog.getByPlaceholder('0,00%').fill(fiscal.descontoValor)
    await clickToggleAndConfirm(dialog.getByText('✅ Sim', { exact: true }).nth(1))
    await dialog.getByText('✅ Emitida', { exact: true }).click()
    await dialog.getByPlaceholder('Número da NF').fill(fiscal.numeroNota)
    await dialog.locator('input[type="date"]').nth(1).fill(fiscal.dataEmissao)
    await dialog.getByPlaceholder('Ex: 2.5 ou 5').fill(fiscal.taxaISS)
    await clickToggleAndConfirm(dialog.getByText('✅ Sim', { exact: true }).last())

    await submitRevenueForm(page, dialog, transactionName)

    const pfExpenseDescription = `E2E QA PF ${Date.now()} consulta`
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    await page.getByRole('button', { name: '+ Cadastrar', exact: true }).click()
    const pfDialog = page.getByRole('dialog').last()
    await expect(pfDialog.getByText('Cadastro de Despesas Dedutíveis')).toBeVisible()
    await pfDialog.locator('select').first().selectOption({ label: 'Despesas médicas' })
    await pfDialog.getByPlaceholder('Ex.: consulta odontológica').fill(pfExpenseDescription)
    await pfDialog.locator('input[type="date"]').fill(new Date().toISOString().slice(0, 10))
    await pfDialog.locator('input[placeholder="0,00"]').first().fill('35000')
    await pfDialog.getByRole('button', { name: 'Salvar despesa', exact: true }).click()
    const seededPfRow = page.locator('[data-testid="pf-expense-row"]').filter({ hasText: pfExpenseDescription })
    await expect(seededPfRow).toHaveCount(1)
    await settleQaStorage(page)
    await openTransactions(page)

    const seededCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    const seededVault = await readVaultSnapshotMetadata(page)
    expect(seededVault).toMatchObject({ schemaVersion: 1, hasKeyring: true, hasCache: true, hasQueue: false })
    expect(seededVault.serialized).not.toContain(marker)
    expect(seededVault.serialized).not.toContain(fiscal.numeroNota)

    let promptCount = 0
    page.on('dialog', async dialog => {
      if (dialog.type() === 'prompt') {
        promptCount += 1
        await dialog.accept(backupPassword)
      } else {
        await dialog.dismiss()
      }
    })
    await page.getByRole('button', { name: 'Configurações' }).click()
    const exportButton = page.getByRole('button').filter({ hasText: '📤 Exportar dados' })
    await expect(exportButton).toBeVisible()
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 })
    await exportButton.click()
    const download = await downloadPromise
    const filename = download.suggestedFilename()
    expect(filename).toMatch(/^contabilidade-pj-backup-\d{4}-\d{2}-\d{2}\.json$/i)
    expect(promptCount).toBe(2)
    const downloadPath = await download.path()
    expect(downloadPath).toBeTruthy()
    const fileBuffer = await readFile(downloadPath)
    const backupText = fileBuffer.toString('utf8')
    const encryptedEnvelope = JSON.parse(backupText)
    expect(backupText).not.toContain(marker)
    expect(backupText).not.toContain(fiscal.numeroNota)
    expect(backupText).not.toContain(pfExpenseDescription)
    expect(encryptedEnvelope).toMatchObject({
      format: 'contabilidade-pj-encrypted-backup',
      version: 2,
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA-256',
      iterations: 250000,
      backupVersion: 12,
      integrity: { algorithm: 'SHA-256' },
    })
    expect(encryptedEnvelope.integrity.value).toMatch(/^[a-f0-9]{64}$/)
    expect(encryptedEnvelope.data).toBeTruthy()

    await page.getByRole('dialog').getByRole('button', { name: '✕' }).click()
    await openTransactions(page)
    const cardToRemove = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(cardToRemove).toHaveCount(1)
    await openCardActions(page, cardToRemove)
    await cardToRemove.getByRole('button', { name: /Excluir/i }).click()
    await expect(page.getByText(transactionName, { exact: true })).toHaveCount(0)

    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    const pfRowToRemove = page.locator('[data-testid="pf-expense-row"]').filter({ hasText: pfExpenseDescription })
    await expect(pfRowToRemove).toHaveCount(1)
    await pfRowToRemove.getByRole('button', { name: 'Excluir', exact: true }).click()
    await expect(pfRowToRemove).toHaveCount(0)
    await settleQaStorage(page)

    await page.getByRole('button', { name: 'Configurações' }).click()
    const importButton = page.getByRole('button').filter({ hasText: '📥 Importar dados' })
    await importButton.click()
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: filename, mimeType: 'application/json', buffer: fileBuffer,
    })
    await expect.poll(() => promptCount, { timeout: 10_000 }).toBe(3)

    // Restore intentionally keeps the current dashboard tab. The test
    // started the import from Planejamento PF, so navigate back to Lançamentos
    // before asserting the restored transaction card.
    await openTransactions(page)
    // Import success notifications are intentionally transient. Assert the
    // durable restored state instead of racing the toast's short display time.
    const importedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(importedCard).toHaveCount(1, { timeout: 30_000 })
    await expect(importedCard).toContainText(fiscal.numeroNota)
    await expect(importedCard).toContainText(fiscal.descricaoServico)

    await page.reload()
    await ensureVaultUnlocked(page)

    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    const restoredPfRow = page.locator('[data-testid="pf-expense-row"]').filter({ hasText: pfExpenseDescription })
    await expect(restoredPfRow).toHaveCount(1, { timeout: 20_000 })
    await expect(restoredPfRow).toContainText('Despesas médicas')
    await expect(restoredPfRow).toContainText('350,00')
    await settleQaStorage(page)
    await openTransactions(page)

    const restoredCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(restoredCard).toHaveCount(1, { timeout: 20_000 })
    await openCardActions(page, restoredCard)
    await restoredCard.getByRole('button', { name: /Editar/i }).click()
    const restoredDialog = page.getByRole('dialog').last()
    await expect(restoredDialog.getByPlaceholder('Número da NF')).toHaveValue(fiscal.numeroNota)
    await expect(restoredDialog.getByPlaceholder('Ex: 2.5 ou 5')).toHaveValue(fiscal.taxaISS)
    await expect(restoredDialog.getByPlaceholder('0,00%')).toHaveValue(fiscal.descontoValor)
    await expect(restoredDialog.getByPlaceholder('Descreva o serviço prestado e o período correspondente'))
      .toHaveValue(fiscal.descricaoServico)
    await restoredDialog.getByRole('button', { name: '✕' }).click()
    const restoredVault = await readVaultSnapshotMetadata(page)
    expect(restoredVault).toMatchObject({ schemaVersion: 1, hasKeyring: true, hasCache: true, hasQueue: false })
    expect(restoredVault.serialized).not.toContain(marker)
    expect(restoredVault.serialized).not.toContain(fiscal.numeroNota)
    expect(restoredVault.serialized).not.toContain(pfExpenseDescription)

    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    const pfCleanupRow = page.locator('[data-testid="pf-expense-row"]').filter({ hasText: pfExpenseDescription })
    await expect(pfCleanupRow).toHaveCount(1)
    await pfCleanupRow.getByRole('button', { name: 'Excluir', exact: true }).click()
    await expect(pfCleanupRow).toHaveCount(0)
    await settleQaStorage(page)

    const beforeInvalid = await readVaultSnapshotMetadata(page)
    const keyringBeforeInvalid = beforeInvalid.keyringSerialized
    const corrupted = JSON.parse(JSON.stringify(encryptedEnvelope))
    corrupted.integrity.value = '0'.repeat(64)
    const corruptBuffer = Buffer.from(JSON.stringify(corrupted))
    await page.getByRole('button', { name: 'Configurações' }).click()
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: 'invalid-integrity.json', mimeType: 'application/json', buffer: corruptBuffer,
    })
    await expect.poll(() => promptCount, { timeout: 10_000 }).toBe(4)
    await expect(page.getByText(/Backup corrompido|integridade/i)).toBeVisible({ timeout: 15_000 })
    const afterInvalid = await readVaultSnapshotMetadata(page)
    // Background vault persistence can advance the revision and re-encrypt the
    // same cache with a fresh AES-GCM IV while the invalid backup is rejected.
    // The rejection must preserve the keyring and the visible financial state.
    expect(afterInvalid.keyringSerialized).toBe(keyringBeforeInvalid)
    expect(afterInvalid).toMatchObject({ schemaVersion: 1, hasKeyring: true, hasCache: true, hasQueue: false })
    expect(afterInvalid.serialized).not.toContain(marker)
    expect(afterInvalid.serialized).not.toContain(fiscal.numeroNota)
    expect(afterInvalid.serialized).not.toContain(pfExpenseDescription)

    await page.getByRole('dialog').getByRole('button', { name: '✕' }).click()
    await page.locator('.app-bottom-nav').getByRole('button', { name: 'Planejamento PF' }).click()
    const pfAfterInvalid = page.locator('[data-testid="pf-expense-row"]').filter({ hasText: pfExpenseDescription })
    await expect(pfAfterInvalid).toHaveCount(0)
    await openTransactions(page)
    const finalCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(finalCard).toHaveCount(1)
    await expect(finalCard).toContainText(fiscal.numeroNota)
    await expect(finalCard).toContainText(fiscal.descricaoServico)
    await openCardActions(page, finalCard)
    await finalCard.getByRole('button', { name: /Excluir/i }).click()
    await expect(page.getByText(transactionName, { exact: true })).toHaveCount(0)
    await settleQaStorage(page)
  })

  test('cria lançamento offline, sincroniza ao reconectar e recupera da nuvem sem cache local', async ({ page, context }) => {
    test.setTimeout(90_000)
    const marker = `E2E QA OFFLINE ${Date.now()}`
    const transactionName = `${marker} Clínica`
    await ensureVaultUnlocked(page)
    await openTransactions(page)

    await context.setOffline(true)
    try {
      await expect.poll(
        () => page.evaluate(() => navigator.onLine),
        { timeout: 5_000, message: 'O navegador deve confirmar estado offline antes de criar o lançamento.' },
      ).toBe(false)
      const dialog = await openNewRevenue(page)
      await fillRevenueForm(page, dialog, transactionName, '9876')
      const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
      await expect(card).toHaveCount(1, { timeout: 15_000 })

      await expect.poll(
        async () => (await readVaultSnapshotMetadata(page))?.hasQueue === true,
        { timeout: 20_000, message: 'A gravação offline deve persistir o envelope da fila criptografada antes de prosseguir.' },
      ).toBe(true)
      const offlineVault = await readVaultSnapshotMetadata(page)
      expect(offlineVault).toMatchObject({ hasKeyring: true, hasCache: true, hasQueue: true })
      expect(offlineVault.serialized).not.toContain(marker)
    } finally {
      await context.setOffline(false)
      if (!page.isClosed()) {
        await expect.poll(
          () => page.evaluate(() => navigator.onLine),
          { timeout: 5_000, message: 'O navegador deve confirmar a reconexão antes de validar a sincronização.' },
        ).toBe(true)
        await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {})
      }
    }

    await expect.poll(async () => (await readVaultSnapshotMetadata(page))?.hasQueue, { timeout: 25_000 }).toBe(false)
    await settleQaStorage(page)
    await expect.poll(async () => (await readVaultSnapshotMetadata(page))?.hasQueue, { timeout: 25_000 }).toBe(false)
    const syncedVault = await readVaultSnapshotMetadata(page)
    expect(syncedVault).toMatchObject({ hasKeyring: true, hasCache: true, hasQueue: false })
    expect(syncedVault.serialized).not.toContain(marker)

    // Simulate an empty local snapshot while preserving the keyring. After
    // reload the app must unlock once, fetch Supabase QA and rebuild encrypted cache.
    expect(await clearVaultPayloadsPreservingKeyring(page)).toBe(true)
    await page.reload()
    await ensureVaultUnlocked(page)
    await openTransactions(page)

    const syncedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(syncedCard).toHaveCount(1, { timeout: 20_000 })
    const rehydrated = await readVaultSnapshotMetadata(page)
    expect(rehydrated).toMatchObject({ hasKeyring: true, hasCache: true, hasQueue: false })
    expect(rehydrated.serialized).not.toContain(marker)

    await openCardActions(page, syncedCard)
    const deleteButton = syncedCard.getByRole('button', { name: /Excluir/i })
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()
    await expect(page.getByText(transactionName, { exact: true })).toHaveCount(0)
  })

  test('altera a frase-senha local sem recifrar cache e permite sincronização manual', async ({ page }) => {
    test.setTimeout(90_000)
    const nextPassphrase = 'E2E QA local phrase rotated 2026'
    await ensureVaultUnlocked(page)
    const before = await readVaultSnapshotMetadata(page)
    expect(before).toMatchObject({ hasKeyring: true, hasCache: true })

    await page.getByRole('button', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: /Alterar frase-senha do cofre local/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Alterar frase-senha do cofre' })).toBeVisible()
    const fields = dialog.locator('input[type="password"]')
    await fields.nth(0).fill(vaultPassphrase)
    await fields.nth(1).fill(nextPassphrase)
    await fields.nth(2).fill(nextPassphrase)
    await dialog.getByRole('button', { name: 'Salvar nova frase-senha' }).click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    await expect(page.getByRole('status').filter({ hasText: /Frase-senha local alterada/i })).toBeVisible()

    const after = await readVaultSnapshotMetadata(page)
    expect(after.keyringSerialized).not.toBe(before.keyringSerialized)
    expect(after.cacheEnvelopeSerialized).toBe(before.cacheEnvelopeSerialized)
    expect(after.queueEnvelopeSerialized).toBe(before.queueEnvelopeSerialized)

    await page.getByRole('button', { name: /^Sair$/i }).click()
    await ensureVaultUnlocked(page, nextPassphrase)
    await expect(page.locator('.app-bottom-nav')).toBeVisible()

    await page.getByRole('button', { name: 'Configurações' }).click()
    await page.getByRole('button', { name: 'Sincronizar agora' }).click()
    await expect(page.getByText(/Sincronização concluída/i)).toBeVisible({ timeout: 20_000 })
  })

  test('reabre a PWA autenticada offline pelo Service Worker e reconecta', async ({ page, context }) => {
    const signOut = page.getByRole('button', { name: /^Sair$/i })
    await expect(signOut).toBeVisible()
    await openTransactions(page)

    // Ensure the Service Worker controls this page and the shell/build assets
    // are populated in cache before the offline navigation.
    await expect.poll(() => page.evaluate(() =>
      Boolean(navigator.serviceWorker?.controller)
    ), { timeout: 15_000 }).toBe(true)
    await page.reload()
    await ensureVaultUnlocked(page)
    await openTransactions(page)

    await context.setOffline(true)
    try {
      await page.reload()
      await ensureVaultUnlocked(page)
      await expect(page.locator('.app-bottom-nav')).toBeVisible()
      // A recarga offline volta ao Dashboard. Navegue para Lançamentos antes
      // de validar o formulário de Receita, que pertence a essa tela.
      await openTransactions(page)
      await expect(page.getByRole('button', { name: /\+ Receita/ }).first()).toBeVisible()
      await expect.poll(() => page.evaluate(() =>
        Boolean(navigator.serviceWorker?.controller)
      )).toBe(true)
    } finally {
      await context.setOffline(false)
    }

    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(signOut).toBeVisible()
    await expect(page.locator('.app-bottom-nav')).toBeVisible()
  })
})
