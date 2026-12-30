import {
  decryptLocalVaultPayload,
  encryptLocalVaultPayload,
  LocalVaultError,
} from './localVaultCrypto'
import {
  createLocalVaultSnapshot,
  deleteLocalVaultSnapshot,
  readLocalVaultSnapshot,
} from './localVaultIndexedDb'

function parseJson(value, label) {
  try { return JSON.parse(value) } catch (error) {
    throw new LocalVaultError(`Não foi possível interpretar o cache antigo (${label}).`, { cause: error })
  }
}

function captureLegacySources(storage, keys) {
  return new Map(keys.map(key => [key, storage.getItem(key)]))
}

function assertLegacySourcesUnchanged(storage, keys, captured) {
  for (const key of keys) {
    if (storage.getItem(key) !== captured.get(key)) {
      throw new LocalVaultError(
        'Uma cópia antiga mudou durante a migração. Nenhuma origem foi removida; atualize e tente novamente.',
      )
    }
  }
}

function readConsistentLegacySource(storage, keys, parser, label, captured = null) {
  const sources = keys
    .map(key => ({ key, raw: captured ? captured.get(key) : storage.getItem(key) }))
    .filter(item => item.raw !== null)
    .map(item => ({ key: item.key, parsed: parser(item.raw) }))

  if (!sources.length) return null

  const expected = JSON.stringify(sources[0].parsed)
  if (sources.some(item => JSON.stringify(item.parsed) !== expected)) {
    throw new LocalVaultError(
      `Foram encontradas cópias antigas divergentes de ${label}. Todas foram preservadas para revisão.`,
    )
  }

  return sources[0].parsed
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

function assertOperationCurrent(isCurrent) {
  if (typeof isCurrent === 'function' && !isCurrent()) {
    throw new LocalVaultError('A conta mudou durante a migração. Os dados antigos foram preservados.')
  }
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

const UNSCOPED_LEGACY_KEYS = [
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

function findUnscopedLegacyKeys(storage) {
  return UNSCOPED_LEGACY_KEYS.filter(key => storage.getItem(key) !== null)
}

function removeLegacyKeys(storage, keys, captured = null) {
  const removed = []
  for (const key of keys) {
    const current = storage.getItem(key)
    if (captured && current !== captured.get(key)) {
      const conflict = new LocalVaultError(
        'Uma cópia antiga mudou durante a limpeza da migração. A versão atual foi preservada para revisão; desbloqueio interrompido para evitar ocultar dados mais novos.',
      )
      conflict.code = 'LOCAL_VAULT_LEGACY_REVISION_CONFLICT'
      throw conflict
    }
    if (current !== null) {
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
  isCurrent,
}) {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
    throw new LocalVaultError('Identificador da conta inválido para migrar o cofre.')
  }
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.removeItem !== 'function') {
    throw new LocalVaultError('O armazenamento antigo do navegador não está disponível.')
  }

  assertOperationCurrent(isCurrent)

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
  assertOperationCurrent(isCurrent)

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

    const deferCleanup = (warning, legacyKeysRemoved = []) => ({
      migrated: false,
      alreadyPresent: true,
      cachePresent: Boolean(existingCache),
      queuePresent: Boolean(existingQueue),
      legacyKeysRemoved,
      cleanupPending: true,
      warning,
    })

    // Capture exact legacy bytes once. Parsed equivalence protects integrity;
    // this raw snapshot also prevents deleting a newer write from an older tab.
    let capturedLegacy
    try {
      capturedLegacy = captureLegacySources(storage, allLegacyKeys)
    } catch {
      assertOperationCurrent(isCurrent)
      return deferCleanup('Não foi possível ler todas as cópias antigas. Nenhuma delas foi removida.')
    }

    // Scoped plaintext copies can be removed only after matching the verified
    // encrypted snapshot. Divergent or malformed sources block unlock rather
    // than hiding possibly newer unsynchronized financial data.
    const legacyCache = readConsistentLegacySource(storage, cacheKeys, parseLegacyCache, 'cache', capturedLegacy)
    const legacyQueue = readConsistentLegacySource(storage, queueKeys, parseLegacyQueue, 'fila', capturedLegacy)
    assertOperationCurrent(isCurrent)
    if (legacyCache && !sameJson(legacyCache, existingCache)) {
      throw new LocalVaultError('O cache antigo diverge do cofre. A cópia antiga foi preservada para revisão.')
    }
    if (legacyQueue && !sameJson(legacyQueue, existingQueue)) {
      throw new LocalVaultError('A fila antiga diverge do cofre. A cópia antiga foi preservada para revisão.')
    }

    // An already verified vault remains accessible when unrelated legacy
    // global keys are present. First validate scoped sources so the warning
    // cannot hide newer unsynchronized user data; never attribute global keys.
    let unscopedKeys
    try {
      unscopedKeys = UNSCOPED_LEGACY_KEYS.filter(key => storage.getItem(key) !== null)
    } catch {
      assertOperationCurrent(isCurrent)
      return deferCleanup('Não foi possível conferir todas as cópias antigas. Elas foram preservadas para revisão.')
    }
    if (unscopedKeys.length) {
      assertOperationCurrent(isCurrent)
      // A changed scoped copy means another tab may have newer unsynchronized
      // data. Keep unlock blocked instead of treating that as routine cleanup.
      assertLegacySourcesUnchanged(storage, allLegacyKeys, capturedLegacy)
      let legacyKeysRemoved = []
      try {
        // Account-scoped cache/queue copies have already been authenticated
        // against the vault above. Remove only those exact captured copies;
        // retain every unscoped key for explicit ownership review.
        legacyKeysRemoved = removeLegacyKeys(storage, allLegacyKeys, capturedLegacy)
      } catch (error) {
        if (error?.code === 'LOCAL_VAULT_LEGACY_REVISION_CONFLICT') throw error
        return deferCleanup(
          'Há dados antigos sem identificação de conta neste navegador. O cofre foi desbloqueado, mas as cópias antigas restantes foram preservadas para revisão.',
        )
      }
      return deferCleanup(
        'Há dados antigos sem identificação de conta neste navegador. O cofre foi desbloqueado; as cópias globais foram preservadas para revisão.',
        legacyKeysRemoved,
      )
    }

    assertOperationCurrent(isCurrent)
    assertLegacySourcesUnchanged(storage, allLegacyKeys, capturedLegacy)
    try {
      return {
        migrated: false,
        alreadyPresent: true,
        cachePresent: Boolean(existingCache),
        queuePresent: Boolean(existingQueue),
        legacyKeysRemoved: removeLegacyKeys(storage, allLegacyKeys, capturedLegacy),
        cleanupPending: false,
        warning: null,
      }
    } catch (error) {
      assertOperationCurrent(isCurrent)
      if (error?.code === 'LOCAL_VAULT_LEGACY_REVISION_CONFLICT') throw error
      return deferCleanup(
        'O cofre está íntegro, mas a remoção de algumas cópias antigas ficou pendente. Elas foram preservadas para nova conferência.',
      )
    }
  }

  // Global legacy keys have no user identifier and must never be attributed
  // to the signed-in account automatically. They remain untouched while the
  // account-scoped copies are migrated into the encrypted vault. This lets the
  // owner activate the vault without silently mixing or deleting old data.
  const unscopedKeys = findUnscopedLegacyKeys(storage)

  const capturedLegacy = captureLegacySources(storage, allLegacyKeys)
  let cache = readConsistentLegacySource(storage, cacheKeys, parseLegacyCache, 'cache', capturedLegacy)
  let queue = readConsistentLegacySource(storage, queueKeys, parseLegacyQueue, 'fila', capturedLegacy)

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
  assertOperationCurrent(isCurrent)

  let committed = false
  let committedRevision = null
  try {
    assertOperationCurrent(isCurrent)
    const createdSnapshot = await createLocalVaultSnapshot({
      userId, keyring, cacheEnvelope, queueEnvelope, updatedAt: now(),
    }, { indexedDBApi })
    committed = true
    committedRevision = createdSnapshot.revision

    const readBack = await readLocalVaultSnapshot(userId, { indexedDBApi })
    await verifySnapshot({
      snapshot: readBack, userId, dataKey,
      expectedCache: cache, expectedQueue: queue,
    })
    assertOperationCurrent(isCurrent)
  } catch (error) {
    // A canceled account/session operation must not undo a successfully
    // committed encrypted snapshot. On a genuine verification failure, roll
    // back only the exact initial revision; never delete another tab's update.
    let operationCurrent = true
    try { assertOperationCurrent(isCurrent) } catch { operationCurrent = false }
    if (committed && operationCurrent) {
      try {
        await deleteLocalVaultSnapshot(userId, {
          indexedDBApi,
          expectedRevision: Number.isSafeInteger(committedRevision) ? committedRevision : 0,
        })
      } catch { /* keep both copies if a safe rollback cannot be confirmed */ }
    }
    throw error instanceof LocalVaultError
      ? error
      : new LocalVaultError('A migração segura falhou. Os dados antigos foram preservados.', { cause: error })
  }

  assertOperationCurrent(isCurrent)
  assertLegacySourcesUnchanged(storage, allLegacyKeys, capturedLegacy)
  let removed
  try {
    removed = removeLegacyKeys(storage, allLegacyKeys, capturedLegacy)
  } catch (error) {
    if (error?.code === 'LOCAL_VAULT_LEGACY_REVISION_CONFLICT') throw error
    throw new LocalVaultError('Os dados foram copiados e verificados, mas a limpeza da cópia antiga ficou pendente.', { cause: error })
  }

  return {
    migrated: true,
    alreadyPresent: false,
    cachePresent: Boolean(cache),
    queuePresent: Boolean(queue),
    legacyKeysRemoved: removed,
    cleanupPending: unscopedKeys.length > 0,
    legacyKeysPreserved: unscopedKeys,
    warning: unscopedKeys.length
      ? 'O cofre foi ativado. Encontramos dados antigos sem identificação de conta; eles foram preservados neste navegador e não foram importados nem apagados. Essas cópias antigas continuam fora da criptografia do cofre até serem revisadas. Não limpe os dados do Safari antes dessa revisão.'
      : null,
  }
}
