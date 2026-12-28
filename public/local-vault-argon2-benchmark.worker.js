'use strict'
const SYNTHETIC_PASSPHRASE = 'synthetic-local-vault-benchmark-only-2026'
const encoder = new TextEncoder()
self.onmessage = async (event) => {
  const { id, algorithm, iterations, memorySize = 0, parallelism = 1 } = event.data || {}
  try {
    if (!globalThis.crypto?.subtle || typeof globalThis.crypto.getRandomValues !== 'function') {
      throw new Error('Web Crypto não está disponível neste Worker.')
    }
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const startedAt = performance.now()
    let output
    if (algorithm === 'pbkdf2') {
      const material = await crypto.subtle.importKey('raw', encoder.encode(SYNTHETIC_PASSPHRASE), { name: 'PBKDF2' }, false, ['deriveBits'])
      const derived = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, 256)
      output = new Uint8Array(derived)
    } else if (algorithm === 'argon2id') {
      importScripts('/vendor/hash-wasm-4.13.0/argon2.umd.min.js')
      if (typeof self.hashwasm?.argon2id !== 'function') throw new Error('O módulo Argon2id não foi carregado no Worker.')
      output = await self.hashwasm.argon2id({
        password: SYNTHETIC_PASSPHRASE,
        salt,
        parallelism,
        iterations,
        memorySize,
        hashLength: 32,
        outputType: 'binary',
      })
    } else {
      throw new Error('Algoritmo de benchmark desconhecido.')
    }
    const elapsedMs = performance.now() - startedAt
    const outputBytes = output?.length || 0
    if (output?.fill) output.fill(0)
    salt.fill(0)
    self.postMessage({ id, ok: true, elapsedMs, outputBytes })
  } catch (error) {
    self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : 'Falha desconhecida no KDF.' })
  }
}
