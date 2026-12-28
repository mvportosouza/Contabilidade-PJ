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
export async function writeLocalVaultSnapshot({
  userId,
  keyring,
  cacheEnvelope = null,
  queueEnvelope = null,
  updatedAt = new Date().toISOString(),
}, { indexedDBApi = globalThis.indexedDB } = {}) {
  validateUserId(userId)
  validateKeyring(keyring)
  validateEnvelope(cacheEnvelope, 'cache')
  validateEnvelope(queueEnvelope, 'sync queue')
  if (typeof updatedAt !== 'string' || !updatedAt) {
    throw new LocalVaultError('Data de atualização do cofre local inválida.')
  }

  const row = {
    userId,
    schemaVersion: LOCAL_VAULT_SNAPSHOT_VERSION,
    keyring,
    cacheEnvelope,
    queueEnvelope,
    updatedAt,
  }
  const database = await openDatabase(indexedDBApi)
  await runTransaction(database, 'readwrite', store => store.put(row))
  return row
}

/** Deletes only the selected user's encrypted snapshot. */
export async function deleteLocalVaultSnapshot(userId, { indexedDBApi = globalThis.indexedDB } = {}) {
  validateUserId(userId)
  const database = await openDatabase(indexedDBApi)
  await runTransaction(database, 'readwrite', store => store.delete(userId))
  return true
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
