import { logger } from '../lib/logger'
import '../styles/app-hardening.css'
import Head from 'next/head'
import { useEffect } from 'react'
import { getServiceWorkerErrorCode } from '../lib/serviceWorkerDiagnostics'
import ErrorBoundary from '../components/ErrorBoundary'

export default function MyApp({ Component, pageProps }) {
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const register = () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((registration) => {
          if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' })
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing
            if (!worker) return
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                worker.postMessage({ type: 'SKIP_WAITING' })
              }
            })
          })
        }).catch((error) => {
          logger.error('api.service_worker_registration_failed', {
            category: 'api',
            operation: 'service_worker_register',
            code: getServiceWorkerErrorCode(error),
            status: error?.status,
          })
        })
      }

      // Do not depend on the window "load" event. In production/fast
      // navigations React can mount after that event has already fired.
      register()
    }
  }, [])

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Finanças MVPS" />
        <meta name="theme-color" content="#0F1E35" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <title>Marcus Vinícius Porto Souza LTDA</title>
      </Head>
      <ErrorBoundary>
        <Component {...pageProps} />
      </ErrorBoundary>
    </>
  )
}
