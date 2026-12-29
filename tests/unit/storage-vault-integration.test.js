import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const UPDATED_AT = '2026-12-28T18:00:00.000Z'

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: {
    auth: { getSession: vi.fn() },
    rpc: vi.fn(),
    from: vi.fn(),
  },
}))

vi.mock('../../lib/supabaseClient', () => ({ supabase: mockSupabase }))

class MemoryStorage {
  constructor() { this.values = new Map() }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null }
  setItem(key, value) { this.values.set(String(key), String(value)) }
  removeItem(key) { this.values.delete(String(key)) }
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value)
}

class FakeTransaction {
  constructor(records, mode) {
    this.originalRecords = records
    this.records = mode === 'readwrite' ? new Map(records) : records
    this.mode = mode
    this.pending = 0
    this.completed = false
    this.aborted = false
    this.error = null
  }

  objectStore() {
    return {
      get: key => this.request(() => clone(this.records.get(key))),
      put: value => this.request(() => {
        if (this.mode !== 'readwrite') throw new Error('Readonly transaction')
        this.records.set(value.userId, clone(value))
        return value.userId
      }),
      add: value => this.request(() => {
        if (this.mode !== 'readwrite') throw new Error('Readonly transaction')
        if (this.records.has(value.userId)) throw new Error('ConstraintError')
        this.records.set(value.userId, clone(value))
        return value.userId
      }),
      delete: key => this.request(() => {
        if (this.mode !== 'readwrite') throw new Error('Readonly transaction')
        this.records.delete(key)
        return key
      }),
    }
  }

  request(operation) {
    const request = { result: undefined, error: null, onsuccess: null, onerror: null }
    this.pending += 1
    queueMicrotask(() => {
      if (this.aborted) return
      try {
        request.result = operation()
        request.onsuccess?.({ target: request })
      } catch (error) {
        request.error = error
        this.error = error
        request.onerror?.({ target: request })
        this.abort(error)
      } finally {
        this.pending -= 1
        this.scheduleCompletion()
      }
    })
    return request
  }

  abort(error) {
    if (this.aborted || this.completed) return
    this.aborted = true
    this.error = error || this.error
    setTimeout(() => this.onabort?.({ target: this }), 0)
  }

  scheduleCompletion() {
    if (this.pending || this.completed || this.aborted) return
    setTimeout(() => {
      if (this.pending || this.completed || this.aborted) return
      if (this.mode === 'readwrite') {
        this.originalRecords.clear()
        for (const [key, value] of this.records.entries()) {
          this.originalRecords.set(key, clone(value))
        }
      }
      this.completed = true
      this.oncomplete?.({ target: this })
    }, 0)
  }
}

function createFakeIndexedDB() {
  const databases = new Map()
  return {
    open(name) {
      const request = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null }
      queueMicrotask(() => {
        let database = databases.get(name)
        const isNew = !database
        if (!database) {
          const stores = new Map()
          database = {
            objectStoreNames: { contains: storeName => stores.has(storeName) },
            createObjectStore(storeName) { stores.set(storeName, new Map()); return {} },
            transaction(storeName, mode) {
              const records = stores.get(storeName)
              if (!records) throw new Error('Missing object store')
              return new FakeTransaction(records, mode)
            },
            close() {},
          }
          databases.set(name, database)
        }
        request.result = database
        if (isNew) request.onupgradeneeded?.({ target: request })
        request.onsuccess?.({ target: request })
      })
      return request
    },
  }
}

function setupBrowserEnvironment() {
  const localStorage = new MemoryStorage()
  const listeners = new Map()
  globalThis.localStorage = localStorage
  globalThis.window = {
    localStorage,
    addEventListener(type, listener) { listeners.set(type, listener) },
    removeEventListener(type) { listeners.delete(type) },
    dispatchEvent() { return true },
  }
  globalThis.document = {
    visibilityState: 'hidden',
    addEventListener() {},
    removeEventListener() {},
  }
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) { this.type = type; this.detail = init.detail }
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false },
  })
  vi.stubGlobal('indexedDB', createFakeIndexedDB())
  return localStorage
}

async function createDataKey() {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

const keyring = {
  format: 'contabilidade-pj-local-vault-keyring',
  version: 1,
  kdfDescriptor: {
    version: 1, kdf: 'PBKDF2', hash: 'SHA-256',
    iterations: 600000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
  },
  passphraseWrappedKey: {
    format: 'contabilidade-pj-local-vault', version: 1,
    algorithm: 'AES-GCM-256', iv: 'AAAAAAAAAAAAAAAA',
    ciphertext: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  recoveryWrappedKey: {
    format: 'contabilidade-pj-local-vault', version: 1,
    algorithm: 'AES-GCM-256', iv: 'BBBBBBBBBBBBBBBB',
    ciphertext: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  },
}

describe('integração do storage com o cofre local', () => {
  let storage
  let dataKey

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    storage = setupBrowserEnvironment()
    dataKey = await createDataKey()
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    })
    mockSupabase.rpc.mockResolvedValue({
      data: { status: 'saved', updated_at: UPDATED_AT },
      error: null,
    })
  })

  afterEach(async () => {
    const vault = await import('../../lib/localVaultSession')
    vault.lockLocalVaultSession({ reason: 'test-cleanup' })
    vi.unstubAllGlobals()
  })

  it('preserva fila offline, grava cache e sincroniza sem gravar dados em texto claro', async () => {
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const queueKey = `pj_app_state_sync_queue_v2_${USER_ID}`
    const originalCache = {
      pj_tx2: [{ id: 'cache-original', tipo: 'receita', valor: 100 }],
      pj_pl: {},
      pj_plm: {},
      pj_ctb: {},
      pj_irrf: {},
      pj_das_paid: {},
      pj_socios: [],
      pj_empresa: {},
    }
    const pendingQueue = {
      pj_tx2: [{ id: 'queue-pending', tipo: 'receita', valor: 250 }],
      pj_pl: {},
      pj_plm: {},
      pj_ctb: {},
      pj_irrf: {},
      pj_das_paid: {},
      pj_socios: [],
      pj_empresa: {},
    }

    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state: originalCache,
      remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
      localUpdatedAt: '2026-12-28T10:00:00.000Z',
      dirty: true,
    }))
    storage.setItem(queueKey, JSON.stringify({
      version: 3,
      state: pendingQueue,
      baseUpdatedAt: '2026-12-27T10:00:00.000Z',
      queuedAt: '2026-12-28T11:00:00.000Z',
    }))

    const { migrateLegacyLocalStorageToVault } = await import('../../lib/localVaultMigration')
    await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey,
      storage,
      indexedDBApi: globalThis.indexedDB,
    })

    const { unlockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const appStorage = await import('../../lib/storage')
    expect(await appStorage.sGet('pj_tx2')).toEqual(pendingQueue.pj_tx2)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(storage.getItem(queueKey)).toBeNull()

    const changedProfitShare = { '2026-12': 8750 }
    await appStorage.sSet('pj_pl', changedProfitShare)
    expect(mockSupabase.rpc).not.toHaveBeenCalled()

    const { readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const { decryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    let snapshot = await readLocalVaultSnapshot(USER_ID)
    let storedCache = await decryptLocalVaultPayload({
      envelope: snapshot.cacheEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    let storedQueue = await decryptLocalVaultPayload({
      envelope: snapshot.queueEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'sync-queue',
    })

    expect(storedCache.state.pj_tx2).toEqual(pendingQueue.pj_tx2)
    expect(storedCache.state.pj_pl).toEqual(changedProfitShare)
    expect(storedQueue.state.pj_tx2).toEqual(pendingQueue.pj_tx2)
    expect(JSON.stringify(snapshot)).not.toContain('queue-pending')
    expect(JSON.stringify(snapshot)).not.toContain('8750')

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })
    expect(await appStorage.syncPendingChanges()).toBe(true)
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(1)

    snapshot = await readLocalVaultSnapshot(USER_ID)
    storedCache = await decryptLocalVaultPayload({
      envelope: snapshot.cacheEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    expect(snapshot.queueEnvelope).toBeNull()
    expect(storedCache.dirty).toBe(false)
    expect(storedCache.state.pj_tx2).toEqual(pendingQueue.pj_tx2)
    expect(storedCache.state.pj_pl).toEqual(changedProfitShare)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(storage.getItem(queueKey)).toBeNull()
    expect(mockSupabase.rpc).toHaveBeenCalledWith('save_app_state', expect.objectContaining({
      p_state: expect.objectContaining({
        pj_tx2: pendingQueue.pj_tx2,
        pj_pl: changedProfitShare,
      }),
    }))
  })

  it('invalida uma sincronização pendente quando o cofre é bloqueado', async () => {
    const { writeLocalVaultSnapshot, readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const { decryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })

    const { unlockLocalVaultSession, lockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const appStorage = await import('../../lib/storage')
    await appStorage.sGet('pj_tx2')
    await appStorage.sSet('pj_pl', { '2026-12': 321 })

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })

    let finishSync
    mockSupabase.rpc.mockImplementationOnce(
      () => new Promise(resolve => { finishSync = resolve }),
    )
    const sync = appStorage.syncPendingChanges()
    await vi.waitFor(() => expect(finishSync).toBeTypeOf('function'))

    lockLocalVaultSession({ userId: USER_ID, reason: 'idle-timeout' })
    finishSync({
      data: { status: 'saved', updated_at: '2026-12-28T18:10:00.000Z' },
      error: null,
    })

    await expect(sync).rejects.toThrow(/cofre local foi bloqueado durante esta operação/i)
    expect(appStorage.getStorageStatus()).toMatchObject({
      state: 'idle',
      dirty: false,
      conflict: false,
    })
    await expect(appStorage.sGet('pj_tx2')).rejects.toThrow(/cofre local está bloqueado/i)

    const snapshot = await readLocalVaultSnapshot(USER_ID)
    expect(snapshot.queueEnvelope).not.toBeNull()
    const queue = await decryptLocalVaultPayload({
      envelope: snapshot.queueEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'sync-queue',
    })
    expect(queue.state.pj_pl).toEqual({ '2026-12': 321 })
  })

  it('descarta o estado financeiro em memória assim que o cofre é bloqueado', async () => {
    const { encryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    const { writeLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const cachedState = {
      pj_tx2: [{ id: 'memory-only-sensitive', tipo: 'receita', valor: 9876 }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {},
      pj_das_paid: {}, pj_socios: [], pj_empresa: {},
    }
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: {
        version: 3,
        state: cachedState,
        remoteUpdatedAt: UPDATED_AT,
        localUpdatedAt: UPDATED_AT,
        dirty: false,
      },
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID,
      keyring,
      cacheEnvelope,
    }, { indexedDBApi: globalThis.indexedDB })

    const { unlockLocalVaultSession, lockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })
    const appStorage = await import('../../lib/storage')

    expect(await appStorage.sGet('pj_tx2')).toEqual(cachedState.pj_tx2)

    lockLocalVaultSession({ userId: USER_ID, reason: 'idle-timeout' })

    await expect(appStorage.sGet('pj_tx2')).rejects.toThrow(/cofre local está bloqueado/i)
    expect(appStorage.getStorageStatus()).toMatchObject({
      state: 'idle',
      dirty: false,
      conflict: false,
    })
  })

  it('preserva uma fila mais nova e sinaliza conflito se a sincronização anterior já foi aceita na nuvem', async () => {
    const { writeLocalVaultSnapshot, readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const { decryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })

    const { unlockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const appStorage = await import('../../lib/storage')
    await appStorage.sGet('pj_tx2')
    await appStorage.sSet('pj_pl', { '2026-12': 100 })

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })

    let finishFirstSync
    mockSupabase.rpc.mockImplementationOnce(
      () => new Promise(resolve => { finishFirstSync = resolve }),
    )

    const firstSync = appStorage.syncPendingChanges()
    await vi.waitFor(() => expect(finishFirstSync).toBeTypeOf('function'))

    const firstSnapshot = await readLocalVaultSnapshot(USER_ID)
    const newerSave = appStorage.sSet('pj_plm', { '2026-12': 250 })

    await vi.waitFor(async () => {
      const snapshot = await readLocalVaultSnapshot(USER_ID)
      expect(snapshot.revision).toBe(firstSnapshot.revision + 1)
      const queue = await decryptLocalVaultPayload({
        envelope: snapshot.queueEnvelope,
        key: dataKey,
        userId: USER_ID,
        recordType: 'sync-queue',
      })
      expect(queue.state.pj_plm).toEqual({ '2026-12': 250 })
    })

    finishFirstSync({
      data: { status: 'saved', updated_at: '2026-12-28T18:03:00.000Z' },
      error: null,
    })

    await expect(firstSync).resolves.toBe(false)
    await expect(newerSave).resolves.toBeUndefined()
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(1)
    expect(appStorage.getStorageStatus()).toMatchObject({
      state: 'conflict',
      dirty: true,
      conflict: true,
    })

    const finalSnapshot = await readLocalVaultSnapshot(USER_ID)
    expect(finalSnapshot.queueEnvelope).not.toBeNull()
    const finalCache = await decryptLocalVaultPayload({
      envelope: finalSnapshot.cacheEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    const finalQueue = await decryptLocalVaultPayload({
      envelope: finalSnapshot.queueEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'sync-queue',
    })
    expect(finalCache.dirty).toBe(true)
    expect(finalCache.state.pj_plm).toEqual({ '2026-12': 250 })
    expect(finalQueue.state.pj_pl).toEqual({ '2026-12': 100 })
    expect(finalQueue.state.pj_plm).toEqual({ '2026-12': 250 })
  })

  it('recusa uma gravação baseada no snapshot antigo de outra aba', async () => {
    const { writeLocalVaultSnapshot, readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })

    const { unlockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const appStorage = await import('../../lib/storage')
    await appStorage.sGet('pj_tx2')
    const { writeVaultState } = await import('../../lib/localVaultStorageAdapter')
    const initialSnapshot = await readLocalVaultSnapshot(USER_ID)

    const externalState = {
      version: 3,
      state: {
        pj_tx2: [{ id: 'other-tab-newer', tipo: 'receita', valor: 900 }],
        pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {},
        pj_das_paid: {}, pj_socios: [], pj_empresa: {},
      },
      remoteUpdatedAt: null,
      localUpdatedAt: UPDATED_AT,
      dirty: true,
    }
    const externalQueue = {
      version: 3,
      state: externalState.state,
      baseUpdatedAt: null,
      queuedAt: UPDATED_AT,
    }
    await writeVaultState(USER_ID, { cache: externalState, queue: externalQueue }, {
      expectedRevision: Number.isSafeInteger(initialSnapshot.revision) ? initialSnapshot.revision : 0,
    })

    await expect(appStorage.sSet('pj_pl', { '2026-12': 777 }))
      .rejects.toMatchObject({ code: 'LOCAL_VAULT_REVISION_CONFLICT' })

    const { decryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    const snapshot = await readLocalVaultSnapshot(USER_ID)
    const cache = await decryptLocalVaultPayload({
      envelope: snapshot.cacheEnvelope,
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    expect(cache.state.pj_tx2[0].id).toBe('other-tab-newer')
    expect(cache.state.pj_pl).toEqual({})
    expect(snapshot.queueEnvelope).not.toBeNull()
  })

  it('bloqueia as gravações protegidas quando o registro do cofre desaparece durante a sessão', async () => {
    const { writeLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })
    const { unlockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const { deleteVaultForUser } = await import('../../lib/localVaultStorageAdapter')
    await deleteVaultForUser(USER_ID)

    const appStorage = await import('../../lib/storage')
    await expect(appStorage.sSet('pj_pl', { '2026-12': 1000 })).rejects.toThrow(/registro do cofre/i)
    expect(storage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).toBeNull()
  })
  it('impede uma leitura capturada antes do bloqueio de entregar dados após o lock', async () => {
    const { encryptLocalVaultPayload } = await import('../../lib/localVaultCrypto')
    const { writeLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const sensitiveState = {
      pj_tx2: [{ id: 'stale-read-secret', tipo: 'receita', valor: 4567 }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {},
      pj_das_paid: {}, pj_socios: [], pj_empresa: {},
    }
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: {
        version: 3,
        state: sensitiveState,
        remoteUpdatedAt: UPDATED_AT,
        localUpdatedAt: UPDATED_AT,
        dirty: false,
      },
      key: dataKey,
      userId: USER_ID,
      recordType: 'cache',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID,
      keyring,
      cacheEnvelope,
    }, { indexedDBApi: globalThis.indexedDB })

    const { unlockLocalVaultSession, lockLocalVaultSession } = await import('../../lib/localVaultSession')
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })
    const appStorage = await import('../../lib/storage')
    await expect(appStorage.sGet('pj_tx2')).resolves.toEqual(sensitiveState.pj_tx2)

    // The cached read resolves on the next microtask. Locking synchronously
    // between invocation and continuation must invalidate the pending read.
    const pendingRead = appStorage.sGet('pj_tx2')
    lockLocalVaultSession({ userId: USER_ID, reason: 'manual' })
    await expect(pendingRead).rejects.toThrow(/cofre local foi bloqueado durante esta operação/i)
  })

  it.each([
    ['sSet', appStorage => appStorage.sSet('pj_ctb', { '2026-12': 990 })],
    ['replaceState', appStorage => appStorage.replaceState({
      pj_tx2: [{ id: 'stale-account-replacement', tipo: 'receita', valor: 990 }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {},
      pj_das_paid: {}, pj_socios: [], pj_empresa: {},
    })],
  ])('descarta %s enfileirada antes do logout em vez de gravar na conta seguinte', async (_name, enqueueWrite) => {
    const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'
    const { writeLocalVaultSnapshot, readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const { unlockLocalVaultSession, lockLocalVaultSession } = await import('../../lib/localVaultSession')
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })
    unlockLocalVaultSession({ userId: USER_ID, dataKey, idleTimeoutMs: 60_000 })

    const appStorage = await import('../../lib/storage')
    await appStorage.sGet('pj_tx2')

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })
    let finishFirstSync
    mockSupabase.rpc.mockImplementationOnce(
      () => new Promise(resolve => { finishFirstSync = resolve }),
    )
    const firstSave = appStorage.sSet('pj_pl', { '2026-12': 321 })
    await vi.waitFor(() => expect(finishFirstSync).toBeTypeOf('function'))

    // This second action belongs to USER_ID but cannot enter saveChain yet.
    const staleWrite = enqueueWrite(appStorage)
    lockLocalVaultSession({ userId: USER_ID, reason: 'logout' })

    const nextUserKey = await createDataKey()
    await writeLocalVaultSnapshot({ userId: OTHER_USER_ID, keyring }, { indexedDBApi: globalThis.indexedDB })
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: OTHER_USER_ID } } },
      error: null,
    })
    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: false,
    })
    unlockLocalVaultSession({ userId: OTHER_USER_ID, dataKey: nextUserKey, idleTimeoutMs: 60_000 })

    finishFirstSync({
      data: { status: 'saved', updated_at: '2026-12-28T18:11:00.000Z' },
      error: null,
    })

    await expect(firstSave).rejects.toThrow(/cofre local foi bloqueado durante esta operação/i)
    await expect(staleWrite).rejects.toThrow(/cofre local foi bloqueado durante esta operação/i)

    const nextUserSnapshot = await readLocalVaultSnapshot(OTHER_USER_ID)
    expect(nextUserSnapshot).toMatchObject({
      revision: 0,
      cacheEnvelope: null,
      queueEnvelope: null,
    })
  })

  it('aborta uma migração se a sessão da conta for invalidada antes de remover plaintext', async () => {
    const legacyState = {
      pj_tx2: [{ id: 'legacy-account-a', tipo: 'receita', valor: 1500 }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {},
      pj_das_paid: {}, pj_socios: [], pj_empresa: {},
    }
    const legacyCacheKey = `pj_app_state_cache_v3_${USER_ID}`
    storage.setItem(legacyCacheKey, JSON.stringify({
      version: 3,
      state: legacyState,
      remoteUpdatedAt: null,
      localUpdatedAt: UPDATED_AT,
      dirty: false,
    }))

    const { migrateLegacyLocalStorageToVault } = await import('../../lib/localVaultMigration')
    let checks = 0
    await expect(migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey,
      storage,
      indexedDBApi: globalThis.indexedDB,
      isCurrent: () => ++checks < 5,
    })).rejects.toThrow(/conta mudou durante a migração/i)

    expect(checks).toBe(6)
    expect(storage.getItem(legacyCacheKey)).not.toBeNull()
    const { readLocalVaultSnapshot } = await import('../../lib/localVaultIndexedDb')
    const committedSnapshot = await readLocalVaultSnapshot(USER_ID)
    expect(committedSnapshot).toMatchObject({ userId: USER_ID, revision: 0 })
    expect(committedSnapshot.cacheEnvelope).not.toBeNull()
  })

})
