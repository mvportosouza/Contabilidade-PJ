import { argon2id } from 'hash-wasm'

const SYNTHETIC_PASSWORD = 'Argon2 benchmark password — synthetic only'
const CONFIGS = [
  { memorySize: 19_456, iterations: 2, parallelism: 1, label: '19 MiB · 2 passagens · p=1' },
  { memorySize: 47_104, iterations: 1, parallelism: 1, label: '46 MiB · 1 passagem · p=1' },
]
const TRIALS = 3
const encoder = new TextEncoder()

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function createSyntheticPayload() {
  return {
    transactions: Array.from({ length: 1000 }, (_, index) => ({
      id: `synthetic-${index}`,
      kind: index % 2 ? 'expense' : 'income',
      amount: (index + 1) * 13.37,
      description: `Synthetic test record ${index}`,
      date: '2026-12-28',
    })),
  }
}

async function runBenchmark() {
  const results = []
  let aesKeyBytes = null

  for (const [configIndex, config] of CONFIGS.entries()) {
    const timings = []
    for (let trial = 0; trial < TRIALS; trial += 1) {
      self.postMessage({
        type: 'progress',
        message: `Argon2id: ${config.label}, medição ${trial + 1}/${TRIALS}…`,
      })

      const salt = crypto.getRandomValues(new Uint8Array(16))
      const start = performance.now()
      const derived = await argon2id({
        password: SYNTHETIC_PASSWORD,
        salt,
        parallelism: config.parallelism,
        iterations: config.iterations,
        memorySize: config.memorySize,
        hashLength: 32,
        outputType: 'binary',
      })
      timings.push(performance.now() - start)

      if (configIndex === 0 && trial === 0) {
        aesKeyBytes = new Uint8Array(derived)
      }
      derived.fill(0)
    }

    results.push({
      label: config.label,
      memorySizeKiB: config.memorySize,
      iterations: config.iterations,
      parallelism: config.parallelism,
      medianMs: median(timings),
      minMs: Math.min(...timings),
      maxMs: Math.max(...timings),
    })
  }

  if (!aesKeyBytes || aesKeyBytes.length !== 32) {
    throw new Error('Derivação Argon2id não retornou uma chave AES válida.')
  }

  const key = await crypto.subtle.importKey(
    'raw',
    aesKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  )
  aesKeyBytes.fill(0)

  const payload = createSyntheticPayload()
  const plaintext = encoder.encode(JSON.stringify(payload))
  const iv = crypto.getRandomValues(new Uint8Array(12))

  const encryptStart = performance.now()
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    plaintext,
  )
  const encryptMs = performance.now() - encryptStart

  const decryptStart = performance.now()
  const restored = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, tagLength: 128 },
    key,
    ciphertext,
  )
  const decryptMs = performance.now() - decryptStart

  const restoredBytes = new Uint8Array(restored)
  let integrityConfirmed = restoredBytes.length === plaintext.length
  for (let index = 0; integrityConfirmed && index < plaintext.length; index += 1) {
    if (restoredBytes[index] !== plaintext[index]) integrityConfirmed = false
  }

  const payloadBytes = plaintext.length
  plaintext.fill(0)
  restoredBytes.fill(0)

  return { results, payloadBytes, encryptMs, decryptMs, integrityConfirmed }
}

self.onmessage = async event => {
  if (event.data?.type !== 'run') return
  try {
    const result = await runBenchmark()
    self.postMessage({ type: 'done', result })
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'Falha desconhecida no benchmark Argon2id.',
    })
  }
}
