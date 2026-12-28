import Head from 'next/head'
import { useEffect, useState } from 'react'
import {
  createLocalVaultKeyDescriptor,
  deriveLocalVaultKey,
  encryptLocalVaultPayload,
  decryptLocalVaultPayload,
} from '../lib/localVaultCrypto'
import styles from './local-vault-kdf-device-check.module.css'

const CACHE_NAME = 'contabilidade-pj-v14'
const WORKER_ASSET = '/local-vault-kdf.worker.js'
const WASM_ASSET = '/vendor/hash-wasm-4.13.0/argon2.umd.min.js'
const USER_ID = 'synthetic-offline-device-check'

function identifyDevice() {
  if (typeof navigator === 'undefined') return 'Navegador'
  if (/iPhone/i.test(navigator.userAgent)) return 'iPhone'
  if (/iPad/i.test(navigator.userAgent)) return 'iPad'
  if (/Android/i.test(navigator.userAgent)) return 'Android'
  return navigator.userAgentData?.platform || navigator.platform || 'Desktop'
}

async function waitForServiceWorkerControl() {
  if (!('serviceWorker' in navigator)) return false
  await navigator.serviceWorker.ready
  if (navigator.serviceWorker.controller) return true

  return new Promise(resolve => {
    const timeout = setTimeout(() => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      resolve(Boolean(navigator.serviceWorker.controller))
    }, 8000)

    const onControllerChange = () => {
      clearTimeout(timeout)
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      resolve(true)
    }

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
  })
}

export default function LocalVaultKdfDeviceCheck() {
  const [device] = useState(() => identifyDevice())
  const [online, setOnline] = useState(() => (
    typeof navigator === 'undefined' ? true : navigator.onLine
  ))
  const [readiness, setReadiness] = useState({
    checked: false,
    controlled: false,
    workerCached: false,
    wasmCached: false,
  })
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Verificando Service Worker e assets locais…')
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)

    const inspectOfflineAssets = async () => {
      try {
        const controlled = await waitForServiceWorkerControl()
        const keys = await caches.keys()
        const cacheExists = keys.includes(CACHE_NAME)
        const cache = cacheExists ? await caches.open(CACHE_NAME) : null
        const workerCached = Boolean(await cache?.match(WORKER_ASSET))
        const wasmCached = Boolean(await cache?.match(WASM_ASSET))

        if (cancelled) return
        setReadiness({
          checked: true,
          controlled,
          workerCached,
          wasmCached,
        })

        if (controlled && workerCached && wasmCached) {
          setStatus('Pronto. O Service Worker controla esta página e os dois assets KDF estão no cache v14.')
        } else {
          setStatus('Preparação incompleta. Reabra a aplicação online para concluir a atualização do Service Worker.')
        }
      } catch {
        if (!cancelled) {
          setReadiness({
            checked: true,
            controlled: false,
            workerCached: false,
            wasmCached: false,
          })
          setStatus('Não foi possível confirmar o pré-cache offline.')
        }
      }
    }

    inspectOfflineAssets()
    return () => {
      cancelled = true
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const runOfflineTest = async () => {
    if (running || online || !readiness.controlled || !readiness.workerCached || !readiness.wasmCached) {
      return
    }

    setRunning(true)
    setError('')
    setResult(null)
    setStatus('Derivando Argon2id (46 MiB) no Worker…')

    const syntheticPassphrase = 'Frase sintetica local para teste offline 2026'
    const payload = {
      id: 'offline-device-check-001',
      amount: 12345.67,
      description: 'Registro totalmente fictício para teste de integridade',
      createdAt: '2026-12-28T12:00:00.000Z',
    }

    try {
      const descriptor = createLocalVaultKeyDescriptor()
      const deriveStarted = performance.now()
      const key = await deriveLocalVaultKey(syntheticPassphrase, descriptor)
      const deriveMs = performance.now() - deriveStarted

      const encryptStarted = performance.now()
      const envelope = await encryptLocalVaultPayload({
        payload,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })
      const encryptMs = performance.now() - encryptStarted

      const decryptStarted = performance.now()
      const restored = await decryptLocalVaultPayload({
        envelope,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })
      const decryptMs = performance.now() - decryptStarted

      const integrityConfirmed = JSON.stringify(restored) === JSON.stringify(payload)
      if (!integrityConfirmed || key.extractable !== false) {
        throw new Error('A validação de integridade da chave local falhou.')
      }

      setResult({
        kdf: descriptor.kdf,
        memoryMiB: descriptor.memoryKiB / 1024,
        iterations: descriptor.iterations,
        parallelism: descriptor.parallelism,
        deriveMs,
        encryptMs,
        decryptMs,
        payloadBytes: new TextEncoder().encode(JSON.stringify(payload)).length,
        keyNonExtractable: key.extractable === false,
        integrityConfirmed,
      })
      setStatus('Concluído offline. A chave foi importada como não extraível e o payload fictício foi recuperado integralmente.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'O teste KDF offline falhou.')
      setStatus('Falha no teste offline. Nenhum dado real foi alterado.')
    } finally {
      setRunning(false)
    }
  }

  const assetsReady = readiness.checked
    && readiness.controlled
    && readiness.workerCached
    && readiness.wasmCached

  return (
    <>
      <Head>
        <title>Teste KDF offline — Contabilidade-PJ</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>
      <main className={styles.page}>
        <header>
          <p className={styles.eyebrow}>CONTABILIDADE-PJ · TESTE TÉCNICO EM DISPOSITIVO</p>
          <h1>Validação do cofre offline</h1>
          <p className={styles.lead}>
            Este teste executa a função criptográfica real do módulo local,
            com uma frase-senha e um lançamento inteiramente fictícios.
          </p>
        </header>

        <section className={styles.notice}>
          <strong>Privacidade e segurança</strong>
          <p>
            Não informe sua senha. Não acessa localStorage, IndexedDB, cache financeiro,
            fila de sincronização ou Supabase. Não salva nem transmite o resultado.
            Não altera nenhum lançamento.
          </p>
        </section>

        <section className={styles.panel}>
          <h2>1. Preparação do dispositivo</h2>
          <dl className={styles.facts}>
            <div><dt>Dispositivo</dt><dd>{device}</dd></div>
            <div><dt>Rede</dt><dd id="device-network">{online ? 'Online — ative o modo avião para executar' : 'Offline / modo avião'}</dd></div>
            <div><dt>Service Worker controla a página</dt><dd>{readiness.checked ? (readiness.controlled ? 'Sim' : 'Não') : 'Verificando…'}</dd></div>
            <div><dt>Worker KDF no cache v14</dt><dd>{readiness.checked ? (readiness.workerCached ? 'Sim' : 'Não') : 'Verificando…'}</dd></div>
            <div><dt>Bundle Argon2id no cache v14</dt><dd>{readiness.checked ? (readiness.wasmCached ? 'Sim' : 'Não') : 'Verificando…'}</dd></div>
          </dl>
          <p className={styles.status} role="status" aria-live="polite">{status}</p>
        </section>

        <section className={styles.panel}>
          <h2>2. Executar derivação, cifra e decifra reais</h2>
          <p>
            Perfil escolhido no benchmark do iPhone: Argon2id v1.3, memória de 46 MiB,
            uma passagem e paralelismo 1. O cálculo acontece no Worker pré-cacheado.
          </p>
          <ol className={styles.steps}>
            <li>Abra esta página uma vez com internet e aguarde os três itens de preparação ficarem como “Sim”.</li>
            <li>Sem fechar ou atualizar a página, ative o modo avião do iPhone.</li>
            <li>Quando a rede aparecer como “Offline / modo avião”, toque no botão.</li>
          </ol>
          <button
            id="run-real-kdf-offline"
            type="button"
            onClick={runOfflineTest}
            disabled={!assetsReady || online || running}
          >
            {running ? 'Executando Argon2id…' : 'Executar teste offline'}
          </button>
          {online ? <p className={styles.helper}>O botão será liberado quando o iPhone estiver sem conexão.</p> : null}
          {!assetsReady ? <p className={styles.helper}>O teste só é liberado quando o Service Worker e os dois arquivos estiverem confirmados no cache.</p> : null}
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
        </section>

        {result ? (
          <section className={styles.panel} id="device-test-results">
            <h2>3. Resultado do teste local</h2>
            <dl className={styles.facts}>
              <div><dt>KDF</dt><dd>{result.kdf} v1.3</dd></div>
              <div><dt>Perfil</dt><dd>{result.memoryMiB} MiB · t={result.iterations} · p={result.parallelism}</dd></div>
              <div><dt>Derivação no Worker</dt><dd>{Math.round(result.deriveMs)} ms</dd></div>
              <div><dt>Criptografia AES-GCM</dt><dd>{Math.round(result.encryptMs)} ms</dd></div>
              <div><dt>Descriptografia AES-GCM</dt><dd>{Math.round(result.decryptMs)} ms</dd></div>
              <div><dt>Payload fictício</dt><dd>{result.payloadBytes} bytes</dd></div>
              <div><dt>CryptoKey não extraível</dt><dd>{result.keyNonExtractable ? 'Confirmado' : 'Falhou'}</dd></div>
              <div><dt>Integridade do round-trip</dt><dd id="device-test-integrity">{result.integrityConfirmed ? 'Confirmada' : 'Falhou'}</dd></div>
            </dl>
            <p className={styles.success}>Teste concluído offline. A frase-senha sintética, a chave e o payload fictício não foram enviados nem persistidos.</p>
          </section>
        ) : null}

        <footer className={styles.footer}>
          Contabilidade-PJ · Diagnóstico temporário · Nenhum dado financeiro acessado
        </footer>
      </main>
    </>
  )
}
