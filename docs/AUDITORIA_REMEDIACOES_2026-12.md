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

O workflow `Supabase Migration Governance` agora também compara, em execução manual ou agendada, as migrations locais com o histórico remoto usando `supabase migration list`. Configure o secret `SUPABASE_DB_URL` no GitHub Actions com uma connection string PostgreSQL percent-encoded e credencial de banco apropriada.

A comparação é somente leitura. Se detectar divergência, o job falha e publica o relatório. **Não execute `migration repair`, `db push` ou `migration up` automaticamente.** A diferença deve ser investigada manualmente antes de qualquer reconciliação. Migrations antigas aplicadas podem não ter mais seus arquivos SQL locais; não apague nem recrie histórico para “fazer passar”.

## 4. Auditoria de dependências

A exceção temporária `GHSA-VFJ7-8CJW-P6XM` foi mantida porque esta execução não conseguiu reinstalar e auditar a árvore npm com confiabilidade. Agora possui prazo de revisão em 15/12/2026: depois dessa data, o CI falha até que a exceção seja removida ou reavaliada. Não significa que a vulnerabilidade foi corrigida.

## 5. Variáveis Vercel

A auditoria encontrou variáveis públicas/legadas Supabase e variáveis de conexão PostgreSQL, além de chaves privilegiadas. Não foram removidas. Antes de excluir qualquer variável, rastreie referências em código, funções, configurações de build e runtime. Nunca exponha valores descriptografados. `NEXT_PUBLIC_SUPABASE_ANON_KEY` pode ser legado, mas sua remoção exige confirmar que o código implantado usa somente `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## 6. Proteção contra senhas vazadas

O Supabase reportou `auth_leaked_password_protection` como warning. A ativação é feita no painel Supabase, em Authentication / Security and Protection (a nomenclatura pode variar), e depende da disponibilidade do recurso no plano/projeto. Verifique a elegibilidade e ative a proteção contra senhas comprometidas. Não é uma alteração de schema e não foi executada pelo código.

## 7. Backup, restore e sincronização

A suíte unitária existente já cobre validação de backup, limite de tamanho, rejeição de campos/tipos inválidos, restore transacional, rollback quando a gravação remota falha, restauração offline e idempotência. Esses testes permanecem no CI (`npm test`). A suíte E2E real deve rodar somente na conta QA isolada, pois cria e exclui lançamentos.

## 8. Verificações após upload/merge

1. Configure os secrets QA e `SUPABASE_DB_URL` antes de executar os workflows correspondentes.
2. Execute `CI` e confirme lint, testes, build e auditoria de dependências.
3. Execute `Supabase Migration Governance` manualmente e inspecione o artefato de paridade.
4. Execute `E2E QA — conta isolada` e confirme que os marcadores de teste foram removidos pela própria suíte.
5. No painel Supabase, avalie leaked password protection.
6. No painel Vercel, faça revisão de dependências das variáveis antes de qualquer remoção.

## Escopo de segurança

Nenhum arquivo de layout ou dado de usuário foi alterado. Nenhuma migration foi criada, aplicada, reparada ou removida. Nenhuma variável, secret, conta ou configuração externa foi modificada por estes arquivos.
