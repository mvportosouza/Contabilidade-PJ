# Lote 08 — Revisão final de segurança

**Data da auditoria:** 10/12/2026  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Branch-base:** `main`  
**Escopo:** Supabase Production e QA, Vercel Production/Preview, GitHub Actions e código-fonte da aplicação.

## Conclusão executiva

**Não foram identificados achados críticos ou altos no escopo verificado.** Os controles efetivos de acesso às tabelas e às funções existentes estão restritos. O rate limit distribuído e a exclusão de conta estão implementados e possuem evidência automatizada de aprovação.

Há uma **melhoria preventiva de prioridade moderada**: os privilégios padrão de funções criadas pela role gerenciada `supabase_admin` no schema `public` ainda incluem `EXECUTE` para `anon` e `authenticated`. As funções de aplicação atualmente existentes têm ACLs explícitas e não herdam acesso indevido. A recomendação é avaliar uma correção controlada dos defaults em etapa própria, sem alterar defaults de schemas internos nem executar revogação global sem análise de impacto.

## Ambientes verificados

| Ambiente | Projeto Supabase | Estado |
|---|---|---|
| Produção | `qthvrxnldlttvyspnesc` | ACTIVE_HEALTHY |
| QA | `iuthzochhxqhqawvymvu` | ACTIVE_HEALTHY |
| Vercel Production | `contabilidade-pj` | Deployment READY |
| Vercel Preview/QA | branch `qa` | Deployment READY |

Os deployments de produção e QA apontam para projetos Supabase distintos. As variáveis Vercel listadas para o browser são somente `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, com escopos separados de production e preview; não foram encontradas variáveis de service-role na listagem. Nenhum valor de chave é reproduzido neste relatório.

## 1. Privilégios de schema e execução de funções

### Schema

- `public`: `USAGE` permitido às roles de cliente, mas `CREATE` negado a `anon`, `authenticated` e `service_role`.
- `private`: sem `USAGE` e sem `CREATE` para `anon`, `authenticated` e `service_role`.
- A tabela `private.edge_rate_limits` tem RLS habilitado e nenhum grant direto para as roles cliente ou service-role.

### Funções existentes no schema public (produção)

| Função | SECURITY DEFINER | EXECUTE anon | EXECUTE authenticated | Resultado |
|---|---:|---:|---:|---|
| `consume_edge_rate_limit` | Sim | Não | Não | Restrita a service_role |
| `rls_auto_enable` | Sim | Não | Não | Restrita a postgres/service_role |
| `save_app_state` | Não | Não | Sim | SECURITY INVOKER; acesso autenticado |
| `set_updated_at` | Não | Não | Não | Sem execução direta pelo browser |

A função `consume_edge_rate_limit` usa `search_path` vazio e qualifica os objetos. A função `save_app_state` é SECURITY INVOKER e exige identidade autenticada.

### Defaults de funções — melhoria preventiva

A leitura de `pg_default_acl` mostrou que os defaults específicos de `supabase_admin` para o schema `public` incluem `EXECUTE` para `anon` e `authenticated`. Essa permissão não foi observada nas ACLs das funções atuais do aplicativo, pois foram revogadas/configuradas individualmente.

**Risco residual:** uma nova função criada no futuro sob esse owner poderá receber execução automaticamente, a menos que a migration revogue o privilégio explicitamente.

**Decisão desta auditoria:** não executar alteração de default ACL nesta revisão. O owner é administrado pela plataforma e também possui defaults distintos em schemas internos (`extensions`, `realtime`, `graphql_public` e `graphql`). Não se deve aplicar revogação global ou mexer nos schemas internos por inferência. Para novas funções no schema `public`, exigir `REVOKE EXECUTE FROM PUBLIC, anon, authenticated` e conceder somente os papéis estritamente necessários, com verificação live após a migration. Uma correção de default ACL deve ser planejada separadamente e testada quanto a permissões administrativas e regressões.

## 2. Exposição de chaves e referências no código

Foi realizada busca estática em 17 arquivos relevantes do frontend/configuração, incluindo componentes, páginas, `lib/supabaseClient.js`, `next.config.js` e `public/sw.js`.

Resultados:
- Nenhuma ocorrência de chave `sb_secret_...`, service-role key, JWT de service-role ou `SUPABASE_JWT_SECRET` nos arquivos inspecionados do frontend.
- O cliente ativo lê somente `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- A referência a `NEXT_PUBLIC_SUPABASE_ANON_KEY` em `lib/supabaseClient.js` é comentário de compatibilidade; o valor não é lido nem usado pelo cliente atual.
- Referências a `SUPABASE_SERVICE_ROLE_KEY` aparecem apenas na Edge Function server-side `delete-account` e a `QA_SUPABASE_SERVICE_ROLE_KEY` no script de teste executado pelo GitHub Actions.
- Vercel não reportou problemas de segurança nas variáveis publicáveis listadas.

**Limitação de evidência:** a API Vercel não disponibilizou a árvore de arquivos compilados do deployment Git (HTTP 404 para o endpoint de file tree) e a página pública não pôde ser aberta pela ferramenta web nesta sessão. Portanto, foi feita auditoria do código-fonte e das variáveis de ambiente, mas não uma varredura independente de cada chunk do bundle efetivamente servido.

## 3. Permissões e exclusão de conta

- `public.app_state` e `public.profiles` possuem RLS habilitado.
- `anon` não tem SELECT/INSERT/UPDATE/DELETE direto nessas tabelas.
- `authenticated` acessa linhas próprias conforme políticas baseadas em `auth.uid()`.
- `authenticated` não possui DELETE direto em `profiles`.
- As FKs de `profiles.id` e `app_state.user_id` para `auth.users.id` usam `ON DELETE CASCADE`.
- `delete-account` está ACTIVE nos dois projetos e `verify_jwt=true`.
- A função valida o Bearer token com `auth.getUser(token)`, deriva o alvo de exclusão do usuário validado e não aceita `user_id` do body.
- A função aplica limites de método, origem, tamanho da requisição e cabeçalho; os erros são genéricos e a resposta usa `Cache-Control: no-store`.
- O cliente limpa o estado local, sessão e caches após confirmação de exclusão no servidor.

## 4. Rate limit distribuído

- Armazenamento atômico em PostgreSQL na tabela `private.edge_rate_limits`.
- Chave é hash SHA-256 de identificador do projeto e usuário autenticado; o ID bruto não é persistido.
- Limite configurado: 5 chamadas por usuário em janela fixa de 10 minutos.
- Operação usa `INSERT ... ON CONFLICT DO UPDATE`, com contador serializado para a mesma chave.
- RPC `public.consume_edge_rate_limit`: SECURITY DEFINER, `search_path=''`, EXECUTE somente para `service_role`.
- Falha da RPC bloqueia a exclusão com HTTP 503 (fail closed); excesso retorna HTTP 429 com `Retry-After`.

### Evidência automatizada

O workflow QA de lifecycle cria conta descartável, efetua 10 chamadas concorrentes, exige exatamente 5 permitidas e 5 bloqueadas, confirma `retry_after_seconds` positivo, chama a Edge Function e verifica exclusão Auth e CASCADE das linhas de `profiles` e `app_state`. O cleanup da conta descartável é executado em `finally`.

A documentação e o ledger registram também teste concorrente em produção com chave sintética, 5/10 decisões esperadas e limpeza da chave de teste, sem manipular contas reais. O teste de lifecycle QA mais recente observado na branch `qa` concluiu com sucesso.

## 5. GitHub Actions e CI

No momento da checagem:
- Em `main`: CI, E2E produção somente leitura e Supabase Migration Governance concluíram com `success`.
- Em `qa`: CI e E2E QA isolado recentes concluíram com `success`.
- Houve execução QA anterior com falha em 09/12, seguida por execuções aprovadas em 09/12 e 10/12.
- Não havia pull requests abertos na consulta.

## 6. Findings e ações

| Severidade | Item | Situação |
|---|---|---|
| Crítica | Nenhum identificado | Sem achado |
| Alta | Nenhum identificado | Sem achado |
| Moderada / preventiva | Default EXECUTE de `supabase_admin` em `public` inclui anon/authenticated | Funções atuais estão restritas; avaliar correção controlada do default |
| Informativa | RLS sem policy em `private.edge_rate_limits` | Intencional: acesso apenas via RPC privilegiada |
| Aceita / fora do escopo | Leaked Password Protection desabilitada | Restrição do plano Free já aceita; não alterar |
| Limitação de auditoria | Bundle compilado não pôde ser enumerado via Vercel nesta sessão | Código-fonte e envs inspecionados; bundle runtime não certificado |

## Critério de saída

**Atendido para ausência de achados críticos/altos no escopo verificado.** Os privilégios correntes, isolamento RLS, ciclo de exclusão e rate limit apresentam controles coerentes e evidência de teste.

**Não declarar “bundle compilado 100% auditado”**: a limitação de acesso ao file tree foi registrada explicitamente. A melhoria moderada dos default privileges permanece documentada como ação preventiva futura e não é evidência de exposição atual de uma função existente.

## Arquivos e recursos que não foram alterados

Nenhuma migration foi aplicada, nenhum privilégio foi modificado, nenhum dado/usuário foi criado ou excluído, nenhuma chave foi rotacionada e nenhuma variável Vercel/GitHub foi alterada. Nenhuma mudança de frontend, layout, PWA ou workflows foi necessária nesta auditoria.
