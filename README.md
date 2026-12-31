# Marcus Vinícius Porto Souza LTDA — Gestão Financeira PJ

Aplicativo de gestão financeira para dentista PJ (Simples Nacional).

## Tecnologias

- Node.js 24
- Next.js 16.5.3
- React 19.3.1
- React DOM 19.3.1
- Recharts 3.11.3
- Supabase Auth
- Supabase JavaScript SDK 2.121.0
- Supabase PostgreSQL
- Row Level Security (RLS)
- IndexedDB para armazenamento financeiro local criptografado (AES-GCM-256)
- Argon2id em Worker para derivação/desbloqueio da chave do cofre local
- localStorage somente como origem de migração de dados legados; não é armazenamento financeiro ativo
- PWA
- ESLint 10.17.0
- Vitest 5.1.2
- Deno 2.9.10 para validar a Edge Function

As versões instaladas são controladas pelo `package-lock.json`. Não faça downgrade de dependências para silenciar avisos de peer dependency sem antes validar compatibilidade, lint, testes e build. A decisão atual para ESLint 10 e os avisos transitivos conhecidos está documentada em [docs/ESLint-10-PEER-COMPATIBILITY.md](docs/ESLint-10-PEER-COMPATIBILITY.md).

## Arquitetura de persistência e sincronização

A persistência utiliza uma arquitetura **online-first com cofre local criptografado e fila offline**. O `LocalVaultGate` impede a abertura da aplicação até que o cofre da conta autenticada esteja configurado e desbloqueado.

```text
Usuário autenticado
       ↓
LocalVaultGate (frase-senha + chave de recuperação)
       ↓
IndexedDB por user_id (envelopes AES-GCM-256)
       ├─ cache financeiro criptografado
       └─ fila offline criptografada
       ↓ sincronização autenticada
Supabase RPC save_app_state
       ↓
public.app_state + RLS por usuário
```

A chave do cofre é derivada/desbloqueada com Argon2id em Worker; os dados locais são protegidos por AES-GCM-256. As chaves antigas em `localStorage` são lidas apenas para migração automática e compatibilidade com versões anteriores. Novos dados financeiros não devem ser persistidos em texto puro nesse armazenamento.

O aplicativo não sobrescreve silenciosamente uma versão mais nova da nuvem. Em caso de alteração concorrente, o conflito é apresentado ao usuário para escolha explícita.

## Segurança e autenticação

- Supabase Auth para autenticação.
- Fluxo de recuperação de senha com atualização de senha após `PASSWORD_RECOVERY`.
- Validação de senha mínima de 8 caracteres no cliente.
- MFA é opcional e não é exigido pelo aplicativo.
- RLS permanece como camada de autorização dos dados.
- As variáveis `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e `NEXT_PUBLIC_SITE_URL` são configuradas por ambiente.
- Nunca colocar `service_role` ou outro segredo em variável `NEXT_PUBLIC_*`.
- A proteção contra senhas vazadas depende do recurso disponível no plano do Supabase; no plano gratuito utilizado neste projeto, esse recurso não é ativado.
- A API de observabilidade aplica um limite local por IP, com janela curta e hash SHA-256 do endereço. O limite é best-effort por instância serverless; não substitui um rate limit global compartilhado.

## Visibilidade do repositório e planos gratuitos

O repositório GitHub é **intencionalmente público**. Essa é uma decisão arquitetural aprovada para preservar Rulesets e uso gratuito dos runners padrão do GitHub Actions no plano Free, além de manter a integração Vercel Hobby sem as restrições adicionais aplicáveis a repositórios privados. Não alterar para privado nem tratar a visibilidade pública como pendência de segurança sem solicitação explícita e análise prévia de impacto/custos.

A publicação do código não torna os dados financeiros públicos: a segurança dos dados depende de Supabase Auth, RLS, políticas por usuário e armazenamento de segredos fora do repositório. Nunca versionar chaves `service_role`, senhas, tokens ou credenciais.

A decisão detalhada, incluindo as ressalvas de Rulesets, Actions e Vercel Hobby, está em `docs/PLATFORM_FREE_LIMITS_AND_COMPATIBILITY.md`.

## PWA e funcionamento offline

O Service Worker:

- mantém o shell da aplicação disponível para navegação offline;
- utiliza cache versionado;
- utiliza cache-first para assets imutáveis do build;
- não armazena dados financeiros;
- não intercepta `/api/` nem chamadas externas/Supabase;
- mantém cache e fila financeira por usuário no IndexedDB criptografado;
- utiliza `localStorage` apenas como origem de migração de estruturas legadas, nunca como destino de novas gravações financeiras.

Para instalar no iPhone:

1. Abra o endereço de produção no Safari.
2. Toque em Compartilhar.
3. Escolha **Adicionar à Tela de Início**.

## Variáveis de ambiente

Crie `.env.local` em desenvolvimento ou configure as mesmas variáveis na Vercel:

```env
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=SUA_CHAVE_PUBLICAVEL
```

Nunca envie `.env.local` ao GitHub.

## Desenvolvimento local

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

## Validação local

```bash
npm run lint
npm test
npm run build
deno check supabase/functions/delete-account/index.ts
```

## CI / GitHub Actions

O CI utiliza Node.js 24 e Deno 2.9.10 e valida:

1. instalação com `npm ci`;
2. ESLint;
3. testes unitários;
4. build de produção;
5. reprodutibilidade do lockfile;
6. tipagem/imports da Edge Function `delete-account`;
7. auditoria de dependências com severidade alta.

O workflow de reparo de dependências é manual e não grava alterações no repositório. Qualquer mudança em `package.json` ou `package-lock.json` precisa entrar por Pull Request revisada.

## Vercel e separação de ambientes

Mantenha os destinos do Supabase separados por ambiente:

- **Production:** `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` do projeto Supabase de produção (`qthvrxnldlttvyspnesc`).
- **Preview:** as mesmas variáveis do projeto Supabase QA (`iuthzochhxqhqawvymvu`). Previews de branches de trabalho nunca devem apontar para o banco de produção.
- **Branch `qa`:** utiliza o mesmo backend QA, com credenciais de teste sintéticas.

As duas variáveis `NEXT_PUBLIC_*` são públicas e podem ser incorporadas ao bundle. Nunca configure `SUPABASE_SERVICE_ROLE_KEY` na Vercel, no `.env.local` ou em qualquer variável `NEXT_PUBLIC_*`. Essa chave permanece exclusivamente nos secrets do projeto Supabase, usados pela Edge Function `delete-account`.

Depois de alterar variáveis da Vercel, gere um novo deployment para que a build incorpore os valores atualizados. O E2E de Preview utiliza a conta sintética do ambiente GitHub `qa` e mantém a guarda read-only.

## Documentação dos lotes

- **Lote H — PWA + Segurança + Auditoria Final:** `docs/LOTE_H_AUDITORIA.md`
- **Lote K — Auth & Security:** `docs/LOTE_K_AUTH_SECURITY.md`
- **Lote M — Infraestrutura / CI:** `docs/LOTE_M_INFRA_CI.md`
- **Lote N — Supabase Security Final:** `docs/LOTE_N_SUPABASE_SECURITY.md`
- **Lote O — PWA + CI/QA Final:** `docs/LOTE_O_PWA_CI_QA.md`
- **Lote P — Documentation Cleanup:** `docs/LOTE_P_DOCUMENTATION.md`
- **Lote 05 — Vercel e infraestrutura:** `docs/LOTE_05_VERCEL_INFRA.md`
- **Lote 06 — Observabilidade e estabilidade:** `docs/LOTE_06_OBSERVABILIDADE.md`
- **Lote Q — Final Hardening & Release QA:** `docs/LOTE_Q_FINAL_HARDENING.md`
- **Supabase Migration Ledger:** `docs/SUPABASE_MIGRATION_LEDGER.md`
- **Fase 5 — Refatoração, performance, CSP e documentação:** `docs/FASE_5_REFACTOR_PERFORMANCE_CSP.md`
- **Compatibilidade e restrições dos planos gratuitos:** `docs/PLATFORM_FREE_LIMITS_AND_COMPATIBILITY.md`

## Observações

- O layout e a estrutura visual da aplicação não fazem parte deste lote de manutenção.
- O estado financeiro permanece armazenado como documento JSON em `app_state`.
- A resolução de conflitos continua explícita para evitar perda silenciosa de dados.
- O motor tributário não foi alterado por este lote.
