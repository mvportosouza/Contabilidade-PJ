import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createLocalVaultKeyDescriptor,
  createLocalVaultKeyring,
  unlockLocalVaultKeyringWithPassphrase,
  unlockLocalVaultKeyringWithRecoveryKey,
  rewrapLocalVaultPassphrase,
  rewrapLocalVaultPassphraseWithRecoveryKey,
  decryptLocalVaultPayload,
  deriveLocalVaultKey,
  encryptLocalVaultPayload,
  LocalVaultError,
  LocalVaultUnlockError,
  LOCAL_VAULT_MIN_ITERATIONS,
} from '../../lib/localVaultCrypto'

class Argon2idWorkerMock {
  constructor(url) {
    if (url !== '/local-vault-kdf.worker.js') throw new Error('Unexpected Worker URL')
    this.onmessage = null
    this.onerror = null
    this.terminated = false
  }

  postMessage(message) {
    queueMicrotask(async () => {
      if (Argon2idWorkerMock.failNext) {
        Argon2idWorkerMock.failNext = false
        this.onmessage?.({
          data: {
            type: 'derived',
            ok: false,
            code: 'ARGON2_MEMORY_AND_EXECUTION',
            errorName: 'RangeError',
          },
        })
        return
      }

      try {
        const password = new TextEncoder().encode(message.passphrase)
        const salt = new Uint8Array(message.saltBuffer)
        const material = new Uint8Array(password.length + salt.length + 8)
        material.set(password, 0)
        material.set(salt, password.length)
        const view = new DataView(material.buffer)
        view.setUint32(material.length - 8, message.memoryKiB, false)
        view.setUint32(material.length - 4, message.iterations, false)
        const keyBuffer = await crypto.subtle.digest('SHA-256', material)
        password.fill(0)
        salt.fill(0)
        material.fill(0)
        this.onmessage?.({ data: { type: 'derived', ok: true, keyBuffer } })
      } catch (error) {
        this.onerror?.({ message: error?.message || 'Mock Worker failed' })
      }
    })
  }

  terminate() {
    this.terminated = true
  }

  static failNext = false
}

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222'
const PASSPHRASE = 'Cofre local seguro para este dispositivo 2026'
const PAYLOAD = {
  pj_tx2: [
    {
      id: 'vault-sample-01',
      tipo: 'receita',
      valor: 1234.56,
      descricao: 'Clínica São João — honorário sintético',
      data: '2026-12-28',
    },
  ],
  pj_pl: { '2026-12': 8500 },
  pj_empresa: { razaoSocial: 'Empresa de teste', cnpj: '00.000.000/0000-00' },
}

describe('protótipo criptográfico do cofre local (sem integração ao storage)', () => {
  let descriptor
  let key
  let wrongKey
  let cacheEnvelope
  let queueEnvelope

  beforeAll(async () => {
    descriptor = createLocalVaultKeyDescriptor({ kdf: 'PBKDF2' })
    key = await deriveLocalVaultKey(PASSPHRASE, descriptor)
    wrongKey = await deriveLocalVaultKey('Outra senha local que não corresponde', descriptor)
    cacheEnvelope = await encryptLocalVaultPayload({
      payload: PAYLOAD,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    queueEnvelope = await encryptLocalVaultPayload({
      payload: { state: PAYLOAD, baseUpdatedAt: '2026-12-27T10:00:00.000Z' },
      key,
      userId: USER_ID,
      recordType: 'sync-queue',
    })
  })

  it('gera metadados KDF com salt aleatório e custo mínimo documentado', () => {
    const otherDescriptor = createLocalVaultKeyDescriptor({ kdf: 'PBKDF2' })
    expect(descriptor.kdf).toBe('PBKDF2')
    expect(descriptor.hash).toBe('SHA-256')
    expect(descriptor.iterations).toBe(LOCAL_VAULT_MIN_ITERATIONS)
    expect(descriptor.salt).not.toBe(otherDescriptor.salt)
  })

  it('faz round-trip de dados financeiros e caracteres acentuados', async () => {
    const restored = await decryptLocalVaultPayload({
      envelope: cacheEnvelope,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    expect(restored).toEqual(PAYLOAD)
  })

  it('zera o buffer de texto claro após criptografar com sucesso', async () => {
    let plaintextBuffer
    const originalEncrypt = globalThis.crypto.subtle.encrypt.bind(globalThis.crypto.subtle)
    const spy = vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementation((...args) => {
      plaintextBuffer = args[2]
      return originalEncrypt(...args)
    })

    try {
      await encryptLocalVaultPayload({
        payload: PAYLOAD,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })
    } finally {
      spy.mockRestore()
    }

    expect(plaintextBuffer).toBeInstanceOf(Uint8Array)
    expect(plaintextBuffer.every((byte) => byte === 0)).toBe(true)
  })

  it('zera o buffer de texto claro mesmo quando a criptografia falha', async () => {
    let plaintextBuffer
    const spy = vi.spyOn(globalThis.crypto.subtle, 'encrypt').mockImplementation((...args) => {
      plaintextBuffer = args[2]
      return Promise.reject(new Error('Falha sintética de Web Crypto'))
    })

    try {
      await expect(encryptLocalVaultPayload({
        payload: PAYLOAD,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })).rejects.toThrow('Falha sintética de Web Crypto')
    } finally {
      spy.mockRestore()
    }

    expect(plaintextBuffer).toBeInstanceOf(Uint8Array)
    expect(plaintextBuffer.every((byte) => byte === 0)).toBe(true)
  })

  it('não deixa conteúdo financeiro legível no envelope', () => {
    const serialized = JSON.stringify(cacheEnvelope)
    expect(serialized).not.toContain('Clínica São João')
    expect(serialized).not.toContain('1234.56')
    expect(serialized).not.toContain('00.000.000/0000-00')
  })

  it('zera o buffer descriptografado após interpretar o snapshot', async () => {
    const plaintextBuffer = new TextEncoder().encode(JSON.stringify(PAYLOAD)).buffer
    const spy = vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockResolvedValue(plaintextBuffer)

    try {
      await expect(decryptLocalVaultPayload({
        envelope: cacheEnvelope,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })).resolves.toEqual(PAYLOAD)
    } finally {
      spy.mockRestore()
    }

    expect(new Uint8Array(plaintextBuffer).every((byte) => byte === 0)).toBe(true)
  })

  it('zera o buffer descriptografado quando o JSON é inválido', async () => {
    const plaintextBuffer = new TextEncoder().encode('{invalid json').buffer
    const spy = vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockResolvedValue(plaintextBuffer)

    try {
      await expect(decryptLocalVaultPayload({
        envelope: cacheEnvelope,
        key,
        userId: USER_ID,
        recordType: 'cache',
      })).rejects.toBeInstanceOf(LocalVaultUnlockError)
    } finally {
      spy.mockRestore()
    }

    expect(new Uint8Array(plaintextBuffer).every((byte) => byte === 0)).toBe(true)
  })

  it('gera IV independente a cada gravação com a mesma chave', async () => {
    const first = await encryptLocalVaultPayload({
      payload: PAYLOAD,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    const second = await encryptLocalVaultPayload({
      payload: PAYLOAD,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })
    expect(first.iv).not.toBe(second.iv)
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it('usa contexto autenticado distinto para cache e fila de sincronização', async () => {
    await expect(decryptLocalVaultPayload({
      envelope: cacheEnvelope,
      key,
      userId: USER_ID,
      recordType: 'sync-queue',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)

    const restoredQueue = await decryptLocalVaultPayload({
      envelope: queueEnvelope,
      key,
      userId: USER_ID,
      recordType: 'sync-queue',
    })
    expect(restoredQueue.state).toEqual(PAYLOAD)
  })

  it('não permite abrir um envelope com a chave de outra senha', async () => {
    await expect(decryptLocalVaultPayload({
      envelope: cacheEnvelope,
      key: wrongKey,
      userId: USER_ID,
      recordType: 'cache',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })

  it('não permite trocar o envelope entre contas', async () => {
    await expect(decryptLocalVaultPayload({
      envelope: cacheEnvelope,
      key,
      userId: OTHER_USER_ID,
      recordType: 'cache',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })

  it('falha fechado quando ciphertext foi adulterado ou truncado', async () => {
    const tampered = {
      ...cacheEnvelope,
      ciphertext: cacheEnvelope.ciphertext.slice(0, -8) + 'AAAAAAAA',
    }
    await expect(decryptLocalVaultPayload({
      envelope: tampered,
      key,
      userId: USER_ID,
      recordType: 'cache',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })

  it('rejeita custo PBKDF2 abaixo do mínimo antes de derivar uma chave', () => {
    expect(() => createLocalVaultKeyDescriptor({ kdf: 'PBKDF2', iterations: 1000 })).toThrow(LocalVaultError)
  })

  it('rejeita conteúdo de fila/cache com tipos não previstos', async () => {
    await expect(encryptLocalVaultPayload({
      payload: PAYLOAD,
      key,
      userId: USER_ID,
      recordType: 'localStorage',
    })).rejects.toBeInstanceOf(LocalVaultError)
  })
})


describe('protótipo de keyring e recuperação independente', () => {
  beforeAll(() => {
    vi.stubGlobal('Worker', Argon2idWorkerMock)
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  const userId = '33333333-3333-4333-8333-333333333333'
  const passphrase = 'Frase local forte para o cofre 2026'
  const nextPassphrase = 'Nova frase local forte para o cofre 2026'
  const payload = {
    transactions: [{ id: 'keyring-test', value: 9876.54, description: 'Lançamento sintético protegido' }],
  }

  it('seleciona Argon2id 46 MiB / t=1 / p=1 como KDF padrão', () => {
    const descriptor = createLocalVaultKeyDescriptor()
    expect(descriptor.kdf).toBe('Argon2id')
    expect(descriptor.variant).toBe('1.3')
    expect(descriptor.memoryKiB).toBe(47_104)
    expect(descriptor.iterations).toBe(1)
    expect(descriptor.parallelism).toBe(1)
    expect(descriptor.salt).not.toBe(createLocalVaultKeyDescriptor().salt)
    expect(() => createLocalVaultKeyDescriptor({ memoryKiB: 19_456, iterations: 2 }))
      .toThrow(LocalVaultError)
  })

  it('falha fechado sem Worker e não faz downgrade silencioso', async () => {
    const descriptor = createLocalVaultKeyDescriptor()
    vi.stubGlobal('Worker', undefined)
    await expect(deriveLocalVaultKey(passphrase, descriptor)).rejects.toBeInstanceOf(LocalVaultError)
    vi.stubGlobal('Worker', Argon2idWorkerMock)
  })

  it('expõe diagnóstico seguro quando o Worker Argon2id não consegue reservar memória', async () => {
    const descriptor = createLocalVaultKeyDescriptor()
    Argon2idWorkerMock.failNext = true
    await expect(deriveLocalVaultKey(passphrase, descriptor))
      .rejects.toThrow(/Safari não conseguiu reservar a memória necessária.*ARGON2_MEMORY_AND_EXECUTION\/RangeError/)
  })

  it('continua aceitando descritores PBKDF2 legados', async () => {
    const legacyDescriptor = createLocalVaultKeyDescriptor({ kdf: 'PBKDF2' })
    const legacyKey = await deriveLocalVaultKey(passphrase, legacyDescriptor)
    expect(legacyKey.extractable).toBe(false)
    expect(legacyKey.algorithm.name).toBe('AES-GCM')
  })

  it('atualiza um keyring PBKDF2 legado para Argon2id sem trocar DEK ou recovery key', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId, { kdf: 'PBKDF2' })
    const envelope = await encryptLocalVaultPayload({
      payload,
      key: created.dataKey,
      userId,
      recordType: 'cache',
    })
    const upgradedKeyring = await rewrapLocalVaultPassphrase({
      keyring: created.keyring,
      userId,
      currentPassphrase: passphrase,
      newPassphrase: nextPassphrase,
    })
    expect(upgradedKeyring.kdfDescriptor.kdf).toBe('Argon2id')

    const reopened = await unlockLocalVaultKeyringWithPassphrase({
      keyring: upgradedKeyring,
      userId,
      passphrase: nextPassphrase,
    })
    const recovered = await unlockLocalVaultKeyringWithRecoveryKey({
      keyring: upgradedKeyring,
      userId,
      recoveryKey: created.recoveryKey,
    })
    await expect(decryptLocalVaultPayload({
      envelope, key: reopened, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
    await expect(decryptLocalVaultPayload({
      envelope, key: recovered, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
  })

  it('cria DEK não extraível e dois invólucros independentes sem persistir recovery key', async () => {
    const result = await createLocalVaultKeyring(passphrase, userId)
    expect(result.dataKey.extractable).toBe(false)
    expect(result.recoveryKey).toMatch(/^[A-Za-z0-9+/]+=*$/)
    expect(result.keyring).not.toHaveProperty('recoveryKey')
    expect(JSON.stringify(result.keyring)).not.toContain(result.recoveryKey)
    expect(result.keyring.passphraseWrappedKey.ciphertext)
      .not.toBe(result.keyring.recoveryWrappedKey.ciphertext)
  })

  it('abre o mesmo DEK tanto pela frase-senha quanto pela recovery key', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    const envelope = await encryptLocalVaultPayload({
      payload,
      key: created.dataKey,
      userId,
      recordType: 'cache',
    })
    const byPassphrase = await unlockLocalVaultKeyringWithPassphrase({
      keyring: created.keyring,
      userId,
      passphrase,
    })
    const byRecovery = await unlockLocalVaultKeyringWithRecoveryKey({
      keyring: created.keyring,
      userId,
      recoveryKey: created.recoveryKey,
    })

    await expect(decryptLocalVaultPayload({
      envelope, key: byPassphrase, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
    await expect(decryptLocalVaultPayload({
      envelope, key: byRecovery, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
  })

  it('zera bytes de uma DEK inválida retornada pelo desembrulho', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    const invalidPlaintext = new Uint8Array(31).fill(0x7b)
    const spy = vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockResolvedValue(invalidPlaintext.buffer)

    try {
      await expect(unlockLocalVaultKeyringWithPassphrase({
        keyring: created.keyring,
        userId,
        passphrase,
      })).rejects.toBeInstanceOf(LocalVaultUnlockError)
    } finally {
      spy.mockRestore()
    }

    expect(invalidPlaintext.every((byte) => byte === 0)).toBe(true)
  })

  it('falha fechado para frase-senha e recovery key incorretas', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    await expect(unlockLocalVaultKeyringWithPassphrase({
      keyring: created.keyring,
      userId,
      passphrase: 'Senha local incorreta para este cofre',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
    await expect(unlockLocalVaultKeyringWithRecoveryKey({
      keyring: created.keyring,
      userId,
      recoveryKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })

  it('troca a frase-senha sem recifrar payloads e preserva recuperação', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    const envelope = await encryptLocalVaultPayload({
      payload,
      key: created.dataKey,
      userId,
      recordType: 'cache',
    })
    const nextKeyring = await rewrapLocalVaultPassphrase({
      keyring: created.keyring,
      userId,
      currentPassphrase: passphrase,
      newPassphrase: nextPassphrase,
    })

    await expect(unlockLocalVaultKeyringWithPassphrase({
      keyring: nextKeyring, userId, passphrase,
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)

    const newPassKey = await unlockLocalVaultKeyringWithPassphrase({
      keyring: nextKeyring, userId, passphrase: nextPassphrase,
    })
    const recoveryKey = await unlockLocalVaultKeyringWithRecoveryKey({
      keyring: nextKeyring, userId, recoveryKey: created.recoveryKey,
    })

    await expect(decryptLocalVaultPayload({
      envelope, key: newPassKey, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
    await expect(decryptLocalVaultPayload({
      envelope, key: recoveryKey, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
  })

  it('recupera o DEK com recovery key e atualiza a frase-senha sem recifrar o payload', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    const envelope = await encryptLocalVaultPayload({
      payload,
      key: created.dataKey,
      userId,
      recordType: 'cache',
    })

    const recovered = await rewrapLocalVaultPassphraseWithRecoveryKey({
      keyring: created.keyring,
      userId,
      recoveryKey: created.recoveryKey,
      newPassphrase: nextPassphrase,
    })

    await expect(unlockLocalVaultKeyringWithPassphrase({
      keyring: recovered.keyring,
      userId,
      passphrase,
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)

    const reopened = await unlockLocalVaultKeyringWithPassphrase({
      keyring: recovered.keyring,
      userId,
      passphrase: nextPassphrase,
    })
    const recoveryStillWorks = await unlockLocalVaultKeyringWithRecoveryKey({
      keyring: recovered.keyring,
      userId,
      recoveryKey: created.recoveryKey,
    })

    await expect(decryptLocalVaultPayload({
      envelope, key: reopened, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
    await expect(decryptLocalVaultPayload({
      envelope, key: recoveryStillWorks, userId, recordType: 'cache',
    })).resolves.toEqual(payload)
  })

  it('não permite abrir keyring de outra conta', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    await expect(unlockLocalVaultKeyringWithPassphrase({
      keyring: created.keyring,
      userId: '44444444-4444-4444-8444-444444444444',
      passphrase,
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })

  it('rejeita chaves AES-GCM extraíveis em todas as operações do cofre', async () => {
    const extractableKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt'],
    )

    await expect(encryptLocalVaultPayload({
      payload,
      key: extractableKey,
      userId,
      recordType: 'cache',
    })).rejects.toThrow(/permite extração/i)
  })
})
