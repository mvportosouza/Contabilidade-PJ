# Auditoria — plano de remediação (01/12/2026)

Este documento acompanha as correções de CI e as ações que dependem de configuração externa. Nenhuma rotina deste pacote aplica migrations, altera dados, remove variáveis da Vercel ou muda configurações de autenticação no Supabase.

## 1. E2E isolado em QA

O workflow `E2E QA — conta isolada` é iniciado manualmente (`workflow_dispatch`) na branch `qa` e exige a confirmação `SIM — CONTA EXCLUSIVA`. A decisão é intencional: a suíte executa operações de escrita, backup/restore e sincronização. O workflow bloqueia explicitamente o domínio de produção e valida o backend QA antes de qualquer operação. Secrets e variables exigidos:

- `E2E_QA_BASE_URL`: URL HTTPS do ambiente de QA (não usar `https://contabilidade-pj.vercel.app`).
- `E2E_QA_EMAIL`: usuário exclusivo de QA.
- `E2E_QA_PASSWORD`: senha exclusiva de QA.

A suíte cria, edita e exclui lançamentos de teste; portanto, a conta deve conter somente dados sintéticos. Não reutilize a conta principal nem credenciais pessoais. Os antigos secrets `E2E_EMAIL` e `E2E_PASSWORD` não são lidos pelo novo workflow e podem ser removidos do GitHub depois de confirmar que nenhum outro workflow os utiliza.

## 2. Playwright

A configuração foi consolidada em `playwright.config.js`. Removido `playwright.config.mjs`, que duplicava opções e podia produzir resultados diferentes conforme a descoberta de configuração. A versão do runner continua instalada pelo workflow sem modificar `package-lock.json`.

## 3. Histórico de migrations

O workflow `Supabase Migration Governance` da branch `main` executa a comparação de Production após push, por agenda e manualmente, usando `supabase migration list` e `SUPABASE_DB_URL` exclusivo de Production. Separadamente, `.github/workflows/qa-migration-governance.yml` executa comparação QA automaticamente após push na branch `qa` e também permite `workflow_dispatch`; usa somente `QA_SUPABASE_DB_URL` no GitHub Environment `qa`. Nunca reutilize a conexão de Production no ambiente QA nem vice-versa.

A comparação de histórico remoto é feita exclusivamente contra a Seção 6 de `docs/SUPABASE_MIGRATION_LEDGER.md`. As entradas de QA no apêndice são excluídas. O job falha se houver versão remota de produção sem registro no ledger ou versão documentada que não exista no histórico remoto. Divergências históricas entre timestamps/nomes locais e remotos, arquivos SQL históricos ausentes e versões locais não aplicadas são reportadas como informativas, pois já estão documentadas; não são corrigidas nem renomeadas automaticamente.

O workflow também impede modificar, excluir, renomear ou copiar migrations existentes e exige que novas migrations usem o padrão `YYYYMMDDHHMMSS_descricao.sql`. O relatório de paridade e o resumo de governança são publicados como artefatos. A operação `migration list` é somente leitura. **Não execute `migration repair`, `db push` ou `migration up` automaticamente.** Qualquer divergência real deve ser investigada manualmente antes de uma reconciliação.

## 4. Auditoria de dependências

O script `.github/scripts/audit-dependencies.cjs` audita dependências de produção com bloqueio a partir de `high` e executa uma auditoria completa para reportar também advisories de desenvolvimento. Na verificação de 2026-12-28, o workflow CI passou e não havia vulnerabilidades high/critical; os avisos de peer dependency associados ao ESLint 10 são compatibilidade declarada dos plugins atuais, não findings de vulnerabilidade. Não aplicar `--force` ou `--legacy-peer-deps` para ocultar esses avisos.

## 5. Variáveis Vercel

A auditoria encontrou variáveis públicas/legadas Supabase e variáveis de conexão PostgreSQL, além de chaves privilegiadas. Não foram removidas. Antes de excluir qualquer variável, rastreie referências em código, funções, configurações de build e runtime. Nunca exponha valores descriptografados. `NEXT_PUBLIC_SUPABASE_ANON_KEY` pode ser legado, mas sua remoção exige confirmar que o código implantado usa somente `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## 6. Proteção contra senhas vazadas e requisito mínimo de senha

Duas limitações estão explicitamente aceitas e fora do escopo de remediação: Leaked Password Protection permanece desabilitada porque o recurso não está disponível na restrição atual do plano Free; Password Requirements permanece com mínimo de 6 caracteres por decisão expressa. Não tentar habilitar a primeira opção nem elevar o mínimo como parte dos lotes atuais. Só reavaliar mediante mudança do plano/recurso ou nova decisão do usuário.

## 7. Backup, restore e sincronização

A suíte unitária existente já cobre validação de backup, limite de tamanho, rejeição de campos/tipos inválidos, restore transacional, rollback quando a gravação remota falha, restauração offline e idempotência. Esses testes permanecem no CI (`npm test`). A suíte E2E real deve rodar somente na conta QA isolada, pois cria e exclui lançamentos.

## 8. Verificações após upload/merge

1. Configure os secrets QA e `SUPABASE_DB_URL` antes de executar os workflows correspondentes.
2. Execute `CI` e confirme lint, testes, build e auditoria de dependências.
3. Confira as execuções automáticas de `Supabase Migration Governance` em `main` e `qa`; o dispatch manual permanece apenas para rechecagens.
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

## 10. Estado consolidado da auditoria — 2026-12-28

Este bloco substitui status operacionais anteriores deste documento. As seções anteriores continuam preservadas como registros históricos dos respectivos lotes.

### Achados encerrados

| Achado da auditoria | Estado verificado em 2026-12-28 | Evidência |
|---|---|---|
| QA sem event trigger automático de RLS | Corrigido; `ensure_rls` ativo em QA e alinhado a Production | QA migration `20261226223607`; Appendix A do `SUPABASE_MIGRATION_LEDGER.md` |
| Governança de migrations não compara QA automaticamente | Corrigido; push em `qa` executa comparação remota read-only | PR #207; run 52261292795, attempt 4 |
| `service_role` com EXECUTE excedente em Production | Corrigido em QA e Production | QA remote `20261228084022`; Production remote `20261228085405`; PR #206 |
| E2E de escrita depende de execução manual | A suíte executou 4/4 com sucesso; a confirmação manual é mantida como barreira deliberada de segurança | Run 52260211407; exige `SIM — CONTA EXCLUSIVA` |
| Documentação da retirada DARF desatualizada em main | Conferida e atualizada; a exclusão física do bucket está concluída nos dois projetos | Seções 18/19 do `SUPABASE_MIGRATION_LEDGER.md`; Seções 12/13 de `SUPABASE_NEW_TABLE_AUDIT.md`; `PLATFORM_FREE_LIMITS_AND_COMPATIBILITY.md` |

### Riscos residuais e decisões

| Achado | Situação | Decisão segura |
|---|---|---|
| Cache financeiro local sem criptografia própria | Risco residual aceito e documentado | Não fazer migração cega para IndexedDB/Web Crypto: sem gestão de chave e modelo contra XSS, isso pode prejudicar a recuperação offline sem proteger contra código executado na origem. |
| ESLint 10 e avisos de peer dependency | CI e auditoria aprovados; plugins `eslint-plugin-import`, `eslint-plugin-jsx-a11y` e `eslint-plugin-react` ainda declaram peer range até ESLint 9 nas versões resolvidas | Manter ESLint 10; não forçar instalação nem fazer downgrade apenas para remover avisos. Reavaliar após releases upstream compatíveis. |
| PostgreSQL 17 em patches distintos | Production `17.6.1.155`; QA `17.12.0.002`; ambos ACTIVE_HEALTHY | Diferença gerenciada pela Supabase; monitorar, sem forçar upgrade ou mudança de compute. |
| `supabase_vault` em patches distintos | Production `0.3.1`; QA `0.3.2` | Monitorar como extensão gerenciada; não executar `ALTER EXTENSION` para alinhamento artificial. |
| Cobertura de código sem limite mínimo no CI | Baseline V8 medida e limites mínimos adicionados no PR #209: 50% statements, 35% branches, 40% functions, 55% lines | Os mínimos ficam cerca de 2–3 pontos percentuais abaixo do baseline agregado medido; os shells `_app.js`, `_document.js` e `index.js` ficam explicitamente fora da coleta unitária e continuam sob E2E de navegador. |
| CSP ainda permite `unsafe-inline` | Hardening futuro | Exige plano compatível com hidratação e shell offline do Service Worker, com E2E específico. Não remover apenas por edição de header. |
| Rate limit da observabilidade por instância | Limitação best-effort compatível com infraestrutura Free | Não apresentar como limite global distribuído; rever somente com solução compartilhada sem quebrar os limites de plano. |

### Verificações live consolidadas

- Production: 25 migrations remotas; QA: 13 migrations remotas. Ambas as histórias foram comparadas exatamente com seus ledgers, sem versões faltantes ou não documentadas.
- Security Advisor em ambos os projetos mantém apenas as duas condições aceitas: Leaked Password Protection indisponível no plano Free e RLS sem policy em `private.edge_rate_limits`, por design backend-only.
- Performance e Health Advisors sem findings em ambos os projetos.
- CI: 187 testes unitários aprovados, lint, build, verificação de lockfile, Deno check e auditoria de dependências aprovados.
- E2E Production somente leitura: 9/9 aprovados. E2E QA de escrita: 4/4 aprovados em conta isolada.
- Vercel Production: deployment READY após a integração dos PRs #206 e #208.

### Controles operacionais que permanecem

- Não alterar layout nem dados financeiros ao tratar os riscos residuais descritos acima.
- Manter migrations aplicadas imutáveis e usar somente migrations forward revisadas.
- Manter os projetos, segredos e históricos de Production e QA separados.
- Não alterar visibilidade do repositório, plano gratuito, compute, add-ons ou configurações de cobrança como parte desta auditoria.
- A suíte E2E que escreve em QA permanece manual e exige conta exclusivamente sintética; os testes read-only continuam automatizados em Production.


## 11. Atualização live após as PRs #227–#230 — 2026-12-29

Esta seção complementa a fotografia de 2026-12-28 da Seção 10. Quando houver divergência entre o quadro histórico daquela data e esta atualização, prevalece a verificação live mais recente abaixo. As seções históricas não foram apagadas.

### Achados da lista original que já foram resolvidos

| Achado original | Estado verificado em 2026-12-29 | Evidência |
|---|---|---|
| Cache financeiro local sem criptografia própria | Corrigido e integrado ao fluxo real de autenticação/armazenamento. Cache e fila offline usam envelopes AES-GCM-256 em IndexedDB; a DEK não extraível é derivada/desbloqueada por Argon2id em Worker e possui invólucros independentes de frase-senha e recovery key. | PR #227; `lib/localVaultCrypto.js`, `lib/localVaultStorageAdapter.js`, `lib/localVaultMigration.js`, `components/LocalVaultGate.jsx`. |
| CSP com `unsafe-inline` | Corrigido em Production. A política efetiva não contém `unsafe-inline` nem `unsafe-eval`; `wasm-unsafe-eval` permanece apenas para compilar o WASM do Worker Argon2id. `style-src-attr 'none'` e `style-src-elem 'self'` estão ativos. | PRs #228 e #229; header conferido diretamente no domínio Production após o deployment `dpl_DTqzoQ34svwdbnaYN24zPaAmrdGm`. |
| QA sem event trigger automático de RLS | Corrigido. `ensure_rls` está habilitado em QA e Production; `public.app_state` e `public.profiles` têm RLS habilitado nos dois projetos. | QA migration `20261226223607`; Appendix A de `SUPABASE_MIGRATION_LEDGER.md`; consulta live aos dois bancos. |
| Governança de migrations não compara QA automaticamente | Corrigido. O push em `qa` executa comparação remota read-only e protege migrations já aplicadas. | Workflow `Supabase QA Migration Governance`, run [52315973332](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52315973332), concluído com sucesso. |
| Privilégios excessivos de `service_role` | Corrigido para as tabelas de aplicação e a tabela privada de rate limit. Nenhum grant direto SELECT/INSERT/UPDATE/DELETE foi encontrado para `service_role` em `public.app_state`, `public.profiles` ou `private.edge_rate_limits`, em Production ou QA. | Migrations Production `20261228011711` e `20261228085405`; QA `20261228001658` e `20261228084022`; verificação SQL live. |
| Documentação da remoção DARF desatualizada | Corrigido. O bucket `darf-documents` não existe e tem zero objetos nos dois projetos. | Seções 18/19 do `SUPABASE_MIGRATION_LEDGER.md`; consulta live a `storage.buckets` e `storage.objects` em Production e QA. |
| Cobertura sem mínimo no CI | Corrigido. Os limites V8 permanecem em 50% statements, 35% branches, 40% functions e 55% lines. | `vitest.config.mjs`; PR #209; workflow Code coverage. |
| Avisos peer dependency do ESLint 10 | Compatibilidade documentada; ESLint 10 foi mantido sem `--force`, `--legacy-peer-deps`, overrides artificiais ou downgrade. | PR #230; `docs/ESLint-10-PEER-COMPATIBILITY.md`; CI e audit aprovados. |

### Verificações live desta atualização

- Production e QA estão `ACTIVE_HEALTHY`. Os históricos remotos conferem exatamente com os ledgers: Production **25/25** e QA **13/13** versões, sem versão remota não documentada nem versão de ledger ausente.
- O event trigger `ensure_rls` está ativo nos dois projetos. As tabelas públicas de aplicação `app_state` e `profiles` mantêm RLS habilitado.
- `service_role` não possui grants diretos nas três tabelas citadas acima. A RPC `public.consume_edge_rate_limit(text, integer, integer)` mantém EXECUTE apenas para `service_role`; `anon` e `authenticated` não podem executá-la.
- `private.edge_rate_limits` continua com RLS habilitado e sem policy, por desenho backend-only. Não adicionar policy ampla nem grants para eliminar o finding informativo.
- QA contém a função adicional `public.export_analytics_bundle()`, ausente em Production: ela é `SECURITY INVOKER`, usa `search_path = ''` e `row_security = on`, filtra por `auth.uid()`, remove `user_id` do bundle e concede EXECUTE somente a `authenticated`. O SQL correspondente está na branch `qa`; não promover para Production nem alterar a função sem uma decisão funcional específica.
- Os Security Advisors de ambos os projetos retornaram somente as duas condições aceitas: Leaked Password Protection desativada no plano Free e RLS sem policy em `private.edge_rate_limits`. As verificações de Performance e Health terminaram sem findings.
- O header efetivo de Production foi conferido após o deployment. Não há `unsafe-inline` ou `unsafe-eval`; `wasm-unsafe-eval` é a única exceção de compilação WASM necessária ao Argon2id.
- CI pós-merge: run [52636085616](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52636085616) aprovado. Coverage: [52636085783](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52636085783) aprovado. E2E read-only Production: [52636085632](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52636085632) aprovado. E2E read-only Preview/QA do PR #230: [52635577488](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52635577488) aprovado.
- Vercel Production permanece `READY`. A PR #230 foi documental; não alterou dependências, lockfile ou código de runtime.

### Riscos e limitações que permanecem

| Item | Estado correto em 2026-12-29 | Tratamento |
|---|---|---|
| Rate limit de `/api/observability` | Continua local por instância Vercel e best-effort; não é limite global. | Manter como proteção contra rajadas, não como fronteira de segurança. A exclusão de conta é diferente: usa `private.edge_rate_limits` e RPC PostgreSQL atômica distribuída. Não colocar `service_role` no Vercel nem criar serviço externo pago para telemetria. |
| PostgreSQL Production 17.6.1.155 × QA 17.12.0.002 | Diferença de patch gerenciada pela Supabase; ambos saudáveis na major 17. | Monitorar. Não forçar upgrade por SQL, migration ou mudança de compute. |
| `supabase_vault` Production 0.3.1 × QA 0.3.2 | Diferença de versão gerenciada pela Supabase. | Monitorar; não executar `ALTER EXTENSION` para alinhamento artificial. |
| Leaked Password Protection | Continua desativada; warning do Advisor em ambos os projetos. | Limitação aceita do plano Free. Não contratar upgrade por causa deste item. |
| Vercel Security Review | A consulta específica pela integração retornou HTTP 404; portanto, esta revisão não foi validada independentemente e não deve ser descrita como “zero findings”. | Manter a ressalva. Não habilitar feature, plano ou add-on pago para esta auditoria. |
| E2E de escrita em QA | Continua manual e exige confirmação `SIM — CONTA EXCLUSIVA`. | Barreira deliberada: a suíte cria, edita, restaura e remove dados sintéticos. Não automatizar execução de escrita em Production. |
| Cofre local e XSS | O cache e a fila agora são criptografados, mas JavaScript malicioso executando na mesma origem ainda pode interagir com a sessão desbloqueada. Zerar buffers mutáveis é best-effort; não garante apagamento físico de memória. | Não alegar proteção contra XSS nem apagamento físico. Manter CSP, isolamento de conta, bloqueio por inatividade e recovery key. |

### Restrições de custo e escopo preservadas

- Nenhum serviço pago, cache externo, Redis/Upstash, plano Vercel Pro, Supabase Pro ou compute adicional foi contratado.
- Não houve migration, alteração de schema, mudança de Auth, mudança de variável Vercel, modificação de dados financeiros ou alteração de layout nesta atualização documental.
- Manter os workflows de escrita de QA manuais, as conexões Production/QA separadas e as migrations aplicadas imutáveis.


## 12. Registro central das limitações Free — não reabrir sem gatilho

A lista consolidada e as condições para reavaliação foram centralizadas em [`docs/LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md`](LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md).

Esse registro diferencia: (a) funções realmente indisponíveis nos planos Free; (b) decisões de arquitetura para preservar custo zero; e (c) findings aceitos por desenho de segurança ou por serem gerenciados pelo provedor.

**Regra para as auditorias semanais:** não refazer investigações nem abrir tarefas para itens marcados como `ACEITO / NÃO REABRIR`. Se um Advisor repetir exatamente um finding documentado, classificá-lo como conhecido. Continuar procurando regressões novas e reabrir o item somente diante de um gatilho objetivo descrito no registro ou solicitação expressa do responsável.

A limitação do rate limit de `/api/observability` por instância está registrada como decisão best-effort para manter custo zero; não deve voltar à fila como defeito enquanto o requisito continuar sendo proteção contra rajadas, e não enforcement global. A limitação não se aplica ao rate limit distribuído da exclusão de conta, que já usa PostgreSQL/RPC.

O registro também documenta a ausência de backups automáticos/PITR no Supabase Free, os dois projetos Supabase que ocupam as duas vagas Free, o pooler IPv4, as restrições de rulesets/actions do GitHub Free e do Vercel Hobby, além das decisões aceitas que **não** são limitações do plano.

## 13. Estado consolidado — criptografia cloud aceita e monitoramento IRPF (31/12/2026)

Esta seção prevalece sobre snapshots históricos das seções anteriores quando houver divergência de status.

### Criptografia da cópia cloud — risco aceito, não pendência

- O cofre local está integrado: cache e fila offline usam AES-GCM-256 em IndexedDB, com Argon2id Worker, frase-senha local e recovery key.
- O Supabase informa criptografia AES-256 em repouso e TLS em trânsito; autenticação e RLS por `auth.uid()` controlam o acesso às linhas.
- O snapshot remoto `public.app_state.state` permanece JSONB e não é criptografado pela aplicação com uma chave exclusiva do usuário. Portanto, a cópia cloud não possui E2EE.
- Esta ausência é classificada como **RISCO RESIDUAL ACEITO / DECISÃO DE CUSTO ZERO / NÃO REABRIR EM AUDITORIAS ROTINEIRAS**, e não como vulnerabilidade aberta ou tarefa pendente. O Supabase Free não fornece E2EE de aplicação gerenciada pronta; E2EE poderia ser desenvolvida na camada da aplicação sem trocar de plano, mas exigiria redesenho de chaves, sincronização, recuperação, busca e backups. O responsável optou por preservar a arquitetura e custo zero atuais.
- Não recomendar plano pago, add-on, KMS externo, migration ou nova PR apenas para esse finding. Reabrir somente por solicitação explícita, requisito regulatório/contratual novo, incidente concreto ou aprovação de um novo projeto E2EE sem custo recorrente.
- Isso não neutraliza findings independentes de RLS, grants, acesso entre usuários, credenciais, TLS ou incidentes: tais falhas continuam acionáveis.

Fonte canônica: `docs/LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md`, seção 3 e seção 4; arquitetura atual: `docs/LOCAL_FINANCIAL_CACHE_ENCRYPTION_DESIGN.md`, seção 22.

### IRPF — monitoramento recorrente, não pendência por ausência de publicação

- Em 31/12/2026, a Receita Federal apresentava a página Tributação de 2026 e a tabela anual do exercício 2027 / ano-calendário 2026. Não havia no índice oficial consultado uma página de Tributação de 2027 para o ano-calendário 2027 / exercício 2028.
- A ausência de tabela futura publicada deve ser classificada como `MONITORADO / AGUARDANDO PUBLICAÇÃO OFICIAL`, não como falha de software. O motor não deve apresentar valores do exercício 2027 como se fossem definitivos para os rendimentos do ano-calendário 2027.
- O procedimento e os parâmetros de referência estão em `docs/IRPF_TABLES_MONITORING.md`.
- A automação **Monitorar tabelas IRPF** verifica mensalmente as páginas da Receita Federal, normas e DOU na primeira segunda-feira de cada mês às 08:00 (America/Maceio). Ela apenas informa alterações; não modifica o motor, cria PR, faz deploy ou altera Production.
- Quando houver publicação oficial relevante, abrir PR com vigência, parâmetros, fontes e testes. Sem alteração oficial, registrar `MONITORADO / SEM ALTERAÇÃO` e não abrir pendência.

### Classificação de encerramento

| Tema | Estado de auditoria |
|---|---|
| Cofre local e criptografia local | Implementado e validado |
| Cópia cloud JSONB sem E2EE | Risco residual aceito / não reabrir sem gatilho |
| Tabelas IRPF do exercício 2027 / ano-calendário 2026 | Publicadas e identificadas por vigência |
| Tabela anual do ano-calendário 2027 / exercício 2028 | Aguardando publicação oficial; monitoramento mensal ativo |