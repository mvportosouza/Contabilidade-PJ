import { test, expect } from '@playwright/test'

const email = process.env.E2E_EMAIL
const password = process.env.E2E_PASSWORD
const backupPassword = 'E2E-QA-Backup-2026!'
const marker = `E2E QA ${Date.now()}`

test.describe('E2E QA — conta isolada (operações sintéticas)', () => {
  test.beforeEach(async ({ page }) => {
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
      // O cartão recém-criado pode estar recolhido. Expande somente se Editar ainda não estiver visível.
      if (!(await card.getByRole('button', { name: /Editar/i }).isVisible().catch(() => false))) {
        await card.getByRole('button', { name: '▲' }).click()
      }
      await card.getByRole('button', { name: /Editar/i }).click()

      const editDialog = page.locator('[role="dialog"]').last()
      await expect(editDialog).toBeVisible()
      await editDialog.locator('input').first().fill(`${marker} Clínica Editada`)
      await editDialog.getByRole('button', { name: /Salvar Alterações/i }).click()

      const editedCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: `${marker} Clínica Editada` })
      await expect(editedCard).toHaveCount(1, { timeout: 15_000 })
      await editedCard.getByRole('button', { name: /Excluir/i }).click()
      await expect(page.getByText(`${marker} Clínica Editada`, { exact: true })).toHaveCount(0)
    } finally {
      // Limpa o lançamento sintético se alguma etapa intermediária falhar.
      const remainingCard = page.locator('[data-testid="transaction-card"]').filter({ hasText: marker }).first()
      if (await remainingCard.count()) {
        if (!(await remainingCard.getByRole('button', { name: /Excluir/i }).isVisible().catch(() => false))) {
          await remainingCard.getByRole('button', { name: '▲' }).click().catch(() => {})
        }
        await remainingCard.getByRole('button', { name: /Excluir/i }).click().catch(() => {})
      }
    }
  })

  test('exporta e restaura backup criptografado na mesma conta QA', async ({ page }) => {
    // Um único listener atende os dois prompts da exportação e o prompt da importação.
    // Não registrar um segundo listener no restore: isso poderia tentar responder ao mesmo diálogo duas vezes.
    page.on('dialog', async dialog => {
      await dialog.accept(backupPassword)
    })

    await page.getByRole('button', { name: 'Configurações' }).click()

    const downloadPromise = page.waitForEvent('download')
    await page.getByText('📤 Exportar dados', { exact: true }).click()
    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(/^contabilidade-pj-backup-.*\.json$/i)
    const path = await download.path()
    expect(path).toBeTruthy()

    // O controle "Importar dados" abre o input de arquivo oculto e inicia a restauração.
    await page.getByText('📥 Importar dados', { exact: true }).click()
    await page.locator('input[type="file"][accept*="application/json"]').setInputFiles(path)

    await expect(page.getByText(/Backup importado e validado com sucesso/i)).toBeVisible({ timeout: 30_000 })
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
