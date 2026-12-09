# Lote 05 — Vercel e infraestrutura

**Data da auditoria:** 2026-12-09  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Vercel:** projeto `contabilidade-pj` (Hobby)  
**Supabase produção:** `qthvrxnldlttvyspnesc`  
**Supabase QA:** `iuthzochhxqhqawvymvu`

## Objetivo e limites

Reduzir a ambiguidade das variáveis de ambiente, impedir que Preview aponte para dados de produção, manter QA isolado e registrar o estado da antiga automação NFS-e.

Não foram alterados layout, componentes, lógica financeira, dados de usuários, schema, migrations aplicadas ou Edge Functions.

## Matriz final de ambientes

| Ambiente Vercel | `NEXT_PUBLIC_SUPABASE_URL` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
|---|---|---|
| Production | Projeto Supabase de produção | Chave publishable de produção |
| Preview (todas as branches) | Projeto Supabase QA | Chave publishable QA |

A branch `qa` usa o mesmo backend QA do Preview. A configuração foi normalizada para quatro variáveis no total, duas por ambiente, sem sobreposição de Production e Preview.

As chaves publishable são próprias para uso no cliente. Nenhuma chave `service_role` deve existir na Vercel ou em `.env.local`.

## GitHub Actions

- `CI`: lint, Vitest, build e auditoria de dependências.
- `E2E produção`: somente leitura, com credencial específica de produção.
- `E2E Preview`: somente leitura, com credenciais do GitHub Environment `qa`; valida antes do teste que a CSP do deployment aponta para o projeto QA e não para produção.
- `E2E QA`: escrita sintética restrita à branch `qa`, conta de teste e projeto Supabase QA.

A suíte read-only bloqueia POST/PUT/PATCH/DELETE para o domínio da aplicação, REST, Storage e Edge Functions do Supabase. O POST de autenticação `/auth/v1/token` permanece permitido para login.

## Variáveis e segredos

- A Vercel contém somente as variáveis públicas necessárias para inicializar o cliente Supabase.
- `SUPABASE_SERVICE_ROLE_KEY` foi removida do arquivo de exemplo de ambiente do frontend. Permanece exclusivamente como secret gerenciado pelo Supabase para a Edge Function `delete-account`.
- `SUPABASE_DB_URL` permanece como secret do GitHub Actions para o workflow read-only de migration governance; deve apontar apenas para produção.
- `VERCEL_AUTOMATION_BYPASS_SECRET` permanece como secret do GitHub Actions, necessário para acessar deployments protegidos; não é variável da aplicação.

## NFS-e — legado

A busca no código atual não encontrou integração ativa com Contabilizei, emissão, OTP ou chamadas NFS-e.

As referências remanescentes são históricas:
- migrations `nfse_automation_runs`, `nfse_consume_otp_atomic` e `nfse_draft_preview_phase`;
- migration de limpeza `20261126103509_remove_nfse_automation_artifacts`;
- documentação de governança que registra a origem e a remoção.

A migration de limpeza já foi aplicada em produção e removeu `public.nfse_automation_runs` e `public.consume_nfse_otp(uuid)`. As entradas históricas do ledger foram preservadas intencionalmente. Não devem ser apagadas, renomeadas, reexecutadas ou reconstruídas.

## Validação de plataforma observada antes do merge

- Vercel Production: deployment READY e HTTP 200.
- Vercel Preview da branch `qa`: deployment READY e HTTP 200.
- CSP de produção apontava para `qthvrxnldlttvyspnesc.supabase.co`.
- CSP do deployment QA apontava para `iuthzochhxqhqawvymvu.supabase.co`.
- Supabase produção e QA: ambos ACTIVE_HEALTHY.
- Edge Function `delete-account`: ativa nos dois projetos, com `verify_jwt=true`.
- O único aviso Supabase identificado nos dois projetos foi `Leaked Password Protection Disabled`, já documentado como limitação do plano atual.

## Critérios para concluir

1. CI e E2E Preview read-only aprovados na PR.
2. E2E produção read-only aprovado após merge.
3. E2E QA isolado permanece verde.
4. Variáveis Vercel verificadas com Production e Preview em destinos distintos.
5. Deployments recentes de Production e Preview respondem HTTP 200 e a CSP confirma o backend esperado.
6. Merge na `main` e remoção da branch temporária.

Nenhum comando de migration, DDL, DML ou alteração de dados foi executado neste lote.


## Atualização da configuração Vercel — 2026-12-09

A normalização foi aplicada diretamente ao projeto Vercel `contabilidade-pj`:
- `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` de produção: target exclusivo `production`.
- As duas variáveis QA: target exclusivo `preview`, sem restrição de branch, para que todo Preview use o backend isolado.
- Não foi criada variável duplicada; os registros QA existentes foram reaproveitados.
- A configuração publicada foi consultada novamente e retornou quatro registros, dois por target.

O primeiro deployment Preview da branch desta PR havia iniciado antes da alteração das variáveis e ainda apresentava a origem CSP de produção. Ele não foi considerado válido para a nova configuração. Esta atualização documental aciona um novo build da branch, que deve ser validado por HTTP/CSP e pelo E2E read-only antes do merge.
