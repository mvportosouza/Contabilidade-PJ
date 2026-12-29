import { decryptLocalVaultPayload, encryptLocalVaultPayload, LocalVaultError } from './localVaultCrypto'
import { getUnlockedLocalVaultKey } from './localVaultSession'
import { deleteLocalVaultSnapshot, patchLocalVaultSnapshot, readLocalVaultSnapshot } from './localVaultIndexedDb'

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

/** Reads cache, queue and revision from a single snapshot generation. */
export async function readVaultState(userId) {
  if (!globalThis.indexedDB) {
    const fallback = noVaultForUser(userId)
    return { enabled: false, cache: null, queue: null, revision: null, value: fallback.value }
  }
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) {
    noVaultForUser(userId)
    return { enabled: false, cache: null, queue: null, revision: null }
  }

  const key = requireSessionKey(userId)
  const [cache, queue] = await Promise.all([
    snapshot.cacheEnvelope
      ? decryptLocalVaultPayload({ envelope: snapshot.cacheEnvelope, key, userId, recordType: 'cache' })
      : null,
    snapshot.queueEnvelope
      ? decryptLocalVaultPayload({ envelope: snapshot.queueEnvelope, key, userId, recordType: 'sync-queue' })
      : null,
  ])
  return {
    enabled: true,
    cache,
    queue,
    revision: Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0,
  }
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
export async function writeVaultState(userId, updates = {}, { expectedRevision } = {}) {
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

  const patch = { updatedAt: new Date().toISOString() }
  if (hasCache) patch.cacheEnvelope = nextCacheEnvelope
  if (hasQueue) patch.queueEnvelope = nextQueueEnvelope
  const updated = await patchLocalVaultSnapshot(userId, patch, {
    expectedRevision: Number.isSafeInteger(expectedRevision)
      ? expectedRevision
      : Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0,
  })
  return { enabled: true, saved: true, revision: updated.revision }
}

export async function replaceVaultKeyring(userId, keyring, { expectedRevision } = {}) {
  const snapshot = await readLocalVaultSnapshot(userId)
  if (!snapshot) throw new LocalVaultError('O cofre local não foi encontrado neste dispositivo.')
  const currentRevision = Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0
  const revisionToMatch = expectedRevision === undefined ? currentRevision : expectedRevision
  return patchLocalVaultSnapshot(userId, {
    keyring,
    updatedAt: new Date().toISOString(),
  }, {
    expectedRevision: revisionToMatch,
  })
}

export async function deleteVaultForUser(userId) {
  if (!globalThis.indexedDB) return false
  return deleteLocalVaultSnapshot(userId)
}
