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


test('página de diagnóstico executa Argon2id sem login ou dados da conta', async ({ page }) => {
  await page.goto('/argon2-diagnostic')
  await expect(page.getByRole('heading', { name: 'Diagnóstico do cofre local' })).toBeVisible()
  await expect(page.getByText(/Não exige login, não acessa o Supabase/i)).toBeVisible()
  await page.getByRole('button', { name: 'Testar Argon2id neste aparelho' }).click()
  await expect(page.getByRole('status')).toContainText('Compatibilidade confirmada', { timeout: 30_000 })
})
