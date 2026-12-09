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

A migration `20261209205522_lote_03_distributed_edge_rate_limit.sql` foi aplicada exclusivamente no projeto QA `iuthzochhxqhqawvymvu`. A produção `qthvrxnldlttvyspnesc` não recebeu migration nem deploy.

A Edge Function atualizada está implantada somente no QA como versão 3 (`verify_jwt=true`). A execução integral pelo workflow `qa-account-lifecycle.yml` ocorre em pushes da branch de revisão e, depois do merge, pode ser iniciada manualmente na `main`; depende apenas da configuração única do secret administrativo do ambiente GitHub `qa`. O deploy de produção permanece bloqueado até revisão e aprovação explícita.

## Testes obrigatórios

1. Dez chamadas concorrentes com o mesmo hash: cinco permitidas e cinco bloqueadas.
2. Respostas bloqueadas com `retry_after_seconds > 0`.
3. Falha do RPC retorna 503 sem excluir a conta.
4. Limite excedido retorna 429 e `Retry-After`.
5. Exclusão real remove Auth, profile e app_state pela Edge Function.
6. O workflow remove a conta sintética mesmo após falha intermediária.
