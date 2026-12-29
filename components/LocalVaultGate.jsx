import { useEffect, useState } from 'react'
import { createLocalVaultOperationGuard } from '../lib/localVaultOperationGuard'
import {
  createLocalVaultKeyring,
  unlockLocalVaultKeyringWithPassphrase,
  rewrapLocalVaultPassphraseWithRecoveryKey,
} from '../lib/localVaultCrypto'
import { migrateLegacyLocalStorageToVault } from '../lib/localVaultMigration'
import {
  getLocalVaultSessionStatus,
  getUnlockedLocalVaultKey,
  lockLocalVaultSession,
  subscribeLocalVaultSession,
  unlockLocalVaultSession,
} from '../lib/localVaultSession'
import { readLocalVaultSnapshot } from '../lib/localVaultIndexedDb'
import { replaceVaultKeyring } from '../lib/localVaultStorageAdapter'
import { syncPendingChanges } from '../lib/storage'

export default function LocalVaultGate({ userId, children }) {
  const [mode, setMode] = useState('checking')
  const [snapshot, setSnapshot] = useState(null)
  const [pendingSetup, setPendingSetup] = useState(null)
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [recoveryKey, setRecoveryKey] = useState('')
  const [newPassphrase, setNewPassphrase] = useState('')
  const [confirmNewPassphrase, setConfirmNewPassphrase] = useState('')
  const [recoverySaved, setRecoverySaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [operationGuard] = useState(() => createLocalVaultOperationGuard(userId))
  const beginOperation = () => operationGuard.begin()
  const isOperationCurrent = operation => operationGuard.isCurrent(operation)
  const assertOperationCurrent = operation => {
    if (!isOperationCurrent(operation)) {
      throw new Error('A conta mudou durante esta operação. Reabra o cofre da conta atual.')
    }
  }

  useEffect(() => {
    operationGuard.activate()
    let active = true
    const current = getLocalVaultSessionStatus()
    if (current.userId && current.userId !== userId) {
      lockLocalVaultSession({ userId: current.userId, reason: 'user-changed' })
    }

    const initialize = async () => {
      try {
        if (getUnlockedLocalVaultKey(userId)) {
          if (active) setMode('ready')
          return
        }

        const stored = await readLocalVaultSnapshot(userId)
        if (!active) return
        if (stored && (
          stored.userId !== userId
          || stored.schemaVersion !== 1
          || stored.keyring?.format !== 'contabilidade-pj-local-vault-keyring'
        )) {
          throw new Error('O registro criptografado deste dispositivo está incompleto ou incompatível. Nenhum dado foi alterado.')
        }
        setSnapshot(stored)
        setMode(stored ? 'unlock' : 'setup')
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Não foi possível verificar o cofre local.')
          setMode('error')
        }
      }
    }

    initialize()
    return () => {
      active = false
      operationGuard.invalidate()
    }
  }, [userId, operationGuard])

  useEffect(() => subscribeLocalVaultSession(event => {
    if (event.userId !== userId) return

    if (event.type === 'unlocked') {
      setPendingSetup(null)
      setRecoverySaved(false)
      setMode('ready')
      setError('')
    } else if (event.type === 'locked') {
      operationGuard.cancelPending()
      setBusy(false)
      setPendingSetup(null)
      setRecoverySaved(false)
      setMode('unlock')
      setPassphrase('')
      setConfirmPassphrase('')
      setRecoveryKey('')
      setNewPassphrase('')
      setConfirmNewPassphrase('')
      setNotice('O cofre foi bloqueado. Desbloqueie para continuar.')
    }
  }), [userId, operationGuard])

  useEffect(() => {
    if (mode !== 'ready') return undefined

    syncPendingChanges().catch(() => {})
    const refreshActivity = () => {
      getUnlockedLocalVaultKey(userId)
    }
    const refreshOnVisible = () => {
      if (document.visibilityState === 'visible') refreshActivity()
    }

    window.addEventListener('pointerdown', refreshActivity, { passive: true })
    window.addEventListener('keydown', refreshActivity)
    window.addEventListener('touchstart', refreshActivity, { passive: true })
    document.addEventListener('visibilitychange', refreshOnVisible)

    return () => {
      window.removeEventListener('pointerdown', refreshActivity)
      window.removeEventListener('keydown', refreshActivity)
      window.removeEventListener('touchstart', refreshActivity)
      document.removeEventListener('visibilitychange', refreshOnVisible)
    }
  }, [mode, userId])

  const finishUnlock = (dataKey, operation) => {
    assertOperationCurrent(operation)
    unlockLocalVaultSession({ userId, dataKey })
    setPassphrase('')
    setRecoveryKey('')
    setNewPassphrase('')
    setConfirmNewPassphrase('')
    setError('')
    setNotice('')
    setMode('ready')
  }

  const handleCreateVault = async (event) => {
    event.preventDefault()
    if (busy) return
    setError('')
    setNotice('')

    if (passphrase.trim().length < 12) {
      setError('Use uma frase-senha local com pelo menos 12 caracteres.')
      return
    }
    if (passphrase !== confirmPassphrase) {
      setError('As duas frases-senha não são iguais.')
      return
    }

    const operation = beginOperation()
    setBusy(true)
    try {
      const created = await createLocalVaultKeyring(passphrase, userId)
      assertOperationCurrent(operation)
      setPendingSetup(created)
      setPassphrase('')
      setConfirmPassphrase('')
      setRecoverySaved(false)
      setMode('show-recovery')
    } catch (cause) {
      if (isOperationCurrent(operation)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível criar o cofre local.')
      }
    } finally {
      if (isOperationCurrent(operation)) {
        setPassphrase('')
        setConfirmPassphrase('')
        setBusy(false)
      }
    }
  }

  const handleConfirmRecoverySaved = async () => {
    if (busy || !pendingSetup || !recoverySaved) return
    const operation = beginOperation()
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await migrateLegacyLocalStorageToVault({
        userId,
        keyring: pendingSetup.keyring,
        dataKey: pendingSetup.dataKey,
        isCurrent: () => isOperationCurrent(operation),
      })
      assertOperationCurrent(operation)
      const stored = await readLocalVaultSnapshot(userId)
      assertOperationCurrent(operation)
      if (!stored) throw new Error('A migração não confirmou o registro seguro. Os dados antigos foram preservados.')
      setSnapshot(stored)
      finishUnlock(pendingSetup.dataKey, operation)
      setPendingSetup(null)
    } catch (cause) {
      if (isOperationCurrent(operation)) {
        setError(cause instanceof Error ? cause.message : 'A migração não foi concluída. Os dados antigos foram preservados.')
      }
    } finally {
      if (isOperationCurrent(operation)) setBusy(false)
    }
  }

  const handleUnlock = async (event) => {
    event.preventDefault()
    if (busy || !snapshot?.keyring) return
    const operation = beginOperation()
    setBusy(true)
    setError('')
    setNotice('')

    try {
      const dataKey = await unlockLocalVaultKeyringWithPassphrase({
        keyring: snapshot.keyring,
        userId,
        passphrase,
      })
      assertOperationCurrent(operation)
      const cleanup = await migrateLegacyLocalStorageToVault({
        userId,
        keyring: snapshot.keyring,
        dataKey,
        isCurrent: () => isOperationCurrent(operation),
      })
      assertOperationCurrent(operation)
      finishUnlock(dataKey, operation)
      if (cleanup.cleanupPending) {
        setNotice(cleanup.warning || 'Cofre desbloqueado. Algumas cópias antigas foram preservadas para revisão.')
      } else if (cleanup.legacyKeysRemoved?.length) {
        setNotice('Cofre desbloqueado. Cópias antigas verificadas foram removidas com segurança.')
      }
    } catch (cause) {
      if (isOperationCurrent(operation)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível desbloquear o cofre.')
      }
    } finally {
      if (isOperationCurrent(operation)) {
        setPassphrase('')
        setBusy(false)
      }
    }
  }

  const handleRecovery = async (event) => {
    event.preventDefault()
    if (busy || !snapshot?.keyring) return
    const operation = beginOperation()
    setBusy(true)
    setError('')
    setNotice('')

    if (newPassphrase.trim().length < 12) {
      setError('A nova frase-senha precisa ter pelo menos 12 caracteres.')
      setBusy(false)
      return
    }
    if (newPassphrase !== confirmNewPassphrase) {
      setError('As duas novas frases-senha não são iguais.')
      setBusy(false)
      return
    }

    try {
      const recovered = await rewrapLocalVaultPassphraseWithRecoveryKey({
        keyring: snapshot.keyring,
        userId,
        recoveryKey: recoveryKey.trim(),
        newPassphrase,
      })
      assertOperationCurrent(operation)
      // Recovery must pass the same legacy-data and snapshot checks as a
      // passphrase unlock before making the recovered key active in memory.
      await migrateLegacyLocalStorageToVault({
        userId,
        keyring: recovered.keyring,
        dataKey: recovered.dataKey,
        isCurrent: () => isOperationCurrent(operation),
      })
      assertOperationCurrent(operation)
      const expectedRevision = Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0
      const updatedSnapshot = await replaceVaultKeyring(userId, recovered.keyring, { expectedRevision })
      assertOperationCurrent(operation)
      finishUnlock(recovered.dataKey, operation)
      setSnapshot(updatedSnapshot)
      setNotice('Acesso recuperado. Sua nova frase-senha foi salva e a chave de recuperação continua válida.')
    } catch (cause) {
      if (isOperationCurrent(operation)) {
        setError(cause instanceof Error ? cause.message : 'Não foi possível recuperar o cofre.')
      }
    } finally {
      if (isOperationCurrent(operation)) {
        setRecoveryKey('')
        setNewPassphrase('')
        setConfirmNewPassphrase('')
        setBusy(false)
      }
    }
  }

  const copyRecoveryKey = async () => {
    if (!pendingSetup?.recoveryKey) return
    const operation = operationGuard.capture()
    try {
      await navigator.clipboard.writeText(pendingSetup.recoveryKey)
      if (isOperationCurrent(operation)) {
        setNotice('Chave de recuperação copiada. Guarde-a em um local seguro, fora deste dispositivo.')
      }
    } catch {
      if (isOperationCurrent(operation)) {
        setNotice('Não foi possível copiar automaticamente. Selecione e copie a chave exibida.')
      }
    }
  }

  if (mode === 'ready') {
    return (
      <>
        {children}
        {notice ? (
          <div role="status" aria-live="polite" style={styles.noticeBanner}>
            <span>{notice}</span>
            <button
              type="button"
              aria-label="Fechar aviso do cofre"
              onClick={() => setNotice('')}
              style={styles.noticeDismiss}
            >
              ×
            </button>
          </div>
        ) : null}
      </>
    )
  }

  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box',
    border: '1px solid #D9D2C8',
    borderRadius: 11,
    padding: '12px 13px',
    fontSize: 15,
    outline: 'none',
    marginTop: 6,
  }
  const labelStyle = {
    display: 'block',
    margin: '12px 0 6px',
    color: '#4D473F',
    fontWeight: 700,
    fontSize: 13,
  }
  const buttonStyle = {
    width: '100%',
    border: 0,
    borderRadius: 12,
    padding: 13,
    marginTop: 18,
    background: '#0F1E35',
    color: '#fff',
    fontWeight: 800,
    fontSize: 15,
    cursor: busy ? 'wait' : 'pointer',
    opacity: busy ? 0.65 : 1,
  }

  return (
    <main style={styles.page}>
      <section style={styles.card}>
        <div style={styles.logo}>🔐</div>
        <h1 style={styles.title}>Cofre financeiro local</h1>
        <p style={styles.subtitle}>
          Uma senha exclusiva protege as cópias locais deste dispositivo. A senha não será solicitada a cada sincronização.
        </p>

        {mode === 'checking' ? <p>Verificando o armazenamento seguro…</p> : null}

        {mode === 'setup' ? (
          <form onSubmit={handleCreateVault}>
            <h2 style={styles.sectionTitle}>Configure seu cofre</h2>
            <p style={styles.note}>
              Esta frase-senha é diferente da senha da sua conta. Você desbloqueia uma vez ao abrir o aplicativo e a sincronização continua automática.
            </p>
            <label style={labelStyle}>Nova frase-senha local</label>
            <input
              style={inputStyle}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={passphrase}
              onChange={event => setPassphrase(event.target.value)}
              disabled={busy}
              required
            />
            <label style={labelStyle}>Repita a frase-senha</label>
            <input
              style={inputStyle}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={confirmPassphrase}
              onChange={event => setConfirmPassphrase(event.target.value)}
              disabled={busy}
              required
            />
            <button type="submit" disabled={busy} style={buttonStyle}>
              {busy ? 'Criando cofre…' : 'Criar cofre e gerar recuperação'}
            </button>
          </form>
        ) : null}

        {mode === 'show-recovery' && pendingSetup ? (
          <div>
            <h2 style={styles.sectionTitle}>Guarde sua chave de recuperação</h2>
            <p style={styles.note}>
              Ela permite recuperar o acesso se você esquecer a frase-senha. Não será salva no aplicativo e não poderá ser exibida novamente depois desta etapa.
            </p>
            <textarea
              readOnly
              value={pendingSetup.recoveryKey}
              rows={3}
              style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }}
              aria-label="Chave de recuperação do cofre"
            />
            <button type="button" onClick={copyRecoveryKey} style={styles.secondaryButton}>
              Copiar chave de recuperação
            </button>
            <label style={styles.checkRow}>
              <input
                type="checkbox"
                style={{ width: 20, height: 20, flex: '0 0 20px', WebkitAppearance: 'checkbox', appearance: 'auto' }}
                checked={recoverySaved}
                onChange={event => setRecoverySaved(event.target.checked)}
                disabled={busy}
              />
              Guardei a chave em um local seguro, fora deste dispositivo.
            </label>
            <button
              type="button"
              disabled={busy || !recoverySaved}
              onClick={handleConfirmRecoverySaved}
              style={{ ...buttonStyle, opacity: busy || !recoverySaved ? 0.5 : 1 }}
            >
              {busy ? 'Protegendo os dados…' : 'Confirmar e ativar o cofre'}
            </button>
          </div>
        ) : null}

        {mode === 'unlock' ? (
          <form onSubmit={handleUnlock}>
            <h2 style={styles.sectionTitle}>Desbloqueie seu cofre</h2>
            <p style={styles.note}>Informe a frase-senha local configurada neste dispositivo.</p>
            <label style={labelStyle}>Frase-senha local</label>
            <input
              style={inputStyle}
              type="password"
              autoComplete="current-password"
              value={passphrase}
              onChange={event => setPassphrase(event.target.value)}
              disabled={busy}
              required
            />
            <button type="submit" disabled={busy} style={buttonStyle}>
              {busy ? 'Desbloqueando…' : 'Desbloquear'}
            </button>
            <button type="button" style={styles.linkButton} onClick={() => {
              setError('')
              setPassphrase('')
              setMode('recover')
            }}>
              Esqueci a frase-senha
            </button>
          </form>
        ) : null}

        {mode === 'recover' ? (
          <form onSubmit={handleRecovery}>
            <h2 style={styles.sectionTitle}>Recuperar acesso</h2>
            <p style={styles.note}>
              Use a chave de recuperação que você guardou ao configurar o cofre. Você poderá definir uma nova frase-senha sem recifrar os dados.
            </p>
            <label style={labelStyle}>Chave de recuperação</label>
            <textarea
              style={{ ...inputStyle, fontFamily: 'monospace', resize: 'vertical' }}
              rows={2}
              value={recoveryKey}
              onChange={event => setRecoveryKey(event.target.value)}
              disabled={busy}
              required
            />
            <label style={labelStyle}>Nova frase-senha</label>
            <input
              style={inputStyle}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={newPassphrase}
              onChange={event => setNewPassphrase(event.target.value)}
              disabled={busy}
              required
            />
            <label style={labelStyle}>Repita a nova frase-senha</label>
            <input
              style={inputStyle}
              type="password"
              autoComplete="new-password"
              minLength={12}
              value={confirmNewPassphrase}
              onChange={event => setConfirmNewPassphrase(event.target.value)}
              disabled={busy}
              required
            />
            <button type="submit" disabled={busy} style={buttonStyle}>
              {busy ? 'Recuperando…' : 'Recuperar e definir nova senha'}
            </button>
            <button type="button" style={styles.linkButton} onClick={() => {
              setError('')
              setMode('unlock')
            }}>
              Voltar ao desbloqueio
            </button>
          </form>
        ) : null}

        {mode === 'error' ? (
          <div>
            <p style={styles.error}>Não foi possível acessar o cofre deste dispositivo.</p>
            <p style={styles.note}>Nenhum dado local foi apagado. Verifique se o navegador permite IndexedDB e tente novamente.</p>
            <button type="button" style={buttonStyle} onClick={() => window.location.reload()}>
              Tentar novamente
            </button>
          </div>
        ) : null}

        {error ? <p role="alert" style={styles.error}>{error}</p> : null}
        {notice ? <p role="status" style={styles.success}>{notice}</p> : null}
        <p style={styles.footer}>
          Seus dados na nuvem continuam protegidos pela autenticação e pelas políticas RLS do Supabase.
        </p>
      </section>
    </main>
  )
}

const styles = {
  noticeBanner: {
    position: 'fixed',
    pointerEvents: 'none',
    top: 12,
    left: 12,
    right: 12,
    zIndex: 10001,
    display: 'flex',
    alignItems: 'flex-start',
    gap: 12,
    padding: '11px 96px 11px 13px',
    border: '1px solid #D8B66E',
    borderRadius: 12,
    background: '#FFF4D6',
    color: '#5B441A',
    boxShadow: '0 8px 24px rgba(15,30,53,.14)',
    fontFamily: 'Arial,sans-serif',
    fontSize: 12,
    lineHeight: 1.4,
  },
  noticeDismiss: {
    position: 'absolute',
    pointerEvents: 'auto',
    top: 5,
    right: 64,
    border: 0,
    background: 'transparent',
    color: '#5B441A',
    fontSize: 22,
    lineHeight: 1,
    cursor: 'pointer',
  },
  page: {
    minHeight: '100vh',
    display: 'grid',
    placeItems: 'center',
    background: '#F2F0ED',
    padding: 20,
    fontFamily: 'Georgia, serif',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    background: '#fff',
    borderRadius: 20,
    padding: 26,
    boxShadow: '0 18px 55px rgba(15,30,53,.13)',
  },
  logo: {
    width: 52,
    height: 52,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 15,
    background: '#F2F0ED',
    fontSize: 25,
    marginBottom: 16,
  },
  title: { margin: '0 0 8px', color: '#0F1E35', fontSize: 25 },
  sectionTitle: { margin: '18px 0 8px', color: '#0F1E35', fontSize: 18 },
  subtitle: { margin: '0 0 14px', color: '#6B655E', lineHeight: 1.5 },
  note: { color: '#6B655E', fontSize: 13, lineHeight: 1.5 },
  error: { color: '#A32626', fontSize: 13, lineHeight: 1.5 },
  success: { color: '#176B45', fontSize: 13, lineHeight: 1.5 },
  footer: { borderTop: '1px solid #E7E1D9', paddingTop: 14, marginTop: 18, color: '#777', fontSize: 11, lineHeight: 1.5 },
  linkButton: { display: 'block', width: '100%', background: 'transparent', border: 0, padding: 12, marginTop: 6, color: '#0F1E35', textDecoration: 'underline', cursor: 'pointer' },
  secondaryButton: { width: '100%', background: '#EEEAE4', border: '1px solid #D9D2C8', borderRadius: 10, padding: 11, marginTop: 8, color: '#0F1E35', cursor: 'pointer' },
  checkRow: { display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 16, color: '#4D473F', fontSize: 13, lineHeight: 1.45 },
}
