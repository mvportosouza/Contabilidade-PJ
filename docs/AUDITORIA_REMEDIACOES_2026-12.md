# Auditoria — plano de remediação (01/12/2026)

Este documento acompanha as correções de CI e as ações que dependem de configuração externa. Nenhuma rotina deste pacote aplica migrations, altera dados, remove variáveis da Vercel ou muda configurações de autenticação no Supabase.

## 1. E2E isolado em QA

O workflow `E2E QA — conta isolada` executa em dias úteis e manualmente. Ele bloqueia explicitamente o domínio de produção e exige os três secrets:

- `E2E_QA_BASE_URL`: URL HTTPS do ambiente de QA (não usar `https://contabilidade-pj.vercel.app`).
- `E2E_QA_EMAIL`: usuário exclusivo de QA.
- `E2E_QA_PASSWORD`: senha exclusiva de QA.

A suíte cria, edita e exclui lançamentos de teste; portanto, a conta deve conter somente dados sintéticos. Não reutilize a conta principal nem credenciais pessoais. Os antigos secrets `E2E_EMAIL` e `E2E_PASSWORD` não são lidos pelo novo workflow e podem ser removidos do GitHub depois de confirmar que nenhum outro workflow os utiliza.

## 2. Playwright

A configuração foi consolidada em `playwright.config.js`. Removido `playwright.config.mjs`, que duplicava opções e podia produzir resultados diferentes conforme a descoberta de configuração. A versão do runner continua instalada pelo workflow sem modificar `package-lock.json`.

## 3. Histórico de migrations

O workflow `Supabase Migration Governance` da branch `main` executa a comparação de Production após push, por agenda e manualmente, usando `supabase migration list` e `SUPABASE_DB_URL` exclusivo de Production. Separadamente, `.github/workflows/qa-migration-governance.yml` executa comparação QA automaticamente após push na branch `qa` e também permite `workflow_dispatch`; usa somente `QA_SUPABASE_DB_URL` no GitHub Environment `qa`. Esse secret deve conter a URI do Supabase Session Pooler, compatível com IPv4 (porta 5432, usuário que identifique o projeto `iuthzochhxqhqawvymvu`), e nunca a conexão direta IPv6 nem o segredo de Production.

A comparação de histórico remoto é feita exclusivamente contra a Seção 6 de `docs/SUPABASE_MIGRATION_LEDGER.md`. As entradas de QA no apêndice são excluídas. O job falha se houver versão remota de produção sem registro no ledger ou versão documentada que não exista no histórico remoto. Divergências históricas entre timestamps/nomes locais e remotos, arquivos SQL históricos ausentes e versões locais não aplicadas são reportadas como informativas, pois já estão documentadas; não são corrigidas nem renomeadas automaticamente.

O workflow também impede modificar, excluir, renomear ou copiar migrations existentes e exige que novas migrations usem o padrão `YYYYMMDDHHMMSS_descricao.sql`. O relatório de paridade e o resumo de governança são publicados como artefatos. A operação `migration list` é somente leitura. **Não execute `migration repair`, `db push` ou `migration up` automaticamente.** Qualquer divergência real deve ser investigada manualmente antes de uma reconciliação.

## 4. Auditoria de dependências

A exceção temporária `GHSA-VFJ7-8CJW-P6XM` foi mantida porque esta execução não conseguiu reinstalar e auditar a árvore npm com confiabilidade. Agora possui prazo de revisão em 15/12/2026: depois dessa data, o CI falha até que a exceção seja removida ou reavaliada. Não significa que a vulnerabilidade foi corrigida.

## 5. Variáveis Vercel

A auditoria encontrou variáveis públicas/legadas Supabase e variáveis de conexão PostgreSQL, além de chaves privilegiadas. Não foram removidas. Antes de excluir qualquer variável, rastreie referências em código, funções, configurações de build e runtime. Nunca exponha valores descriptografados. `NEXT_PUBLIC_SUPABASE_ANON_KEY` pode ser legado, mas sua remoção exige confirmar que o código implantado usa somente `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## 6. Proteção contra senhas vazadas e requisito mínimo de senha

Duas limitações estão explicitamente aceitas e fora do escopo de remediação: Leaked Password Protection permanece desabilitada porque o recurso não está disponível na restrição atual do plano Free; Password Requirements permanece com mínimo de 6 caracteres por decisão expressa. Não tentar habilitar a primeira opção nem elevar o mínimo como parte dos lotes atuais. Só reavaliar mediante mudança do plano/recurso ou nova decisão do usuário.

## 7. Backup, restore e sincronização

A suíte unitária existente já cobre validação de backup, limite de tamanho, rejeição de campos/tipos inválidos, restore transacional, rollback quando a gravação remota falha, restauração offline e idempotência. Esses testes permanecem no CI (`npm test`). A suíte E2E real deve rodar somente na conta QA isolada, pois cria e exclui lançamentos.

## 8. Verificações após upload/merge

1. Configure os secrets QA e `SUPABASE_DB_URL` antes de executar os workflows correspondentes.
2. Execute `CI` e confirme lint, testes, build e auditoria de dependências.
3. Execute `Supabase Migration Governance` manualmente e inspecione o artefato de paridade.
4. Execute `E2E QA — conta isolada` e confirme que os marcadores de teste foram removidos pela própria suíte.
5. Manter documentadas como limitações aceitas: Leaked Password Protection desabilitada no plano Free e requisito mínimo de senha em 6 caracteres. Não abrir essas duas configurações como pendências do lote.
6. No painel Vercel, faça revisão de dependências das variáveis antes de qualquer remoção.

## Escopo de segurança

Nenhum arquivo de layout ou dado de usuário foi alterado. Nenhuma migration foi criada, aplicada, reparada ou removida. Nenhuma variável, secret, conta ou configuração externa foi modificada por estes arquivos.


## 9. Lote 02 — governança Supabase (verificação 09/12/2026)

### Estado verificado ao vivo

- Produção: projeto qthvrxnldlttvyspnesc, PostgreSQL 17.6, status ACTIVE_HEALTHY, 18 migrations no histórico remoto.
- QA: projeto iuthzochhxqhqawvymvu, PostgreSQL 17.12.0.002, status ACTIVE_HEALTHY, 2 migrations bootstrap no histórico remoto.
- Produção: public.app_state e public.profiles presentes, ambas com RLS habilitado; contagem observada: app_state = 2 linhas e profiles = 0 linhas.
- Edge Function delete-account: ACTIVE, versão 10, verify_jwt=true.
- As duas histórias remotas foram consultadas separadamente. Nenhuma reconciliação ou gravação foi feita.

### Resultado da revisão do repositório

Foram alterados somente três arquivos na branch lote-02-supabase-governance:

- .github/workflows/supabase-migration-governance.yml — separa a leitura do ledger de produção do apêndice QA, valida a paridade remota, registra divergências históricas locais como informativas, protege migrations existentes contra edição/remoção/renomeação e publica relatório detalhado.
- docs/SUPABASE_MIGRATION_LEDGER.md — registra o snapshot live de produção e QA, a contagem atual de tabelas, a função delete-account e as regras de governança do Lote 02.
- docs/AUDITORIA_REMEDIACOES_2026-12.md — atualiza o procedimento, as limitações de autenticação aceitas e o resultado da auditoria.

Nenhum arquivo SQL, supabase/config.toml, código de aplicação, layout, dado, secret GitHub, variável Vercel ou configuração Supabase foi alterado. Não houve deploy, migration apply, migration repair, db push ou migration up.

### Validação posterior obrigatória

Depois de abrir o PR, aguardar os checks de CI do GitHub e integrar somente com todos os checks verdes. O push do merge na branch main aciona automaticamente a comparação remota de produção em modo somente leitura. Inspecionar os dois arquivos do artefato supabase-migration-governance. A etapa remota depende de SUPABASE_DB_URL configurada com a connection string de produção. Se o secret estiver ausente, não trocar a conexão para QA; corrigir apenas o secret de produção. O disparo manual continua disponível para verificações adicionais.

O Lote 02 só deve ser considerado concluído após o PR ser integrado e a execução automática de pós-merge na main confirmar paridade de produção com a Seção 6. A auditoria remota atual confirmou as 18 entradas; a execução pós-merge deverá reconfirmá-las pelo workflow e publicar os artefatos.