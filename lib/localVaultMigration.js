import {
  decryptLocalVaultPayload,
  encryptLocalVaultPayload,
  LocalVaultError,
} from './localVaultCrypto'
import {
  deleteLocalVaultSnapshot,
  readLocalVaultSnapshot,
  writeLocalVaultSnapshot,
} from './localVaultIndexedDb'

function parseJson(value, label) {
  try { return JSON.parse(value) } catch (error) {
    throw new LocalVaultError(`Não foi possível interpretar o cache antigo (${label}).`, { cause: error })
  }
}

function readFirst(storage, keys) {
  for (const key of keys) {
    const value = storage.getItem(key)
    if (value !== null) return value
  }
  return null
}

function parseLegacyCache(value) {
  if (value === null) return null
  const parsed = parseJson(value, 'cache')
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LocalVaultError('O cache antigo possui um formato inválido. Os dados originais foram preservados.')
  }
  const state = parsed.state === undefined ? parsed : parsed.state
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    throw new LocalVaultError('O estado do cache antigo está inválido. Os dados originais foram preservados.')
  }
  return {
    state,
    remoteUpdatedAt: parsed.remoteUpdatedAt || null,
    localUpdatedAt: parsed.localUpdatedAt || null,
    dirty: Boolean(parsed.dirty),
  }
}

function parseLegacyQueue(value) {
  if (value === null) return null
  const parsed = parseJson(value, 'fila')
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
    || !parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
    throw new LocalVaultError('A fila antiga possui um formato inválido. Os dados originais foram preservados.')
  }
  return {
    state: parsed.state,
    baseUpdatedAt: parsed.baseUpdatedAt || null,
    queuedAt: parsed.queuedAt || null,
  }
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

async function verifySnapshot({ snapshot, userId, dataKey, expectedCache, expectedQueue }) {
  if (
    !snapshot
    || snapshot.userId !== userId
    || snapshot.schemaVersion !== 1
    || snapshot.keyring?.format !== 'contabilidade-pj-local-vault-keyring'
    || snapshot.keyring?.version !== 1
    || Object.prototype.hasOwnProperty.call(snapshot.keyring, 'recoveryKey')
  ) {
    throw new LocalVaultError('A verificação do snapshot criptografado falhou.')
  }
  let cache = null
  let queue = null
  if (snapshot.cacheEnvelope) {
    cache = await decryptLocalVaultPayload({
      envelope: snapshot.cacheEnvelope, key: dataKey, userId, recordType: 'cache',
    })
  }
  if (snapshot.queueEnvelope) {
    queue = await decryptLocalVaultPayload({
      envelope: snapshot.queueEnvelope, key: dataKey, userId, recordType: 'sync-queue',
    })
  }
  if (!sameJson(cache, expectedCache) || !sameJson(queue, expectedQueue)) {
    throw new LocalVaultError('A conferência dos dados migrados não corresponde aos dados originais.')
  }
  return true
}

function removeLegacyKeys(storage, keys) {
  const removed = []
  for (const key of keys) {
    if (storage.getItem(key) !== null) {
      storage.removeItem(key)
      removed.push(key)
    }
  }
  return removed
}

/**
 * Migrates only user-scoped v2/v3 cache and v1/v2 queue keys.
 * Legacy keys are removed only after read-back and authenticated decryption.
 * Global unscoped keys are never attributed to a user automatically.
 */
export async function migrateLegacyLocalStorageToVault({
  userId,
  keyring,
  dataKey,
  storage = globalThis.localStorage,
  indexedDBApi = globalThis.indexedDB,
  now = () => new Date().toISOString(),
}) {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
    throw new LocalVaultError('Identificador da conta inválido para migrar o cofre.')
  }
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.removeItem !== 'function') {
    throw new LocalVaultError('O armazenamento antigo do navegador não está disponível.')
  }

  const cacheKeys = [
    `pj_app_state_cache_v3_${userId}`,
    `pj_app_state_cache_v2_${userId}`,
  ]
  const queueKeys = [
    `pj_app_state_sync_queue_v2_${userId}`,
    `pj_app_state_sync_queue_v1_${userId}`,
  ]
  const allLegacyKeys = [...cacheKeys, ...queueKeys]
  const existing = await readLocalVaultSnapshot(userId, { indexedDBApi })

  if (existing) {
    const existingCache = existing.cacheEnvelope
      ? await decryptLocalVaultPayload({
        envelope: existing.cacheEnvelope, key: dataKey, userId, recordType: 'cache',
      })
      : null
    const existingQueue = existing.queueEnvelope
      ? await decryptLocalVaultPayload({
        envelope: existing.queueEnvelope, key: dataKey, userId, recordType: 'sync-queue',
      })
      : null
    await verifySnapshot({
      snapshot: existing, userId, dataKey,
      expectedCache: existingCache, expectedQueue: existingQueue,
    })
    return {
      migrated: false,
      alreadyPresent: true,
      cachePresent: Boolean(existingCache),
      queuePresent: Boolean(existingQueue),
      legacyKeysRemoved: removeLegacyKeys(storage, allLegacyKeys),
    }
  }

  const cacheRaw = readFirst(storage, cacheKeys)
  const queueRaw = readFirst(storage, queueKeys)
  let cache = parseLegacyCache(cacheRaw)
  let queue = parseLegacyQueue(queueRaw)

  // Unsent changes always win over the last acknowledged cache snapshot.
  if (queue) {
    if (!cache) {
      cache = {
        state: queue.state,
        remoteUpdatedAt: queue.baseUpdatedAt,
        localUpdatedAt: queue.queuedAt,
        dirty: true,
      }
    }
  } else if (cache?.dirty) {
    // Rebuild a missing queue from a dirty cache before moving any bytes.
    queue = {
      state: cache.state,
      baseUpdatedAt: cache.remoteUpdatedAt,
      queuedAt: cache.localUpdatedAt,
    }
  }

  const cacheEnvelope = cache
    ? await encryptLocalVaultPayload({ payload: cache, key: dataKey, userId, recordType: 'cache' })
    : null
  const queueEnvelope = queue
    ? await encryptLocalVaultPayload({ payload: queue, key: dataKey, userId, recordType: 'sync-queue' })
    : null

  let committed = false
  try {
    await writeLocalVaultSnapshot({
      userId, keyring, cacheEnvelope, queueEnvelope, updatedAt: now(),
    }, { indexedDBApi })
    committed = true

    const readBack = await readLocalVaultSnapshot(userId, { indexedDBApi })
    await verifySnapshot({
      snapshot: readBack, userId, dataKey,
      expectedCache: cache, expectedQueue: queue,
    })
  } catch (error) {
    if (committed) {
      try { await deleteLocalVaultSnapshot(userId, { indexedDBApi }) } catch { /* preserve both copies */ }
    }
    throw error instanceof LocalVaultError
      ? error
      : new LocalVaultError('A migração segura falhou. Os dados antigos foram preservados.', { cause: error })
  }

  let removed
  try {
    removed = removeLegacyKeys(storage, allLegacyKeys)
  } catch (error) {
    throw new LocalVaultError('Os dados foram copiados e verificados, mas a limpeza da cópia antiga ficou pendente.', { cause: error })
  }

  return {
    migrated: true,
    alreadyPresent: false,
    cachePresent: Boolean(cache),
    queuePresent: Boolean(queue),
    legacyKeysRemoved: removed,
  }
}
