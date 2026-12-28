import { decryptLocalVaultPayload, encryptLocalVaultPayload, LocalVaultError } from './localVaultCrypto'
import { getUnlockedLocalVaultKey } from './localVaultSession'
import { deleteLocalVaultSnapshot, readLocalVaultSnapshot, writeLocalVaultSnapshot } from './localVaultIndexedDb'

function noVaultForUser(userId) {
  if (getUnlockedLocalVaultKey(userId)) {
    throw new LocalVaultError('O registro do cofre não foi encontrado. As gravações locais foram bloqueadas para evitar salvar dados sem criptografia.')
  }
  return { enabled: false, value: null }
}

function requireSessionKey(userId) {
  const key = getUnlockedLocalVaultKey(userId)
  if (!key) throw new LocalVaultError('O cofre local está bloqueado. Desbloqueie-o para continuar.')
  return key
}

export async function readVaultCache(userId) {
  if (!globalThis.indexedDB) return noVaultForUser(userId)
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) return noVaultForUser(userId)

  const key = requireSessionKey(userId)
  const value = snapshot.cacheEnvelope
    ? await decryptLocalVaultPayload({ envelope: snapshot.cacheEnvelope, key, userId, recordType: 'cache' })
    : null
  return { enabled: true, value }
}

export async function readVaultQueue(userId) {
  if (!globalThis.indexedDB) return noVaultForUser(userId)
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) return noVaultForUser(userId)

  const key = requireSessionKey(userId)
  const value = snapshot.queueEnvelope
    ? await decryptLocalVaultPayload({ envelope: snapshot.queueEnvelope, key, userId, recordType: 'sync-queue' })
    : null
  return { enabled: true, value }
}

/** Updates cache and/or queue in one transaction. Omitted values are preserved. */
export async function writeVaultState(userId, updates = {}) {
  if (!globalThis.indexedDB) return noVaultForUser(userId)
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) return noVaultForUser(userId)

  const key = requireSessionKey(userId)
  const hasCache = Object.prototype.hasOwnProperty.call(updates, 'cache')
  const hasQueue = Object.prototype.hasOwnProperty.call(updates, 'queue')
  const nextCacheEnvelope = hasCache
    ? updates.cache === null
      ? null
      : await encryptLocalVaultPayload({ payload: updates.cache, key, userId, recordType: 'cache' })
    : snapshot.cacheEnvelope
  const nextQueueEnvelope = hasQueue
    ? updates.queue === null
      ? null
      : await encryptLocalVaultPayload({ payload: updates.queue, key, userId, recordType: 'sync-queue' })
    : snapshot.queueEnvelope

  await writeLocalVaultSnapshot({
    ...snapshot,
    cacheEnvelope: nextCacheEnvelope,
    queueEnvelope: nextQueueEnvelope,
    updatedAt: new Date().toISOString(),
  })
  return { enabled: true, saved: true }
}

export async function replaceVaultKeyring(userId, keyring) {
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) throw new LocalVaultError('O cofre local não foi encontrado neste dispositivo.')
  await writeLocalVaultSnapshot({ ...snapshot, keyring, updatedAt: new Date().toISOString() })
  return true
}

export async function deleteVaultForUser(userId) {
  if (!globalThis.indexedDB) return false
  return deleteLocalVaultSnapshot(userId)
}
