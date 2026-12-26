import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRateLimiter } from '../../lib/observabilityRateLimit'

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    ended: false,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    end() {
      this.ended = true
      return this
    },
  }
}

describe('observability rate limit', () => {
  it('permite até o limite e bloqueia o excesso dentro da janela', () => {
    let now = 1_000
    const check = createRateLimiter({
      limit: 2,
      windowMs: 10_000,
      now: () => now,
    })

    expect(check('ip-hash')).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(check('ip-hash')).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(check('ip-hash')).toEqual({ allowed: false, retryAfterSeconds: 10 })

    now += 4_500
    expect(check('ip-hash')).toEqual({ allowed: false, retryAfterSeconds: 6 })
  })

  it('isola chaves e libera novamente após o término da janela', () => {
    let now = 5_000
    const check = createRateLimiter({
      limit: 1,
      windowMs: 1_000,
      now: () => now,
    })

    expect(check('first')).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(check('second')).toEqual({ allowed: true, retryAfterSeconds: 0 })
    expect(check('first').allowed).toBe(false)

    now += 1_000
    expect(check('first')).toEqual({ allowed: true, retryAfterSeconds: 0 })
  })

  it('limita o tamanho do mapa de chaves para conter crescimento de memória', () => {
    const check = createRateLimiter({ limit: 1, maxEntries: 2 })
    expect(check('a').allowed).toBe(true)
    expect(check('b').allowed).toBe(true)
    expect(check('c').allowed).toBe(true)
    expect(check('a').allowed).toBe(true)
  })
})

describe('observability API route', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('continua aceitando eventos válidos', async () => {
    const { default: handler } = await import('../../pages/api/observability')
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '192.0.2.10' },
      body: {
        level: 'production',
        event: 'auth.session_restored',
        category: 'auth',
        operation: 'restore_session',
      },
    }
    const res = createResponse()

    await handler(req, res)

    expect(res.statusCode).toBe(204)
    expect(res.ended).toBe(true)
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('aplica 429 e Retry-After após 30 eventos por IP na janela', async () => {
    const { default: handler } = await import('../../pages/api/observability')
    const ip = '198.51.100.77'
    let res

    for (let index = 0; index < 30; index += 1) {
      res = createResponse()
      await handler({
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
        body: { level: 'production', event: 'app.health_check' },
      }, res)
      expect(res.statusCode).toBe(204)
    }

    res = createResponse()
    await handler({
      method: 'POST',
      headers: { 'x-forwarded-for': ip },
      body: { level: 'production', event: 'app.health_check' },
    }, res)

    expect(res.statusCode).toBe(429)
    expect(res.body).toEqual({ error: 'Too many observability events' })
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0)
  })

  it('não limita verbos que já são recusados com 405', async () => {
    const { default: handler } = await import('../../pages/api/observability')
    const res = createResponse()

    await handler({ method: 'GET', headers: {}, body: {} }, res)

    expect(res.statusCode).toBe(405)
    expect(res.headers.allow).toBe('POST')
  })
})
