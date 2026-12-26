import Head from 'next/head';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ANALYTICS_EXPORTS,
  normalizeAnalyticsBundle,
  rowsToCsv,
} from '../lib/analyticsExport';

const QA_PROJECT_REF = 'iuthzochhxqhqawvymvu';

function isExpectedQaProject() {
  try {
    const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!configuredUrl) return false;

    const parsed = new URL(configuredUrl);
    return parsed.hostname === `${QA_PROJECT_REF}.supabase.co`;
  } catch {
    return false;
  }
}

function downloadCsv(filename, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export default function AnalyticsExportPage() {
  const [phase, setPhase] = useState('checking');
  const [busy, setBusy] = useState(false);
  const [bundle, setBundle] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const projectAllowed = useMemo(() => isExpectedQaProject(), []);
  const supabaseRef = useRef(null);

  const updateSessionState = useCallback((session) => {
    if (!projectAllowed) {
      setPhase('blocked');
      return;
    }

    setPhase(session?.user?.id ? 'ready' : 'unauthenticated');
  }, [projectAllowed]);

  useEffect(() => {
    let active = true;
    let authSubscription = null;

    if (!projectAllowed) {
      return undefined;
    }

    const initialize = async () => {
      try {
        // Load the Supabase client only in the browser. CI/build can compile
        // this QA-only page without needing any Supabase environment secrets.
        const supabaseModule = await import('../lib/supabaseClient');
        if (!active) return;

        const client = supabaseModule.default;
        supabaseRef.current = client;

        const { data: listenerData } = client.auth.onAuthStateChange((_event, session) => {
          if (active) updateSessionState(session);
        });
        authSubscription = listenerData?.subscription || null;

        const { data, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw sessionError;
        if (active) updateSessionState(data?.session || null);
      } catch {
        if (active) {
          setPhase('unauthenticated');
          setError('Não foi possível validar sua sessão. Entre novamente no ambiente QA.');
        }
      }
    };

    initialize();

    return () => {
      active = false;
      authSubscription?.unsubscribe();
      supabaseRef.current = null;
    };
  }, [projectAllowed, updateSessionState]);

  const generateExport = async () => {
    if (busy || !projectAllowed) return;

    setBusy(true);
    setError('');
    setNotice('');
    setBundle(null);

    try {
      const client = supabaseRef.current;
      if (!client) {
        throw new Error('A conexão autenticada ainda não está pronta. Atualize a página e tente novamente.');
      }

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;

      const session = sessionData?.session;
      if (!session?.user?.id) {
        setPhase('unauthenticated');
        throw new Error('Sua sessão expirou. Entre novamente no Contabilidade-PJ QA.');
      }

      const { data, error: rpcError } = await client.rpc('export_analytics_bundle');
      if (rpcError) throw rpcError;

      const normalized = normalizeAnalyticsBundle(data);
      setBundle(normalized);
      setNotice('Pacote gerado pela sessão autenticada. Os arquivos permanecem somente neste navegador até serem baixados.');
    } catch (exportError) {
      setError(exportError?.message || 'Não foi possível gerar o pacote analítico.');
    } finally {
      setBusy(false);
    }
  };

  const downloadView = (item) => {
    if (!bundle?.data?.[item.key]) return;

    const rows = bundle.data[item.key];
    const csv = rowsToCsv(rows, item.columns);
    const date = new Date().toISOString().slice(0, 10);

    downloadCsv(`contabilidade-pj-qa-${item.filename}-${date}.csv`, csv);
  };

  const visiblePhase = projectAllowed ? phase : 'blocked';

  const totalRows = bundle
    ? ANALYTICS_EXPORTS.reduce((total, item) => total + bundle.data[item.key].length, 0)
    : 0;

  return (
    <>
      <Head>
        <title>Exportação analítica QA | Contabilidade-PJ</title>
        <meta
          name="description"
          content="Exportação autenticada e somente leitura das views analytics do ambiente QA."
        />
        <meta name="robots" content="noindex,nofollow" />
      </Head>

      <main style={styles.page}>
        <section style={styles.card}>
          <div style={styles.eyebrow}>CONTABILIDADE-PJ · AMBIENTE QA</div>
          <h1 style={styles.title}>Exportação analítica</h1>
          <p style={styles.subtitle}>
            Gera arquivos CSV das cinco views analíticas usando sua sessão autenticada do Supabase.
          </p>

          {visiblePhase === 'checking' ? (
            <div role="status" style={styles.info}>Verificando projeto e sessão…</div>
          ) : null}

          {visiblePhase === 'blocked' ? (
            <div role="alert" style={styles.error}>
              Exportação bloqueada. Esta página só funciona quando o aplicativo está conectado ao projeto QA autorizado.
            </div>
          ) : null}

          {visiblePhase === 'unauthenticated' ? (
            <div role="alert" style={styles.warning}>
              Você precisa entrar no Contabilidade-PJ do ambiente QA antes de exportar.
              <div style={styles.actions}>
                <Link href="/" style={styles.secondaryButton}>Ir para o login</Link>
              </div>
            </div>
          ) : null}

          {visiblePhase === 'ready' ? (
            <>
              <div style={styles.info}>
                Projeto verificado: <strong>{QA_PROJECT_REF}</strong><br />
                A consulta será executada como seu usuário autenticado, sem chave de serviço e com RLS.
              </div>

              <button
                type="button"
                onClick={generateExport}
                disabled={busy}
                style={busy ? styles.primaryDisabled : styles.primary}
              >
                {busy ? 'Consultando as views…' : 'Gerar pacote de exportação'}
              </button>
            </>
          ) : null}

          {error ? <div role="alert" style={styles.error}>{error}</div> : null}
          {notice ? <div role="status" style={styles.success}>{notice}</div> : null}

          {bundle ? (
            <div style={styles.results}>
              <div style={styles.summary}>
                <strong>{totalRows} registros disponíveis</strong>
                <span>Gerado em {bundle.generatedAt ? new Date(bundle.generatedAt).toLocaleString('pt-BR') : 'horário não informado'}</span>
              </div>

              {ANALYTICS_EXPORTS.map((item) => {
                const count = bundle.data[item.key].length;

                return (
                  <div key={item.key} style={styles.fileRow}>
                    <div>
                      <strong>{item.label}</strong>
                      <span style={styles.fileMeta}>
                        {count} {count === 1 ? 'registro' : 'registros'} · {item.filename}.csv
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadView(item)}
                      style={styles.download}
                    >
                      Baixar CSV
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div style={styles.securityNote}>
            <strong>Segurança e limites</strong>
            <ul>
              <li>Somente o projeto QA é aceito; Production é bloqueado por verificação de URL.</li>
              <li>A função é SECURITY INVOKER, exige usuário autenticado e filtra por auth.uid().</li>
              <li>O identificador interno do usuário é removido dos arquivos.</li>
              <li>Nenhum dado é gravado em tabela, Storage ou log pelo exportador.</li>
              <li>Os CSVs podem conter informações financeiras confidenciais. Baixe e compartilhe somente em local protegido.</li>
            </ul>
          </div>

          <Link href="/" style={styles.backLink}>Voltar ao Contabilidade-PJ</Link>
        </section>
      </main>
    </>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    background: '#F2F0ED',
    padding: '32px 16px',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'flex-start',
    fontFamily: 'Georgia, serif',
    color: '#17243A',
  },
  card: {
    width: '100%',
    maxWidth: 760,
    background: '#FFFFFF',
    borderRadius: 18,
    padding: '28px 24px',
    boxShadow: '0 10px 34px rgba(16, 30, 53, .10)',
  },
  eyebrow: {
    color: '#64748B',
    fontSize: 11,
    letterSpacing: 1.2,
    fontWeight: 700,
  },
  title: {
    margin: '12px 0 8px',
    fontSize: 28,
    lineHeight: 1.2,
  },
  subtitle: {
    color: '#526178',
    lineHeight: 1.55,
    marginBottom: 22,
  },
  info: {
    background: '#EEF4FB',
    color: '#1F3B5B',
    borderRadius: 10,
    padding: 14,
    lineHeight: 1.6,
    fontSize: 14,
    margin: '12px 0',
    overflowWrap: 'anywhere',
  },
  warning: {
    background: '#FFF7E8',
    color: '#7A4A00',
    borderRadius: 10,
    padding: 14,
    lineHeight: 1.5,
  },
  error: {
    background: '#FDECEC',
    color: '#9B1C1C',
    borderRadius: 10,
    padding: 14,
    lineHeight: 1.5,
    margin: '12px 0',
  },
  success: {
    background: '#EAF7EF',
    color: '#17633A',
    borderRadius: 10,
    padding: 14,
    lineHeight: 1.5,
    margin: '12px 0',
  },
  primary: {
    width: '100%',
    border: 0,
    borderRadius: 10,
    padding: '14px 18px',
    background: '#17365D',
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
    marginTop: 8,
  },
  primaryDisabled: {
    width: '100%',
    border: 0,
    borderRadius: 10,
    padding: '14px 18px',
    background: '#8290A4',
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 700,
    cursor: 'wait',
    marginTop: 8,
  },
  results: {
    marginTop: 22,
    borderTop: '1px solid #E2E8F0',
    paddingTop: 18,
  },
  summary: {
    display: 'flex',
    flexDirection: 'column',
    gap: 5,
    marginBottom: 12,
    color: '#334155',
  },
  fileRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    padding: '13px 0',
    borderBottom: '1px solid #E8EDF3',
  },
  fileMeta: {
    display: 'block',
    color: '#64748B',
    fontSize: 12,
    marginTop: 4,
  },
  download: {
    flexShrink: 0,
    border: '1px solid #CBD5E1',
    borderRadius: 9,
    background: '#FFFFFF',
    color: '#17365D',
    padding: '9px 12px',
    fontWeight: 700,
    cursor: 'pointer',
  },
  securityNote: {
    marginTop: 24,
    padding: 15,
    border: '1px solid #E2E8F0',
    borderRadius: 10,
    color: '#475569',
    fontSize: 12,
    lineHeight: 1.6,
  },
  actions: {
    marginTop: 12,
  },
  secondaryButton: {
    display: 'inline-block',
    padding: '9px 12px',
    borderRadius: 8,
    background: '#FFFFFF',
    color: '#7A4A00',
    textDecoration: 'none',
    border: '1px solid #F0D9AC',
    fontWeight: 700,
  },
  backLink: {
    display: 'inline-block',
    marginTop: 20,
    color: '#355A86',
    fontWeight: 700,
    textDecoration: 'none',
  },
};
