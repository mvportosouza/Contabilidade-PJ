import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getLocalVaultSessionStatus,
  getUnlockedLocalVaultKey,
  lockLocalVaultSession,
  subscribeLocalVaultSession,
  unlockLocalVaultSession,
} from '../../lib/localVaultSession'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

async function createKey() {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

afterEach(() => {
  lockLocalVaultSession({ reason: 'test-cleanup' })
  vi.useRealTimers()
})

describe('sessão em memória do cofre local', () => {
  it('mantém a mesma chave para saves e syncs da mesma sessão', async () => {
    const key = await createKey()
    unlockLocalVaultSession({ userId: USER_A, dataKey: key, idleTimeoutMs: 60_000 })
    expect(getUnlockedLocalVaultKey(USER_A)).toBe(key)
    expect(getUnlockedLocalVaultKey(USER_A)).toBe(key)
    expect(getUnlockedLocalVaultKey(USER_B)).toBeNull()
    expect(getLocalVaultSessionStatus().unlocked).toBe(true)
  })

  it('descarta a chave anterior antes de mudar de usuário', async () => {
    const keyA = await createKey()
    const keyB = await createKey()
    const events = []
    const unsubscribe = subscribeLocalVaultSession(event => events.push(event))
    try {
      unlockLocalVaultSession({ userId: USER_A, dataKey: keyA, idleTimeoutMs: 60_000 })
      unlockLocalVaultSession({ userId: USER_B, dataKey: keyB, idleTimeoutMs: 60_000 })
      expect(getUnlockedLocalVaultKey(USER_A)).toBeNull()
      expect(getUnlockedLocalVaultKey(USER_B)).toBe(keyB)
      expect(events).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'locked', userId: USER_A, reason: 'user-changed' }),
        expect.objectContaining({ type: 'unlocked', userId: USER_B }),
      ]))
    } finally {
      unsubscribe()
    }
  })

  it('bloqueia automaticamente após 30 minutos de inatividade', async () => {
    vi.useFakeTimers()
    const key = await createKey()
    unlockLocalVaultSession({ userId: USER_A, dataKey: key })
    expect(getLocalVaultSessionStatus().unlocked).toBe(true)
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000)
    expect(getLocalVaultSessionStatus().unlocked).toBe(false)
    expect(getUnlockedLocalVaultKey(USER_A)).toBeNull()
  })

  it('renova o prazo de inatividade durante atividade da sessão', async () => {
    vi.useFakeTimers()
    const key = await createKey()
    unlockLocalVaultSession({ userId: USER_A, dataKey: key, idleTimeoutMs: 10_000 })
    await vi.advanceTimersByTimeAsync(8_000)
    expect(getUnlockedLocalVaultKey(USER_A)).toBe(key)
    await vi.advanceTimersByTimeAsync(8_000)
    expect(getLocalVaultSessionStatus().unlocked).toBe(true)
    await vi.advanceTimersByTimeAsync(2_001)
    expect(getLocalVaultSessionStatus().unlocked).toBe(false)
  })

  it('bloqueia explicitamente sem apagar o armazenamento persistente', async () => {
    const key = await createKey()
    unlockLocalVaultSession({ userId: USER_A, dataKey: key })
    expect(lockLocalVaultSession({ userId: USER_A })).toBe(true)
    expect(getLocalVaultSessionStatus().unlocked).toBe(false)
    expect(lockLocalVaultSession({ userId: USER_A })).toBe(false)
  })
})
