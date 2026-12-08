import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const email = process.env.E2E_QA_EMAIL
const password = process.env.E2E_QA_PASSWORD
const backupPassword = 'E2E-QA-Backup-2026!'

test.describe('E2E QA — conta isolada (operações sintéticas)', () => {
  test.beforeEach(async ({ page }) => {
    // Barreira de segurança: esta suíte nunca pode operar com credenciais comuns.
    if (process.env.E2E_TARGET !== 'qa') {
      throw new Error('BLOQUEADO: a suíte de escrita só pode rodar com E2E_TARGET=qa.')
    }
    if (!email || !password) {
      throw new Error('Configure E2E_QA_EMAIL e E2E_QA_PASSWORD.')
    }

    await page.goto('/')
    const signOut = page.getByRole('button', { name: /^Sair$/i })
    if (await signOut.isVisible().catch(() => false)) return

    const form = page.locator('form').filter({ has: page.locator('input[type="email"]') })
    await expect(form.locator('input[type="email"]')).toBeVisible()
    await form.locator('input[type="email"]').fill(email)
    await form.locator('input[type="password"]').fill(password)
    await form.locator('button[type="submit"]').click()
    await expect(signOut).toBeVisible({ timeout: 25_000 })
  })

  test('cria, edita e exclui somente um lançamento sintético', async ({ page }) => {
    const marker = `E2E QA ${Date.now()}`
    await page.locator('.app-bottom-nav').getByText('Lançamentos', { exact: true }).locator('..').click()
    await page.getByRole('button', { name: /\+\s*Receita/ }).first().click()

    const dialog = page.locator('[role="dialog"]').last()
    await expect(dialog).toBeVisible()
    await dialog.locator('input').first().fill(`${marker} Clínica`)
    await dialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10))
    await dialog.getByText('Valor *', { exact: true }).locator('..').locator('input').fill('12345')
    await dialog.getByRole('button', { name: 'Registrar Receita' }).click()

    const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: `${marker} Clínica` })
    await expect(card).toHaveCount(1, { timeout: 15_000 })

    try {
      const editButton = card.getByRole('button', { name: /Editar/i })
      // No componente TransactionCard, ▾ expande o cartão e ▲ o recolhe.
      if (!(await editButton.isVisible().catch(() => false))) {
        await card.getByRole('button', { name: '▾', exact: true }).click()
      }
      await expect(editButton).toBeVisible()
      await editButton.click()

      const editDialog = page.locator('[role="dialog"]').last()
      await expect(editDialog).toBeVisible()
      await editDialog.locator('input').first().fill(`${marker} Clínica Editada`)
      await editDialog.getByRole('button', { name: 'Salvar Alterações', exact: true }).click()

      const editedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: `${marker} Clínica Editada` })
      await expect(editedCard).toHaveCount(1, { timeout: 15_000 })

      const deleteButton = editedCard.getByRole('button', { name: /Excluir/i })
      if (!(await deleteButton.isVisible().catch(() => false))) {
        await editedCard.getByRole('button', { name: '▾', exact: true }).click()
      }
      await expect(deleteButton).toBeVisible()
      await deleteButton.click()
      await expect(page.getByText(`${marker} Clínica Editada`, { exact: true })).toHaveCount(0)
    } finally {
      // Limpeza defensiva; não tenta usar locators se o Playwright já encerrou a página.
      if (!page.isClosed()) {
        const remainingCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker }).first()
        const remainingCount = await remainingCard.count().catch(() => 0)
        if (remainingCount > 0) {
          const remainingDelete = remainingCard.getByRole('button', { name: /Excluir/i })
          if (!(await remainingDelete.isVisible().catch(() => false))) {
            await remainingCard.getByRole('button', { name: '▾', exact: true }).click().catch(() => {})
          }
          await remainingDelete.click().catch(() => {})
        }
      }
    }
  })

  test('exporta e restaura backup criptografado na mesma conta QA', async ({ page }) => {
    // Exportação e importação pedem a mesma senha de backup nos prompts do aplicativo.
    page.on('dialog', async dialog => {
      if (dialog.type() === 'prompt') {
        await dialog.accept(backupPassword)
      } else {
        await dialog.dismiss()
      }
    })

    await page.getByRole('button', { name: 'Configurações' }).click()

    const downloadPromise = page.waitForEvent('download')
    await page.getByText('📤 Exportar dados', { exact: true }).click()
    const download = await downloadPromise

    const filename = download.suggestedFilename()
    expect(filename).toMatch(/^contabilidade-pj-backup-.*\.json$/i)

    const downloadPath = await download.path()
    expect(downloadPath).toBeTruthy()

    // download.path() pode apontar para um arquivo temporário sem extensão.
    // Enviar o buffer com o nome original preserva a validação .json do aplicativo.
    const fileBuffer = await readFile(downloadPath)
    await page.getByText('📥 Importar dados', { exact: true }).click()
    await page.locator('input[type="file"][accept*="application/json"]').setInputFiles({
      name: filename,
      mimeType: 'application/json',
      buffer: fileBuffer,
    })

    await expect(
      page.getByText(/Backup importado e validado com sucesso/i)
    ).toBeVisible({ timeout: 15_000 })
  })

  test('cria lançamento offline, sincroniza ao reconectar e confirma persistência na nuvem', async ({ page, context }) => {
    const marker = `E2E QA OFFLINE ${Date.now()}`
    const transactionName = `${marker} Clínica`
    const queuePrefix = 'pj_app_state_sync_queue_v2_'

    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
    await page.locator('.app-bottom-nav').getByText('Lançamentos', { exact: true }).locator('..').click()

    // A operação é criada sem rede; a fila local deve conter exatamente o lançamento sintético.
    await context.setOffline(true)
    try {
      await page.getByRole('button', { name: /\+\s*Receita/ }).first().click()
      const dialog = page.locator('[role="dialog"]').last()
      await expect(dialog).toBeVisible()
      await dialog.locator('input').first().fill(transactionName)
      await dialog.locator('input[type="date"]').first().fill(new Date().toISOString().slice(0, 10))
      await dialog.getByText('Valor *', { exact: true }).locator('..').locator('input').fill('9876')
      await dialog.getByRole('button', { name: 'Registrar Receita' }).click()

      const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
      await expect(card).toHaveCount(1, { timeout: 15_000 })

      await expect.poll(async () => page.evaluate(({ prefix, marker }) => {
        return Object.keys(localStorage)
          .filter(key => key.startsWith(prefix))
          .some(key => {
            try {
              const queue = JSON.parse(localStorage.getItem(key) || 'null')
              return queue?.state?.pj_tx2?.some(tx => String(tx.nome || '').includes(marker))
            } catch {
              return false
            }
          })
      }, { prefix: queuePrefix, marker }), { timeout: 10_000 }).toBe(true)
    } finally {
      // Sempre restabelece a rede, inclusive se uma asserção offline falhar.
      await context.setOffline(false)
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
    }

    // A fila só pode desaparecer depois de a sincronização terminar com sucesso.
    await expect.poll(async () => page.evaluate(({ prefix, marker }) => {
      return Object.keys(localStorage)
        .filter(key => key.startsWith(prefix))
        .some(key => {
          try {
            const queue = JSON.parse(localStorage.getItem(key) || 'null')
            return queue?.state?.pj_tx2?.some(tx => String(tx.nome || '').includes(marker))
          } catch {
            return false
          }
        })
    }, { prefix: queuePrefix, marker }), { timeout: 25_000 }).toBe(false)

    // Recarregar força uma nova leitura do estado remoto; o registro deve sobreviver ao reload.
    await page.reload()
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible({ timeout: 25_000 })
    await page.locator('.app-bottom-nav').getByText('Lançamentos', { exact: true }).locator('..').click()

    const syncedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: transactionName })
    await expect(syncedCard).toHaveCount(1, { timeout: 20_000 })

    // Limpa exclusivamente o lançamento criado por este teste, já com a rede ativa.
    const deleteButton = syncedCard.getByRole('button', { name: /Excluir/i })
    if (!(await deleteButton.isVisible().catch(() => false))) {
      await syncedCard.getByRole('button', { name: '▾', exact: true }).click()
    }
    await expect(deleteButton).toBeVisible()
    await deleteButton.click()
    await expect(page.getByText(transactionName, { exact: true })).toHaveCount(0)
  })

  test('mantém a sessão e o shell disponíveis offline e reconecta', async ({ page, context }) => {
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
    await context.setOffline(true)
    try {
      await page.locator('.app-bottom-nav').getByText('Lançamentos', { exact: true }).locator('..').click()
      await expect(page.getByRole('button', { name: /\+\s*Receita/ }).first()).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
  })
})
