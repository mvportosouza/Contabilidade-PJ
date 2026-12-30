import {
  decryptLocalVaultPayload,
  encryptLocalVaultPayload,
  LocalVaultError,
} from './localVaultCrypto'
import {
  createLocalVaultSnapshot,
  deleteLocalVaultSnapshot,
  patchLocalVaultSnapshot,
  readLocalVaultSnapshot,
} from './localVaultIndexedDb'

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

const LEGACY_ARRAY_KEYS = ['pj_tx2', 'pj_favs2', 'pj_socios']
const LEGACY_MAP_KEYS = ['pj_pl', 'pj_plm', 'pj_ctb', 'pj_irrf', 'pj_das_paid']

const emptyLegacyState = () => ({
  pj_tx2: [],
  pj_favs2: [],
  pj_pl: {},
  pj_plm: {},
  pj_ctb: {},
  pj_irrf: {},
  pj_das_paid: {},
  pj_socios: [],
  pj_empresa: {},
})

function parseJson(value, label) {
  try { return JSON.parse(value) } catch (error) {
    throw new LocalVaultError(`Não foi possível interpretar os dados antigos (${label}). A origem foi preservada.`, { cause: error })
  }
}

function captureLegacySources(storage, keys) {
  return new Map(keys.map(key => [key, storage.getItem(key)]))
}

function assertLegacySourcesUnchanged(storage, keys, captured) {
  for (const key of keys) {
    if (storage.getItem(key) !== captured.get(key)) {
      throw new LocalVaultError(
        'Uma cópia antiga mudou durante a migração. A versão nova foi preservada e a migração será repetida automaticamente.',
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
      `Foram encontradas cópias antigas divergentes vinculadas à conta em ${label}. Nenhuma origem foi removida.`,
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
    version: Number.isInteger(parsed.version) ? parsed.version : 3,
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
    version: Number.isInteger(parsed.version) ? parsed.version : 3,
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

function mergeRecordsById(current, legacy) {
  const result = Array.isArray(current) ? [...current] : []
  const indexes = new Map()

  result.forEach((item, index) => {
    const key = item?.id == null ? `json:${JSON.stringify(item)}` : `id:${String(item.id)}`
    if (!indexes.has(key)) indexes.set(key, index)
  })

  for (const item of Array.isArray(legacy) ? legacy : []) {
    const key = item?.id == null ? `json:${JSON.stringify(item)}` : `id:${String(item.id)}`
    const existingIndex = indexes.get(key)
    if (existingIndex === undefined) {
      indexes.set(key, result.length)
      result.push(item)
    }
    // When IDs collide, the authenticated account snapshot wins. This avoids
    // replacing a current financial record with an unscoped older copy.
  }
  return result
}

/**
 * Merge policy is deterministic and non-destructive:
 * - transactions/favorites/partners are unioned by ID (account copy wins collisions);
 * - map entries from the authenticated account win month/key collisions;
 * - old company fields only fill fields still empty in the current account.
 */
function mergeApplicationStates(currentState, legacyState) {
  const current = currentState && typeof currentState === 'object' ? currentState : {}
  const legacy = legacyState && typeof legacyState === 'object' ? legacyState : {}
  const merged = { ...legacy, ...current }

  for (const key of LEGACY_ARRAY_KEYS) {
    merged[key] = mergeRecordsById(current[key], legacy[key])
  }
  for (const key of LEGACY_MAP_KEYS) {
    merged[key] = {
      ...(legacy[key] && typeof legacy[key] === 'object' && !Array.isArray(legacy[key]) ? legacy[key] : {}),
      ...(current[key] && typeof current[key] === 'object' && !Array.isArray(current[key]) ? current[key] : {}),
    }
  }

  const currentCompany = current.pj_empresa && typeof current.pj_empresa === 'object' && !Array.isArray(current.pj_empresa)
    ? current.pj_empresa : {}
  const legacyCompany = legacy.pj_empresa && typeof legacy.pj_empresa === 'object' && !Array.isArray(legacy.pj_empresa)
    ? legacy.pj_empresa : {}
  merged.pj_empresa = { ...legacyCompany, ...currentCompany }
  for (const [key, value] of Object.entries(legacyCompany)) {
    if (merged.pj_empresa[key] === '' || merged.pj_empresa[key] === null || merged.pj_empresa[key] === undefined) {
      merged.pj_empresa[key] = value
    }
  }
  return merged
}

function readUnscopedLegacyState(keys, captured) {
  let cacheState = emptyLegacyState()
  const cacheRaw = captured.get('pj_app_state_cache_v1')
  if (cacheRaw !== null) {
    cacheState = parseLegacyCache(cacheRaw).state
  }

  const directState = {}
  for (const key of keys) {
    if (key === 'pj_app_state_cache_v1') continue
    const raw = captured.get(key)
    if (raw === null) continue
    const parsed = parseJson(raw, key)
    if (LEGACY_ARRAY_KEYS.includes(key)) {
      if (!Array.isArray(parsed)) throw new LocalVaultError(`O dado antigo ${key} não possui uma lista válida. A origem foi preservada.`)
      directState[key] = parsed
    } else if (LEGACY_MAP_KEYS.includes(key)) {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new LocalVaultError(`O dado antigo ${key} não possui um mapa válido. A origem foi preservada.`)
      }
      directState[key] = parsed
    } else if (key === 'pj_empresa') {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new LocalVaultError('Os dados cadastrais antigos da empresa estão inválidos. A origem foi preservada.')
      }
      directState[key] = parsed
    }
  }

  return mergeApplicationStates(directState, cacheState)
}

function removeLegacyKeys(storage, keys, captured = null) {
  const removed = []
  for (const key of keys) {
    const current = storage.getItem(key)
    if (captured && current !== captured.get(key)) {
      const conflict = new LocalVaultError(
        'Uma cópia antiga mudou durante a limpeza. A versão atual permanece preservada e será migrada na próxima tentativa.',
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

async function verifySnapshot({
  snapshot, userId, dataKey, expectedCache, expectedQueue, expectedArchive,
}) {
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
  let archive = null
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
  if (snapshot.migrationArchiveEnvelope && expectedArchive !== undefined) {
    archive = await decryptLocalVaultPayload({
      envelope: snapshot.migrationArchiveEnvelope,
      key: dataKey,
      userId,
      recordType: 'migration-archive',
    })
  }
  if (
    !sameJson(cache, expectedCache)
    || !sameJson(queue, expectedQueue)
    || (expectedArchive !== undefined && !sameJson(archive, expectedArchive))
  ) {
    throw new LocalVaultError('A conferência dos dados migrados não corresponde aos dados originais.')
  }
  return true
}

async function readRemoteBase(readRemoteState, userId) {
  if (typeof readRemoteState !== 'function') return { available: false }
  try {
    const remote = await readRemoteState(userId)
    if (!remote || remote.available === false) return { available: false }
    return {
      available: true,
      state: remote.state && typeof remote.state === 'object' && !Array.isArray(remote.state)
        ? remote.state : null,
      updatedAt: remote.updatedAt || null,
    }
  } catch {
    return { available: false }
  }
}

function createCachePayload(state, remoteUpdatedAt, now, dirty) {
  return {
    version: 3,
    state,
    remoteUpdatedAt: remoteUpdatedAt || null,
    localUpdatedAt: now(),
    dirty: Boolean(dirty),
  }
}

function createQueuePayload(state, baseUpdatedAt, now) {
  return {
    version: 3,
    state,
    baseUpdatedAt: baseUpdatedAt || null,
    queuedAt: now(),
  }
}

const MAX_MIGRATION_ARCHIVE_BYTES = 4 * 1024 * 1024

function timestampValue(value) {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

function selectLatestAccountSnapshot({ existingCache, legacyCache, existingQueue, legacyQueue }) {
  const candidates = []
  const add = (kind, source, value, time, dirty, baseUpdatedAt, priority) => {
    if (!value?.state || typeof value.state !== 'object' || Array.isArray(value.state)) return
    candidates.push({
      kind, source, state: value.state, value,
      time: timestampValue(time),
      dirty: Boolean(dirty),
      baseUpdatedAt: baseUpdatedAt || null,
      priority,
    })
  }

  add('cache', 'legacy', legacyCache, legacyCache?.localUpdatedAt, legacyCache?.dirty, legacyCache?.remoteUpdatedAt, 1)
  add('cache', 'vault', existingCache, existingCache?.localUpdatedAt, existingCache?.dirty, existingCache?.remoteUpdatedAt, 2)
  add('queue', 'legacy', legacyQueue, legacyQueue?.queuedAt, true, legacyQueue?.baseUpdatedAt, 3)
  add('queue', 'vault', existingQueue, existingQueue?.queuedAt, true, existingQueue?.baseUpdatedAt, 4)

  candidates.sort((a, b) => a.time - b.time || a.priority - b.priority)
  return candidates[candidates.length - 1] || null
}

async function appendEncryptedMigrationArchive({
  existingEnvelope, copies, userId, dataKey, now,
}) {
  if (!copies.length && !existingEnvelope) {
    return { available: true, envelope: null, archive: null }
  }

  let previous = { version: 1, entries: [] }
  if (existingEnvelope) {
    try {
      previous = await decryptLocalVaultPayload({
        envelope: existingEnvelope, key: dataKey, userId, recordType: 'migration-archive',
      })
    } catch {
      return { available: false, envelope: existingEnvelope, archive: null }
    }
  }
  if (
    !previous
    || previous.version !== 1
    || !Array.isArray(previous.entries)
    || previous.entries.length > 100
  ) {
    return { available: false, envelope: existingEnvelope, archive: null }
  }

  const archive = {
    version: 1,
    entries: copies.length
      ? [...previous.entries, { archivedAt: now(), copies }]
      : previous.entries,
  }
  let bytes
  try {
    bytes = new TextEncoder().encode(JSON.stringify(archive))
  } catch {
    return { available: false, envelope: existingEnvelope, archive: null }
  }
  if (bytes.byteLength > MAX_MIGRATION_ARCHIVE_BYTES || archive.entries.length > 100) {
    bytes.fill(0)
    return { available: false, envelope: existingEnvelope, archive: null }
  }
  bytes.fill(0)

  if (!copies.length) return { available: true, envelope: existingEnvelope, archive }

  try {
    const envelope = await encryptLocalVaultPayload({
      payload: archive, key: dataKey, userId, recordType: 'migration-archive',
    })
    return { available: true, envelope, archive }
  } catch {
    return { available: false, envelope: existingEnvelope, archive: null }
  }
}

async function updateExistingSnapshot({
  snapshot, userId, dataKey, cache, queue, migrationArchiveEnvelope,
  expectedArchive, indexedDBApi, now, isCurrent,
}) {
  const cacheEnvelope = cache
    ? await encryptLocalVaultPayload({ payload: cache, key: dataKey, userId, recordType: 'cache' })
    : null
  const queueEnvelope = queue
    ? await encryptLocalVaultPayload({ payload: queue, key: dataKey, userId, recordType: 'sync-queue' })
    : null
  assertOperationCurrent(isCurrent)

  const archiveEnvelope = migrationArchiveEnvelope === undefined
    ? (snapshot.migrationArchiveEnvelope || null)
    : (migrationArchiveEnvelope || null)

  await patchLocalVaultSnapshot(userId, {
    cacheEnvelope,
    queueEnvelope,
    migrationArchiveEnvelope: archiveEnvelope,
    updatedAt: now(),
  }, {
    indexedDBApi,
    expectedRevision: Number.isSafeInteger(snapshot.revision) ? snapshot.revision : 0,
  })

  const readBack = await readLocalVaultSnapshot(userId, { indexedDBApi })
  await verifySnapshot({
    snapshot: readBack,
    userId,
    dataKey,
    expectedCache: cache,
    expectedQueue: queue,
    expectedArchive,
  })
  assertOperationCurrent(isCurrent)
  return readBack
}

/**
 * Automatically migrates account-scoped and old global localStorage copies
 * into the authenticated user's encrypted local vault. Global copies are
 * merged against the authenticated account state before they are removed.
 * The remote reader must return { available, state, updatedAt }.
 */
export async function migrateLegacyLocalStorageToVault({
  userId,
  keyring,
  dataKey,
  storage = globalThis.localStorage,
  indexedDBApi = globalThis.indexedDB,
  now = () => new Date().toISOString(),
  isCurrent,
  readRemoteState,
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
  const allCapturedKeys = [...allLegacyKeys, ...UNSCOPED_LEGACY_KEYS]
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
    const existingArchive = existing.migrationArchiveEnvelope
      ? await decryptLocalVaultPayload({
        envelope: existing.migrationArchiveEnvelope,
        key: dataKey,
        userId,
        recordType: 'migration-archive',
      }).catch(() => undefined)
      : null
    await verifySnapshot({
      snapshot: existing, userId, dataKey,
      expectedCache: existingCache, expectedQueue: existingQueue,
      expectedArchive: existingArchive,
    })

    const captured = captureLegacySources(storage, allCapturedKeys)
    const legacyCache = readConsistentLegacySource(storage, cacheKeys, parseLegacyCache, 'cache', captured)
    const legacyQueue = readConsistentLegacySource(storage, queueKeys, parseLegacyQueue, 'fila', captured)

    // The encrypted snapshot is already authenticated by the passphrase/recovery
    // key. Reconcile all account-scoped copies by timestamp, but archive every
    // non-selected state before it can be removed or overwritten.
    const selected = selectLatestAccountSnapshot({
      existingCache, legacyCache, existingQueue, legacyQueue,
    })
    const candidates = []
    if (legacyCache) candidates.push({
      kind: 'cache', source: 'legacy',
      keys: cacheKeys.filter(key => captured.get(key) !== null),
      value: legacyCache,
    })
    if (existingCache) candidates.push({
      kind: 'cache', source: 'vault', keys: [], value: existingCache,
    })
    if (legacyQueue) candidates.push({
      kind: 'sync-queue', source: 'legacy',
      keys: queueKeys.filter(key => captured.get(key) !== null),
      value: legacyQueue,
    })
    if (existingQueue) candidates.push({
      kind: 'sync-queue', source: 'vault', keys: [], value: existingQueue,
    })

    const divergentCopies = candidates
      .filter(candidate => !selected
        || candidate.kind !== selected.kind
        || !sameJson(candidate.value, selected.value))
      .map(candidate => ({
        kind: candidate.kind,
        source: candidate.source,
        keys: candidate.keys,
        payload: candidate.value,
      }))
    const legacyDivergentKeys = []
    if (legacyCache && !sameJson(legacyCache, existingCache)) legacyDivergentKeys.push(...cacheKeys)
    if (legacyQueue && !sameJson(legacyQueue, existingQueue)) legacyDivergentKeys.push(...queueKeys)

    const archiveResult = await appendEncryptedMigrationArchive({
      existingEnvelope: existing.migrationArchiveEnvelope || null,
      copies: divergentCopies,
      userId,
      dataKey,
      now,
    })
    const archiveSafe = archiveResult.available
    const selectedToApply = selected && (archiveSafe || selected.source === 'vault')
      ? selected
      : selectLatestAccountSnapshot({ existingCache, existingQueue })

    let mergedCache = existingCache
    let mergedQueue = existingQueue
    if (selectedToApply) {
      const baseUpdatedAt = selectedToApply.baseUpdatedAt
        || selectedToApply.value?.remoteUpdatedAt
        || selectedToApply.value?.baseUpdatedAt
        || null
      if (selectedToApply.kind === 'queue' || selectedToApply.dirty) {
        const timestamp = now()
        mergedCache = createCachePayload(selectedToApply.state, baseUpdatedAt, () => timestamp, true)
        mergedQueue = createQueuePayload(selectedToApply.state, baseUpdatedAt, () => timestamp)
      } else {
        mergedCache = selectedToApply.value
        mergedQueue = null
      }
    }

    const unscopedKeys = UNSCOPED_LEGACY_KEYS.filter(key => captured.get(key) !== null)
    let migratedState = null
    let pendingMerge = false

    if (unscopedKeys.length) {
      const legacyState = readUnscopedLegacyState(unscopedKeys, captured)
      let currentState
      let baseUpdatedAt = null
      const hasPendingLocalChanges = Boolean(mergedQueue?.state || mergedCache?.dirty)

      if (mergedQueue?.state) {
        currentState = mergedQueue.state
        baseUpdatedAt = mergedQueue.baseUpdatedAt || null
      } else if (mergedCache?.dirty) {
        currentState = mergedCache.state
        baseUpdatedAt = mergedCache.remoteUpdatedAt || null
      } else {
        const remote = await readRemoteBase(readRemoteState, userId)
        if (remote.available) {
          currentState = remote.state || mergedCache?.state || emptyLegacyState()
          baseUpdatedAt = remote.updatedAt || mergedCache?.remoteUpdatedAt || null
        } else if (mergedCache?.state) {
          currentState = mergedCache.state
          baseUpdatedAt = mergedCache.remoteUpdatedAt || null
        } else {
          pendingMerge = true
        }
      }

      if (!pendingMerge) {
        migratedState = mergeApplicationStates(currentState || emptyLegacyState(), legacyState)
        if (!sameJson(migratedState, currentState || emptyLegacyState())) {
          const timestamp = now()
          mergedCache = createCachePayload(migratedState, baseUpdatedAt, () => timestamp, true)
          mergedQueue = createQueuePayload(migratedState, baseUpdatedAt, () => timestamp)
        } else if (hasPendingLocalChanges) {
          mergedCache = mergedCache?.dirty
            ? mergedCache
            : createCachePayload(currentState, baseUpdatedAt, now, true)
          mergedQueue = mergedQueue || createQueuePayload(currentState, baseUpdatedAt, now)
        }
      }
    }

    assertOperationCurrent(isCurrent)
    assertLegacySourcesUnchanged(storage, allLegacyKeys, captured)

    await updateExistingSnapshot({
      snapshot: existing,
      userId,
      dataKey,
      cache: mergedCache,
      queue: mergedQueue,
      migrationArchiveEnvelope: archiveResult.envelope,
      expectedArchive: archiveResult.available ? archiveResult.archive : undefined,
      indexedDBApi,
      now,
      isCurrent,
    })

    const keysToRemove = []
    if (archiveSafe) {
      keysToRemove.push(...allLegacyKeys)
    } else {
      // Keep any divergent cleartext copy until its encrypted archive can be
      // committed. Equal copies and unrelated legacy fields can still be cleaned.
      for (const key of allLegacyKeys) {
        if (!legacyDivergentKeys.includes(key)) keysToRemove.push(key)
      }
    }
    if (!pendingMerge && unscopedKeys.length && migratedState) {
      keysToRemove.push(...unscopedKeys)
    }

    const legacyKeysRemoved = removeLegacyKeys(storage, [...new Set(keysToRemove)], captured)
    const cleanupPending = pendingMerge || (!archiveSafe && divergentCopies.length > 0)
    const warningParts = []
    if (pendingMerge) {
      warningParts.push('Cópias globais antigas serão incorporadas automaticamente quando a conexão com a conta estiver disponível.')
    }
    if (!archiveSafe && divergentCopies.length > 0) {
      warningParts.push('Uma cópia local divergente foi preservada e será criptografada automaticamente na próxima tentativa.')
    }

    return {
      migrated: false,
      alreadyPresent: true,
      cachePresent: Boolean(mergedCache),
      queuePresent: Boolean(mergedQueue),
      legacyKeysRemoved,
      legacyKeysMigrated: !pendingMerge ? unscopedKeys : [],
      legacyKeysPending: pendingMerge ? unscopedKeys : [],
      legacyCopiesArchived: archiveSafe ? divergentCopies.length : 0,
      cleanupPending,
      warning: warningParts.join(' ') || null,
    }
  }

  const captured = captureLegacySources(storage, allCapturedKeys)
  let cache = readConsistentLegacySource(storage, cacheKeys, parseLegacyCache, 'cache', captured)
  let queue = readConsistentLegacySource(storage, queueKeys, parseLegacyQueue, 'fila', captured)
  const unscopedKeys = UNSCOPED_LEGACY_KEYS.filter(key => captured.get(key) !== null)
  let legacyKeysMigrated = []
  let legacyKeysPending = []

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
    queue = {
      state: cache.state,
      baseUpdatedAt: cache.remoteUpdatedAt,
      queuedAt: cache.localUpdatedAt,
    }
  }

  if (unscopedKeys.length) {
    const legacyState = readUnscopedLegacyState(unscopedKeys, captured)
    let currentState = queue?.state || (cache?.dirty ? cache.state : null)
    let baseUpdatedAt = queue?.baseUpdatedAt || cache?.remoteUpdatedAt || null
    let canMerge = Boolean(queue?.state || cache?.dirty)

    if (!canMerge) {
      const remote = await readRemoteBase(readRemoteState, userId)
      if (remote.available) {
        currentState = remote.state || emptyLegacyState()
        baseUpdatedAt = remote.updatedAt
        if (!remote.state && cache?.state) currentState = cache.state
        canMerge = true
      } else if (cache?.state) {
        currentState = cache.state
        baseUpdatedAt = cache.remoteUpdatedAt || null
        canMerge = true
      }
    }

    if (canMerge) {
      const baseState = currentState || emptyLegacyState()
      const merged = mergeApplicationStates(baseState, legacyState)
      if (!sameJson(merged, baseState)) {
        const timestamp = now()
        cache = createCachePayload(merged, baseUpdatedAt, () => timestamp, true)
        queue = createQueuePayload(merged, baseUpdatedAt, () => timestamp)
      } else if (cache || queue) {
        if (queue) queue = { ...queue, state: merged }
        if (cache) cache = { ...cache, state: merged }
      } else if (Object.keys(merged).length) {
        cache = createCachePayload(merged, baseUpdatedAt, now, false)
      }
      legacyKeysMigrated = unscopedKeys
    } else {
      legacyKeysPending = unscopedKeys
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
      snapshot: readBack,
      userId,
      dataKey,
      expectedCache: cache,
      expectedQueue: queue,
    })
    assertOperationCurrent(isCurrent)
  } catch (error) {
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
  assertLegacySourcesUnchanged(storage, allLegacyKeys, captured)
  const keysToRemove = [
    ...allLegacyKeys,
    ...legacyKeysMigrated,
  ]
  let removed
  try {
    removed = removeLegacyKeys(storage, keysToRemove, captured)
  } catch (error) {
    if (error?.code === 'LOCAL_VAULT_LEGACY_REVISION_CONFLICT') throw error
    throw new LocalVaultError('Os dados foram copiados e verificados, mas a limpeza automática da cópia antiga ficou pendente.', { cause: error })
  }

  return {
    migrated: true,
    alreadyPresent: false,
    cachePresent: Boolean(cache),
    queuePresent: Boolean(queue),
    legacyKeysRemoved: removed,
    legacyKeysMigrated,
    legacyKeysPending,
    cleanupPending: legacyKeysPending.length > 0,
    warning: legacyKeysPending.length
      ? 'As cópias antigas serão incorporadas automaticamente quando a conexão com a conta estiver disponível.'
      : null,
  }
}
