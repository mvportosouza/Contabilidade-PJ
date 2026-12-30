export const UNSCOPED_LEGACY_KEYS = Object.freeze([
  'pj_tx2',
  'pj_favs2',
  'pj_pl',
  'pj_plm',
  'pj_ctb',
  'pj_irrf',
  'pj_das_paid',
  'pj_socios',
  'pj_empresa',
  'pj_app_state_cache_v1',
])

const LEGACY_LABELS = Object.freeze({
  pj_tx2: 'Lançamentos',
  pj_favs2: 'Favoritos',
  pj_pl: 'Pró-labore',
  pj_plm: 'Pró-labore manual',
  pj_ctb: 'Contabilidade',
  pj_irrf: 'IRRF',
  pj_das_paid: 'DAS pagos',
  pj_socios: 'Sócios',
  pj_empresa: 'Dados da empresa',
  pj_app_state_cache_v1: 'Cache antigo do aplicativo',
})

function describeValue(raw) {
  try {
    const value = JSON.parse(raw)
    if (Array.isArray(value)) return { format: 'Lista', itemCount: value.length, validJson: true }
    if (value && typeof value === 'object') {
      return { format: 'Objeto', itemCount: Object.keys(value).length, validJson: true }
    }
    if (value === null) return { format: 'Nulo', itemCount: 0, validJson: true }
    return { format: typeof value === 'string' ? 'Texto' : 'Valor', itemCount: 1, validJson: true }
  } catch {
    return { format: 'JSON inválido', itemCount: null, validJson: false }
  }
}

/**
 * Returns metadata only. Raw localStorage values are intentionally excluded
 * so callers can render a review screen without exposing financial contents.
 */
export function inspectUnscopedLegacyStorage(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') {
    throw new Error('O armazenamento local deste endereço não está disponível.')
  }

  const items = []
  let unreadableCount = 0

  for (const key of UNSCOPED_LEGACY_KEYS) {
    let raw
    try {
      raw = storage.getItem(key)
    } catch {
      unreadableCount += 1
      items.push({
        key,
        label: LEGACY_LABELS[key] || key,
        status: 'unreadable',
        bytes: null,
        format: 'Não foi possível ler',
        itemCount: null,
        validJson: false,
      })
      continue
    }

    if (raw === null) continue
    const metadata = describeValue(raw)
    items.push({
      key,
      label: LEGACY_LABELS[key] || key,
      status: 'found',
      bytes: new TextEncoder().encode(raw).byteLength,
      ...metadata,
    })
  }

  return {
    origin: typeof window !== 'undefined' ? window.location.origin : null,
    inspectedAt: new Date().toISOString(),
    items,
    unreadableCount,
  }
}

/**
 * Creates an exact, read-only snapshot of known unscoped key/value pairs.
 * The caller must encrypt this payload before offering it for download.
 * This function never removes or changes source keys.
 */
export function createUnscopedLegacyArchivePayload(
  storage = globalThis.localStorage,
  exportedAt = new Date().toISOString(),
) {
  if (!storage || typeof storage.getItem !== 'function') {
    throw new Error('O armazenamento local deste endereço não está disponível.')
  }
  if (typeof exportedAt !== 'string' || !Number.isFinite(Date.parse(exportedAt))) {
    throw new Error('Data de exportação inválida.')
  }

  const items = []
  for (const key of UNSCOPED_LEGACY_KEYS) {
    let value
    try {
      value = storage.getItem(key)
    } catch (error) {
      throw new Error(`Não foi possível ler a cópia antiga ${key}. Nenhum dado foi alterado.`, { cause: error })
    }
    if (value !== null) items.push({ key, value })
  }

  if (items.length === 0) {
    throw new Error('Nenhuma cópia antiga conhecida foi encontrada neste endereço.')
  }

  return {
    version: 1,
    schema: 'contabilidade-pj-legacy-storage-archive',
    exportedAt,
    origin: typeof window !== 'undefined' ? window.location.origin : null,
    items,
  }
}
