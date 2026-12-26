import { createHash, randomBytes, randomUUID } from 'node:crypto'

const QA_PROJECT_REF = 'iuthzochhxqhqawvymvu'
const QA_SUPABASE_URL = `https://${QA_PROJECT_REF}.supabase.co`
const RATE_LIMIT = 5
const RATE_LIMIT_WINDOW_SECONDS = 600
const runId = randomUUID()
const serviceRoleKey = process.env.QA_SUPABASE_SERVICE_ROLE_KEY
// Publishable keys are designed for client use and are not secrets.
const publishableKey = 'sb_publishable__GfpBqxsrVyELbsatOjqWQ_kqwv7SUz'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function parseJson(text) {
  if (!text) return null
  try { return JSON.parse(text) } catch { return text }
}

async function api(path, { method = 'GET', body, admin = false, accessToken, prefer } = {}) {
  const apiKey = admin ? serviceRoleKey : publishableKey
  const headers = { apikey: apiKey, Accept: 'application/json' }
  if (admin) {
    // Legacy service_role keys are JWTs and may be sent as Bearer tokens.
    // Modern sb_secret keys must be sent only as apikey; using them as a
    // Bearer JWT makes Supabase reject the request with HTTP 401.
    if (serviceRoleKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${serviceRoleKey}`
    }
  } else if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (prefer) headers.Prefer = prefer
  const response = await fetch(`${QA_SUPABASE_URL}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { response, data: parseJson(await response.text()) }
}

function responseErrorMessage(data) {
  if (typeof data === 'string') return data.slice(0, 160)
  if (data && typeof data === 'object') {
    const message = data.message || data.error_description || data.error || data.code
    return message ? String(message).slice(0, 160) : ''
  }
  return ''
}

function assertSuccess(result, label, expected = [200, 201, 204]) {
  const status = result.response.status
  const detail = expected.includes(status) ? '' : responseErrorMessage(result.data)
  const message = label + ' falhou (HTTP ' + status + ')' + (detail ? ': ' + detail : '') + '.'
  assert(expected.includes(status), message)
}

async function testDistributedRateLimit() {
  const subjectHash = createHash('sha256').update(`qa-rate-limit:${runId}`).digest('hex')
  const attempts = await Promise.all(Array.from({ length: 10 }, () => api(
    '/rest/v1/rpc/consume_edge_rate_limit',
    {
      method: 'POST',
      admin: true,
      body: {
        p_subject_hash: subjectHash,
        p_limit: RATE_LIMIT,
        p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
      },
    },
  )))
  attempts.forEach(result => assertSuccess(result, 'RPC de rate limit', [200]))
  const decisions = attempts.flatMap(result => Array.isArray(result.data) ? result.data : [])
  const allowed = decisions.filter(item => item.allowed === true)
  const blocked = decisions.filter(item => item.allowed === false)
  assert(decisions.length === 10, 'RPC de rate limit retornou quantidade inesperada de decisões.')
  assert(allowed.length === RATE_LIMIT, `Esperadas ${RATE_LIMIT} liberações; recebidas ${allowed.length}.`)
  assert(blocked.length === 10 - RATE_LIMIT, `Esperados ${10 - RATE_LIMIT} bloqueios; recebidos ${blocked.length}.`)
  assert(blocked.every(item => Number(item.retry_after_seconds) > 0), 'Bloqueios sem retry_after_seconds positivo.')
}

async function verifyDeletion(userId, accessToken) {
  const authUser = await api(`/auth/v1/admin/users/${userId}`, { admin: true })
  assert(authUser.response.status === 404,
    `Conta Auth ainda existe ou a verificação falhou (HTTP ${authUser.response.status}).`)

  // The QA hardening intentionally revokes table grants from service_role.
  // Use the deleted user's still-signed JWT for RLS-scoped reads: auth.uid()
  // remains the subject in the signed token, while CASCADE must return zero rows.
  const [profile, appState] = await Promise.all([
    api(`/rest/v1/profiles?id=eq.${userId}&select=id`, { accessToken }),
    api(`/rest/v1/app_state?user_id=eq.${userId}&select=user_id`, { accessToken }),
  ])
  assertSuccess(profile, 'Verificação profiles', [200])
  assertSuccess(appState, 'Verificação app_state', [200])
  assert(Array.isArray(profile.data) && profile.data.length === 0, 'A linha de profiles não foi removida por CASCADE.')
  assert(Array.isArray(appState.data) && appState.data.length === 0, 'A linha de app_state não foi removida por CASCADE.')
}

async function cleanup(userId) {
  if (!userId) return
  // Removing the disposable Auth user is the single cleanup operation.
  // Its foreign keys use ON DELETE CASCADE; direct REST deletes would violate
  // the intentionally minimal service_role table grants in the QA project.
  const authDelete = await api(`/auth/v1/admin/users/${userId}`, { method: 'DELETE', admin: true })
  assertSuccess(authDelete, 'Limpeza Auth', [200, 204, 404])
}

async function main() {
  assert(['refs/heads/main', 'refs/heads/lote-03-distributed-rate-limit', 'refs/heads/maintenance/operational-hardening-2026-12-26'].includes(process.env.GITHUB_REF), 'Este teste só pode ser executado na branch QA aprovada.')
  assert(serviceRoleKey, 'Configure o secret QA_SUPABASE_SERVICE_ROLE_KEY no GitHub Environment qa.')
  assert(new URL(QA_SUPABASE_URL).hostname === `${QA_PROJECT_REF}.supabase.co`, 'Backend QA inválido.')

  await testDistributedRateLimit()

  const email = `qa-delete-${runId}@example.com`
  const password = randomBytes(32).toString('base64url')
  let userId = null
  try {
    const created = await api('/auth/v1/admin/users', {
      method: 'POST', admin: true,
      body: {
        email, password, email_confirm: true,
        user_metadata: { qa_ephemeral: true, qa_run_id: runId },
      },
    })
    assertSuccess(created, 'Criação do usuário descartável')
    userId = created.data?.id || created.data?.user?.id
    assert(userId, 'A API Auth não retornou o ID da conta descartável.')

    const login = await api('/auth/v1/token?grant_type=password', {
      method: 'POST', body: { email, password },
    })
    assertSuccess(login, 'Autenticação descartável')
    const accessToken = login.data?.access_token
    assert(accessToken, 'A autenticação não retornou access_token.')

    const now = new Date().toISOString()
    const profile = await api('/rest/v1/profiles', {
      method: 'POST', accessToken,
      body: { id: userId, display_name: `QA lifecycle ${runId}`, created_at: now, updated_at: now },
      prefer: 'return=minimal',
    })
    assertSuccess(profile, 'Criação do profile')

    const appState = await api('/rest/v1/app_state', {
      method: 'POST', accessToken,
      body: {
        user_id: userId,
        state: {
          qa_lifecycle_test: runId,
          pj_tx2: [{ id: `qa-${runId}`, valor: 123.45, nome: 'Lançamento sintético' }],
          pj_favs2: [{ id: `fav-${runId}` }],
        },
        created_at: now, updated_at: now,
      },
      prefer: 'return=minimal',
    })
    assertSuccess(appState, 'Criação do app_state')

    const deletion = await api('/functions/v1/delete-account', {
      method: 'POST', accessToken, body: {},
    })
    assertSuccess(deletion, 'Edge Function delete-account', [200])
    assert(deletion.data?.ok === true, 'A Edge Function não confirmou a exclusão.')
    await verifyDeletion(userId, accessToken)
    console.log('QA lifecycle aprovado: rate limit concorrente 5/10, exclusão via Edge Function e CASCADE verificados.')
  } finally {
    await cleanup(userId)
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Falha inesperada no teste QA lifecycle.')
  process.exitCode = 1
})
