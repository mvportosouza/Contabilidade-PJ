(() => {
  'use strict'
  const TRIALS = 3
  const WORKER_URL = '/local-vault-argon2-benchmark.worker.js'
  const CONFIGS = [
    { id: 'pbkdf2-600k', label: 'PBKDF2 · 600 mil', algorithm: 'pbkdf2', iterations: 600000 },
    { id: 'pbkdf2-1200k', label: 'PBKDF2 · 1,2 milhão', algorithm: 'pbkdf2', iterations: 1200000 },
    { id: 'argon2id-19mib', label: 'Argon2id · 19 MiB · t=2 · p=1', algorithm: 'argon2id', memorySize: 19456, iterations: 2, parallelism: 1 },
    { id: 'argon2id-46mib', label: 'Argon2id · 46 MiB · t=1 · p=1', algorithm: 'argon2id', memorySize: 47104, iterations: 1, parallelism: 1 },
  ]
  const $ = (id) => document.getElementById(id)
  const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]
  const formatMs = value => value < 1000 ? `${Math.round(value)} ms` : `${(value/1000).toFixed(2)} s`
  const setStatus = message => { $('run-status').textContent = message }

  function initializeFacts() {
    $('secure-context').textContent = window.isSecureContext ? 'Sim' : 'Não'
    $('web-crypto').textContent = globalThis.crypto?.subtle ? 'Disponível' : 'Indisponível'
    $('worker-support').textContent = typeof Worker === 'function' ? 'Disponível' : 'Indisponível'
    $('wasm-support').textContent = typeof WebAssembly === 'object' ? 'Disponível' : 'Indisponível'
    $('device').textContent = navigator.userAgentData?.platform || navigator.platform || 'Navegador móvel'
  }

  async function runWorkerTrial(config, trial) {
    return new Promise((resolve, reject) => {
      let worker
      const wallStart = performance.now()
      const id = `${config.id}-${trial}`
      try { worker = new Worker(WORKER_URL) } catch (error) { reject(error); return }
      const timer = window.setTimeout(() => { worker.terminate(); reject(new Error('O Worker excedeu 90 segundos.')) }, 90000)
      worker.onmessage = event => {
        window.clearTimeout(timer)
        worker.terminate()
        const data = event.data || {}
        if (!data.ok) { reject(new Error(data.error || 'Falha no Worker.')); return }
        resolve({ kdfMs: data.elapsedMs, wallMs: performance.now() - wallStart, outputBytes: data.outputBytes })
      }
      worker.onerror = event => {
        window.clearTimeout(timer)
        worker.terminate()
        reject(new Error(event.message || 'O Worker falhou ao executar o KDF.'))
      }
      worker.postMessage({ ...config, id })
    })
  }

  function renderResult(result) {
    const row = document.createElement('tr')
    for (const value of [result.label, formatMs(result.kdfMedian), `${formatMs(result.kdfMin)} – ${formatMs(result.kdfMax)}`, formatMs(result.wallMedian)]) {
      const cell = document.createElement('td')
      cell.textContent = value
      row.append(cell)
    }
    $('results').append(row)
  }

  async function runBenchmark() {
    const button = $('run-benchmark')
    button.disabled = true
    $('results').replaceChildren()
    $('worker-count').textContent = `0 / ${CONFIGS.length * TRIALS}`
    $('wasm-result').textContent = 'Testando…'
    const results = []
    let completedTrials = 0
    let argonSuccess = false
    try {
      if (!window.isSecureContext || !globalThis.crypto?.subtle || typeof Worker !== 'function' || typeof WebAssembly !== 'object') {
        throw new Error('Este navegador não oferece HTTPS, Web Crypto, Worker e WebAssembly.')
      }
      for (const config of CONFIGS) {
        const kdfTimes = []
        const wallTimes = []
        for (let trial=1; trial<=TRIALS; trial+=1) {
          setStatus(`Executando ${config.label}: ${trial}/${TRIALS}…`)
          const sample = await runWorkerTrial(config, trial)
          kdfTimes.push(sample.kdfMs)
          wallTimes.push(sample.wallMs)
          completedTrials += 1
          $('worker-count').textContent = `${completedTrials} / ${CONFIGS.length * TRIALS}`
          if (config.algorithm === 'argon2id' && sample.outputBytes === 32) argonSuccess = true
        }
        const item = {
          id: config.id,
          label: config.label,
          kdfMedian: median(kdfTimes),
          kdfMin: Math.min(...kdfTimes),
          kdfMax: Math.max(...kdfTimes),
          wallMedian: median(wallTimes),
        }
        results.push(item)
        renderResult(item)
      }
      $('wasm-result').textContent = argonSuccess ? 'Argon2id executou com saída de 32 bytes' : 'Falhou'
      setStatus('Concluído. As medições ficaram apenas nesta página; nada foi enviado ou salvo.')
      console.log('ARGON2ID_DEVICE_BENCHMARK=' + JSON.stringify(results))
    } catch (error) {
      $('wasm-result').textContent = 'Falha — consulte a mensagem'
      setStatus(error instanceof Error ? error.message : 'Não foi possível concluir o benchmark.')
    } finally {
      button.disabled = false
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initializeFacts()
    $('run-benchmark').addEventListener('click', runBenchmark)
  })
})()
