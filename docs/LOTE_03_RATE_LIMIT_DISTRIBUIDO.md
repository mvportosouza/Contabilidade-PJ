# Lote 03 — Rate limit distribuído para exclusão de conta

## Escopo

Esta mudança substitui o contador em memória da Edge Function `delete-account` por um limitador persistido e atômico no PostgreSQL do Supabase.

## Decisão técnica

- Chave: SHA-256 de `delete-account:<project-ref>:<auth-user-id>`; o identificador bruto não é armazenado.
- Janela: 10 minutos; limite: 5 chamadas autenticadas por usuário.
- Concorrência: `INSERT ... ON CONFLICT DO UPDATE` serializa chamadas para a mesma chave.
- Bloqueio: HTTP 429 com cabeçalho `Retry-After`.
- Falha do RPC: HTTP 503 (fail closed); a exclusão não prossegue.
- Identidade: obtida somente após `auth.getUser(token)`; nenhum cabeçalho de IP encaminhado pelo cliente é usado.
- Armazenamento: `private.edge_rate_limits`, RLS habilitada, sem grants para roles clientes. RPC `public.consume_edge_rate_limit` com `SECURITY DEFINER`, `search_path` vazio e execução concedida somente a `service_role`.
- Retenção: contadores inativos há mais de 24 horas são removidos nas chamadas subsequentes.

## QA e produção

### QA
- Projeto: `iuthzochhxqhqawvymvu`.
- Migration version: `20261209205522`.
- Edge Function `delete-account`: ACTIVE v3, `verify_jwt=true`.
- O workflow de lifecycle passou, incluindo criação e exclusão de usuário sintético, verificação de CASCADE e teste concorrente com 5 liberações/5 bloqueios em 10 chamadas.

### Produção
- Projeto: `qthvrxnldlttvyspnesc`.
- Migration version registrada remotamente: `20261209213749`, com nome `lote_03_distributed_edge_rate_limit`. A ferramenta de aplicação do Supabase gerou timestamp distinto do arquivo versionado/QA `20261209205522_lote_03_distributed_edge_rate_limit.sql`; o histórico de produção documenta essa correspondência em `docs/SUPABASE_MIGRATION_LEDGER.md`.
- Edge Function `delete-account`: ACTIVE v11, `verify_jwt=true`; source SHA-256 `4a04b836c35d88ef94125201aeb55c911f2353e8894f1c9cee10aeac73667bbc`. O conteúdo implantado foi comparado com o código do QA v3 e é idêntico.
- A tabela privada tem RLS habilitada, sem privilégios diretos de tabela para `anon`, `authenticated` ou `service_role`; a RPC é executável somente por `service_role`.
- Teste concorrente de produção: 10 chamadas simultâneas, exatamente 5 permitidas e 5 bloqueadas, com intervalo positivo para retry. A chave sintética foi removida e a tabela voltou a zero linhas.
- O teste de produção não excluiu nem alterou contas reais; o lifecycle completo com conta descartável permanece validado no QA.

## Testes obrigatórios

1. Dez chamadas concorrentes com o mesmo hash: cinco permitidas e cinco bloqueadas.
2. Respostas bloqueadas com `retry_after_seconds > 0`.
3. Falha do RPC retorna 503 sem excluir a conta.
4. Limite excedido retorna 429 e `Retry-After`.
5. Exclusão real remove Auth, profile e app_state pela Edge Function.
6. O workflow remove a conta sintética mesmo após falha intermediária.
