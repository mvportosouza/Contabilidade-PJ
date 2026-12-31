import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptLocalVaultPayload, decryptLocalVaultPayload } from '../../lib/localVaultCrypto'
import {
  readLocalVaultSnapshot,
  writeLocalVaultSnapshot,
  createLocalVaultSnapshot,
  patchLocalVaultSnapshot,
  deleteLocalVaultSnapshot,
} from '../../lib/localVaultIndexedDb'
import { migrateLegacyLocalStorageToVault } from '../../lib/localVaultMigration'
import { readVaultCache, readVaultQueue, replaceVaultKeyring, writeVaultState } from '../../lib/localVaultStorageAdapter'
import { lockLocalVaultSession, unlockLocalVaultSession } from '../../lib/localVaultSession'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'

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
  constructor(records, mode, options) {
    this.originalRecords = records
    this.records = mode === 'readwrite' ? new Map(records) : records
    this.mode = mode
    this.options = options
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
        if (this.options.failNextPut) {
          this.options.failNextPut = false
          throw new Error('Synthetic IndexedDB write failure')
        }
        this.records.set(value.userId, clone(value))
        return value.userId
      }),
      add: value => this.request(() => {
        if (this.mode !== 'readwrite') throw new Error('Readonly transaction')
        if (this.options.failNextAdd) {
          this.options.failNextAdd = false
          throw new Error('Synthetic IndexedDB add failure')
        }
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

function createFakeIndexedDB(options = {}) {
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
              return new FakeTransaction(records, mode, options)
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

async function createKey() {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

function createKeyring() {
  return {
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
}

describe('persistência IndexedDB do cofre local', () => {
  let indexedDBApi
  let key
  let keyring

  beforeEach(async () => {
    indexedDBApi = createFakeIndexedDB()
    vi.stubGlobal('indexedDB', indexedDBApi)
    key = await createKey()
    keyring = createKeyring()
  })

  afterEach(() => {
    lockLocalVaultSession({ reason: 'test-cleanup' })
    vi.unstubAllGlobals()
  })

  it('grava keyring, cache e fila em um único registro por usuário', async () => {
    const cache = { state: { pj_tx2: [{ id: 'cache-01', valor: 10 }] }, dirty: true }
    const queue = { state: { pj_tx2: [{ id: 'queue-01', valor: 20 }] }, baseUpdatedAt: null }
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: cache, key, userId: USER_ID, recordType: 'cache',
    })
    const queueEnvelope = await encryptLocalVaultPayload({
      payload: queue, key, userId: USER_ID, recordType: 'sync-queue',
    })

    await writeLocalVaultSnapshot({
      userId: USER_ID, keyring, cacheEnvelope, queueEnvelope,
    }, { indexedDBApi })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored.userId).toBe(USER_ID)
    expect(stored.keyring).toEqual(keyring)
    expect(stored.cacheEnvelope).toEqual(cacheEnvelope)
    expect(stored.queueEnvelope).toEqual(queueEnvelope)
    expect(JSON.stringify(stored)).not.toContain('cache-01')
    expect(JSON.stringify(stored)).not.toContain('queue-01')
  })

  it('lê e grava cache e fila criptografados atomicamente pela camada usada pelo storage', async () => {
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi })
    unlockLocalVaultSession({ userId: USER_ID, dataKey: key, idleTimeoutMs: 60_000 })

    const cache = {
      state: { pj_tx2: [{ id: 'adapter-cache', valor: 123 }] },
      remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
      localUpdatedAt: '2026-12-28T10:00:00.000Z',
      dirty: true,
    }
    const queue = {
      state: { pj_tx2: [{ id: 'adapter-queue', valor: 456 }] },
      baseUpdatedAt: '2026-12-27T10:00:00.000Z',
      queuedAt: '2026-12-28T11:00:00.000Z',
    }

    await expect(writeVaultState(USER_ID, { cache, queue }))
      .resolves.toMatchObject({ enabled: true, saved: true })
    await expect(readVaultCache(USER_ID)).resolves.toEqual({ enabled: true, value: cache })
    await expect(readVaultQueue(USER_ID)).resolves.toEqual({ enabled: true, value: queue })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(JSON.stringify(stored)).not.toContain('adapter-cache')
    expect(JSON.stringify(stored)).not.toContain('adapter-queue')
  })

  it('recusa uma gravação baseada em revisão antiga sem sobrescrever os envelopes mais recentes', async () => {
    const initialCache = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'revision-cache-old' }] }, dirty: true },
      key, userId: USER_ID, recordType: 'cache',
    })
    const initialQueue = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'revision-queue-kept' }] }, baseUpdatedAt: null },
      key, userId: USER_ID, recordType: 'sync-queue',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID, keyring, cacheEnvelope: initialCache, queueEnvelope: initialQueue,
    }, { indexedDBApi })

    const nextCache = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'revision-cache-new' }] }, dirty: true },
      key, userId: USER_ID, recordType: 'cache',
    })
    await patchLocalVaultSnapshot(USER_ID, { cacheEnvelope: nextCache }, {
      indexedDBApi,
      expectedRevision: 0,
    })

    const staleQueue = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'revision-queue-stale' }] }, baseUpdatedAt: null },
      key, userId: USER_ID, recordType: 'sync-queue',
    })
    await expect(patchLocalVaultSnapshot(USER_ID, { queueEnvelope: staleQueue }, {
      indexedDBApi,
      expectedRevision: 0,
    })).rejects.toMatchObject({ code: 'LOCAL_VAULT_REVISION_CONFLICT' })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored.revision).toBe(1)
    expect(stored.cacheEnvelope).toEqual(nextCache)
    expect(stored.queueEnvelope).toEqual(initialQueue)
  })

  it('recusa uma recuperação baseada em keyring antigo se outra aba já o atualizou', async () => {
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi })
    const originalSnapshot = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const expectedRevision = Number.isSafeInteger(originalSnapshot.revision) ? originalSnapshot.revision : 0

    const concurrentKeyring = {
      ...createKeyring(),
      kdfDescriptor: { ...createKeyring().kdfDescriptor, salt: 'CCCCCCCCCCCCCCCCCCCCCC==' },
    }
    await patchLocalVaultSnapshot(USER_ID, { keyring: concurrentKeyring }, {
      indexedDBApi,
      expectedRevision,
    })

    const staleRecoveryKeyring = {
      ...createKeyring(),
      kdfDescriptor: { ...createKeyring().kdfDescriptor, salt: 'DDDDDDDDDDDDDDDDDDDDDD==' },
    }
    await expect(replaceVaultKeyring(USER_ID, staleRecoveryKeyring, { expectedRevision }))
      .rejects.toMatchObject({ code: 'LOCAL_VAULT_REVISION_CONFLICT' })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored.revision).toBe(expectedRevision + 1)
    expect(stored.keyring).toEqual(concurrentKeyring)
  })

  it('não substitui um keyring existente ao tentar inicializar o mesmo usuário novamente', async () => {
    const firstKeyring = createKeyring()
    const secondKeyring = {
      ...createKeyring(),
      kdfDescriptor: { ...createKeyring().kdfDescriptor, salt: 'CCCCCCCCCCCCCCCCCCCCCC==' },
    }

    await createLocalVaultSnapshot({ userId: USER_ID, keyring: firstKeyring }, { indexedDBApi })
    await expect(createLocalVaultSnapshot({ userId: USER_ID, keyring: secondKeyring }, { indexedDBApi }))
      .rejects.toThrow()

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored.keyring).toEqual(firstKeyring)
  })

  it('atualiza cache e fila sem substituir o envelope que não participou da gravação', async () => {
    const initialCache = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'initial-cache' }] }, dirty: true },
      key, userId: USER_ID, recordType: 'cache',
    })
    const initialQueue = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'initial-queue' }] }, baseUpdatedAt: null },
      key, userId: USER_ID, recordType: 'sync-queue',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID, keyring, cacheEnvelope: initialCache, queueEnvelope: initialQueue,
    }, { indexedDBApi })

    const nextCache = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'next-cache' }] }, dirty: true },
      key, userId: USER_ID, recordType: 'cache',
    })
    await patchLocalVaultSnapshot(USER_ID, { cacheEnvelope: nextCache }, { indexedDBApi })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored.cacheEnvelope).toEqual(nextCache)
    expect(stored.queueEnvelope).toEqual(initialQueue)
  })

  it('isola registros de usuários e permite exclusão individual', async () => {
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi })
    await writeLocalVaultSnapshot({ userId: OTHER_USER_ID, keyring }, { indexedDBApi })
    await deleteLocalVaultSnapshot(USER_ID, { indexedDBApi })

    expect(await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).toBeNull()
    expect(await readLocalVaultSnapshot(OTHER_USER_ID, { indexedDBApi }))
      .toMatchObject({ userId: OTHER_USER_ID })
  })

  it('não exclui snapshot que avançou de revisão após a leitura inicial', async () => {
    await writeLocalVaultSnapshot({ userId: USER_ID, keyring }, { indexedDBApi })
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: { state: { pj_tx2: [{ id: 'newer-write' }] }, dirty: true },
      key, userId: USER_ID, recordType: 'cache',
    })
    await patchLocalVaultSnapshot(USER_ID, { cacheEnvelope }, { indexedDBApi })

    const deleted = await deleteLocalVaultSnapshot(USER_ID, {
      indexedDBApi,
      expectedRevision: 0,
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })

    expect(deleted).toBe(false)
    expect(stored.revision).toBe(1)
    expect(stored.cacheEnvelope).toEqual(cacheEnvelope)
    expect(await deleteLocalVaultSnapshot(USER_ID, { indexedDBApi, expectedRevision: 1 })).toBe(true)
    expect(await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).toBeNull()
  })

  it('migra cache e fila e só remove cópias antigas depois da conferência', async () => {
    const storage = new MemoryStorage()
    const cacheState = { pj_tx2: [{ id: 'cache-snapshot', valor: 10 }] }
    const queuedState = { pj_tx2: [{ id: 'queue-priority', valor: 20 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const queueKey = `pj_app_state_sync_queue_v2_${USER_ID}`

    storage.setItem(cacheKey, JSON.stringify({
      version: 3, state: cacheState,
      remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
      localUpdatedAt: '2026-12-28T10:00:00.000Z',
      dirty: true,
    }))
    storage.setItem(queueKey, JSON.stringify({
      version: 3, state: queuedState,
      baseUpdatedAt: '2026-12-27T10:00:00.000Z',
      queuedAt: '2026-12-28T11:00:00.000Z',
    }))

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
      now: () => '2026-12-28T12:00:00.000Z',
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const restoredCache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const restoredQueue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(result.migrated).toBe(true)
    expect(result.cachePresent).toBe(true)
    expect(result.queuePresent).toBe(true)
    expect(restoredCache.state).toEqual(cacheState)
    expect(restoredQueue.state).toEqual(queuedState)
    expect(restoredQueue.state.pj_tx2[0].id).toBe('queue-priority')
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(storage.getItem(queueKey)).toBeNull()
    expect(JSON.stringify(stored)).not.toContain('queue-priority')
  })

  it('reconstrói a fila se o cache estiver dirty e a fila antiga estiver ausente', async () => {
    const storage = new MemoryStorage()
    const state = { pj_tx2: [{ id: 'dirty-without-queue', valor: 99 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state,
      remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
      localUpdatedAt: '2026-12-28T10:00:00.000Z',
      dirty: true,
    }))

    await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const queue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(queue.state).toEqual(state)
    expect(queue.baseUpdatedAt).toBe('2026-12-27T10:00:00.000Z')
  })

  it('combina automaticamente chaves globais com o cache vinculado à conta no primeiro setup', async () => {
    const storage = new MemoryStorage()
    const unscopedState = [{ id: 'legacy-global', valor: 321 }]
    const scopedState = { pj_tx2: [{ id: 'account-scoped', valor: 450 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    storage.setItem('pj_tx2', JSON.stringify(unscopedState))
    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state: scopedState,
      dirty: false,
    }))

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: true, state: scopedState, updatedAt: '2026-12-28T10:00:00.000Z' }),
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const cache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const queue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(result.migrated).toBe(true)
    expect(result.cleanupPending).toBe(false)
    expect(result.legacyKeysMigrated).toEqual(['pj_tx2'])
    expect(cache.state.pj_tx2).toEqual([...scopedState.pj_tx2, ...unscopedState])
    expect(queue.state).toEqual(cache.state)
    expect(storage.getItem('pj_tx2')).toBeNull()
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(stored.userId).toBe(USER_ID)
  })

  it('migra automaticamente as chaves globais para cache e fila criptografados no primeiro setup', async () => {
    const storage = new MemoryStorage()
    const unscopedState = [{ id: 'legacy-global-only', valor: 654 }]
    const legacyCompany = { razaoSocial: 'Empresa legada' }
    storage.setItem('pj_tx2', JSON.stringify(unscopedState))
    storage.setItem('pj_empresa', JSON.stringify(legacyCompany))

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: true, state: null, updatedAt: null }),
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const cache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const queue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(result.migrated).toBe(true)
    expect(result.cachePresent).toBe(true)
    expect(result.queuePresent).toBe(true)
    expect(result.legacyKeysMigrated).toEqual(['pj_tx2', 'pj_empresa'])
    expect(result.cleanupPending).toBe(false)
    expect(cache.state.pj_tx2).toEqual(unscopedState)
    expect(cache.state.pj_empresa).toEqual(legacyCompany)
    expect(queue.state).toEqual(cache.state)
    expect(stored.keyring).toEqual(keyring)
    expect(JSON.stringify(stored)).not.toContain('legacy-global-only')
    expect(storage.getItem('pj_tx2')).toBeNull()
    expect(storage.getItem('pj_empresa')).toBeNull()
  })

  it('interrompe a migração se cache v3 e v2 contiverem dados divergentes', async () => {
    const storage = new MemoryStorage()
    const newer = { pj_tx2: [{ id: 'cache-v3-newer', valor: 500 }] }
    const older = { pj_tx2: [{ id: 'cache-v2-different', valor: 400 }] }
    storage.setItem(`pj_app_state_cache_v3_${USER_ID}`, JSON.stringify({
      version: 3, state: newer, dirty: false,
    }))
    storage.setItem(`pj_app_state_cache_v2_${USER_ID}`, JSON.stringify({
      version: 2, state: older, dirty: false,
    }))

    await expect(migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })).rejects.toThrow(/cópias antigas divergentes/i)

    expect(storage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).not.toBeNull()
    expect(storage.getItem(`pj_app_state_cache_v2_${USER_ID}`)).not.toBeNull()
    expect(await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).toBeNull()
  })

  it('preserva todos os dados originais quando a transação IndexedDB falha', async () => {
    const storage = new MemoryStorage()
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const queueKey = `pj_app_state_sync_queue_v2_${USER_ID}`
    storage.setItem(cacheKey, JSON.stringify({
      version: 3, state: { pj_tx2: [{ id: 'keep-cache' }] }, dirty: true,
    }))
    storage.setItem(queueKey, JSON.stringify({
      state: { pj_tx2: [{ id: 'keep-queue' }] }, baseUpdatedAt: null,
    }))
    const failingIndexedDB = createFakeIndexedDB({ failNextAdd: true })

    await expect(migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi: failingIndexedDB,
    })).rejects.toThrow()

    expect(storage.getItem(cacheKey)).not.toBeNull()
    expect(storage.getItem(queueKey)).not.toBeNull()
  })

  it('não remove cache legado alterado por outra aba durante a migração', async () => {
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const original = JSON.stringify({
      version: 3,
      state: { pj_tx2: [{ id: 'legacy-original', valor: 100 }] },
      dirty: false,
    })
    const newer = JSON.stringify({
      version: 3,
      state: { pj_tx2: [{ id: 'legacy-newer-from-another-tab', valor: 200 }] },
      dirty: true,
    })
    let cacheReads = 0
    const storage = new MemoryStorage()
    storage.setItem(cacheKey, original)
    const getItem = storage.getItem.bind(storage)
    storage.getItem = key => {
      if (key === cacheKey) {
        cacheReads += 1
        if (cacheReads === 3) storage.setItem(cacheKey, newer)
      }
      return getItem(key)
    }

    await expect(migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })).rejects.toThrow(/mudou durante a (migração|limpeza)/i)

    expect(storage.getItem(cacheKey)).toBe(newer)
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored).toMatchObject({ userId: USER_ID, revision: 0 })
    expect(stored.cacheEnvelope).not.toBeNull()
  })

  it('preserva o snapshot criptografado se a operação for cancelada após o commit', async () => {
    const storage = new MemoryStorage()
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state: { pj_tx2: [{ id: 'cancel-after-commit' }] },
      dirty: false,
    }))
    let checks = 0

    await expect(migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      isCurrent: () => {
        checks += 1
        return checks < 5
      },
    })).rejects.toThrow(/conta mudou/i)

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    expect(stored).toMatchObject({ userId: USER_ID, revision: 0 })
    expect(stored.cacheEnvelope).not.toBeNull()
    expect(storage.getItem(cacheKey)).not.toBeNull()
  })

  it('desbloqueia e arquiva criptograficamente um cache divergente sem perder a cópia original', async () => {
    const storage = new MemoryStorage()
    const oldState = { pj_tx2: [{ id: 'newer-plaintext-copy', valor: 700 }] }
    const encryptedState = { pj_tx2: [{ id: 'previous-vault-copy', valor: 600 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: {
        version: 3,
        state: encryptedState,
        remoteUpdatedAt: null,
        localUpdatedAt: '2026-12-28T10:00:00.000Z',
        dirty: false,
      },
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID,
      keyring,
      cacheEnvelope,
      queueEnvelope: null,
    }, { indexedDBApi })
    storage.setItem(cacheKey, JSON.stringify({ version: 3, state: oldState, dirty: false }))
    unlockLocalVaultSession({ userId: USER_ID, dataKey: key, idleTimeoutMs: 60_000 })

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const restoredCache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const archive = await decryptLocalVaultPayload({
      envelope: stored.migrationArchiveEnvelope,
      key,
      userId: USER_ID,
      recordType: 'migration-archive',
    })

    expect(result.alreadyPresent).toBe(true)
    expect(result.legacyCopiesArchived).toBe(1)
    expect(result.cleanupPending).toBe(false)
    expect(restoredCache.state).toEqual(encryptedState)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(archive).toMatchObject({ version: 1 })
    expect(archive.entries).toHaveLength(1)
    expect(archive.entries[0].copies[0]).toMatchObject({
      kind: 'cache',
      payload: { state: oldState },
    })
    expect(JSON.stringify(stored)).not.toContain('newer-plaintext-copy')
    expect(JSON.stringify(stored)).not.toContain('previous-vault-copy')
  })

  it('usa o cache legado mais recente e arquiva a versão anterior do cofre', async () => {
    const storage = new MemoryStorage()
    const newerState = { pj_tx2: [{ id: 'newer-cache-state', valor: 950 }] }
    const encryptedState = { pj_tx2: [{ id: 'older-vault-state', valor: 400 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: {
        version: 3,
        state: encryptedState,
        remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
        localUpdatedAt: '2026-12-28T10:00:00.000Z',
        dirty: false,
      },
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    await writeLocalVaultSnapshot({
      userId: USER_ID,
      keyring,
      cacheEnvelope,
      queueEnvelope: null,
    }, { indexedDBApi })
    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state: newerState,
      remoteUpdatedAt: '2026-12-27T10:00:00.000Z',
      localUpdatedAt: '2026-12-28T11:00:00.000Z',
      dirty: false,
    }))

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const restoredCache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const archive = await decryptLocalVaultPayload({
      envelope: stored.migrationArchiveEnvelope,
      key,
      userId: USER_ID,
      recordType: 'migration-archive',
    })

    expect(result.legacyCopiesArchived).toBe(1)
    expect(restoredCache.state).toEqual(newerState)
    expect(restoredCache.dirty).toBe(false)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(archive.entries[0].copies[0].payload.state).toEqual(encryptedState)
    expect(JSON.stringify(stored)).not.toContain('older-vault-state')
    expect(JSON.stringify(stored)).not.toContain('newer-cache-state')
  })

  it('incorpora automaticamente cópias globais ao snapshot existente e remove o texto claro após conferência', async () => {
    const storage = new MemoryStorage()
    const unscopedState = [{ id: 'legacy-global-after-migration', valor: 777 }]
    const scopedState = { pj_tx2: [{ id: 'legacy-scoped-equal-to-vault', valor: 450 }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    const cachePayload = {
      version: 3,
      state: scopedState,
      remoteUpdatedAt: '2026-12-28T10:00:00.000Z',
      localUpdatedAt: null,
      dirty: false,
    }
    const cacheEnvelope = await encryptLocalVaultPayload({
      payload: cachePayload,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    storage.setItem('pj_tx2', JSON.stringify(unscopedState))
    storage.setItem(cacheKey, JSON.stringify({
      version: 3,
      state: scopedState,
      remoteUpdatedAt: cachePayload.remoteUpdatedAt,
      dirty: false,
    }))
    await writeLocalVaultSnapshot({
      userId: USER_ID,
      keyring,
      cacheEnvelope,
      queueEnvelope: null,
    }, { indexedDBApi })

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: true, state: scopedState, updatedAt: '2026-12-28T10:00:00.000Z' }),
    })

    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const cache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })
    const queue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(result.alreadyPresent).toBe(true)
    expect(result.cleanupPending).toBe(false)
    expect(result.legacyKeysMigrated).toEqual(['pj_tx2'])
    expect(result.legacyKeysRemoved).toEqual([cacheKey, 'pj_tx2'])
    expect(cache.state.pj_tx2.map(item => item.id)).toEqual([
      'legacy-scoped-equal-to-vault',
      'legacy-global-after-migration',
    ])
    expect(queue.state).toEqual(cache.state)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect(storage.getItem('pj_tx2')).toBeNull()
    expect(JSON.stringify(stored)).not.toContain('legacy-global-after-migration')
  })

  it('prioriza dados da conta em colisões e combina registros/mapas antigos sem duplicar lançamentos', async () => {
    const storage = new MemoryStorage()
    const currentState = {
      pj_tx2: [{ id: 'same-id', valor: 900 }, { id: 'current-only', valor: 300 }],
      pj_favs2: [{ id: 'fav-same', nome: 'Favorito atual' }],
      pj_socios: [],
      pj_pl: { '2026-12': 6000 },
      pj_plm: {},
      pj_ctb: { '2026-12': 225 },
      pj_irrf: {},
      pj_das_paid: {},
      pj_empresa: { razaoSocial: 'Empresa atual', cnpj: '123' },
    }
    storage.setItem('pj_tx2', JSON.stringify([
      { id: 'same-id', valor: 100 },
      { id: 'legacy-only', valor: 200 },
    ]))
    storage.setItem('pj_favs2', JSON.stringify([
      { id: 'fav-same', nome: 'Favorito antigo' },
      { id: 'fav-legacy', nome: 'Favorito legado' },
    ]))
    storage.setItem('pj_pl', JSON.stringify({ '2026-12': 1000, '2026-11': 5000 }))
    storage.setItem('pj_empresa', JSON.stringify({ razaoSocial: 'Empresa antiga', email: 'antigo@example.com' }))

    const result = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: true, state: currentState, updatedAt: '2026-12-28T10:00:00.000Z' }),
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const cache = await decryptLocalVaultPayload({
      envelope: stored.cacheEnvelope, key, userId: USER_ID, recordType: 'cache',
    })

    expect(result.legacyKeysMigrated).toEqual(['pj_tx2', 'pj_favs2', 'pj_pl', 'pj_empresa'])
    expect(cache.state.pj_tx2).toEqual([
      { id: 'same-id', valor: 900 },
      { id: 'current-only', valor: 300 },
      { id: 'legacy-only', valor: 200 },
    ])
    expect(cache.state.pj_favs2).toEqual([
      { id: 'fav-same', nome: 'Favorito atual' },
      { id: 'fav-legacy', nome: 'Favorito legado' },
    ])
    expect(cache.state.pj_pl).toEqual({ '2026-12': 6000, '2026-11': 5000 })
    expect(cache.state.pj_empresa).toEqual({
      razaoSocial: 'Empresa atual',
      cnpj: '123',
      email: 'antigo@example.com',
    })
    expect(storage.getItem('pj_tx2')).toBeNull()
    expect(storage.getItem('pj_favs2')).toBeNull()
  })

  it('retenta a migração automaticamente no desbloqueio seguinte quando a leitura remota falha', async () => {
    const storage = new MemoryStorage()
    const unscopedState = [{ id: 'legacy-retry', valor: 654 }]
    storage.setItem('pj_tx2', JSON.stringify(unscopedState))

    const first = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: false }),
    })
    expect(first.cleanupPending).toBe(true)
    expect(storage.getItem('pj_tx2')).toBe(JSON.stringify(unscopedState))
    expect(await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).not.toBeNull()

    const second = await migrateLegacyLocalStorageToVault({
      userId: USER_ID,
      keyring,
      dataKey: key,
      storage,
      indexedDBApi,
      readRemoteState: async () => ({ available: true, state: null, updatedAt: null }),
    })
    const stored = await readLocalVaultSnapshot(USER_ID, { indexedDBApi })
    const queue = await decryptLocalVaultPayload({
      envelope: stored.queueEnvelope, key, userId: USER_ID, recordType: 'sync-queue',
    })

    expect(second.cleanupPending).toBe(false)
    expect(second.legacyKeysMigrated).toEqual(['pj_tx2'])
    expect(queue.state.pj_tx2).toEqual(unscopedState)
    expect(storage.getItem('pj_tx2')).toBeNull()
  })

  it('é idempotente e completa a limpeza antiga quando o snapshot já existe', async () => {
    const storage = new MemoryStorage()
    const state = { pj_tx2: [{ id: 'already-migrated' }] }
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    storage.setItem(cacheKey, JSON.stringify({ version: 3, state, dirty: false }))

    const first = await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })
    storage.setItem(cacheKey, JSON.stringify({ version: 3, state, dirty: false }))
    const second = await migrateLegacyLocalStorageToVault({
      userId: USER_ID, keyring, dataKey: key, storage, indexedDBApi,
    })

    expect(first.migrated).toBe(true)
    expect(second.alreadyPresent).toBe(true)
    expect(storage.getItem(cacheKey)).toBeNull()
    expect((await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).userId).toBe(USER_ID)
  })

  it('falha de forma fechada se o snapshot do cofre desaparecer durante uma sessão desbloqueada', async () => {
    unlockLocalVaultSession({ userId: USER_ID, dataKey: key, idleTimeoutMs: 60_000 })

    await expect(writeVaultState(USER_ID, {
      cache: {
        state: { pj_tx2: [{ id: 'no-plaintext-fallback', valor: 999 }] },
        dirty: true,
      },
    })).rejects.toThrow(/bloqueadas para evitar salvar dados sem criptografia/i)

    expect(await readLocalVaultSnapshot(USER_ID, { indexedDBApi })).toBeNull()
  })

})
