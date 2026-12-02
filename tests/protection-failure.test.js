import { describe, it, expect } from 'vitest';

describe('Teste temporário de proteção da main', () => {
  it('deve falhar propositalmente para validar o bloqueio de merge', () => {
    expect(true).toBe(false);
  });
});
