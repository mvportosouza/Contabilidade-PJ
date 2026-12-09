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

function assertQaTarget() {
  if (process.env.E2E_TARGET !== 'qa') {
    throw new Error('BLOQUEADO: a suíte de escrita só pode rodar com E2E_TARGET=qa.')
  }
  const configuredUrl = process.env.E2E_BASE_URL
  const allowedHost = String(process.env.E2E_QA_ALLOWED_HOST || '').trim().toLowerCase()
  if (!configuredUrl || !allowedHost) throw new Error('Configure E2E_BASE_URL e E2E_QA_ALLOWED_HOST.')
  const url = new URL(configuredUrl)
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== allowedHost) {
    throw new Error('BLOQUEADO: URL de execução não corresponde ao host QA permitido.')
  }
  if (productionHosts.has(url.hostname.toLowerCase())) throw new Error('BLOQUEADO: a suíte não pode operar em produção.')
  if (
    process.env.E2E_QA_BACKEND_ID !== approvedQaBackendId ||
    process.env.E2E_QA_EXPECTED_BACKEND_ID !== approvedQaBackendId
  ) {
    throw new Error('BLOQUEADO: projeto Supabase não corresponde ao backend QA aprovado.')
  }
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

async function fillRevenueForm(dialog, name, amount) {
  await dialog.getByPlaceholder('Ex: Clínica OralMax').fill(name)
  await dialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10))
  await dialog.locator('input[placeholder="0,00"]').first().fill(amount)
  await dialog.getByRole('button', { name: 'Registrar Receita', exact: true }).click()
}

async function openCardActions(card) {
  const edit = card.getByRole('button', { name: /Editar/i })
  if (!(await edit.isVisible().catch(() => false))) {
    await card.getByRole('button', { name: '▾', exact: true }).click()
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
    const signOut = page.getByRole('button', { name: /^Sair$/i })
    if (!(await signOut.isVisible().catch(() => false))) {
      const form = page.locator('form').filter({ has: page.locator('input[type="email"]') })
      await expect(form.locator('input[type="email"]')).toBeVisible()
      await form.locator('input[type="email"]').fill(email)
      await form.locator('input[type="password"]').fill(password)
      await form.locator('button[type="submit"]').click()
      await expect(signOut).toBeVisible({ timeout: 25_000 })
    }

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
    await fillRevenueForm(dialog, transactionName, '12345')
    const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(card).toHaveCount(1, { timeout: 15_000 })
    try {
      await openCardActions(card)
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
      await openCardActions(editedCard)
      const deleteButton = editedCard.getByRole('button', { name: /Excluir/i })
      await expect(deleteButton).toBeVisible()
      await deleteButton.click()
      await expect(page.getByText(editedName, { exact: true })).toHaveCount(0)
    } finally {
      if (!page.isClosed()) {
        const remaining = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker }).first()
        if (await remaining.count().catch(() => 0)) {
          await openCardActions(remaining).catch(() => {})
          await remaining.getByRole('button', { name: /Excluir/i }).click().catch(() => {})
        }
      }
    }
  })

  test('exporta e restaura backup criptografado na mesma conta QA', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: undefined })
        Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: () => false })
      } catch {
        // Navegadores sem essas APIs já usam o download padrão.
      }
    })
    await page.reload()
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
    const importButton = page.getByRole('button').filter({ hasText: '📥 Importar dados' })
    await expect(importButton).toBeVisible()
    await importButton.click()
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: filename,
      mimeType: 'application/json',
      buffer: fileBuffer,
    })
    await expect.poll(() => promptCount, { timeout: 10_000 }).toBe(3)
    await expect(page.getByText(/Backup importado e validado com sucesso/i)).toBeVisible({ timeout: 20_000 })
  })

  test('cria lançamento offline, sincroniza ao reconectar e confirma persistência na nuvem', async ({ page, context }) => {
    const marker = `E2E QA OFFLINE ${Date.now()}`
    const transactionName = `${marker} Clínica`
    const queuePrefix = 'pj_app_state_sync_queue_v2_'
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
    await openTransactions(page)
    await context.setOffline(true)
    try {
      const dialog = await openNewRevenue(page)
      await fillRevenueForm(dialog, transactionName, '9876')
      const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
      await expect(card).toHaveCount(1, { timeout: 15_000 })
      await expect.poll(async () => page.evaluate(({ prefix, marker }) => {
        return Object.keys(localStorage).filter(key => key.startsWith(prefix)).some(key => {
          try { const queue = JSON.parse(localStorage.getItem(key) || 'null'); return queue?.state?.pj_tx2?.some(tx => String(tx.nome || '').includes(marker)) } catch { return false }
        })
      }, { prefix: queuePrefix, marker }), { timeout: 10_000 }).toBe(true)
    } finally {
      await context.setOffline(false)
      if (!page.isClosed()) await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {})
    }
    await expect.poll(async () => page.evaluate(({ prefix, marker }) => {
      return Object.keys(localStorage).filter(key => key.startsWith(prefix)).some(key => {
        try { const queue = JSON.parse(localStorage.getItem(key) || 'null'); return queue?.state?.pj_tx2?.some(tx => String(tx.nome || '').includes(marker)) } catch { return false }
      })
    }, { prefix: queuePrefix, marker }), { timeout: 25_000 }).toBe(false)
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 25_000 })
    await openTransactions(page)
    const syncedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(syncedCard).toHaveCount(1, { timeout: 20_000 })
    await openCardActions(syncedCard)
    const deleteButton = syncedCard.getByRole('button', { name: /Excluir/i })
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()
    await expect(page.getByText(transactionName, { exact: true })).toHaveCount(0)
  })

  test('mantém a sessão e o shell disponíveis offline e reconecta', async ({ page, context }) => {
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
    await openTransactions(page)
    await context.setOffline(true)
    try {
      await expect(page.getByRole('button', { name: /\+ Receita/ }).first()).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
  })
})
