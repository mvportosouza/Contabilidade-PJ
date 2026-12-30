# FASE 5 — Refatoração, performance, CSP e documentação

## Objetivos

- Reduzir a concentração de código em `components/App.jsx` sem alterar o layout.
- Separar componentes visuais e abas em módulos independentes.
- Otimizar a imagem quadrada mantendo o mesmo caminho público.
- Adicionar Content Security Policy compatível com a aplicação.
- Atualizar referências de versões na documentação.

## Refatoração

`components/App.jsx` foi reduzido de aproximadamente 104 KB para aproximadamente 64 KB.

Foram extraídos:

```text
components/
├── App.jsx
├── AppUI.jsx
├── appShared.js
├── Dashboard/
│   ├── HomeTab.jsx
│   ├── FinanceTab.jsx
│   ├── StatisticsTab.jsx
│   └── AnnualTab.jsx
├── Reports/
│   └── ReportButton.jsx
└── Transactions/
    └── TransactionCard.jsx
```

A extração preserva a estrutura JSX e os estilos inline existentes; não foi feita alteração deliberada de layout.

## Imagem

`public/assets/logo-square.png` manteve o mesmo caminho e dimensões, mas foi otimizada por quantização para reduzir o peso do download.

## CSP

`next.config.js` agora envia `Content-Security-Policy` com:

- `default-src 'self'`
- scripts/styles necessários ao aplicativo
- conexão explícita ao Supabase do projeto
- suporte ao Service Worker
- bloqueio de objetos/plugins
- `frame-ancestors 'none'`
- `form-action 'self'`

A política foi mantida compatível com os estilos inline existentes para não alterar a interface.

## Versões: histórico da Fase 5 e estado atual

A Fase 5 foi executada quando o projeto utilizava Next.js 16.3.3, Recharts 3.10.1, Supabase JS 2.112.4, ESLint 9.39.4 e Vitest 4.1.12. Esses números são um registro histórico do lote, não a relação de versões atuais.

Em 26/12/2026, a stack de referência é:

- Node.js 24
- Next.js 16.5.3
- React / React DOM 19.3.1
- Recharts 3.11.3
- Supabase JS (npm) 2.121.0
- Supabase JS nas Edge Functions (Deno/JSR) 2.121.0, fixado em `supabase/functions/delete-account/deno.json`
- ESLint 10.17.0 e `eslint-config-next` 16.5.3
- Vitest 5.1.2
- Deno 2.9.10 para verificação da Edge Function

A fonte de verdade para dependências npm é `package.json` + `package-lock.json`; para a Edge Function, é o `deno.json` próprio. Não fazer downgrade apenas para silenciar avisos de peer dependency: o Next.js 16.4+ declara suporte ao ESLint 10, mas alguns plugins internos ainda não atualizaram seus peer ranges.

## Estado anterior da CSP — baseline histórico de 28/12/2026

A CSP permanece deliberadamente com `script-src 'self' 'unsafe-inline'` e `style-src 'self' 'unsafe-inline'`. A aplicação usa Pages Router, estilos inline e um Service Worker que mantém a rota raiz como shell offline. Uma CSP com nonce precisa tratar renderização dinâmica, `_document`, cache/offline e atualização do Service Worker em conjunto; trocar somente o header poderia bloquear a hidratação ou tornar o shell offline inconsistente.

No snapshot de 28/12/2026, a remoção de `unsafe-inline` ainda era um hardening futuro. Esse estado foi superado pelas PRs #228 e #229 em 29/12/2026. O baseline Report-Only descrito nesta seção permanece como registro histórico; não representa a política efetiva atualmente publicada.

O E2E de produção somente leitura e o E2E Preview contra QA validam a presença da política Report-Only, confirmam que as violações têm `disposition=report`, e registram um resumo dos directives/recursos reportados no log do workflow. A coleta é feita no browser, sem endpoint público de relatório, sem enviar conteúdo financeiro e sem persistir payloads CSP no backend. O baseline deve ser analisado antes de qualquer etapa de enforcement.

Uma CSP nonce-based no Pages Router requer nonce único por requisição e renderização dinâmica; isso pode desativar otimizações estáticas/ISR e alterar o comportamento de CDN. O app também utiliza estilos inline de React e um shell offline gerenciado pelo Service Worker. Portanto, não trocar os headers de enforcement até que o E2E demonstre um conjunto de exceções controlado e a estratégia de cache/offline tenha sido aprovada.

### Baseline observado em 28/12/2026

A política Report-Only foi validada em dois ambientes com Playwright, sem bloqueio de recursos:

| Ambiente | Violações Report-Only | Directives observadas | Violações na política efetiva |
|---|---:|---|---:|
| Production | 3 | `script-src-elem`, `style-src-elem` | 0 |
| Preview / QA | 4 | `script-src-elem`, `style-src-elem` | 1 (evento de recurso injetado pelo ambiente Preview; a próxima coleta registra URI/diretiva sem incluir conteúdo do recurso) |

No Production, os três eventos Report-Only correspondem a script inline do documento, estilo inline do documento e estilo inline originado de chunk Next.js. Não houve bloqueios na CSP efetiva. No Preview foi observado um evento adicional de script externo do domínio `vercel.live`, injetado pela infraestrutura de feedback da Vercel. A coleta detalhada seguinte confirmou que o único evento de enforcement do Preview também corresponde a `script-src-elem` bloqueando `https://vercel.live/_next-live/feedback/feedback.js`; Production teve zero eventos de enforcement. Esse recurso de feedback é próprio do Preview, não uma dependência de runtime do app. O ambiente Preview não deve ser usado como baseline puro de aplicação para terceiros que só existam durante a visualização de Preview.

Execuções:
- Production pós-merge: [run 52319112837](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52319112837) — 10/10 E2E aprovados.
- Preview/QA: [run 52318836070](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52318836070) — 10/10 E2E aprovados.

Próxima etapa de CSP:
1. Manter o baseline efetivo do Production (não o Preview) como referência.
2. Inspecionar a origem do script e estilo inline gerados pelo Pages Router e componentes.
3. Avaliar nonce por requisição apenas depois de medir o custo de renderização dinâmica e perda de cache/CDN.
4. Tratar estilos inline de componentes separadamente: nonce em `<style>` não autoriza automaticamente atributos de estilo inline.

A documentação oficial atual do Next.js Pages Router explica que nonces são gerados por requisição antes da renderização e requerem páginas dinamicamente renderizadas, desativando static optimization/ISR e cache CDN padrão. Essa troca precisa de análise de custo e compatibilidade offline antes de enforcement.

## Validação

A versão atual deve passar CI completo (ESLint, testes unitários, build, lockfile, Deno check e auditoria npm), E2E Preview contra QA e E2E de produção somente leitura antes de qualquer release.


## 14. Enforcement completo em Production — PRs #228 e #229 (2026-12-29)

As PRs #228 (`style-src`) e #229 (remoção de `unsafe-inline` sem perder renderização estática) foram integradas. A política efetiva consultada diretamente em `https://contabilidade-pj.vercel.app/` contém:

```text
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; style-src-elem 'self'; style-src-attr 'none'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://qthvrxnldlttvyspnesc.supabase.co wss://qthvrxnldlttvyspnesc.supabase.co; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; media-src 'self'
```

- `unsafe-inline` não está presente em `script-src`, `style-src`, nem em outra diretiva da política efetiva.
- `unsafe-eval` também não está presente. `wasm-unsafe-eval` permanece especificamente para compilar o WebAssembly usado pelo Worker Argon2id; não autoriza avaliação dinâmica de JavaScript.
- `style-src-elem 'self'` e `style-src-attr 'none'` bloqueiam elementos/atributos de estilo inline não autorizados.
- A política Report-Only também não permite `unsafe-inline`; inclui `https://vercel.live` em `script-src` apenas para o recurso de feedback do ambiente de Preview.
- O deployment Production `dpl_DTqzoQ34svwdbnaYN24zPaAmrdGm` está `READY`. Os workflows E2E read-only de Preview/QA e Production, executados após os merges, concluíram com sucesso.

A análise de risco de nonce continua válida como alternativa arquitetural, mas deixou de ser requisito para remover `unsafe-inline`: o enforcement atual já foi endurecido sem introduzir nonce por requisição ou sacrificar o shell estático/offline.
