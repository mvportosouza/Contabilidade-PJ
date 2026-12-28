(() => {
  'use strict'

  const ITERATION_COUNTS = [600_000, 800_000, 1_000_000, 1_200_000]
  const TRIALS = 3
  const encoder = new TextEncoder()
  const syntheticPassphrase = 'synthetic-local-vault-benchmark-only-2026'
  const $ = (id) => document.getElementById(id)

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
  }

  function formatMs(value) {
    return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`
  }

  async function deriveKey(iterations, salt) {
    const material = await crypto.subtle.importKey(
      'raw',
      encoder.encode(syntheticPassphrase),
      { name: 'PBKDF2' },
      false,
      ['deriveKey'],
    )
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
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

  function setStatus(message) {
    $('run-status').textContent = message
  }

  function initializeFacts() {
    $('secure-context').textContent = window.isSecureContext ? 'Sim' : 'Não'
    $('web-crypto').textContent = crypto?.subtle ? 'Disponível' : 'Indisponível'
    $('browser-info').textContent = navigator.userAgentData?.platform || navigator.platform || 'Navegador móvel'
  }

  async function run() {
    const button = $('run-benchmark')
    button.disabled = true
    $('benchmark-results').replaceChildren()
    $('payload-size').textContent = 'Medindo…'
    $('encrypt-time').textContent = 'Medindo…'
    $('decrypt-time').textContent = 'Medindo…'
    $('integrity').textContent = 'Aguardando'
    try {
      if (!window.isSecureContext || !crypto?.subtle) {
        throw new Error('Web Crypto exige HTTPS e suporte do navegador.')
      }

      const salt = crypto.getRandomValues(new Uint8Array(16))
      const syntheticBytes = encoder.encode(syntheticPassphrase)
      const material = await crypto.subtle.importKey('raw', syntheticBytes, { name: 'PBKDF2' }, false, ['deriveKey'])
      syntheticBytes.fill(0)

      // Warm-up with the smallest measured work factor.
      await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      )

      const results = []
      let selectedKey = null
      for (const iterations of ITERATION_COUNTS) {
        setStatus(`Medindo ${iterations.toLocaleString('pt-BR')} iterações… Não feche a página.`)
        const timings = []
        for (let trial = 0; trial < TRIALS; trial += 1) {
          const start = performance.now()
          const key = await crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
            material,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt'],
          )
          timings.push(performance.now() - start)
          if (iterations === 600_000 && trial === 0) selectedKey = key
        }
        results.push({ iterations, timings, median: median(timings) })
        const row = document.createElement('tr')
        for (const value of [
          iterations.toLocaleString('pt-BR'),
          formatMs(median(timings)),
          `${formatMs(Math.min(...timings))} – ${formatMs(Math.max(...timings))}`,
        ]) {
          const cell = document.createElement('td')
          cell.textContent = value
          row.append(cell)
        }
        $('benchmark-results').append(row)
      }

      const payload = createSyntheticPayload()
      const plaintext = encoder.encode(JSON.stringify(payload))
      $('payload-size').textContent = `${(plaintext.byteLength / 1024).toFixed(1)} KB`

      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encryptStart = performance.now()
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, selectedKey, plaintext)
      $('encrypt-time').textContent = formatMs(performance.now() - encryptStart)

      const decryptStart = performance.now()
      const restored = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, selectedKey, ciphertext)
      $('decrypt-time').textContent = formatMs(performance.now() - decryptStart)
      $('integrity').textContent = decoder.decode(restored) === decoder.decode(plaintext) ? 'Confirmada' : 'Falhou'

      setStatus('Concluído. Os resultados existem apenas nesta página e não foram enviados.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Falha no benchmark.')
    } finally {
      button.disabled = false
    }
  }

  const decoder = new TextDecoder()
  document.addEventListener('DOMContentLoaded', () => {
    initializeFacts()
    $('run-benchmark').addEventListener('click', run)
  })
})()
