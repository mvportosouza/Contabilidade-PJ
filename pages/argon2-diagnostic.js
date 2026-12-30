import Head from 'next/head'
import { useState } from 'react'
import { createLocalVaultKeyring } from '../lib/localVaultCrypto'
import {
  createLocalVaultSnapshot,
  deleteLocalVaultSnapshot,
  readLocalVaultSnapshot,
} from '../lib/localVaultIndexedDb'

const SYNTHETIC_DIAGNOSTIC_PASSPHRASE = 'Synthetic Argon2id Safari diagnostic phrase 2026'
const LEGACY_GLOBAL_KEYS = [
  'pj_tx2',
  'pj_favs2',
  'pj_pl',
  'pj_plm',
  'pj_ctb',
  'pj_irrf',
  'pj_das_paid',
  'pj_socios',
  'pj_empresa',
  'pj_app_state_cache_v1',
]

function createSyntheticUserId() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function inspectLegacyKeyNames() {
  return LEGACY_GLOBAL_KEYS.filter(key => window.localStorage.getItem(key) !== null)
}

export default function Argon2DiagnosticPage() {
  const [state, setState] = useState({ status: 'idle', message: '' })

  const runDiagnostic = async () => {
    if (state.status === 'running') return
    setState({
      status: 'running',
      message: 'Testando criação do keyring, criptografia AES-GCM e gravação/leitura/remoção no IndexedDB…',
    })

    let diagnosticUserId = null
    let storedRevision = 0
    let snapshotCreated = false

    try {
      const legacyKeys = inspectLegacyKeyNames()
      diagnosticUserId = `diagnostic-${createSyntheticUserId()}`

      const created = await createLocalVaultKeyring(
        SYNTHETIC_DIAGNOSTIC_PASSPHRASE,
        diagnosticUserId,
      )
      if (
        !created?.keyring
        || !created?.dataKey
        || created.dataKey.extractable !== false
        || created.dataKey.algorithm?.name !== 'AES-GCM'
      ) {
        throw new Error('KEYRING_CRYPTOGRAPHIC_CREATION_FAILED')
      }

      const snapshot = await createLocalVaultSnapshot({
        userId: diagnosticUserId,
        keyring: created.keyring,
        cacheEnvelope: null,
        queueEnvelope: null,
      })
      snapshotCreated = true
      storedRevision = Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0

      const readBack = await readLocalVaultSnapshot(diagnosticUserId)
      if (
        !readBack
        || readBack.userId !== diagnosticUserId
        || readBack.keyring?.format !== 'contabilidade-pj-local-vault-keyring'
        || JSON.stringify(readBack.keyring) !== JSON.stringify(created.keyring)
      ) {
        throw new Error('INDEXEDDB_READBACK_MISMATCH')
      }

      const deleted = await deleteLocalVaultSnapshot(diagnosticUserId, {
        expectedRevision: storedRevision,
      })
      if (!deleted) throw new Error('INDEXEDDB_DIAGNOSTIC_RECORD_NOT_REMOVED')
      snapshotCreated = false

      const remaining = await readLocalVaultSnapshot(diagnosticUserId)
      if (remaining !== null) throw new Error('INDEXEDDB_DIAGNOSTIC_RECORD_REMAINS')

      const legacyMessage = legacyKeys.length
        ? `Chaves antigas globais encontradas neste endereço: ${legacyKeys.join(', ')}. O diagnóstico verificou apenas a presença dos nomes; não leu seus conteúdos e não alterou nem removeu essas chaves.`
        : 'Nenhuma das antigas chaves globais monitoradas foi encontrada neste endereço.'

      setState({
        status: 'success',
        message: [
          'Criação criptográfica: aprovada (Argon2id, AES-GCM e keyring sintético).',
          'IndexedDB: aprovado (registro sintético gravado, lido e removido).',
          legacyMessage,
          'Nenhum login, acesso ao Supabase ou registro da conta foi utilizado.',
        ].join('\n'),
      })
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error
          ? `Falha no diagnóstico: ${error.message}`
          : 'Falha sem diagnóstico disponível.',
      })
    } finally {
      if (snapshotCreated && diagnosticUserId) {
        try {
          const removed = await deleteLocalVaultSnapshot(diagnosticUserId, {
            expectedRevision: storedRevision,
          })
          const remaining = await readLocalVaultSnapshot(diagnosticUserId)
          if (!removed || remaining !== null) {
            throw new Error('Não foi possível confirmar a remoção do registro sintético.')
          }
        } catch (cleanupError) {
          setState({
            status: 'error',
            message: cleanupError instanceof Error
              ? `Falha ao limpar o registro temporário de diagnóstico: ${cleanupError.message}`
              : 'Falha ao limpar o registro temporário de diagnóstico.',
          })
        }
      }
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
            Este teste reproduz a criação criptográfica do cofre e verifica se o Safari
            consegue gravar, ler e remover um registro sintético no IndexedDB.
          </p>
          <div style={styles.notice}>
            <strong>Seguro para diagnóstico</strong>
            <p style={styles.small}>
              Não exige login, não acessa o Supabase e não usa sua senha. Utiliza uma frase
              sintética e um identificador fictício. Grava temporariamente um registro
              criptográfico de teste no IndexedDB do cofre e o remove após a conferência.
              Também verifica somente os nomes de chaves antigas globais no localStorage:
              não lê valores, não exibe dados e não remove nada.
            </p>
            <p style={styles.small}>
              A verificação de localStorage vale apenas para este mesmo endereço do navegador.
              Se o aplicativo oficial estiver em outro domínio, os dados daquele domínio não
              serão inspecionados por esta página.
            </p>
          </div>
          <button
            type="button"
            onClick={runDiagnostic}
            disabled={state.status === 'running'}
            style={{ ...styles.button, opacity: state.status === 'running' ? 0.65 : 1 }}
          >
            {state.status === 'running' ? 'Testando…' : 'Testar criação e armazenamento neste aparelho'}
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
    whiteSpace: 'pre-line',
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
