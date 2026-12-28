import { beforeAll, describe, expect, it } from 'vitest'
import {
  createLocalVaultKeyDescriptor,
  createLocalVaultKeyring,
  unlockLocalVaultKeyringWithPassphrase,
  unlockLocalVaultKeyringWithRecoveryKey,
  rewrapLocalVaultPassphrase,
  decryptLocalVaultPayload,
  deriveLocalVaultKey,
  encryptLocalVaultPayload,
  LocalVaultError,
  LocalVaultUnlockError,
  LOCAL_VAULT_MIN_ITERATIONS,
} from '../../lib/localVaultCrypto'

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
    descriptor = createLocalVaultKeyDescriptor()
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
    const otherDescriptor = createLocalVaultKeyDescriptor()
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

  it('não deixa conteúdo financeiro legível no envelope', () => {
    const serialized = JSON.stringify(cacheEnvelope)
    expect(serialized).not.toContain('Clínica São João')
    expect(serialized).not.toContain('1234.56')
    expect(serialized).not.toContain('00.000.000/0000-00')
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
    expect(() => createLocalVaultKeyDescriptor({ iterations: 1000 })).toThrow(LocalVaultError)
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
  const userId = '33333333-3333-4333-8333-333333333333'
  const passphrase = 'Frase local forte para o cofre 2026'
  const nextPassphrase = 'Nova frase local forte para o cofre 2026'
  const payload = {
    transactions: [{ id: 'keyring-test', value: 9876.54, description: 'Lançamento sintético protegido' }],
  }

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

  it('não permite abrir keyring de outra conta', async () => {
    const created = await createLocalVaultKeyring(passphrase, userId)
    await expect(unlockLocalVaultKeyringWithPassphrase({
      keyring: created.keyring,
      userId: '44444444-4444-4444-8444-444444444444',
      passphrase,
    })).rejects.toBeInstanceOf(LocalVaultUnlockError)
  })
})
