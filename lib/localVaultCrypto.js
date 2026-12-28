const FORMAT = 'contabilidade-pj-local-vault'
const VERSION = 1
const ALGORITHM = 'AES-GCM-256'
const KDF = 'PBKDF2'
const KDF_HASH = 'SHA-256'
export const LOCAL_VAULT_MIN_ITERATIONS = 600_000
export const LOCAL_VAULT_MAX_ITERATIONS = 2_000_000

const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BITS = 128
const MAX_PASSPHRASE_BYTES = 1024
const RECORD_TYPES = new Set(['cache', 'sync-queue'])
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
  if (
    !descriptor
    || descriptor.version !== VERSION
    || descriptor.kdf !== KDF
    || descriptor.hash !== KDF_HASH
  ) {
    throw new LocalVaultError('Parâmetros do cofre local incompatíveis ou inválidos.')
  }

  validateIterations(descriptor.iterations)
  const salt = fromBase64(descriptor.salt)
  if (salt.length !== SALT_BYTES) {
    throw new LocalVaultError('Salt do cofre local inválido.')
  }

  return salt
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
    || !key.usages?.includes('encrypt')
    || !key.usages?.includes('decrypt')
  ) {
    throw new LocalVaultError('Chave do cofre local inválida.')
  }
}

/**
 * Creates non-secret KDF metadata for one browser/device vault.
 * Keep this descriptor separately from the encrypted financial records.
 * It is safe to persist the salt and work factor; never persist the passphrase.
 */
export function createLocalVaultKeyDescriptor({
  iterations = LOCAL_VAULT_MIN_ITERATIONS,
} = {}) {
  validateIterations(iterations)

  return {
    version: VERSION,
    kdf: KDF,
    hash: KDF_HASH,
    iterations,
    salt: toBase64(randomBytes(SALT_BYTES)),
  }
}

/**
 * Derives a non-extractable AES-GCM key. The caller must keep it in memory
 * only and must not persist the passphrase or CryptoKey in browser storage.
 */
export async function deriveLocalVaultKey(passphrase, descriptor) {
  const passwordBytes = validatePassphrase(passphrase)
  const salt = validateDescriptor(descriptor)
  const api = cryptoApi()

  const material = await api.subtle.importKey(
    'raw',
    passwordBytes,
    { name: KDF },
    false,
    ['deriveKey'],
  )

  return api.subtle.deriveKey(
    {
      name: KDF,
      salt,
      iterations: descriptor.iterations,
      hash: KDF_HASH,
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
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
  const ciphertext = await cryptoApi().subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData,
      tagLength: TAG_BITS,
    },
    key,
    encoder.encode(serialized),
  )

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
    return JSON.parse(decoder.decode(plaintext))
  } catch {
    throw new LocalVaultUnlockError()
  }
}
