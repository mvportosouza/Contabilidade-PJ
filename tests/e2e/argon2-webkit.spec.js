import { test, expect } from '@playwright/test'

test('Argon2id Worker compila WASM e deriva chave de 32 bytes no WebKit', async ({ page }) => {
  await page.goto('/')

  const result = await page.evaluate(async () => {
    if (typeof Worker !== 'function' || typeof WebAssembly !== 'object') {
      return { ok: false, code: 'WEB_PLATFORM_UNAVAILABLE' }
    }

    const worker = new Worker('/local-vault-kdf.worker.js')
    const salt = new Uint8Array(16)
    crypto.getRandomValues(salt)

    return new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        worker.terminate()
        resolve(value)
      }

      const timer = setTimeout(() => {
        finish({ ok: false, code: 'WEBKIT_WORKER_TIMEOUT' })
      }, 45_000)

      worker.onmessage = event => {
        const message = event.data
        if (message?.ok === true && message.keyBuffer instanceof ArrayBuffer) {
          finish({
            ok: true,
            keyLength: message.keyBuffer.byteLength,
          })
          return
        }

        finish({
          ok: false,
          code: message?.code || 'WORKER_DERIVATION_FAILED',
          errorName: message?.errorName || 'Error',
        })
      }

      worker.onerror = event => {
        event.preventDefault?.()
        finish({ ok: false, code: 'WORKER_SCRIPT_ERROR' })
      }

      worker.onmessageerror = () => {
        finish({ ok: false, code: 'WORKER_MESSAGE_ERROR' })
      }

      worker.postMessage({
        type: 'derive',
        passphrase: 'Synthetic WebKit Argon2id test phrase 2026',
        saltBuffer: salt.buffer,
        memoryKiB: 47_104,
        iterations: 1,
        parallelism: 1,
      }, [salt.buffer])
    })
  })

  expect(result, JSON.stringify(result)).toEqual({ ok: true, keyLength: 32 })
})


test('página de diagnóstico valida criação criptográfica e persistência IndexedDB sem conta real', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/argon2-diagnostic')
  await expect(page.getByRole('heading', { name: 'Diagnóstico do cofre local' })).toBeVisible()
  await expect(page.getByText(/não acessa o Supabase/i)).toBeVisible()
  await expect(page.getByText(/identificador fictício/i)).toBeVisible()
  await page.getByRole('button', { name: 'Testar criação e armazenamento neste aparelho' }).click()
  const result = page.getByRole('status')
  await expect(result).toContainText('Criação criptográfica: aprovada', { timeout: 60_000 })
  await expect(result).toContainText('IndexedDB: aprovado', { timeout: 10_000 })
  await expect(result).toContainText('registro sintético gravado, lido e removido', { timeout: 10_000 })
})
