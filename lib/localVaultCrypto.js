const FORMAT = 'contabilidade-pj-local-vault'
const VERSION = 1
const ALGORITHM = 'AES-GCM-256'
const PBKDF2_KDF = 'PBKDF2'
const PBKDF2_HASH = 'SHA-256'
const ARGON2ID_KDF = 'Argon2id'
const ARGON2ID_VARIANT = '1.3'
export const LOCAL_VAULT_MIN_ITERATIONS = 600_000
export const LOCAL_VAULT_MAX_ITERATIONS = 2_000_000
export const LOCAL_VAULT_ARGON2ID_MEMORY_KIB = 47_104
export const LOCAL_VAULT_ARGON2ID_ITERATIONS = 1
export const LOCAL_VAULT_ARGON2ID_PARALLELISM = 1

const ARGON2ID_WORKER_URL = '/local-vault-kdf.worker.js'
const ARGON2ID_WORKER_TIMEOUT_MS = 30_000

const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BITS = 128
const MAX_PASSPHRASE_BYTES = 1024
const RECORD_TYPES = new Set(['cache', 'sync-queue', 'migration-archive', 'key-wrap-passphrase', 'key-wrap-recovery'])
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class LocalVaultError extends Error {
  constructor(message, options) {
    super(message, options)
    this.name = 'LocalVaultError'
  }
}

export class LocalVaultUnlockError extends LocalVaultError {
  constructor() {
    super('Não foi possível desbloquear os dados locais. Verifique a senha ou a integridade do cache.')
    this.name = 'LocalVaultUnlockError'
  }
}

function cryptoApi() {
  const api = globalThis.crypto
  if (!api?.subtle || typeof api.getRandomValues !== 'function') {
    throw new LocalVaultError('Web Crypto não está disponível neste navegador ou contexto seguro.')
  }
  return api
}

function randomBytes(length) {
  return cryptoApi().getRandomValues(new Uint8Array(length))
}

function toBase64(bytes) {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

function fromBase64(value) {
  if (typeof value !== 'string' || !value || value.length > 100_000_000) {
    throw new LocalVaultError('Envelope local inválido.')
  }

  try {
    const binary = atob(value)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }
    return bytes
  } catch {
    throw new LocalVaultError('Envelope local inválido.')
  }
}

function validateIterations(iterations) {
  if (
    !Number.isSafeInteger(iterations)
    || iterations < LOCAL_VAULT_MIN_ITERATIONS
    || iterations > LOCAL_VAULT_MAX_ITERATIONS
  ) {
    throw new LocalVaultError(
      `O custo PBKDF2 precisa estar entre ${LOCAL_VAULT_MIN_ITERATIONS} e ${LOCAL_VAULT_MAX_ITERATIONS} iterações.`,
    )
  }
}

function validateDescriptor(descriptor) {
  if (!descriptor || descriptor.version !== VERSION) {
    throw new LocalVaultError('Parâmetros do cofre local incompatíveis ou inválidos.')
  }

  if (typeof descriptor.salt !== 'string' || descriptor.salt.length !== 24) {
    throw new LocalVaultError('Salt do cofre local inválido.')
  }

  const salt = fromBase64(descriptor.salt)
  if (salt.length !== SALT_BYTES) {
    salt.fill(0)
    throw new LocalVaultError('Salt do cofre local inválido.')
  }

  if (descriptor.kdf === PBKDF2_KDF) {
    if (descriptor.hash !== PBKDF2_HASH) {
      salt.fill(0)
      throw new LocalVaultError('Parâmetros PBKDF2 do cofre local incompatíveis.')
    }
    try {
      validateIterations(descriptor.iterations)
    } catch (error) {
      salt.fill(0)
      throw error
    }
    return { kdf: PBKDF2_KDF, salt }
  }

  if (descriptor.kdf === ARGON2ID_KDF) {
    const validProfile = (
      descriptor.variant === ARGON2ID_VARIANT
      && descriptor.memoryKiB === LOCAL_VAULT_ARGON2ID_MEMORY_KIB
      && descriptor.iterations === LOCAL_VAULT_ARGON2ID_ITERATIONS
      && descriptor.parallelism === LOCAL_VAULT_ARGON2ID_PARALLELISM
    )
    if (!validProfile) {
      salt.fill(0)
      throw new LocalVaultError('Perfil Argon2id não permitido ou incompatível com este cofre.')
    }
    return { kdf: ARGON2ID_KDF, salt }
  }

  salt.fill(0)
  throw new LocalVaultError('Algoritmo KDF do cofre local não suportado.')
}

function validatePassphrase(passphrase) {
  if (typeof passphrase !== 'string') {
    throw new LocalVaultError('A senha do cofre local é obrigatória.')
  }

  const encoded = encoder.encode(passphrase)
  if (passphrase.trim().length < 12 || encoded.length > MAX_PASSPHRASE_BYTES) {
    throw new LocalVaultError('Use uma frase-senha local com pelo menos 12 caracteres.')
  }
  return encoded
}

function validateContext(userId, recordType) {
  if (typeof userId !== 'string' || userId.trim().length === 0 || userId.length > 256) {
    throw new LocalVaultError('Identificador da conta inválido para o cofre local.')
  }

  if (!RECORD_TYPES.has(recordType)) {
    throw new LocalVaultError('Tipo de registro local não permitido.')
  }

  return encoder.encode(JSON.stringify({
    format: FORMAT,
    version: VERSION,
    userId,
    recordType,
  }))
}

function validateKey(key) {
  if (
    !key
    || key.type !== 'secret'
    || key.algorithm?.name !== 'AES-GCM'
    || key.extractable !== false
    || !key.usages?.includes('encrypt')
    || !key.usages?.includes('decrypt')
  ) {
    throw new LocalVaultError('A chave do cofre local é inválida ou permite extração.')
  }
}

/**
 * Creates non-secret KDF metadata for one browser/device vault.
 * Keep this descriptor separately from the encrypted financial records.
 * It is safe to persist the salt and work factor; never persist the passphrase.
 */
export function createLocalVaultKeyDescriptor({
  kdf = ARGON2ID_KDF,
  iterations,
  memoryKiB = LOCAL_VAULT_ARGON2ID_MEMORY_KIB,
  parallelism = LOCAL_VAULT_ARGON2ID_PARALLELISM,
} = {}) {
  if (kdf === PBKDF2_KDF) {
    const pbkdf2Iterations = iterations ?? LOCAL_VAULT_MIN_ITERATIONS
    validateIterations(pbkdf2Iterations)
    return {
      version: VERSION,
      kdf: PBKDF2_KDF,
      hash: PBKDF2_HASH,
      iterations: pbkdf2Iterations,
      salt: toBase64(randomBytes(SALT_BYTES)),
    }
  }

  if (kdf === ARGON2ID_KDF) {
    const argonIterations = iterations ?? LOCAL_VAULT_ARGON2ID_ITERATIONS
    if (
      memoryKiB !== LOCAL_VAULT_ARGON2ID_MEMORY_KIB
      || argonIterations !== LOCAL_VAULT_ARGON2ID_ITERATIONS
      || parallelism !== LOCAL_VAULT_ARGON2ID_PARALLELISM
    ) {
      throw new LocalVaultError('Somente o perfil Argon2id validado de 46 MiB / t=1 / p=1 está habilitado.')
    }
    return {
      version: VERSION,
      kdf: ARGON2ID_KDF,
      variant: ARGON2ID_VARIANT,
      memoryKiB,
      iterations: argonIterations,
      parallelism,
      salt: toBase64(randomBytes(SALT_BYTES)),
    }
  }

  throw new LocalVaultError('Algoritmo KDF do cofre local não suportado.')
}

/**
 * Derives a non-extractable AES-GCM key. Argon2id runs in a dedicated Worker;
 * PBKDF2 remains supported only for reading legacy v1 descriptors.
 * The caller must keep the resulting CryptoKey in memory only.
 */
async function deriveArgon2idWithWorker(passphrase, salt, descriptor) {
  if (typeof Worker !== 'function') {
    throw new LocalVaultError('Web Worker indisponível; não é possível derivar a chave Argon2id com segurança.')
  }

  let worker
  try {
    worker = new Worker(ARGON2ID_WORKER_URL)
  } catch (error) {
    throw new LocalVaultError('Não foi possível iniciar o Worker Argon2id.', { cause: error })
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.terminate()
      callback(value)
    }

    const timer = setTimeout(() => {
      finish(
        reject,
        new LocalVaultError('A derivação Argon2id excedeu o tempo limite do dispositivo.'),
      )
    }, ARGON2ID_WORKER_TIMEOUT_MS)

    worker.onmessage = event => {
      const message = event.data
      if (!message || message.type !== 'derived' || message.ok !== true) {
        const code = typeof message?.code === 'string'
          && /^[A-Z0-9_]{3,48}$/.test(message.code)
          ? message.code
          : 'WORKER_DERIVATION_FAILED'
        const errorName = typeof message?.errorName === 'string'
          && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(message.errorName)
          ? message.errorName
          : 'Error'
        const descriptions = {
          VALIDATE_PARAMETERS: 'Os parâmetros de segurança do cofre foram rejeitados.',
          LOAD_WASM_BUNDLE: 'O Safari não conseguiu carregar o módulo Argon2id. Atualize a página e tente novamente.',
          WASM_EXPORT_MISSING: 'O módulo Argon2id foi carregado, mas a função criptográfica não ficou disponível.',
          ARGON2_MEMORY_AND_EXECUTION: errorName === 'RangeError'
            ? 'O Safari não conseguiu reservar a memória necessária para proteger o cofre.'
            : 'O Safari falhou ao executar a derivação Argon2id.',
          INVALID_DERIVED_OUTPUT: 'O módulo Argon2id retornou um resultado inválido.',
          TRANSFER_RESULT: 'O Safari não conseguiu devolver o resultado criptográfico do Worker.',
        }
        const description = descriptions[code] || 'Falha na derivação Argon2id do cofre local.'
        finish(reject, new LocalVaultError(
          `${description} [${code}/${errorName}]`,
        ))
        return
      }

      if (!(message.keyBuffer instanceof ArrayBuffer) || message.keyBuffer.byteLength !== 32) {
        finish(reject, new LocalVaultError('O Worker Argon2id retornou uma chave inválida.'))
        return
      }

      finish(resolve, new Uint8Array(message.keyBuffer))
    }

    worker.onerror = event => {
      event.preventDefault?.()
      finish(reject, new LocalVaultError('O Worker Argon2id falhou durante a derivação.'))
    }

    worker.onmessageerror = () => {
      finish(reject, new LocalVaultError('A resposta do Worker Argon2id não pôde ser lida.'))
    }

    try {
      const transferredSalt = salt.slice()
      worker.postMessage({
        type: 'derive',
        passphrase,
        saltBuffer: transferredSalt.buffer,
        memoryKiB: descriptor.memoryKiB,
        iterations: descriptor.iterations,
        parallelism: descriptor.parallelism,
      }, [transferredSalt.buffer])
    } catch (error) {
      finish(reject, new LocalVaultError('Não foi possível enviar os parâmetros ao Worker Argon2id.', { cause: error }))
    }
  })
}

export async function deriveLocalVaultKey(passphrase, descriptor) {
  const passwordBytes = validatePassphrase(passphrase)
  let validated

  try {
    validated = validateDescriptor(descriptor)
    const api = cryptoApi()
    if (validated.kdf === PBKDF2_KDF) {
      const material = await api.subtle.importKey(
        'raw',
        passwordBytes,
        { name: PBKDF2_KDF },
        false,
        ['deriveKey'],
      )

      return await api.subtle.deriveKey(
        {
          name: PBKDF2_KDF,
          salt: validated.salt,
          iterations: descriptor.iterations,
          hash: PBKDF2_HASH,
        },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      )
    }

    const derivedBytes = await deriveArgon2idWithWorker(passphrase, validated.salt, descriptor)
    try {
      return await api.subtle.importKey(
        'raw',
        derivedBytes,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt'],
      )
    } finally {
      derivedBytes.fill(0)
    }
  } finally {
    passwordBytes.fill(0)
    validated?.salt?.fill(0)
  }
}

/**
 * Encrypts a JSON-compatible snapshot. Cache and sync queue use distinct AAD,
 * so ciphertext cannot be moved between users or record types successfully.
 * A new 96-bit IV is generated for every encryption.
 */
export async function encryptLocalVaultPayload({
  payload,
  key,
  userId,
  recordType,
}) {
  validateKey(key)
  const additionalData = validateContext(userId, recordType)

  let serialized
  try {
    serialized = JSON.stringify(payload)
  } catch {
    throw new LocalVaultError('O conteúdo local não pode ser serializado.')
  }

  if (typeof serialized !== 'string') {
    throw new LocalVaultError('O conteúdo local precisa ser um valor JSON válido.')
  }

  const iv = randomBytes(IV_BYTES)
  const plaintextBytes = encoder.encode(serialized)
  let ciphertext

  try {
    ciphertext = await cryptoApi().subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData,
        tagLength: TAG_BITS,
      },
      key,
      plaintextBytes,
    )
  } finally {
    // Best effort: overwrite the mutable byte buffer after Web Crypto settles.
    // The immutable JavaScript string in "serialized" cannot be explicitly wiped.
    plaintextBytes.fill(0)
  }

  return {
    format: FORMAT,
    version: VERSION,
    algorithm: ALGORITHM,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  }
}

/**
 * Decrypts a cache/queue envelope. Wrong passphrases, tampering, wrong account
 * and wrong record type fail closed with the same user-safe error.
 */
export async function decryptLocalVaultPayload({
  envelope,
  key,
  userId,
  recordType,
}) {
  validateKey(key)
  const additionalData = validateContext(userId, recordType)

  if (
    !envelope
    || envelope.format !== FORMAT
    || envelope.version !== VERSION
    || envelope.algorithm !== ALGORITHM
  ) {
    throw new LocalVaultError('Formato do cofre local não reconhecido.')
  }

  const iv = fromBase64(envelope.iv)
  const ciphertext = fromBase64(envelope.ciphertext)
  if (iv.length !== IV_BYTES || ciphertext.length < 16) {
    throw new LocalVaultUnlockError()
  }

  let plaintextBytes

  try {
    const plaintext = await cryptoApi().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData,
        tagLength: TAG_BITS,
      },
      key,
      ciphertext,
    )
    plaintextBytes = new Uint8Array(plaintext)
    return JSON.parse(decoder.decode(plaintextBytes))
  } catch {
    throw new LocalVaultUnlockError()
  } finally {
    // JavaScript cannot guarantee physical memory erasure, but release this
    // mutable plaintext buffer as soon as decoding/parsing has completed.
    plaintextBytes?.fill(0)
  }
}


function assertKeyring(keyring) {
  if (
    !keyring
    || keyring.format !== 'contabilidade-pj-local-vault-keyring'
    || keyring.version !== VERSION
    || !keyring.kdfDescriptor
    || !keyring.passphraseWrappedKey
    || !keyring.recoveryWrappedKey
  ) {
    throw new LocalVaultError('Configuração de recuperação do cofre local inválida.')
  }
}

async function wrapDataKeyBytes(rawKey, wrappingKey, userId, recordType) {
  validateKey(wrappingKey)
  const additionalData = validateContext(userId, recordType)
  const iv = randomBytes(IV_BYTES)
  const ciphertext = await cryptoApi().subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData, tagLength: TAG_BITS },
    wrappingKey,
    rawKey,
  )

  return {
    version: VERSION,
    algorithm: ALGORITHM,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  }
}

async function unwrapDataKeyBytes(envelope, wrappingKey, userId, recordType) {
  validateKey(wrappingKey)
  const additionalData = validateContext(userId, recordType)

  if (!envelope || envelope.version !== VERSION || envelope.algorithm !== ALGORITHM) {
    throw new LocalVaultUnlockError()
  }

  const iv = fromBase64(envelope.iv)
  const ciphertext = fromBase64(envelope.ciphertext)
  if (iv.length !== IV_BYTES || ciphertext.length !== 48) {
    throw new LocalVaultUnlockError()
  }

  let bytes

  try {
    const plaintext = await cryptoApi().subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData, tagLength: TAG_BITS },
      wrappingKey,
      ciphertext,
    )
    bytes = new Uint8Array(plaintext)
    if (bytes.length !== 32) throw new LocalVaultUnlockError()
    return bytes
  } catch {
    bytes?.fill(0)
    throw new LocalVaultUnlockError()
  }
}

async function importDataKey(rawKey) {
  if (!(rawKey instanceof Uint8Array) || rawKey.length !== 32) {
    throw new LocalVaultError('Chave de dados do cofre local inválida.')
  }

  return cryptoApi().subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function unlockDataKeyBytesWithPassphrase(keyring, userId, passphrase) {
  assertKeyring(keyring)
  const wrappingKey = await deriveLocalVaultKey(passphrase, keyring.kdfDescriptor)
  return unwrapDataKeyBytes(
    keyring.passphraseWrappedKey,
    wrappingKey,
    userId,
    'key-wrap-passphrase',
  )
}

async function unlockDataKeyBytesWithRecoveryKey(keyring, userId, recoveryKey) {
  assertKeyring(keyring)
  const recoveryBytes = fromBase64(recoveryKey)

  try {
    if (recoveryBytes.length !== 32) throw new LocalVaultUnlockError()
    const wrappingKey = await importDataKey(recoveryBytes)
    return await unwrapDataKeyBytes(
      keyring.recoveryWrappedKey,
      wrappingKey,
      userId,
      'key-wrap-recovery',
    )
  } finally {
    recoveryBytes.fill(0)
  }
}

/**
 * Creates a random device-local data encryption key (DEK), wrapped by both
 * the local passphrase and an independent 256-bit recovery key. Only the
 * wrapped DEK metadata belongs in browser storage. The recovery key is
 * returned once to the caller for explicit export/confirmation.
 */
export async function createLocalVaultKeyring(
  passphrase,
  userId,
  {
    kdf = ARGON2ID_KDF,
    iterations,
    memoryKiB = LOCAL_VAULT_ARGON2ID_MEMORY_KIB,
    parallelism = LOCAL_VAULT_ARGON2ID_PARALLELISM,
  } = {},
) {
  validateContext(userId, 'cache')
  const kdfDescriptor = createLocalVaultKeyDescriptor({
    kdf,
    iterations,
    memoryKiB,
    parallelism,
  })
  const passphraseWrappingKey = await deriveLocalVaultKey(passphrase, kdfDescriptor)
  const dataKeyBytes = randomBytes(32)
  const recoveryKeyBytes = randomBytes(32)

  try {
    const recoveryWrappingKey = await importDataKey(recoveryKeyBytes)
    const [passphraseWrappedKey, recoveryWrappedKey] = await Promise.all([
      wrapDataKeyBytes(dataKeyBytes, passphraseWrappingKey, userId, 'key-wrap-passphrase'),
      wrapDataKeyBytes(dataKeyBytes, recoveryWrappingKey, userId, 'key-wrap-recovery'),
    ])

    const keyring = {
      format: 'contabilidade-pj-local-vault-keyring',
      version: VERSION,
      kdfDescriptor,
      passphraseWrappedKey,
      recoveryWrappedKey,
    }

    return {
      keyring,
      dataKey: await importDataKey(dataKeyBytes),
      recoveryKey: toBase64(recoveryKeyBytes),
    }
  } finally {
    dataKeyBytes.fill(0)
    recoveryKeyBytes.fill(0)
  }
}

/** Opens the non-extractable DEK with the local passphrase. */
export async function unlockLocalVaultKeyringWithPassphrase({
  keyring,
  userId,
  passphrase,
}) {
  const rawKey = await unlockDataKeyBytesWithPassphrase(keyring, userId, passphrase)
  try {
    return await importDataKey(rawKey)
  } finally {
    rawKey.fill(0)
  }
}

/**
 * Recovers the existing DEK with the independent recovery key and wraps it
 * with a new local passphrase. Existing cache and queue ciphertext remain intact.
 */
export async function rewrapLocalVaultPassphraseWithRecoveryKey({
  keyring,
  userId,
  recoveryKey,
  newPassphrase,
  kdf = ARGON2ID_KDF,
  iterations,
  memoryKiB = LOCAL_VAULT_ARGON2ID_MEMORY_KIB,
  parallelism = LOCAL_VAULT_ARGON2ID_PARALLELISM,
}) {
  const rawKey = await unlockDataKeyBytesWithRecoveryKey(keyring, userId, recoveryKey)

  try {
    const nextDescriptor = createLocalVaultKeyDescriptor({
      kdf,
      iterations,
      memoryKiB,
      parallelism,
    })
    const nextWrappingKey = await deriveLocalVaultKey(newPassphrase, nextDescriptor)
    const nextWrappedKey = await wrapDataKeyBytes(
      rawKey,
      nextWrappingKey,
      userId,
      'key-wrap-passphrase',
    )
    const dataKey = await importDataKey(rawKey)

    return {
      keyring: {
        ...keyring,
        kdfDescriptor: nextDescriptor,
        passphraseWrappedKey: nextWrappedKey,
        recoveryWrappedKey: keyring.recoveryWrappedKey,
      },
      dataKey,
    }
  } finally {
    rawKey.fill(0)
  }
}

/** Opens the DEK with the independent 256-bit recovery key. */
export async function unlockLocalVaultKeyringWithRecoveryKey({
  keyring,
  userId,
  recoveryKey,
}) {
  const rawKey = await unlockDataKeyBytesWithRecoveryKey(keyring, userId, recoveryKey)
  try {
    return await importDataKey(rawKey)
  } finally {
    rawKey.fill(0)
  }
}

/**
 * Re-wraps the existing DEK with a new local passphrase. The recovery wrapper
 * remains unchanged, so existing cache/queue ciphertext does not need rekeying.
 * The returned keyring must be committed atomically by the caller.
 */
export async function rewrapLocalVaultPassphrase({
  keyring,
  userId,
  currentPassphrase,
  newPassphrase,
  kdf = ARGON2ID_KDF,
  iterations,
  memoryKiB = LOCAL_VAULT_ARGON2ID_MEMORY_KIB,
  parallelism = LOCAL_VAULT_ARGON2ID_PARALLELISM,
}) {
  const rawKey = await unlockDataKeyBytesWithPassphrase(
    keyring,
    userId,
    currentPassphrase,
  )

  try {
    const nextDescriptor = createLocalVaultKeyDescriptor({
      kdf,
      iterations,
      memoryKiB,
      parallelism,
    })
    const nextWrappingKey = await deriveLocalVaultKey(newPassphrase, nextDescriptor)
    const nextWrappedKey = await wrapDataKeyBytes(
      rawKey,
      nextWrappingKey,
      userId,
      'key-wrap-passphrase',
    )

    return {
      ...keyring,
      kdfDescriptor: nextDescriptor,
      passphraseWrappedKey: nextWrappedKey,
      recoveryWrappedKey: keyring.recoveryWrappedKey,
    }
  } finally {
    rawKey.fill(0)
  }
}
