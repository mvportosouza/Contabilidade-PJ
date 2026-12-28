import Head from 'next/head'
import { useEffect, useRef, useState } from 'react'

function formatMs(value) {
  return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(2)} s`
}

function identifyDevice() {
  if (typeof navigator === 'undefined') return 'Navegador'
  if (/iPhone/i.test(navigator.userAgent)) return 'iPhone'
  if (/iPad/i.test(navigator.userAgent)) return 'iPad'
  if (/Android/i.test(navigator.userAgent)) return 'Android'
  return navigator.userAgentData?.platform || navigator.platform || 'Desktop'
}

export default function LocalVaultArgon2Benchmark() {
  const workerRef = useRef(null)
  const [device, setDevice] = useState('Verificando…')
  const [status, setStatus] = useState('Pronto para medir. Mantenha esta página em primeiro plano.')
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState([])
  const [aes, setAes] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    setDevice(identifyDevice())
    const worker = new Worker(
      new URL('../workers/local-vault-argon2.worker.js', import.meta.url),
      { type: 'module', name: 'local-vault-argon2-benchmark' },
    )
    workerRef.current = worker

    worker.onmessage = event => {
      const message = event.data
      if (message.type === 'progress') {
        setStatus(message.message)
        return
      }
      if (message.type === 'error') {
        setError(message.message)
        setStatus('O benchmark não pôde ser concluído neste dispositivo.')
        setRunning(false)
        return
      }
      if (message.type === 'done') {
        setResults(message.result.results)
        setAes(message.result)
        setStatus('Concluído. Nenhum dado real foi lido, salvo ou enviado.')
        setRunning(false)
      }
    }

    worker.onerror = event => {
      setError(event.message || 'Falha ao iniciar Web Worker / WebAssembly.')
      setStatus('O benchmark não pôde ser concluído neste dispositivo.')
      setRunning(false)
    }

    return () => {
      worker.terminate()
      workerRef.current = null
    }
  }, [])

  const run = () => {
    if (running || !workerRef.current) return
    setError('')
    setResults([])
    setAes(null)
    setRunning(true)
    setStatus('Iniciando o benchmark no Worker…')
    workerRef.current.postMessage({ type: 'run' })
  }

  return (
    <>
      <Head>
        <title>Benchmark Argon2id — Contabilidade-PJ</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="stylesheet" href="/local-vault-argon2-benchmark.css" />
      </Head>
      <main className="page">
        <header>
          <p className="eyebrow">CONTABILIDADE-PJ · FERRAMENTA TÉCNICA</p>
          <h1>Benchmark Argon2id local</h1>
          <p className="lead">
            Comparação de derivação de chave no seu dispositivo com WebAssembly,
            executada em Web Worker para não bloquear a interface.
          </p>
        </header>

        <section className="notice">
          <strong>Teste sintético e local</strong>
          <p>
            Não solicita senha, não lê o cache do APP, não acessa o Supabase,
            não salva dados e não transmite resultados. Usa senha, salt e
            lançamentos fictícios criados em memória.
          </p>
        </section>

        <section className="panel">
          <h2>1. Disponibilidade</h2>
          <dl className="facts">
            <div><dt>Contexto seguro</dt><dd>{typeof window !== 'undefined' && window.isSecureContext ? 'Sim' : 'Verificando…'}</dd></div>
            <div><dt>Web Worker</dt><dd>{typeof Worker !== 'undefined' ? 'Disponível' : 'Indisponível'}</dd></div>
            <div><dt>WebAssembly</dt><dd>{typeof WebAssembly !== 'undefined' ? 'Disponível' : 'Indisponível'}</dd></div>
            <div><dt>Dispositivo / navegador</dt><dd>{device}</dd></div>
          </dl>
        </section>

        <section className="panel">
          <h2>2. Custo Argon2id</h2>
          <p>
            Cada perfil roda três vezes com senha sintética e salt aleatório
            novo em cada execução. Os parâmetros seguem os dois perfis mínimos
            recomendados pela OWASP. O cálculo ocorre fora da thread principal.
          </p>
          <button id="run-argon2-benchmark" type="button" onClick={run} disabled={running}>
            {running ? 'Executando…' : 'Executar comparação Argon2id'}
          </button>
          <p className="status" role="status" aria-live="polite">{status}</p>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <div className="table-wrap">
            <table>
              <thead><tr><th>Perfil</th><th>Mediana</th><th>Variação</th></tr></thead>
              <tbody id="argon2-results">
                {results.length === 0
                  ? <tr><td colSpan="3">Nenhuma medição realizada.</td></tr>
                  : results.map(result => (
                    <tr key={result.label}>
                      <td>{result.label}</td>
                      <td>{formatMs(result.medianMs)}</td>
                      <td>{formatMs(result.minMs)} – {formatMs(result.maxMs)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <h2>3. AES-GCM com chave derivada</h2>
          <p>Após a primeira derivação Argon2id, mede cifra e decifra de 1.000 lançamentos sintéticos.</p>
          <dl className="facts">
            <div><dt>Tamanho do payload</dt><dd>{aes ? `${(aes.payloadBytes / 1024).toFixed(1)} KB` : 'Aguardando'}</dd></div>
            <div><dt>Criptografia</dt><dd>{aes ? formatMs(aes.encryptMs) : 'Aguardando'}</dd></div>
            <div><dt>Descriptografia</dt><dd>{aes ? formatMs(aes.decryptMs) : 'Aguardando'}</dd></div>
            <div><dt>Integridade</dt><dd id="argon2-integrity">{aes ? (aes.integrityConfirmed ? 'Confirmada' : 'Falhou') : 'Aguardando'}</dd></div>
          </dl>
        </section>

        <section className="panel">
          <h2>Como interpretar</h2>
          <p>
            O benchmark mede tempo e compatibilidade do Worker/WebAssembly.
            Não mede pico real de memória, resistência a XSS nem recuperação
            da chave. A decisão final precisa equilibrar tempo, memória, CSP
            e suporte do Safari/iOS.
          </p>
          <p className="footnote">
            Ferramenta temporária. Não é um recurso de desbloqueio e não protege
            o cache atual. Feche a página ao terminar.
          </p>
        </section>
        <footer>Contabilidade-PJ · Diagnóstico local · Nenhum dado enviado</footer>
      </main>
    </>
  )
}
