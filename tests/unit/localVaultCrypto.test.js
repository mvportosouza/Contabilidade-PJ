import { beforeAll, describe, expect, it } from 'vitest'
import {
  createLocalVaultKeyDescriptor,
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
