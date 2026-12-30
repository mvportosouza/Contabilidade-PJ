'use strict'

const ARGON2_BUNDLE = '/vendor/hash-wasm-4.13.0/argon2.umd.min.js'
const ALLOWED_MEMORY_KIB = 47_104
const ALLOWED_ITERATIONS = 1
const ALLOWED_PARALLELISM = 1

self.onmessage = async event => {
  if (event.data?.type !== 'derive') return

  let salt
  let derived
  let keyBytes
  let stage = 'VALIDATE_PARAMETERS'

  try {
    const {
      passphrase,
      saltBuffer,
      memoryKiB,
      iterations,
      parallelism,
    } = event.data

    if (
      typeof passphrase !== 'string'
      || passphrase.trim().length < 12
      || !(saltBuffer instanceof ArrayBuffer)
      || saltBuffer.byteLength !== 16
      || memoryKiB !== ALLOWED_MEMORY_KIB
      || iterations !== ALLOWED_ITERATIONS
      || parallelism !== ALLOWED_PARALLELISM
    ) {
      throw new Error('Invalid Argon2id parameters')
    }

    salt = new Uint8Array(saltBuffer)
    stage = 'LOAD_WASM_BUNDLE'
    if (!self.hashwasm?.argon2id) {
      importScripts(ARGON2_BUNDLE)
    }
    if (typeof self.hashwasm?.argon2id !== 'function') {
      stage = 'WASM_EXPORT_MISSING'
      throw new Error('Argon2id WASM module unavailable')
    }

    stage = 'ARGON2_MEMORY_AND_EXECUTION'
    derived = await self.hashwasm.argon2id({
      password: passphrase,
      salt,
      memorySize: ALLOWED_MEMORY_KIB,
      iterations: ALLOWED_ITERATIONS,
      parallelism: ALLOWED_PARALLELISM,
      hashLength: 32,
      outputType: 'binary',
    })

    if (!(derived instanceof Uint8Array) || derived.length !== 32) {
      stage = 'INVALID_DERIVED_OUTPUT'
      throw new Error('Invalid Argon2id output')
    }

    keyBytes = Uint8Array.from(derived)
    derived.fill(0)
    derived = null
    salt.fill(0)
    salt = null

    stage = 'TRANSFER_RESULT'
    self.postMessage({
      type: 'derived',
      ok: true,
      keyBuffer: keyBytes.buffer,
    }, [keyBytes.buffer])
    keyBytes = null
  } catch (error) {
    if (derived?.fill) derived.fill(0)
    if (salt?.fill) salt.fill(0)
    if (keyBytes?.fill) keyBytes.fill(0)

    // Report only a stable stage code and error class. Never return the
    // passphrase, salt, stack, or raw exception message to the main thread.
    const errorName = typeof error?.name === 'string'
      && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(error.name)
      ? error.name
      : 'Error'

    try {
      self.postMessage({
        type: 'derived',
        ok: false,
        code: stage,
        errorName,
      })
    } catch {
      // The caller's Worker.onerror/timeout handler remains the final fallback.
    }
  }
}
