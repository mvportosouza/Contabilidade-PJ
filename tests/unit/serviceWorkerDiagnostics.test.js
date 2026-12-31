import { describe, expect, it } from 'vitest'
import { getServiceWorkerErrorCode } from '../../lib/serviceWorkerDiagnostics'

describe('diagnóstico sanitizado do registro do Service Worker', () => {
  it('normaliza classes conhecidas de exceção do navegador', () => {
    expect(getServiceWorkerErrorCode({ name: 'SecurityError' })).toBe('securityerror')
    expect(getServiceWorkerErrorCode({ name: 'TypeError' })).toBe('typeerror')
    expect(getServiceWorkerErrorCode({ name: 'NotAllowedError' })).toBe('notallowederror')
    expect(getServiceWorkerErrorCode(new Error('registration failed'))).toBe('error')
  })

  it('não transmite nomes ou mensagens arbitrários', () => {
    expect(getServiceWorkerErrorCode({
      name: 'Error Marcus 123456',
      message: 'email=person@example.com token=secret',
    })).toBe('unknown')
    expect(getServiceWorkerErrorCode({ message: 'dados financeiros privados' })).toBe('unknown')
    expect(getServiceWorkerErrorCode(null)).toBe('unknown')
  })
})
