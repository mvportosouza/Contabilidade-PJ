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
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== approvedQaHost) {
    throw new Error('BLOQUEADO: URL de execução não corresponde ao host QA aprovado.')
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

  test('exporta, importa e recupera integralmente backup fiscal criptografado', async ({ page }) => {
    const marker = `E2E QA BACKUP ${Date.now()}`
    const backupCompany = {
      cnpj: '11222333000181',
      inscricaoMunicipal: 'QA-001',
      razaoSocial: 'Clinica E2E QA Ltda',
      dataAbertura: '2020-01-15',
      endereco: 'Rua E2E, 100',
      cep: '49000000',
      email: 'e2e-qa@example.invalid',
      telefone: '(79) 3000-0000',
    }
    const backupPartner = {
      id: `${marker}-SOCIO`,
      nome: 'Socio Teste QA',
      cpf: '52998224725',
    }
    const fiscal = {
      notaGerada: true,
      numeroNota: `NF-E2E-${Date.now()}`,
      dataEmissao: '2026-12-08',
      taxaISS: '2,00',
      informadoContab: true,
      recebido: false,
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
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 25_000 })
    await expect.poll(async () => page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = key ? JSON.parse(localStorage.getItem(key) || 'null') : null
      return Boolean(envelope?.state && Array.isArray(envelope.state.pj_tx2))
    }), { timeout: 15_000 }).toBe(true)

    const baselineCompanyAndPartners = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = key ? JSON.parse(localStorage.getItem(key) || 'null') : null
      if (!envelope?.state) return null
      return {
        empresa: envelope.state.pj_empresa ?? {},
        socios: Array.isArray(envelope.state.pj_socios) ? envelope.state.pj_socios : [],
      }
    })
    expect(baselineCompanyAndPartners).toBeTruthy()

    const seeded = await page.evaluate(({ marker, fiscal, backupCompany, backupPartner }) => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      if (!key) return false
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      if (!envelope?.state || !Array.isArray(envelope.state.pj_tx2)) return false
      envelope.state.pj_empresa = backupCompany
      envelope.state.pj_socios = [backupPartner]
      const tx = {
        id: marker, tipo: 'receita', valor: 321.45, data: '2026-12-08',
        nome: marker, cnpj: '', telefone: '', cep: '', endereco: '', email: '',
        especialidade: 'Ortodontia', dente: '', categoria: 'Receita',
        descricao: fiscal.descricaoServico, ...fiscal,
        createdAt: '2026-12-08T12:00:00.000Z', updatedAt: '2026-12-08T12:00:00.000Z',
      }
      envelope.state.pj_tx2.push(tx)
      envelope.dirty = true
      localStorage.setItem(key, JSON.stringify(envelope))
      const userId = key.slice('pj_app_state_cache_v3_'.length)
      localStorage.setItem(`pj_app_state_sync_queue_v2_${userId}`, JSON.stringify({
        version: 3,
        state: envelope.state,
        baseUpdatedAt: envelope.remoteUpdatedAt || null,
        queuedAt: new Date().toISOString(),
      }))
      return true
    }, { marker, fiscal, backupCompany, backupPartner })
    expect(seeded).toBe(true)
    await page.reload()
    await expect.poll(async () => page.evaluate(marker => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return envelope?.dirty === false
        && envelope?.state?.pj_tx2?.some(tx => tx.id === marker)
        && !Object.keys(localStorage).some(k => k.startsWith('pj_app_state_sync_queue_v2_'))
    }, marker), { timeout: 30_000 }).toBe(true)
    await openTransactions(page)
    const seededCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
    await expect(seededCard).toHaveCount(1, { timeout: 20_000 })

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
    const encryptedEnvelope = JSON.parse(fileBuffer.toString('utf8'))
    expect(encryptedEnvelope).toMatchObject({
      format: 'contabilidade-pj-encrypted-backup',
      version: 2,
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA-256',
      iterations: 250000,
      integrity: { algorithm: 'SHA-256' },
    })
    expect(encryptedEnvelope.integrity.value).toMatch(/^[a-f0-9]{64}$/)
    expect(encryptedEnvelope.data).toBeTruthy()
    // Keep the E2E assertion aligned with lib/validators.js BACKUP_VERSION (11).
    expect(encryptedEnvelope.backupVersion).toBe(11)

    // Export mantém o modal de Configurações aberto. Feche-o antes de navegar.
    await page.getByRole('dialog').getByRole('button', { name: '✕' }).click()
    await openTransactions(page)
    const cardToRemove = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
    await expect(cardToRemove).toHaveCount(1)
    await openCardActions(cardToRemove)
    await cardToRemove.getByRole('button', { name: /Excluir/i }).click()
    await expect(page.getByText(marker, { exact: true })).toHaveCount(0)
    await expect.poll(async () => page.evaluate(marker => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return envelope?.dirty === false && !envelope?.state?.pj_tx2?.some(tx => tx.id === marker)
    }, marker), { timeout: 25_000 }).toBe(true)

    await page.getByRole('button', { name: 'Configurações' }).click()
    const importButton = page.getByRole('button').filter({ hasText: '📥 Importar dados' })
    await importButton.click()
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: filename, mimeType: 'application/json', buffer: fileBuffer,
    })
    await expect.poll(() => promptCount, { timeout: 10_000 }).toBe(3)
    await expect(page.getByText(/Backup importado e validado com sucesso/i)).toBeVisible({ timeout: 20_000 })
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 25_000 })
    await openTransactions(page)
    const restoredCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
    await expect(restoredCard).toHaveCount(1, { timeout: 20_000 })
    const restored = await page.evaluate(marker => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return envelope?.state?.pj_tx2?.find(tx => tx.id === marker) || null
    }, marker)
    expect(restored).toMatchObject({ id: marker, valor: 321.45, ...fiscal })
    const restoredCompanyAndPartners = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return {
        empresa: envelope?.state?.pj_empresa ?? null,
        socios: envelope?.state?.pj_socios ?? [],
      }
    })
    expect(restoredCompanyAndPartners.empresa).toEqual(backupCompany)
    expect(restoredCompanyAndPartners.socios).toEqual([backupPartner])
    await expect.poll(async () => page.evaluate(marker => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return envelope?.dirty === false && !Object.keys(localStorage).some(k => k.startsWith('pj_app_state_sync_queue_v2_'))
    }, marker), { timeout: 25_000 }).toBe(true)

    // Payload criptograficamente inválido deve ser rejeitado sem mutar dados.
    const beforeInvalid = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      return localStorage.getItem(key)
    })
    const corrupted = JSON.parse(JSON.stringify(encryptedEnvelope))
    corrupted.integrity.value = '0'.repeat(64)
    const corruptBuffer = Buffer.from(JSON.stringify(corrupted))
    await page.getByRole('button', { name: 'Configurações' }).click()
    await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
      name: 'invalid-integrity.json', mimeType: 'application/json', buffer: corruptBuffer,
    })
    await expect.poll(() => promptCount, { timeout: 10_000 }).toBe(4)
    await expect(page.getByText(/Backup corrompido|integridade/i)).toBeVisible({ timeout: 15_000 })
    const afterInvalid = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      return localStorage.getItem(key)
    })
    expect(afterInvalid).toBe(beforeInvalid)

    // Limpa apenas o lançamento sintético criado por este teste.
    await page.getByRole('dialog').getByRole('button', { name: '✕' }).click()
    await openTransactions(page)
    const finalCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
    await openCardActions(finalCard)
    await finalCard.getByRole('button', { name: /Excluir/i }).click()
    await expect(page.getByText(marker, { exact: true })).toHaveCount(0)

    // Wait until the deletion is acknowledged by the sync layer before this
    // test finishes; a missing card alone only proves the local UI changed.
    await expect.poll(async () => page.evaluate(marker => {
      const cacheKey = Object.keys(localStorage).find(key => key.startsWith('pj_app_state_cache_v3_'))
      const envelope = cacheKey ? JSON.parse(localStorage.getItem(cacheKey) || 'null') : null
      const queuedSync = Object.keys(localStorage).some(key => key.startsWith('pj_app_state_sync_queue_v2_'))
      return envelope?.dirty === false
        && !envelope?.state?.pj_tx2?.some(tx => tx.id === marker)
        && !queuedSync
    }, marker), { timeout: 30_000 }).toBe(true)

    // Remove only the application cache/queue and reload. The marker must stay
    // absent after the state is fetched again from Supabase, not just local UI.
    const clearedAppSnapshot = await page.evaluate(() => {
      const keys = Object.keys(localStorage).filter(key =>
        key.startsWith('pj_app_state_cache_v3_') || key.startsWith('pj_app_state_sync_queue_v2_')
      )
      const hadCache = keys.some(key => key.startsWith('pj_app_state_cache_v3_'))
      keys.forEach(key => localStorage.removeItem(key))
      return hadCache
    })
    expect(clearedAppSnapshot).toBe(true)
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 25_000 })
    await openTransactions(page)
    const afterCloudReload = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker })
    await expect(afterCloudReload).toHaveCount(0, { timeout: 20_000 })
    await expect.poll(async () => page.evaluate(marker => {
      const cacheKey = Object.keys(localStorage).find(key => key.startsWith('pj_app_state_cache_v3_'))
      const envelope = cacheKey ? JSON.parse(localStorage.getItem(cacheKey) || 'null') : null
      return envelope?.dirty === false
        && Array.isArray(envelope?.state?.pj_tx2)
        && !envelope.state.pj_tx2.some(tx => tx.id === marker)
    }, marker), { timeout: 20_000 }).toBe(true)

    // Restore only the pre-test company/partner registry so QA keeps its original synthetic fixture.
    const baselineQueued = await page.evaluate(baseline => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      if (!key) return false
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      if (!envelope?.state) return false
      envelope.state.pj_empresa = baseline.empresa
      envelope.state.pj_socios = baseline.socios
      envelope.dirty = true
      localStorage.setItem(key, JSON.stringify(envelope))
      const userId = key.slice('pj_app_state_cache_v3_'.length)
      localStorage.setItem(`pj_app_state_sync_queue_v2_${userId}`, JSON.stringify({
        version: 3,
        state: envelope.state,
        baseUpdatedAt: envelope.remoteUpdatedAt || null,
        queuedAt: new Date().toISOString(),
      }))
      return true
    }, baselineCompanyAndPartners)
    expect(baselineQueued).toBe(true)
    await page.reload()
    await expect.poll(async () => page.evaluate(baseline => {
      const key = Object.keys(localStorage).find(k => k.startsWith('pj_app_state_cache_v3_'))
      const envelope = JSON.parse(localStorage.getItem(key) || 'null')
      return envelope?.dirty === false
        && JSON.stringify(envelope.state.pj_empresa ?? {}) === JSON.stringify(baseline.empresa)
        && JSON.stringify(envelope.state.pj_socios ?? []) === JSON.stringify(baseline.socios)
        && !Object.keys(localStorage).some(k => k.startsWith('pj_app_state_sync_queue_v2_'))
    }, baselineCompanyAndPartners), { timeout: 30_000 }).toBe(true)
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
    await expect.poll(async () => page.evaluate(() => {
      const key = Object.keys(localStorage).find(item => item.startsWith('pj_app_state_cache_v3_'))
      try { return JSON.parse(localStorage.getItem(key) || 'null')?.dirty } catch { return null }
    }), { timeout: 15_000 }).toBe(false)
    // Clear only the app's local cache and sync queue. The next navigation
    // must fetch the saved state from Supabase using the signed-in session/RLS.
    const removedLocalSnapshot = await page.evaluate(() => {
      const keys = Object.keys(localStorage).filter(key =>
        key.startsWith('pj_app_state_cache_v3_') || key.startsWith('pj_app_state_sync_queue_v2_')
      )
      const hadCache = keys.some(key => key.startsWith('pj_app_state_cache_v3_'))
      keys.forEach(key => localStorage.removeItem(key))
      return hadCache
    })
    expect(removedLocalSnapshot).toBe(true)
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
    await expect(signOut).toBeVisible({ timeout: 20_000 })
    await openTransactions(page)

    await context.setOffline(true)
    try {
      await page.reload()
      await expect(signOut).toBeVisible({ timeout: 20_000 })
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
