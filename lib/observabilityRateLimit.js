const DEFAULT_LIMIT = 30
const DEFAULT_WINDOW_MS = 60_000
const DEFAULT_MAX_ENTRIES = 4096

/**
 * Fixed-window, process-local rate limiter.
 *
 * This intentionally avoids a paid shared cache. On serverless platforms,
 * limits are per warm instance rather than global; use it as a best-effort
 * guard against bursts, not as a distributed security boundary.
 */
export function createRateLimiter({
  limit = DEFAULT_LIMIT,
  windowMs = DEFAULT_WINDOW_MS,
  maxEntries = DEFAULT_MAX_ENTRIES,
  now = () => Date.now(),
} = {}) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('limit must be a positive integer')
  }
  if (!Number.isInteger(windowMs) || windowMs < 1) {
    throw new TypeError('windowMs must be a positive integer')
  }
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new TypeError('maxEntries must be a positive integer')
  }
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function')
  }

  const buckets = new Map()

  function makeRoom(currentTime) {
    if (buckets.size < maxEntries) return

    for (const [key, bucket] of buckets) {
      if (currentTime - bucket.windowStartedAt >= windowMs) {
        buckets.delete(key)
      }
    }

    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value
      if (oldestKey === undefined) break
      buckets.delete(oldestKey)
    }
  }

  return function checkLimit(subject) {
    const key = String(subject || 'unknown').slice(0, 128)
    const currentTime = now()
    const existing = buckets.get(key)

    if (!existing || currentTime - existing.windowStartedAt >= windowMs) {
      if (!existing) makeRoom(currentTime)
      buckets.set(key, { count: 1, windowStartedAt: currentTime })
      return { allowed: true, retryAfterSeconds: 0 }
    }

    if (existing.count >= limit) {
      const elapsed = currentTime - existing.windowStartedAt
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((windowMs - elapsed) / 1000)),
      }
    }

    existing.count += 1
    return { allowed: true, retryAfterSeconds: 0 }
  }
}
