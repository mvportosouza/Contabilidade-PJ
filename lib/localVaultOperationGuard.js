export function createLocalVaultOperationGuard(userId) {
  let generation = 0
  let active = true

  if (typeof userId !== 'string' || !userId.trim() || userId.length > 256) {
    throw new Error('Identificador da conta inválido para o cofre local.')
  }

  return {
    activate() {
      active = true
      generation += 1
    },
    begin() {
      generation += 1
      return { userId, generation }
    },
    capture() {
      return { userId, generation }
    },
    cancelPending() {
      generation += 1
    },
    isCurrent(operation) {
      return Boolean(
        active
        && operation
        && operation.userId === userId
        && operation.generation === generation,
      )
    },
    invalidate() {
      active = false
      generation += 1
    },
  }
}
