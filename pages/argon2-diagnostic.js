import Head from 'next/head'
import { useState } from 'react'
import {
  createLocalVaultKeyDescriptor,
  deriveLocalVaultKey,
} from '../lib/localVaultCrypto'

const SYNTHETIC_DIAGNOSTIC_PASSPHRASE = 'Synthetic Argon2id Safari diagnostic phrase 2026'

export default function Argon2DiagnosticPage() {
  const [state, setState] = useState({ status: 'idle', message: '' })

  const runDiagnostic = async () => {
    if (state.status === 'running') return
    setState({ status: 'running', message: 'Testando Worker, WASM e derivação Argon2id neste navegador…' })

    try {
      const descriptor = createLocalVaultKeyDescriptor()
      const key = await deriveLocalVaultKey(SYNTHETIC_DIAGNOSTIC_PASSPHRASE, descriptor)

      if (!key || key.extractable !== false || key.algorithm?.name !== 'AES-GCM') {
        throw new Error('CHAVE_DE_DIAGNOSTICO_INVALIDA')
      }

      setState({
        status: 'success',
        message: 'Compatibilidade confirmada. O navegador derivou uma chave AES-GCM não extraível de 256 bits.',
      })
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Falha sem diagnóstico disponível.',
      })
    }
  }

  return (
    <>
      <Head>
        <title>Diagnóstico do cofre local</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="theme-color" content="#F5F3EF" />
      </Head>
      <main style={styles.page}>
        <section style={styles.card}>
          <div style={styles.icon}>🔐</div>
          <h1 style={styles.title}>Diagnóstico do cofre local</h1>
          <p style={styles.paragraph}>
            Este teste verifica se o Safari consegue iniciar o Worker, carregar o WASM
            e executar Argon2id neste aparelho.
          </p>
          <div style={styles.notice}>
            <strong>Seguro para diagnóstico</strong>
            <p style={styles.small}>
              Não exige login, não acessa o Supabase, não grava no dispositivo e não usa
              sua senha. Utiliza uma frase sintética e um salt aleatório descartáveis.
            </p>
          </div>
          <button
            type="button"
            onClick={runDiagnostic}
            disabled={state.status === 'running'}
            style={{ ...styles.button, opacity: state.status === 'running' ? 0.65 : 1 }}
          >
            {state.status === 'running' ? 'Testando…' : 'Testar Argon2id neste aparelho'}
          </button>
          {state.status !== 'idle' ? (
            <div
              role={state.status === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              style={{
                ...styles.result,
                borderColor: state.status === 'success' ? '#78A88B' : state.status === 'error' ? '#D58A82' : '#D8D1C6',
                background: state.status === 'success' ? '#EDF7F0' : state.status === 'error' ? '#FFF0EF' : '#F7F5F1',
                color: state.status === 'success' ? '#225B39' : state.status === 'error' ? '#8D2822' : '#4D473F',
              }}
            >
              <strong>
                {state.status === 'success' ? 'Teste aprovado' : state.status === 'error' ? 'Falha identificada' : 'Em execução'}
              </strong>
              <p style={styles.small}>{state.message}</p>
            </div>
          ) : null}
          <p style={styles.footer}>
            Após o teste, envie uma captura da mensagem exibida. Não inclua senhas nem chaves de recuperação.
          </p>
        </section>
      </main>
    </>
  )
}

const styles = {
  page: {
    minHeight: '100vh',
    boxSizing: 'border-box',
    display: 'grid',
    placeItems: 'center',
    padding: 20,
    background: '#F5F3EF',
    fontFamily: 'Arial, sans-serif',
  },
  card: {
    width: '100%',
    maxWidth: 520,
    boxSizing: 'border-box',
    padding: 26,
    border: '1px solid #DED8CF',
    borderRadius: 20,
    background: '#FFFFFF',
    boxShadow: '0 16px 44px rgba(15,30,53,.10)',
  },
  icon: {
    width: 58,
    height: 58,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 16,
    background: '#F3F0EB',
    fontSize: 29,
  },
  title: {
    margin: '22px 0 10px',
    color: '#0F1E35',
    fontSize: 26,
    lineHeight: 1.2,
  },
  paragraph: {
    margin: 0,
    color: '#5D5A55',
    fontSize: 16,
    lineHeight: 1.55,
  },
  notice: {
    marginTop: 20,
    padding: 16,
    border: '1px solid #E1DBD2',
    borderRadius: 13,
    color: '#3E3B36',
    background: '#FAF9F6',
  },
  small: {
    margin: '8px 0 0',
    fontSize: 14,
    lineHeight: 1.5,
    overflowWrap: 'anywhere',
  },
  button: {
    width: '100%',
    marginTop: 20,
    padding: '15px 18px',
    border: 0,
    borderRadius: 12,
    color: '#FFFFFF',
    background: '#0F1E35',
    fontSize: 16,
    fontWeight: 700,
    cursor: 'pointer',
  },
  result: {
    marginTop: 18,
    padding: 16,
    border: '1px solid',
    borderRadius: 13,
    lineHeight: 1.5,
  },
  footer: {
    margin: '22px 0 0',
    paddingTop: 16,
    borderTop: '1px solid #E5E0D8',
    color: '#77716A',
    fontSize: 12,
    lineHeight: 1.5,
  },
}
