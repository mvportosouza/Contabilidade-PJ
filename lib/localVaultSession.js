import { LocalVaultError } from './localVaultCrypto'

export const LOCAL_VAULT_DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000

let activeSession = null
let idleTimer = null
const listeners = new Set()

function emit(event) {
  for (const listener of listeners) {
    try { listener(event) } catch { /* isolate observers */ }
  }
}

function clearTimer() {
  if (idleTimer !== null) {
    clearTimeout(idleTimer)
    idleTimer = null
  }
}

function scheduleLock() {
  clearTimer()
  if (!activeSession) return
  const userId = activeSession.userId
  idleTimer = setTimeout(() => {
    if (activeSession?.userId === userId) {
      lockLocalVaultSession({ reason: 'idle-timeout', userId })
    }
  }, Math.max(1, activeSession.idleTimeoutMs))
}

function validateKey(dataKey) {
  if (
    !dataKey
    || dataKey.algorithm?.name !== 'AES-GCM'
    || dataKey.extractable !== false
    || !Array.isArray(dataKey.usages)
    || !dataKey.usages.includes('encrypt')
    || !dataKey.usages.includes('decrypt')
  ) {
    throw new LocalVaultError('A chave de sessão precisa ser uma CryptoKey AES-GCM não extraível.')
  }
}

/** Keeps the unextractable DEK in memory only, scoped to a single user. */
export function unlockLocalVaultSession({
  userId,
  dataKey,
  idleTimeoutMs = LOCAL_VAULT_DEFAULT_IDLE_TIMEOUT_MS,
  now = Date.now(),
}) {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
    throw new LocalVaultError('Identificador da conta inválido para desbloquear o cofre.')
  }
  validateKey(dataKey)
  if (!Number.isFinite(idleTimeoutMs) || idleTimeoutMs < 1) {
    throw new LocalVaultError('Tempo de bloqueio automático inválido.')
  }

  if (activeSession && activeSession.userId !== userId) {
    lockLocalVaultSession({ reason: 'user-changed', userId: activeSession.userId })
  } else {
    clearTimer()
  }

  activeSession = {
    userId,
    dataKey,
    idleTimeoutMs,
    lastActivityAt: now,
    expiresAt: now + idleTimeoutMs,
  }
  scheduleLock()
  emit({ type: 'unlocked', userId, expiresAt: activeSession.expiresAt })
  return { userId, expiresAt: activeSession.expiresAt }
}

/** Returns the key only to the same user, refreshing the idle timeout. */
export function getUnlockedLocalVaultKey(userId, { now = Date.now() } = {}) {
  if (!activeSession || activeSession.userId !== userId) return null
  if (now >= activeSession.expiresAt) {
    lockLocalVaultSession({ reason: 'idle-timeout', userId })
    return null
  }
  activeSession.lastActivityAt = now
  activeSession.expiresAt = now + activeSession.idleTimeoutMs
  scheduleLock()
  return activeSession.dataKey
}

export function lockLocalVaultSession({ userId, reason = 'manual' } = {}) {
  if (!activeSession || (userId && activeSession.userId !== userId)) return false
  const previousUserId = activeSession.userId
  clearTimer()
  activeSession = null
  emit({ type: 'locked', userId: previousUserId, reason })
  return true
}

export function getLocalVaultSessionStatus({ now = Date.now() } = {}) {
  if (!activeSession) return { unlocked: false, userId: null, expiresAt: null }
  if (now >= activeSession.expiresAt) {
    lockLocalVaultSession({ reason: 'idle-timeout', userId: activeSession.userId })
    return { unlocked: false, userId: null, expiresAt: null }
  }
  return { unlocked: true, userId: activeSession.userId, expiresAt: activeSession.expiresAt }
}

export function subscribeLocalVaultSession(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => listeners.delete(listener)
}
