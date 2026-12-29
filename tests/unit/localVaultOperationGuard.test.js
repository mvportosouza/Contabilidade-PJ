import { describe, expect, it } from 'vitest'
import { createLocalVaultOperationGuard } from '../../lib/localVaultOperationGuard'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

describe('guarda de operações assíncronas do cofre', () => {
  it('só aceita a operação iniciada na geração atual', () => {
    const guard = createLocalVaultOperationGuard(USER_A)
    guard.activate()
    const first = guard.begin()
    expect(guard.isCurrent(first)).toBe(true)

    const second = guard.begin()
    expect(guard.isCurrent(first)).toBe(false)
    expect(guard.isCurrent(second)).toBe(true)
  })

  it('invalida conclusões depois que o componente da conta é desmontado', () => {
    const guard = createLocalVaultOperationGuard(USER_A)
    guard.activate()
    const pending = guard.begin()
    guard.invalidate()
    expect(guard.isCurrent(pending)).toBe(false)
  })

  it('não aceita tokens emitidos para outra conta', () => {
    const guard = createLocalVaultOperationGuard(USER_A)
    guard.activate()
    const operation = guard.begin()
    expect(guard.isCurrent({ ...operation, userId: USER_B })).toBe(false)
  })

  it('permite capturar contexto para feedback sem invalidar a operação ativa', () => {
    const guard = createLocalVaultOperationGuard(USER_A)
    guard.activate()
    const operation = guard.begin()
    const noticeContext = guard.capture()
    expect(guard.isCurrent(operation)).toBe(true)
    expect(guard.isCurrent(noticeContext)).toBe(true)
  })
  it('cancela o trabalho pendente no bloqueio e permite um novo desbloqueio', () => {
    const guard = createLocalVaultOperationGuard(USER_A)
    guard.activate()
    const pendingUnlock = guard.begin()
    guard.cancelPending()
    expect(guard.isCurrent(pendingUnlock)).toBe(false)

    const nextUnlock = guard.begin()
    expect(guard.isCurrent(nextUnlock)).toBe(true)
  })

})
