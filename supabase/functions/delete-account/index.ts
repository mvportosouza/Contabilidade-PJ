import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.112.4'

const PRODUCTION_ORIGIN = 'https://contabilidade-pj.vercel.app'
const QA_ORIGIN = 'https://contabilidade-pj-git-qa-mvportosouza.vercel.app'
const ORIGIN_BY_PROJECT: Record<string, string> = {
  qthvrxnldlttvyspnesc: PRODUCTION_ORIGIN,
  iuthzochhxqhqawvymvu: QA_ORIGIN,
}
const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
const projectRef = (() => {
  try {
    return new URL(supabaseUrl).hostname.split('.')[0]
  } catch {
    return ''
  }
})()
const configuredOrigin = Deno.env.get('SITE_URL') || Deno.env.get('NEXT_PUBLIC_SITE_URL')
const allowedOrigin = (ORIGIN_BY_PROJECT[projectRef] || configuredOrigin || PRODUCTION_ORIGIN).replace(/\/$/, '')
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}
const RATE_LIMIT_WINDOW_SECONDS = 10 * 60
const RATE_LIMIT_MAX = 5
const MAX_BODY_BYTES = 1024
const MAX_AUTH_HEADER_BYTES = 8192

function jsonResponse(body: Record<string, unknown>, status: number, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  })
}

async function rateLimitSubjectHash(userId: string) {
  const subject = new TextEncoder().encode(`delete-account:${projectRef}:${userId}`)
  const digest = await crypto.subtle.digest('SHA-256', subject)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  try {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
    if (req.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405)

    const requestOrigin = req.headers.get('Origin')
    if (requestOrigin && requestOrigin.replace(/\/$/, '') !== allowedOrigin) {
      return jsonResponse({ error: 'origin_not_allowed' }, 403)
    }

    const contentLength = Number(req.headers.get('content-length') || 0)
    if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'payload_too_large' }, 413)

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return jsonResponse({ error: 'missing_authorization' }, 401)
    if (new TextEncoder().encode(authHeader).byteLength > MAX_AUTH_HEADER_BYTES) {
      return jsonResponse({ error: 'missing_authorization' }, 401)
    }

    const token = authHeader.slice('Bearer '.length).trim()
    if (!token) return jsonResponse({ error: 'missing_authorization' }, 401)

    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) return jsonResponse({ error: 'server_not_configured' }, 500)

    const userClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: { user }, error: userError } = await userClient.auth.getUser(token)
    if (userError || !user) return jsonResponse({ error: 'invalid_session' }, 401)

    // Rate-limit the identity proved by the JWT. Do not trust client-supplied
    // forwarding headers, and fail closed if the distributed store is unavailable.
    const subjectHash = await rateLimitSubjectHash(user.id)
    const { data: rateLimitData, error: rateLimitError } = await userClient.rpc(
      'consume_edge_rate_limit',
      {
        p_subject_hash: subjectHash,
        p_limit: RATE_LIMIT_MAX,
        p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
      },
    )

    if (rateLimitError) {
      console.error('delete-account.rate_limit_unavailable', { code: rateLimitError.code || 'unknown' })
      return jsonResponse({ error: 'rate_limit_unavailable' }, 503)
    }

    const rateLimitRows = rateLimitData as Array<{ allowed: boolean; retry_after_seconds: number }> | null
    const rateLimit = Array.isArray(rateLimitRows) ? rateLimitRows[0] : null
    if (!rateLimit || typeof rateLimit.allowed !== 'boolean') {
      console.error('delete-account.rate_limit_invalid_result')
      return jsonResponse({ error: 'rate_limit_unavailable' }, 503)
    }

    if (!rateLimit.allowed) {
      const retryAfter = Math.max(1, Number(rateLimit.retry_after_seconds) || RATE_LIMIT_WINDOW_SECONDS)
      return jsonResponse({ error: 'rate_limited' }, 429, { 'Retry-After': String(retryAfter) })
    }

    // Never accept a user id from the request body. The verified bearer token
    // is the only source of the account selected for permanent deletion.
    const { error: deleteError } = await userClient.auth.admin.deleteUser(user.id)
    if (deleteError) return jsonResponse({ error: 'account_deletion_failed' }, 500)

    return jsonResponse({ ok: true }, 200)
  } catch {
    console.error('delete-account.unhandled_error')
    return jsonResponse({ error: 'internal_error' }, 500)
  }
})
