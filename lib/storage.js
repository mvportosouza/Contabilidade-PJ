import { supabase } from './supabaseClient'
import { normalizeExpenseTransaction, normalizeExpenseFavorite } from './expenseCategories'
import {
  readVaultCache,
  readVaultQueue,
  readVaultState,
  writeVaultState,
  deleteVaultForUser,
} from './localVaultStorageAdapter'
import {
  getLocalVaultSessionStatus,
  lockLocalVaultSession,
  subscribeLocalVaultSession,
} from './localVaultSession'
import { closeLocalVaultDatabase } from './localVaultIndexedDb'

const STORAGE_VERSION = 3
const CLOUD_CACHE_PREFIX = 'pj_app_state_cache_v3_'
const LEGACY_CLOUD_CACHE_PREFIX = 'pj_app_state_cache_v2_'
const SYNC_QUEUE_PREFIX = 'pj_app_state_sync_queue_v2_'
const LEGACY_SYNC_QUEUE_PREFIX = 'pj_app_state_sync_queue_v1_'
const STATUS_EVENT = 'pj-storage-status'

const LEGACY_KEYS = [
  'pj_tx2',
  'pj_favs2',
  'pj_pl',
  'pj_plm',
  'pj_ctb',
  'pj_irrf',
  'pj_das_paid',
  'pj_socios',
  'pj_empresa',
]

const LEGACY_CLOUD_CACHE_KEY = 'pj_app_state_cache_v1'

const emptyState = () => ({
  pj_tx2: [],
  pj_favs2: [],
  pj_pl: {},
  pj_plm: {},
  pj_ctb: {},
  pj_irrf: {},
  pj_das_paid: {},
  pj_pf_despesas: [],
  pj_socios: [],
  pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
})

let stateCache = null
let loadedUserId = null
let remoteUpdatedAt = null
let loadPromise = null
let saveChain = Promise.resolve()
let syncInProgress = false
let syncPromise = null
let syncPromiseGeneration = null
let syncListenersInstalled = false
let conflictSnapshot = null
let localVaultRevision = null
let localVaultRevisionUserId = null
let localVaultSessionGeneration = 0
let currentStatus = {
  state: 'idle',
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  dirty: false,
  conflict: false,
  lastSyncedAt: null,
  error: null,
}

function userCacheKey(userId) {
  return `${CLOUD_CACHE_PREFIX}${userId}`
}

function userQueueKey(userId) {
  return `${SYNC_QUEUE_PREFIX}${userId}`
}

function normalizeState(value) {
  const state = {
    ...emptyState(),
    ...(value && typeof value === 'object' ? value : {}),
  }
  if (Array.isArray(state.pj_tx2)) {
    state.pj_tx2 = state.pj_tx2.map(normalizeExpenseTransaction)
  }
  if (Array.isArray(state.pj_favs2)) {
    state.pj_favs2 = state.pj_favs2.map(normalizeExpenseFavorite)
  }
  if (!Array.isArray(state.pj_pf_despesas)) state.pj_pf_despesas = []
  return state
}

function nowIso() {
  return new Date().toISOString()
}

function setStatus(patch) {
  currentStatus = {
    ...currentStatus,
    ...patch,
    online: typeof navigator === 'undefined' ? currentStatus.online : navigator.onLine !== false,
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: { ...currentStatus } }))
  }
}

function assertStorageSessionUnchanged(generation) {
  if (generation !== localVaultSessionGeneration) {
    throw new Error('O cofre local foi bloqueado durante esta operação. Desbloqueie novamente para continuar.')
  }
}

// The React gate hides the application on lock, but module-level state also
// contains decrypted financial data. Erase that in-memory copy immediately.
subscribeLocalVaultSession(event => {
  if (event.type !== 'locked') return
  localVaultSessionGeneration += 1
  if (loadedUserId && loadedUserId !== event.userId) return

  stateCache = null
  loadedUserId = null
  remoteUpdatedAt = null
  conflictSnapshot = null
  localVaultRevision = null
  localVaultRevisionUserId = null
  loadPromise = null
  setStatus({ state: 'idle', dirty: false, conflict: false, error: null })
})

// Compatibility-only reader for pre-vault cache versions. The authenticated UI
// is gated by LocalVaultGate and must use the encrypted IndexedDB adapter after
// the user unlocks the local vault.
async function readLocalEnvelopeFromLocalStorage(userId) {
  if (!userId || typeof window === 'undefined') return null

  try {
    let cached = localStorage.getItem(userCacheKey(userId))
    let fromLegacy = false

    if (!cached) {
      cached = localStorage.getItem(`${LEGACY_CLOUD_CACHE_PREFIX}${userId}`)
      fromLegacy = Boolean(cached)
    }

    if (!cached) return null

    const parsed = JSON.parse(cached)

    // Migration from the previous implementation, which stored the raw state.
    if (parsed && parsed.version !== STORAGE_VERSION && parsed.state === undefined) {
      const envelope = {
        version: STORAGE_VERSION,
        state: normalizeState(parsed),
        remoteUpdatedAt: null,
        localUpdatedAt: null,
        dirty: false,
      }
      if (fromLegacy) {
        await writeLocalEnvelope(userId, envelope)
        localStorage.removeItem(`${LEGACY_CLOUD_CACHE_PREFIX}${userId}`)
      }
      return envelope
    }

    if (!parsed || typeof parsed !== 'object') return null

    return {
      version: STORAGE_VERSION,
      state: normalizeState(parsed.state),
      remoteUpdatedAt: parsed.remoteUpdatedAt || null,
      localUpdatedAt: parsed.localUpdatedAt || null,
      dirty: Boolean(parsed.dirty),
    }
  } catch (error) {
    console.warn('Não foi possível ler o cache local:', error)
    return null
  }
}

// Legacy fallback only. Do not add new financial write paths here. If an
// unlocked vault snapshot disappears, the IndexedDB adapter fails closed
// before this compatibility fallback can be reached.
function writeLocalEnvelopeToLocalStorage(userId, envelope) {
  if (!userId || typeof window === 'undefined') return false

  try {
    localStorage.setItem(
      userCacheKey(userId),
      JSON.stringify({
        version: STORAGE_VERSION,
        state: normalizeState(envelope.state),
        remoteUpdatedAt: envelope.remoteUpdatedAt || null,
        localUpdatedAt: envelope.localUpdatedAt || null,
        dirty: Boolean(envelope.dirty),
      }),
    )
    return true
  } catch (error) {
    console.warn('Não foi possível salvar dados localmente:', error)
    setStatus({ state: 'error', error: 'Não foi possível salvar os dados neste dispositivo.' })
    return false
  }
}

// Compatibility-only reader for queues created before the encrypted vault.
async function readSyncQueueFromLocalStorage(userId) {
  if (!userId || typeof window === 'undefined') return null

  try {
    let queued = localStorage.getItem(userQueueKey(userId))
    let fromLegacy = false

    if (!queued) {
      queued = localStorage.getItem(`${LEGACY_SYNC_QUEUE_PREFIX}${userId}`)
      fromLegacy = Boolean(queued)
    }

    if (!queued) return null

    const parsed = JSON.parse(queued)
    if (!parsed?.state) return null

    const normalized = {
      version: STORAGE_VERSION,
      state: normalizeState(parsed.state),
      baseUpdatedAt: parsed.baseUpdatedAt || null,
      queuedAt: parsed.queuedAt || null,
    }

    if (fromLegacy) {
      await writeSyncQueue(userId, normalized.state, normalized.baseUpdatedAt)
      localStorage.removeItem(`${LEGACY_SYNC_QUEUE_PREFIX}${userId}`)
    }

    return normalized
  } catch (error) {
    console.warn('Não foi possível ler a fila de sincronização:', error)
    return null
  }
}

// Legacy fallback only; new offline queue writes must go through IndexedDB.
function writeSyncQueueToLocalStorage(userId, state, baseUpdatedAt = null) {
  if (!userId || typeof window === 'undefined') return false

  try {
    localStorage.setItem(
      userQueueKey(userId),
      JSON.stringify({
        version: STORAGE_VERSION,
        state: normalizeState(state),
        baseUpdatedAt: baseUpdatedAt || null,
        queuedAt: nowIso(),
      }),
    )
    return true
  } catch (error) {
    console.warn('Não foi possível salvar a fila de sincronização:', error)
    setStatus({ state: 'error', error: 'Não foi possível criar a fila offline.' })
    return false
  }
}

function removeSyncQueueFromLocalStorage(userId) {
  if (!userId || typeof window === 'undefined') return

  try {
    localStorage.removeItem(userQueueKey(userId))
  } catch (error) {
    console.warn('Não foi possível remover a fila de sincronização:', error)
  }
}

async function removeLocalState(userId) {
  if (typeof window === 'undefined') return

  try {
    if (userId) {
      await deleteVaultForUser(userId)
      localStorage.removeItem(userCacheKey(userId))
      localStorage.removeItem(userQueueKey(userId))
      localStorage.removeItem(`${LEGACY_CLOUD_CACHE_PREFIX}${userId}`)
      localStorage.removeItem(`${LEGACY_SYNC_QUEUE_PREFIX}${userId}`)
    }

    localStorage.removeItem(LEGACY_CLOUD_CACHE_KEY)

    for (const key of LEGACY_KEYS) {
      localStorage.removeItem(key)
    }
  } catch (error) {
    console.warn('Não foi possível limpar o cache local:', error)
  }
}

function toLocalCachePayload(envelope) {
  return {
    version: STORAGE_VERSION,
    state: normalizeState(envelope.state),
    remoteUpdatedAt: envelope.remoteUpdatedAt || null,
    localUpdatedAt: envelope.localUpdatedAt || null,
    dirty: Boolean(envelope.dirty),
  }
}

function toLocalQueuePayload(state, baseUpdatedAt = null, queuedAt = nowIso()) {
  return {
    version: STORAGE_VERSION,
    state: normalizeState(state),
    baseUpdatedAt: baseUpdatedAt || null,
    queuedAt: queuedAt || nowIso(),
  }
}

async function readLocalStateAndQueue(userId) {
  const vault = await readVaultState(userId)
  if (vault.enabled) {
    localVaultRevision = vault.revision
    localVaultRevisionUserId = userId
    const cache = vault.cache
    const queue = vault.queue
    return {
      localEnvelope: cache ? {
        version: STORAGE_VERSION,
        state: normalizeState(cache.state),
        remoteUpdatedAt: cache.remoteUpdatedAt || null,
        localUpdatedAt: cache.localUpdatedAt || null,
        dirty: Boolean(cache.dirty),
      } : null,
      queued: queue?.state ? {
        version: STORAGE_VERSION,
        state: normalizeState(queue.state),
        baseUpdatedAt: queue.baseUpdatedAt || null,
        queuedAt: queue.queuedAt || null,
      } : null,
      revision: Number.isSafeInteger(vault.revision) ? vault.revision : 0,
    }
  }

  localVaultRevision = null
  localVaultRevisionUserId = userId
  const [localEnvelope, queued] = await Promise.all([
    readLocalEnvelopeFromLocalStorage(userId),
    readSyncQueueFromLocalStorage(userId),
  ])
  return { localEnvelope, queued, revision: null }
}

function getVaultWriteOptions(userId) {
  return localVaultRevisionUserId === userId && Number.isSafeInteger(localVaultRevision)
    ? { expectedRevision: localVaultRevision }
    : {}
}

function updateVaultRevision(userId, vault) {
  if (vault?.enabled && Number.isSafeInteger(vault.revision)) {
    localVaultRevision = vault.revision
    localVaultRevisionUserId = userId
  }
}

async function readLocalEnvelope(userId) {
  const vault = await readVaultCache(userId)
  if (vault.enabled) {
    if (!vault.value) return null
    const value = vault.value
    return {
      version: STORAGE_VERSION,
      state: normalizeState(value.state),
      remoteUpdatedAt: value.remoteUpdatedAt || null,
      localUpdatedAt: value.localUpdatedAt || null,
      dirty: Boolean(value.dirty),
    }
  }
  return readLocalEnvelopeFromLocalStorage(userId)
}

async function readSyncQueue(userId) {
  const vault = await readVaultQueue(userId)
  if (vault.enabled) {
    if (!vault.value?.state) return null
    return {
      version: STORAGE_VERSION,
      state: normalizeState(vault.value.state),
      baseUpdatedAt: vault.value.baseUpdatedAt || null,
      queuedAt: vault.value.queuedAt || null,
    }
  }
  return readSyncQueueFromLocalStorage(userId)
}

async function writeLocalEnvelope(userId, envelope) {
  const vault = await writeVaultState(
    userId,
    { cache: toLocalCachePayload(envelope) },
    getVaultWriteOptions(userId),
  )
  if (vault.enabled) {
    updateVaultRevision(userId, vault)
    return true
  }
  return writeLocalEnvelopeToLocalStorage(userId, envelope)
}

async function writeLocalStateAndQueue(userId, envelope, queue = undefined, { expectedRevision } = {}) {
  const updates = { cache: toLocalCachePayload(envelope) }
  if (queue !== undefined) {
    updates.queue = queue === null
      ? null
      : toLocalQueuePayload(queue.state, queue.baseUpdatedAt, queue.queuedAt)
  }

  const writeOptions = Number.isSafeInteger(expectedRevision)
    ? { expectedRevision }
    : getVaultWriteOptions(userId)
  const vault = await writeVaultState(userId, updates, writeOptions)
  if (vault.enabled) {
    updateVaultRevision(userId, vault)
    return true
  }

  const cacheSaved = writeLocalEnvelopeToLocalStorage(userId, envelope)
  let queueSaved = true
  if (queue !== undefined) {
    queueSaved = queue === null
      ? (removeSyncQueueFromLocalStorage(userId), true)
      : writeSyncQueueToLocalStorage(userId, queue.state, queue.baseUpdatedAt)
  }
  return cacheSaved && queueSaved
}

async function getSession() {
  try {
    const { data, error } = await supabase.auth.getSession()

    if (error) {
      console.warn('Não foi possível recuperar a sessão:', error)
      return null
    }

    return data?.session || null
  } catch (error) {
    console.warn('Erro inesperado ao recuperar a sessão:', error)
    return null
  }
}

async function currentUser() {
  const session = await getSession()
  return session?.user || null
}

async function saveStateToSupabase(userId, state, baseUpdatedAt = null, { force = false } = {}) {
  if (!userId) return { ok: false, reason: 'no_user' }

  try {
    const { data, error } = await supabase.rpc('save_app_state', {
      p_state: normalizeState(state),
      p_base_updated_at: force ? null : baseUpdatedAt,
      p_force: Boolean(force),
    })

    if (error) throw error

    if (data?.status === 'conflict') {
      return {
        ok: false,
        conflict: true,
        remoteState: normalizeState(data.state),
        remoteUpdatedAt: data.updated_at || null,
      }
    }

    if (data?.status !== 'saved') {
      return { ok: false, reason: 'unexpected_response' }
    }

    return {
      ok: true,
      updatedAt: data.updated_at || nowIso(),
    }
  } catch (error) {
    console.error('Erro ao sincronizar com Supabase:', error)
    return { ok: false, reason: 'network_or_server', error }
  }
}

async function syncQueue(userId = loadedUserId, { force = false } = {}) {
  if (!userId) return false
  const sessionGeneration = localVaultSessionGeneration

  // Multiple application paths can request a sync at the same time (AuthGate
  // on session restore + a user save, for example). Never report the second
  // request as finished while the first request is still writing to Supabase.
  // Waiting for the in-flight promise makes sSet() a durable barrier: when it
  // resolves, the queued state has either reached the cloud or a real conflict
  // / network failure has been reported.
  if (syncInProgress) {
    // A sync may already be running because AuthGate restored the session.
    // If a newer snapshot was queued while the request was in flight, retry
    // only after a successful commit. On a failed or conflicted request, keep
    // the newer queue untouched for explicit conflict resolution.
    const inFlight = syncPromise
    if (!inFlight) return false
    const inFlightGeneration = syncPromiseGeneration
    let firstResult = false
    try {
      firstResult = await inFlight
    } catch (error) {
      // A previous user's/lock generation's request is no longer authoritative.
      // Once it settles, the current unlocked session may retry the preserved queue.
      if (inFlightGeneration === sessionGeneration) throw error
    }
    assertStorageSessionUnchanged(sessionGeneration)

    const queuedAfterFlight = await readSyncQueue(userId)
    assertStorageSessionUnchanged(sessionGeneration)
    const mayRetry = inFlightGeneration !== sessionGeneration || firstResult
    if (
      mayRetry &&
      queuedAfterFlight?.state &&
      typeof navigator !== 'undefined' &&
      navigator.onLine !== false
    ) {
      return syncQueue(userId, { force })
    }

    return firstResult
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus({ state: 'offline', dirty: Boolean(await readSyncQueue(userId)) })
    return false
  }

  // Capture the queue and its revision from the same IndexedDB snapshot.
  // A newer save can occur while the Supabase request is in flight; committing
  // with this captured revision makes that stale sync fail closed.
  const localSnapshot = await readLocalStateAndQueue(userId)
  assertStorageSessionUnchanged(sessionGeneration)
  const queued = localSnapshot.queued
  const queuedRevision = localSnapshot.revision
  if (!queued?.state) {
    setStatus({ state: 'idle', dirty: false, conflict: false })
    return true
  }

  syncInProgress = true
  const currentSyncPromise = (async () => {
    setStatus({ state: 'syncing', dirty: true, error: null })

    try {
      const session = await getSession()
      assertStorageSessionUnchanged(sessionGeneration)

      if (!session?.user || session.user.id !== userId) {
        setStatus({ state: 'error', error: 'Sessão indisponível para sincronização.' })
        return false
      }

      const result = await saveStateToSupabase(
        userId,
        queued.state,
        queued.baseUpdatedAt,
        { force },
      )
      assertStorageSessionUnchanged(sessionGeneration)

      if (result.conflict) {
        conflictSnapshot = { state: result.remoteState, updatedAt: result.remoteUpdatedAt }
        setStatus({
          state: 'conflict',
          dirty: true,
          conflict: true,
          error: 'Existe uma alteração mais recente na nuvem. Os dados deste dispositivo foram preservados.',
        })
        return false
      }

      if (!result.ok) {
        setStatus({ state: 'offline', dirty: true, error: null })
        return false
      }

      const envelope = {
        state: queued.state,
        remoteUpdatedAt: result.updatedAt,
        localUpdatedAt: nowIso(),
        dirty: false,
      }

      try {
        await writeLocalStateAndQueue(userId, envelope, null, {
          expectedRevision: queuedRevision,
        })
        assertStorageSessionUnchanged(sessionGeneration)
      } catch (error) {
        if (error?.code === 'LOCAL_VAULT_REVISION_CONFLICT') {
          conflictSnapshot = { state: queued.state, updatedAt: result.updatedAt }
          setStatus({
            state: 'conflict',
            dirty: true,
            conflict: true,
            error: error.message,
          })
          return false
        }
        throw error
      }

      stateCache = envelope.state
      remoteUpdatedAt = envelope.remoteUpdatedAt
      loadedUserId = userId
      conflictSnapshot = null

      setStatus({
        state: 'synced',
        dirty: false,
        conflict: false,
        lastSyncedAt: result.updatedAt,
        error: null,
      })

      return true
    } finally {
      if (syncPromise === currentSyncPromise) {
        syncInProgress = false
        syncPromise = null
        syncPromiseGeneration = null
      }
    }
  })()
  syncPromise = currentSyncPromise
  syncPromiseGeneration = sessionGeneration

  return currentSyncPromise
}

function installSyncListeners() {
  if (syncListenersInstalled || typeof window === 'undefined') return

  syncListenersInstalled = true

  const handleOnline = () => {
    setStatus({ state: 'syncing', error: null })
    syncQueue()
  }

  const handleOffline = () => {
    setStatus({ state: 'offline', error: null })
  }

  const handleFocus = () => {
    if (navigator.onLine !== false) syncQueue()
  }

  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      syncQueue()
    }
  }

  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
  window.addEventListener('focus', handleFocus)
  document.addEventListener('visibilitychange', handleVisibility)
}

async function loadStateInternal() {
  installSyncListeners()
  const sessionGeneration = localVaultSessionGeneration

  const user = await currentUser()
  const userId = user?.id || null

  if (!user) {
    lockLocalVaultSession({ reason: 'signed-out' })
    stateCache = emptyState()
    loadedUserId = null
    remoteUpdatedAt = null
    localVaultRevision = null
    localVaultRevisionUserId = null
    setStatus({ state: 'idle', dirty: false, conflict: false })
    return stateCache
  }

  assertStorageSessionUnchanged(sessionGeneration)
  const { localEnvelope, queued: initialQueue } = await readLocalStateAndQueue(user.id)
  assertStorageSessionUnchanged(sessionGeneration)
  let queued = initialQueue

  // If a previous session marked the cache dirty but the queue itself was lost,
  // reconstruct the queue before consulting the cloud so local financial changes
  // are never silently discarded.
  if (!queued && localEnvelope?.dirty) {
    await writeLocalStateAndQueue(user.id, localEnvelope, {
      state: localEnvelope.state,
      baseUpdatedAt: localEnvelope.remoteUpdatedAt || null,
      queuedAt: localEnvelope.localUpdatedAt || nowIso(),
    })
    assertStorageSessionUnchanged(sessionGeneration)
    queued = await readSyncQueue(user.id)
    assertStorageSessionUnchanged(sessionGeneration)
  }

  // If there are unsent local changes, never replace them with a remote snapshot.
  // This is the key safety rule for financial data in offline mode.
  if (queued?.state) {
    stateCache = queued.state
    loadedUserId = user.id
    remoteUpdatedAt = queued.baseUpdatedAt || localEnvelope?.remoteUpdatedAt || null

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus({ state: 'offline', dirty: true, conflict: false })
      return stateCache
    }

    const synced = await syncQueue(user.id)
    assertStorageSessionUnchanged(sessionGeneration)
    if (synced) return stateCache

    // Conflict or temporary outage: preserve local queued state in memory.
    return stateCache
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    stateCache = localEnvelope?.state || emptyState()
    loadedUserId = user.id
    remoteUpdatedAt = localEnvelope?.remoteUpdatedAt || null
    setStatus({ state: 'offline', dirty: Boolean(localEnvelope?.dirty) })
    return stateCache
  }

  try {
    const { data, error } = await supabase
      .from('app_state')
      .select('state, updated_at')
      .eq('user_id', user.id)
      .maybeSingle()

    assertStorageSessionUnchanged(sessionGeneration)
    if (error) throw error

    if (data?.state) {
      const remoteState = normalizeState(data.state)
      const remoteTimestamp = data.updated_at || null

      await writeLocalEnvelope(user.id, {
        state: remoteState,
        remoteUpdatedAt: remoteTimestamp,
        localUpdatedAt: nowIso(),
        dirty: false,
      })
      assertStorageSessionUnchanged(sessionGeneration)
      stateCache = remoteState
      loadedUserId = user.id
      remoteUpdatedAt = remoteTimestamp

      setStatus({
        state: 'synced',
        dirty: false,
        conflict: false,
        lastSyncedAt: data.updated_at || null,
        error: null,
      })

      return stateCache
    }

    // A leitura de uma conta sem registro remoto não deve criar dados no banco.
    // A primeira alteração explícita do usuário (sSet/replaceState) fará a
    // persistência. Isso mantém o carregamento e os testes de produção somente
    // leitura sem gerar um POST automático de inicialização.
    const local = localEnvelope?.state || emptyState()
    await writeLocalEnvelope(user.id, {
      state: local,
      remoteUpdatedAt: null,
      localUpdatedAt: localEnvelope?.localUpdatedAt || null,
      dirty: false,
    })
    assertStorageSessionUnchanged(sessionGeneration)
    stateCache = local
    loadedUserId = user.id
    remoteUpdatedAt = null

    setStatus({
      state: 'idle',
      dirty: false,
      conflict: false,
      lastSyncedAt: null,
      error: null,
    })

    return stateCache
  } catch (error) {
    if (sessionGeneration !== localVaultSessionGeneration) throw error
    console.error('Erro ao carregar dados do Supabase:', error)

    const local = localEnvelope?.state
    if (local) {
      stateCache = local
      loadedUserId = user.id
      remoteUpdatedAt = localEnvelope.remoteUpdatedAt || null
      setStatus({ state: 'offline', dirty: Boolean(localEnvelope.dirty), error: null })
      return stateCache
    }

    stateCache = emptyState()
    loadedUserId = user.id
    remoteUpdatedAt = null
    setStatus({ state: 'error', dirty: false, error: 'Não foi possível carregar os dados.' })
    return stateCache
  }
}

async function loadState() {
  if (loadPromise) return loadPromise

  if (stateCache && loadedUserId) {
    return stateCache
  }

  const currentLoadPromise = loadStateInternal().finally(() => {
    if (loadPromise === currentLoadPromise) loadPromise = null
  })
  loadPromise = currentLoadPromise

  return currentLoadPromise
}

export async function sGet(key) {
  if (typeof window === 'undefined') return null

  const sessionGeneration = localVaultSessionGeneration
  const state = await loadState()
  assertStorageSessionUnchanged(sessionGeneration)
  return state[key] ?? null
}

/**
 * Replaces the complete application state as one logical operation.
 *
 * Offline: persist the whole snapshot locally and queue it for synchronization.
 * Online: write the snapshot remotely first and only then commit it locally,
 * so a failed remote write cannot leave a partially restored local state.
 */
function getStorageWriteErrorStatus(error, fallback) {
  if (error?.code === 'LOCAL_VAULT_REVISION_CONFLICT' && conflictSnapshot) {
    return {
      state: 'conflict',
      dirty: true,
      conflict: true,
      error: error.message,
    }
  }
  if (error?.code === 'LOCAL_VAULT_REVISION_CONFLICT') {
    return {
      state: 'error',
      dirty: true,
      conflict: false,
      error: error.message,
    }
  }
  return { state: 'error', dirty: true, conflict: false, error: fallback }
}

export async function replaceState(nextState) {
  if (typeof window === 'undefined') return false

  // Bind the queued operation to the session that requested it. Capturing the
  // generation only after saveChain settles could apply an old account's action
  // to a newly unlocked account after logout/account switching.
  const requestedSessionGeneration = localVaultSessionGeneration
  const operation = saveChain.then(async () => {
    const sessionGeneration = requestedSessionGeneration
    assertStorageSessionUnchanged(sessionGeneration)
    const previousState = normalizeState(await loadState())
    assertStorageSessionUnchanged(sessionGeneration)
    const replacement = normalizeState(nextState)
    const user = await currentUser()
    assertStorageSessionUnchanged(sessionGeneration)

    if (!user) return false

    const previousEnvelope = (await readLocalEnvelope(user.id)) || {
      state: previousState,
      remoteUpdatedAt,
      localUpdatedAt: null,
      dirty: false,
    }
    assertStorageSessionUnchanged(sessionGeneration)

    const baseUpdatedAt = previousEnvelope.remoteUpdatedAt || remoteUpdatedAt || null

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await writeLocalStateAndQueue(user.id, {
        state: replacement,
        remoteUpdatedAt: baseUpdatedAt,
        localUpdatedAt: nowIso(),
        dirty: true,
      }, {
        state: replacement,
        baseUpdatedAt,
      })
      assertStorageSessionUnchanged(sessionGeneration)
      stateCache = replacement
      loadedUserId = user.id
      remoteUpdatedAt = baseUpdatedAt

      setStatus({ state: 'offline', dirty: true, conflict: false, error: null })
      return true
    }

    const result = await saveStateToSupabase(user.id, replacement, baseUpdatedAt)
    assertStorageSessionUnchanged(sessionGeneration)

    if (!result.ok) {
      // Transactional guarantee: a failed remote restore does not replace the
      // previously committed local snapshot.
      stateCache = previousState
      loadedUserId = user.id
      remoteUpdatedAt = baseUpdatedAt

      setStatus({
        state: result.conflict ? 'conflict' : 'error',
        dirty: Boolean(previousEnvelope.dirty),
        conflict: Boolean(result.conflict),
        error: result.conflict
          ? 'Existe uma alteração mais recente na nuvem. Os dados locais foram preservados.'
          : 'Não foi possível salvar o estado restaurado.',
      })

      if (result.error) {
        const reason = result.error instanceof Error
          ? result.error.message
          : String(result.error)
        throw new Error(
          result.conflict
            ? `Não foi possível restaurar o estado: existe uma versão mais recente na nuvem. ${reason}`
            : `Não foi possível restaurar/aplicar o estado remoto: ${reason}`
        )
      }

      throw new Error(
        result.conflict
          ? 'Não foi possível restaurar o estado: existe uma versão mais recente na nuvem.'
          : 'Não foi possível restaurar/aplicar o estado remoto.'
      )
    }

    const envelope = {
      state: replacement,
      remoteUpdatedAt: result.updatedAt,
      localUpdatedAt: nowIso(),
      dirty: false,
    }

    try {
      await writeLocalStateAndQueue(user.id, envelope, null)
      assertStorageSessionUnchanged(sessionGeneration)
    } catch (error) {
      if (error?.code === 'LOCAL_VAULT_REVISION_CONFLICT') {
        conflictSnapshot = { state: replacement, updatedAt: result.updatedAt }
      }
      throw error
    }
    stateCache = replacement
    loadedUserId = user.id
    remoteUpdatedAt = result.updatedAt
    conflictSnapshot = null

    setStatus({
      state: 'synced',
      dirty: false,
      conflict: false,
      lastSyncedAt: result.updatedAt,
      error: null,
    })

    return true
  })

  saveChain = operation.catch((error) => {
    if (requestedSessionGeneration !== localVaultSessionGeneration) return
    console.error('Erro ao restaurar o estado:', error)
    setStatus(getStorageWriteErrorStatus(error, 'Não foi possível restaurar o estado.'))
  })

  return operation
}

export async function sSet(key, value) {
  if (typeof window === 'undefined') return

  // Capture the caller's session before entering the serialized save queue.
  const requestedSessionGeneration = localVaultSessionGeneration
  const operation = saveChain.then(async () => {
    const sessionGeneration = requestedSessionGeneration
    assertStorageSessionUnchanged(sessionGeneration)
    const state = normalizeState(await loadState())
    assertStorageSessionUnchanged(sessionGeneration)
    state[key] = value

    const user = await currentUser()
    assertStorageSessionUnchanged(sessionGeneration)
    if (!user) return

    const envelope = (await readLocalEnvelope(user.id)) || {
      state: state,
      remoteUpdatedAt,
      localUpdatedAt: null,
      dirty: false,
    }
    assertStorageSessionUnchanged(sessionGeneration)

    const nextEnvelope = {
      state,
      remoteUpdatedAt: envelope.remoteUpdatedAt || remoteUpdatedAt || null,
      localUpdatedAt: nowIso(),
      dirty: true,
    }

    await writeLocalStateAndQueue(user.id, nextEnvelope, {
      state,
      baseUpdatedAt: nextEnvelope.remoteUpdatedAt,
    })
    assertStorageSessionUnchanged(sessionGeneration)
    stateCache = state
    loadedUserId = user.id
    remoteUpdatedAt = nextEnvelope.remoteUpdatedAt

    setStatus({ state: 'pending', dirty: true, conflict: false, error: null })

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus({ state: 'offline', dirty: true, conflict: false, error: null })
      return
    }

    await syncQueue(user.id)
  })

  saveChain = operation.catch((error) => {
    if (requestedSessionGeneration !== localVaultSessionGeneration) return
    console.error('Erro ao salvar alteração:', error)
    setStatus(getStorageWriteErrorStatus(error, 'Não foi possível salvar a alteração.'))
  })

  return operation
}

export async function deleteAllAppData() {
  const user = await currentUser()
  if (!user?.id) throw new Error('Sessão indisponível para excluir os dados.')

  // Aguarda qualquer gravação já iniciada para evitar que uma alteração
  // pendente recrie o estado imediatamente após a exclusão.
  try {
    await saveChain
  } catch {
    // A exclusão explícita continua sendo tentada mesmo se um save anterior falhou.
  }

  const { error } = await supabase
    .from('app_state')
    .delete()
    .eq('user_id', user.id)

  if (error) throw error

  await clearStorageCache({ clearLocal: true })
  return true
}

export async function clearStorageCache({ clearLocal = true } = {}) {
  const activeVaultUserId = getLocalVaultSessionStatus().userId
  const previousUserId = loadedUserId || activeVaultUserId
  lockLocalVaultSession({ userId: previousUserId || undefined, reason: clearLocal ? 'local-data-deleted' : 'logout' })

  stateCache = null
  loadedUserId = null
  remoteUpdatedAt = null
  conflictSnapshot = null
  localVaultRevision = null
  localVaultRevisionUserId = null
  loadPromise = null
  // Do not release an in-flight sync slot here. Its session-generation guard
  // will abort the stale completion; the next session waits for it to settle.

  if (clearLocal) {
    await removeLocalState(previousUserId)
  }

  await closeLocalVaultDatabase().catch(() => {})
  setStatus({ state: 'idle', dirty: false, conflict: false, error: null })
}

export async function syncPendingChanges() {
  const user = await currentUser()
  if (!user) return false

  return syncQueue(user.id)
}

export async function forceSyncPendingChanges() {
  const user = await currentUser()
  if (!user) return false

  return syncQueue(user.id, { force: true })
}

export async function resolveStorageConflict(strategy) {
  const sessionGeneration = localVaultSessionGeneration
  const user = await currentUser()
  assertStorageSessionUnchanged(sessionGeneration)
  if (!user || !conflictSnapshot) return false

  if (strategy === 'local') {
    return syncQueue(user.id, { force: true })
  }

  if (strategy === 'remote') {
    const remoteState = normalizeState(conflictSnapshot.state)
    const resolvedUpdatedAt = conflictSnapshot.updatedAt || null

    await writeLocalStateAndQueue(user.id, {
      state: remoteState,
      remoteUpdatedAt: resolvedUpdatedAt,
      localUpdatedAt: nowIso(),
      dirty: false,
    }, null)
    assertStorageSessionUnchanged(sessionGeneration)
    stateCache = remoteState
    loadedUserId = user.id
    remoteUpdatedAt = resolvedUpdatedAt

    conflictSnapshot = null
    setStatus({
      state: 'synced',
      dirty: false,
      conflict: false,
      lastSyncedAt: remoteUpdatedAt,
      error: null,
    })
    return true
  }

  return false
}

export function getStorageStatus() {
  return { ...currentStatus }
}

export function subscribeStorageStatus(listener) {
  if (typeof window === 'undefined' || typeof listener !== 'function') return () => {}

  const handler = (event) => listener(event.detail || getStorageStatus())
  window.addEventListener(STATUS_EVENT, handler)

  // Deliver the current status immediately.
  listener(getStorageStatus())

  return () => window.removeEventListener(STATUS_EVENT, handler)
}

export { loadState }
