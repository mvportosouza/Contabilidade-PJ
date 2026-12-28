'use strict'

const ARGON2_BUNDLE = '/vendor/hash-wasm-4.13.0/argon2.umd.min.js'
const ALLOWED_MEMORY_KIB = 47_104
const ALLOWED_ITERATIONS = 1
const ALLOWED_PARALLELISM = 1

self.onmessage = async event => {
  if (event.data?.type !== 'derive') return

  let salt
  let derived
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
    if (!self.hashwasm?.argon2id) {
      importScripts(ARGON2_BUNDLE)
    }
    if (typeof self.hashwasm?.argon2id !== 'function') {
      throw new Error('Argon2id WASM module unavailable')
    }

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
      throw new Error('Invalid Argon2id output')
    }

    const keyBytes = Uint8Array.from(derived)
    derived.fill(0)
    derived = null
    salt.fill(0)
    salt = null

    self.postMessage({
      type: 'derived',
      ok: true,
      keyBuffer: keyBytes.buffer,
    }, [keyBytes.buffer])
  } catch {
    if (derived?.fill) derived.fill(0)
    if (salt?.fill) salt.fill(0)
    self.postMessage({
      type: 'derived',
      ok: false,
    })
  }
}
