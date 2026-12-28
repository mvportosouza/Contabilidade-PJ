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

## Estado atual da CSP

A CSP permanece deliberadamente com `script-src 'self' 'unsafe-inline'` e `style-src 'self' 'unsafe-inline'`. A aplicação usa Pages Router, estilos inline e um Service Worker que mantém a rota raiz como shell offline. Uma CSP com nonce precisa tratar renderização dinâmica, `_document`, cache/offline e atualização do Service Worker em conjunto; trocar somente o header poderia bloquear a hidratação ou tornar o shell offline inconsistente.

A remoção de `unsafe-inline` em scripts e estilos fica como hardening separado, condicionado a um desenho compatível com Pages Router, shell offline e cache/CDN. Em 28/12/2026 foi adicionada uma segunda política `Content-Security-Policy-Report-Only`, sem `unsafe-inline` em `script-src` e `style-src`. A política aplicada (`Content-Security-Policy`) permaneceu inalterada: o shadow policy apenas registra eventos no navegador e não bloqueia recursos.

O E2E de produção somente leitura e o E2E Preview contra QA validam a presença da política Report-Only, confirmam que as violações têm `disposition=report`, e registram um resumo dos directives/recursos reportados no log do workflow. A coleta é feita no browser, sem endpoint público de relatório, sem enviar conteúdo financeiro e sem persistir payloads CSP no backend. O baseline deve ser analisado antes de qualquer etapa de enforcement.

Uma CSP nonce-based no Pages Router requer nonce único por requisição e renderização dinâmica; isso pode desativar otimizações estáticas/ISR e alterar o comportamento de CDN. O app também utiliza estilos inline de React e um shell offline gerenciado pelo Service Worker. Portanto, não trocar os headers de enforcement até que o E2E demonstre um conjunto de exceções controlado e a estratégia de cache/offline tenha sido aprovada.

## Validação

A versão atual deve passar CI completo (ESLint, testes unitários, build, lockfile, Deno check e auditoria npm), E2E Preview contra QA e E2E de produção somente leitura antes de qualquer release.
