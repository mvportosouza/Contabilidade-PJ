const configuredSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL

if (!configuredSupabaseUrl && process.env.VERCEL === '1') {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL é obrigatória nos deploys Vercel.')
}

const supabaseUrl = configuredSupabaseUrl ? new URL(configuredSupabaseUrl) : null
if (supabaseUrl && supabaseUrl.protocol !== 'https:' && !(
  supabaseUrl.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(supabaseUrl.hostname)
)) {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL deve usar HTTPS (HTTP é permitido somente em localhost).')
}

const supabaseOrigin = supabaseUrl?.origin
const supabaseRealtimeOrigin = supabaseUrl
  ? (supabaseUrl.protocol === 'https:' ? `wss://${supabaseUrl.host}` : `ws://${supabaseUrl.host}`)
  : null

const connectSrc = supabaseUrl
  ? `connect-src 'self' ${supabaseOrigin} ${supabaseRealtimeOrigin}`
  : "connect-src 'self'"

// Argon2id compiles WASM in a dedicated Worker. wasm-unsafe-eval permits
// WebAssembly compilation only; it does not enable JavaScript eval().
const cspScriptSrc = "script-src 'self' 'wasm-unsafe-eval'"
const cspReportOnlyScriptSrc = "script-src 'self' https://vercel.live"

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  poweredByHeader: false,

  images: {
    unoptimized: true,
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          {
            key: 'Content-Security-Policy-Report-Only',
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'none'",
              "form-action 'self'",
              cspReportOnlyScriptSrc,
              "style-src 'self'",
              "style-src-elem 'self'",
              "style-src-attr 'none'",
              "img-src 'self' data: blob:",
              "font-src 'self' data:",
              connectSrc,
              "worker-src 'self' blob:",
              "manifest-src 'self'",
              "frame-src 'none'",
              "media-src 'self'",
            ].join('; '),
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'none'",
              "form-action 'self'",
              cspScriptSrc,
              "style-src 'self'",
              "style-src-elem 'self'",
              "style-src-attr 'none'",
              "img-src 'self' data: blob:",
              "font-src 'self' data:",
              connectSrc,
              "worker-src 'self' blob:",
              "manifest-src 'self'",
              "frame-src 'none'",
              "media-src 'self'",
            ].join('; '),
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
    ]
  },
}

module.exports = nextConfig
