import { LocalVaultError } from './localVaultCrypto'

export const LOCAL_VAULT_DB_NAME = 'contabilidade-pj-local-vault'
export const LOCAL_VAULT_DB_VERSION = 1
export const LOCAL_VAULT_STORE_NAME = 'snapshots'
export const LOCAL_VAULT_SNAPSHOT_VERSION = 1

const FORMAT = 'contabilidade-pj-local-vault'
const ALGORITHM = 'AES-GCM-256'
const connections = new WeakMap()

function validateUserId(userId) {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
    throw new LocalVaultError('Identificador da conta inválido para o cofre local.')
  }
}

function validateKeyring(keyring) {
  if (
    !keyring
    || keyring.format !== 'contabilidade-pj-local-vault-keyring'
    || keyring.version !== LOCAL_VAULT_SNAPSHOT_VERSION
    || !keyring.kdfDescriptor
    || !keyring.passphraseWrappedKey
    || !keyring.recoveryWrappedKey
  ) {
    throw new LocalVaultError('Keyring local ausente ou inválido.')
  }
  if (Object.prototype.hasOwnProperty.call(keyring, 'recoveryKey')) {
    throw new LocalVaultError('A chave de recuperação não pode ser persistida no keyring.')
  }
}

function validateEnvelope(envelope, label) {
  if (envelope == null) return
  if (
    envelope.format !== FORMAT
    || envelope.version !== LOCAL_VAULT_SNAPSHOT_VERSION
    || envelope.algorithm !== ALGORITHM
    || typeof envelope.iv !== 'string'
    || typeof envelope.ciphertext !== 'string'
  ) {
    throw new LocalVaultError(`Envelope criptografado inválido: ${label}.`)
  }
}

function openDatabase(indexedDBApi) {
  if (!indexedDBApi || typeof indexedDBApi.open !== 'function') {
    throw new LocalVaultError('IndexedDB não está disponível neste navegador.')
  }

  const existing = connections.get(indexedDBApi)
  if (existing) return existing

  const opening = new Promise((resolve, reject) => {
    let request
    try {
      request = indexedDBApi.open(LOCAL_VAULT_DB_NAME, LOCAL_VAULT_DB_VERSION)
    } catch (error) {
      reject(new LocalVaultError('Não foi possível abrir o armazenamento seguro local.', { cause: error }))
      return
    }

    request.onupgradeneeded = event => {
      const database = event.target.result
      if (!database.objectStoreNames.contains(LOCAL_VAULT_STORE_NAME)) {
        database.createObjectStore(LOCAL_VAULT_STORE_NAME, { keyPath: 'userId' })
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        connections.delete(indexedDBApi)
      }
      resolve(database)
    }
    request.onerror = () => reject(
      new LocalVaultError('Não foi possível abrir o armazenamento seguro local.', { cause: request.error }),
    )
    request.onblocked = () => reject(
      new LocalVaultError('O armazenamento seguro está ocupado por outra aba. Feche as outras abas e tente novamente.'),
    )
  })

  connections.set(indexedDBApi, opening)
  opening.catch(() => connections.delete(indexedDBApi))
  return opening
}

function runTransaction(database, mode, operation) {
  return new Promise((resolve, reject) => {
    let transaction
    let request
    let result
    let settled = false

    const fail = error => {
      if (settled) return
      settled = true
      reject(error instanceof LocalVaultError
        ? error
        : new LocalVaultError('Não foi possível concluir a gravação segura local.', { cause: error }))
    }

    try {
      transaction = database.transaction(LOCAL_VAULT_STORE_NAME, mode)
      request = operation(transaction.objectStore(LOCAL_VAULT_STORE_NAME))
      if (request) {
        request.onsuccess = () => { result = request.result }
        request.onerror = () => {
          try { transaction.abort() } catch { /* transaction may already be inactive */ }
          fail(request.error)
        }
      }
    } catch (error) {
      fail(error)
      return
    }

    transaction.oncomplete = () => {
      if (settled) return
      settled = true
      resolve(result)
    }
    transaction.onerror = () => fail(transaction.error || request?.error)
    transaction.onabort = () => fail(transaction.error || request?.error || new Error('Transaction aborted'))
  })
}

/** Reads one complete encrypted snapshot for a user. */
export async function readLocalVaultSnapshot(userId, { indexedDBApi = globalThis.indexedDB } = {}) {
  validateUserId(userId)
  const database = await openDatabase(indexedDBApi)
  const row = await runTransaction(database, 'readonly', store => store.get(userId))
  return row || null
}

/**
 * Atomically commits keyring + cache + sync queue as one IndexedDB record.
 * One readwrite transaction and one put prevent partial cache/queue updates.
 */
function buildSnapshotRow({
  userId,
  keyring,
  cacheEnvelope = null,
  queueEnvelope = null,
  migrationArchiveEnvelope = null,
  updatedAt = new Date().toISOString(),
}) {
  validateUserId(userId)
  validateKeyring(keyring)
  validateEnvelope(cacheEnvelope, 'cache')
  validateEnvelope(queueEnvelope, 'sync queue')
  validateEnvelope(migrationArchiveEnvelope, 'migration archive')
  if (typeof updatedAt !== 'string' || !updatedAt) {
    throw new LocalVaultError('Data de atualização do cofre local inválida.')
  }
  return {
    userId,
    schemaVersion: LOCAL_VAULT_SNAPSHOT_VERSION,
    revision: 0,
    keyring,
    cacheEnvelope,
    queueEnvelope,
    migrationArchiveEnvelope,
    updatedAt,
  }
}

/** Creates the first record only if another tab has not initialized this user. */
export async function createLocalVaultSnapshot(snapshot, { indexedDBApi = globalThis.indexedDB } = {}) {
  const row = buildSnapshotRow(snapshot)
  const database = await openDatabase(indexedDBApi)
  await runTransaction(database, 'readwrite', store => store.add(row))
  return row
}

/** Writes a complete snapshot. Use for the initial migration and explicit tooling only. */
export async function writeLocalVaultSnapshot(snapshot, { indexedDBApi = globalThis.indexedDB } = {}) {
  const row = buildSnapshotRow(snapshot)
  const database = await openDatabase(indexedDBApi)
  await runTransaction(database, 'readwrite', store => store.put(row))
  return row
}

/**
 * Merges selected fields inside one IndexedDB readwrite transaction.
 * This prevents stale read/modify/write cycles from replacing untouched envelopes.
 */
export async function patchLocalVaultSnapshot(userId, patch = {}, {
  indexedDBApi = globalThis.indexedDB,
  expectedRevision,
} = {}) {
  validateUserId(userId)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new LocalVaultError('Atualização do cofre local inválida.')
  }
  if (expectedRevision !== undefined && !Number.isSafeInteger(expectedRevision)) {
    throw new LocalVaultError('Revisão esperada do cofre local inválida.')
  }
  const allowed = new Set(['keyring', 'cacheEnvelope', 'queueEnvelope', 'migrationArchiveEnvelope', 'updatedAt'])
  if (Object.keys(patch).some(key => !allowed.has(key))) {
    throw new LocalVaultError('A atualização contém campos não permitidos.')
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'keyring')) validateKeyring(patch.keyring)
  if (Object.prototype.hasOwnProperty.call(patch, 'cacheEnvelope')) validateEnvelope(patch.cacheEnvelope, 'cache')
  if (Object.prototype.hasOwnProperty.call(patch, 'queueEnvelope')) validateEnvelope(patch.queueEnvelope, 'sync queue')
  if (Object.prototype.hasOwnProperty.call(patch, 'migrationArchiveEnvelope')) validateEnvelope(patch.migrationArchiveEnvelope, 'migration archive')

  const database = await openDatabase(indexedDBApi)
  return new Promise((resolve, reject) => {
    let transaction
    let result = null
    let failure = null
    let settled = false

    const abortWith = cause => {
      if (settled || failure) return
      failure = cause instanceof LocalVaultError
        ? cause
        : new LocalVaultError('Não foi possível atualizar o snapshot seguro local.', { cause })
      try { transaction.abort() } catch { /* transaction may already be inactive */ }
    }

    try {
      transaction = database.transaction(LOCAL_VAULT_STORE_NAME, 'readwrite')
      const store = transaction.objectStore(LOCAL_VAULT_STORE_NAME)
      const readRequest = store.get(userId)

      readRequest.onsuccess = () => {
        const current = readRequest.result
        if (!current) {
          abortWith(new LocalVaultError('O cofre local não foi encontrado. A atualização foi interrompida.'))
          return
        }
        const currentRevision = Number.isSafeInteger(current.revision) ? current.revision : 0
        if (expectedRevision !== undefined && currentRevision !== expectedRevision) {
          const conflict = new LocalVaultError(
            'Outra aba alterou os dados locais durante esta gravação. Nenhuma alteração foi sobrescrita; atualize a página para carregar a versão mais recente.',
          )
          conflict.code = 'LOCAL_VAULT_REVISION_CONFLICT'
          abortWith(conflict)
          return
        }
        const next = {
          ...current,
          ...patch,
          userId,
          schemaVersion: LOCAL_VAULT_SNAPSHOT_VERSION,
          revision: currentRevision + 1,
          updatedAt: patch.updatedAt || new Date().toISOString(),
        }
        try {
          validateKeyring(next.keyring)
          validateEnvelope(next.cacheEnvelope, 'cache')
          validateEnvelope(next.queueEnvelope, 'sync queue')
          validateEnvelope(next.migrationArchiveEnvelope, 'migration archive')
          if (typeof next.updatedAt !== 'string' || !next.updatedAt) {
            throw new LocalVaultError('Data de atualização do cofre local inválida.')
          }
        } catch (cause) {
          abortWith(cause)
          return
        }
        const writeRequest = store.put(next)
        writeRequest.onsuccess = () => { result = next }
        writeRequest.onerror = () => abortWith(writeRequest.error)
      }
      readRequest.onerror = () => abortWith(readRequest.error)

      transaction.oncomplete = () => {
        if (settled) return
        settled = true
        if (!result) {
          reject(new LocalVaultError('A atualização do cofre terminou sem confirmar a gravação.'))
          return
        }
        resolve(result)
      }
      transaction.onerror = () => abortWith(transaction.error)
      transaction.onabort = () => {
        if (settled) return
        settled = true
        reject(failure || new LocalVaultError('A atualização do cofre foi cancelada.'))
      }
    } catch (cause) {
      if (!settled) {
        settled = true
        reject(cause instanceof LocalVaultError
          ? cause
          : new LocalVaultError('Não foi possível iniciar a atualização segura local.', { cause }))
      }
    }
  })
}

/**
 * Deletes only the selected user's encrypted snapshot.
 * When expectedRevision is supplied, deletion is compare-and-swap: a newer
 * snapshot written by another tab is never removed by stale cleanup logic.
 */
export async function deleteLocalVaultSnapshot(userId, {
  indexedDBApi = globalThis.indexedDB,
  expectedRevision,
} = {}) {
  validateUserId(userId)
  if (expectedRevision !== undefined && !Number.isSafeInteger(expectedRevision)) {
    throw new LocalVaultError('Revisão esperada do cofre local inválida para exclusão.')
  }

  const database = await openDatabase(indexedDBApi)
  return new Promise((resolve, reject) => {
    let transaction
    let deleted = false
    let failure = null
    let settled = false

    const fail = cause => {
      if (settled) return
      failure = cause instanceof LocalVaultError
        ? cause
        : new LocalVaultError('Não foi possível excluir o snapshot seguro local.', { cause })
      try { transaction.abort() } catch { /* transaction may already be inactive */ }
    }

    try {
      transaction = database.transaction(LOCAL_VAULT_STORE_NAME, 'readwrite')
      const store = transaction.objectStore(LOCAL_VAULT_STORE_NAME)
      const readRequest = store.get(userId)
      readRequest.onsuccess = () => {
        const current = readRequest.result
        if (!current) return
        const currentRevision = Number.isSafeInteger(current.revision) ? current.revision : 0
        if (expectedRevision !== undefined && currentRevision !== expectedRevision) return
        const deleteRequest = store.delete(userId)
        deleteRequest.onsuccess = () => { deleted = true }
        deleteRequest.onerror = () => fail(deleteRequest.error)
      }
      readRequest.onerror = () => fail(readRequest.error)
      transaction.oncomplete = () => {
        if (settled) return
        settled = true
        resolve(deleted)
      }
      transaction.onerror = () => fail(transaction.error)
      transaction.onabort = () => {
        if (settled) return
        settled = true
        reject(failure || new LocalVaultError('A exclusão do snapshot seguro foi cancelada.'))
      }
    } catch (cause) {
      if (!settled) {
        settled = true
        reject(cause instanceof LocalVaultError
          ? cause
          : new LocalVaultError('Não foi possível iniciar a exclusão segura local.', { cause }))
      }
    }
  })
}

/** Closes the cached IndexedDB connection; useful for logout and tests. */
export async function closeLocalVaultDatabase({ indexedDBApi = globalThis.indexedDB } = {}) {
  if (!indexedDBApi || typeof indexedDBApi.open !== 'function') return false
  const pending = connections.get(indexedDBApi)
  if (!pending) return false
  connections.delete(indexedDBApi)
  try {
    const database = await pending
    database.close()
    return true
  } catch {
    return false
  }
}
