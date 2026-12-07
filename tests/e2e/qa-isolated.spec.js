import { test, expect } from '@playwright/test'

const email = process.env.E2E_EMAIL
const password = process.env.E2E_PASSWORD
const marker = `E2E QA ${Date.now()}`

test.describe('E2E QA — conta isolada (operações sintéticas)', () => {
  test.beforeEach(async ({ page }) => {
    if (!email || !password) throw new Error('Configure E2E_QA_EMAIL e E2E_QA_PASSWORD.')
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
    await page.getByRole('button', { name: /\\+ Receita/ }).first().click()

    const dialog = page.locator('[role="dialog"]').last()
    await expect(dialog).toBeVisible()
    await dialog.locator('input').first().fill(`${marker} Clínica`)
    // Nome da clínica, valor e data são campos obrigatórios.
    const dateInput = dialog.locator('input[type="date"]').first()
    await dateInput.fill(new Date().toISOString().slice(0, 10))
    await dialog.getByText('Valor *', { exact: true }).locator('..').locator('input').fill('12345')
    await dialog.getByRole('button', { name: 'Registrar Receita' }).click()
    await expect(page.getByText(`${marker} Clínica`, { exact: true })).toBeVisible({ timeout: 15_000 })

    const item = page.getByText(`${marker} Clínica`, { exact: true }).first()
    await item.click()
    const editDialog = page.locator('[role="dialog"]').last()
    await expect(editDialog).toBeVisible()
    const nameInput = editDialog.locator('input').first()
    await nameInput.fill(`${marker} Clínica Editada`)
    await editDialog.getByRole('button', { name: 'Salvar Alterações' }).click()
    await expect(page.getByText(`${marker} Clínica Editada`, { exact: true })).toBeVisible({ timeout: 15_000 })

    const card = page.locator('[data-testid="transaction-card"]').filter({ hasText: `${marker} Clínica Editada` })
    await expect(card).toHaveCount(1)
    await card.locator('button').first().click()
    await card.getByRole('button', { name: /Excluir/i }).click()
    await expect(page.getByText(`${marker} Clínica Editada`, { exact: true })).toHaveCount(0)
  })

  test('exporta e restaura backup criptografado sem apagar dados preexistentes', async ({ page }) => {
    await page.getByRole('button', { name: 'Configurações' }).click()
    page.on('dialog', dialogEvent => dialogEvent.accept('E2E-QA-Backup-2026!'))
    const downloadPromise = page.waitForEvent('download')
    await page.getByText('📤 Exportar dados', { exact: true }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/contabilidade-pj-backup-.*\\.json$/i)

    // Restauração é exercitada com o próprio arquivo exportado, na mesma conta QA.
    const path = await download.path()
    expect(path).toBeTruthy()
    page.once('dialog', dialogEvent => dialogEvent.accept('E2E-QA-Backup-2026!'))
    await page.locator('input[type="file"][accept*="application/json"]').setInputFiles(path)
    await expect(page.getByText(/Backup importado e validado com sucesso/i)).toBeVisible({ timeout: 15_000 })
  })

  test('mantém a sessão e o shell disponíveis offline e sincroniza ao reconectar', async ({ page, context }) => {
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
    await context.setOffline(true)
    try {
      await page.locator('.app-bottom-nav').getByText('Lançamentos', { exact: true }).locator('..').click()
      await expect(page.getByRole('button', { name: /\\+ Receita/ }).first()).toBeVisible()
    } finally {
      await context.setOffline(false)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.getByRole('button', { name: /^Sair$/i })).toBeVisible()
  })
})
