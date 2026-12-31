const SAFE_SERVICE_WORKER_ERROR_NAMES = new Set([
  'AbortError',
  'Error',
  'InvalidStateError',
  'NetworkError',
  'NotAllowedError',
  'NotFoundError',
  'NotReadableError',
  'NotSupportedError',
  'OperationError',
  'QuotaExceededError',
  'SecurityError',
  'TimeoutError',
  'TypeError',
  'UnknownError',
])

/**
 * Return a stable, non-sensitive browser exception code for Service Worker
 * registration telemetry. Never forward arbitrary exception names/messages.
 */
export function getServiceWorkerErrorCode(error) {
  const name = typeof error?.name === 'string' ? error.name : ''
  return SAFE_SERVICE_WORKER_ERROR_NAMES.has(name)
    ? name.toLowerCase()
    : 'unknown'
}
