# LOTE 01 — E2E e isolamento

## Objetivo

Separar os três perfis de execução: produção (somente leitura), Preview (somente leitura) e QA (escrita sintética em ambiente isolado). Nenhum workflow de produção ou Preview pode executar `qa-isolated.spec.js`.

## Três workflows

| Workflow | Suíte | Permissão funcional |
|---|---|---|
| `e2e-real.yml` | `tests/e2e/qa-real.spec.js` | Produção, somente leitura |
| `e2e-preview.yml` | `tests/e2e/qa-real.spec.js` | Preview, somente leitura |
| `e2e-qa-isolated.yml` | `tests/e2e/qa-isolated.spec.js` | QA, operações sintéticas |

Produção e Preview executam somente `qa-real.spec.js`. O workflow de escrita executa exclusivamente `qa-isolated.spec.js`, após confirmação manual de que a conta é exclusiva e contém apenas dados sintéticos.

## Barreiras de segurança

- `playwright.config.js` rejeita os aliases conhecidos de produção quando o target é Preview ou QA.
- O Preview read-only exige HTTPS, deployment Vercel concluído para o SHA exato do PR e CSP apontando para o backend Supabase QA.
- O workflow manual de QA exige HTTPS, branch autorizada, SHA completo igual ao commit selecionado no GitHub Actions e deployment não produtivo concluído para esse SHA.
- Antes do Playwright, o workflow manual valida a resposta HTML real, `Content-Type`, CSP, origem QA permitida e ausência da origem Supabase Production.
- QA exige identificadores coincidentes do backend: `E2E_QA_BACKEND_ID` e `E2E_QA_EXPECTED_BACKEND_ID`.
- A branch `security/vault-idb-migration-foundation-20261228` usa o alias Preview dedicado da própria branch; a branch `qa` só pode usar `contabilidade-pj-git-qa-mvportosouza.vercel.app`.
- A suíte valida o backend observado pelo navegador e falha se identificar qualquer host Supabase diferente do QA.
- Produção/Preview bloqueiam mutações de dados Supabase REST, Storage, Edge Functions e aplicação. São permitidos somente os fluxos de autenticação necessários e a telemetria sanitizada de observabilidade; nenhuma escrita financeira é permitida.
- A suíte de escrita QA cria apenas lançamentos sintéticos e faz limpeza dos registros criados. Ela cobre criação/edição/exclusão, logout e bloqueio da chave em memória, recuperação do cofre, backup/restore fiscal criptografado, fila offline e sincronização.
- O teste de recuperação cria um perfil de navegador novo, guarda a chave de recuperação apenas em memória de teste, recupera o cofre, altera a frase-senha e confirma o novo desbloqueio. Não grava a chave de recuperação no IndexedDB.

## Seletores e diálogos

A suíte usa a navegação `.app-bottom-nav`, o botão acessível `Lançamentos`, o botão `+ Receita`, `[role="dialog"]`, placeholder da clínica `Ex: Clínica OralMax`, placeholder do valor `0,00`, `input[type="date"]` e `[data-testid="transaction-card"]`. Os prompts nativos são tratados e contados. A API `navigator.share` é desabilitada somente no browser Playwright para testar o caminho de download, sem modificar a aplicação. O restore confirma o toast de sucesso e confere os campos fiscais recuperados.

## Infraestrutura QA

- Supabase Production: `qthvrxnldlttvyspnesc`.
- Supabase QA: `iuthzochhxqhqawvymvu`.
- O Preview de integração tem que carregar as variáveis públicas do backend QA, nunca as de Production. O workflow confere a CSP servida pelo próprio deployment antes de iniciar o Playwright.
- GitHub Environment obrigatório: `qa`.

**Secrets do Environment `qa`:**
- `E2E_QA_EMAIL`: e-mail da conta QA exclusiva.
- `E2E_QA_PASSWORD`: senha dessa conta.
- `E2E_QA_BACKUP_PASSWORD`: senha do backup, com pelo menos 8 caracteres.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: segredo de bypass para acessar o Preview protegido.

**Variables do Environment `qa`:**
- `E2E_QA_BACKEND_ID=iuthzochhxqhqawvymvu`.
- `E2E_QA_EXPECTED_BACKEND_ID=iuthzochhxqhqawvymvu`.

A URL e o SHA não são secrets permanentes: são inputs obrigatórios do dispatch manual (`preview_url` e `expected_sha`). A URL deve ser a origem HTTPS do alias de Preview da branch de integração — não o alias de Production. O SHA deve ser o HEAD exato selecionado no campo de branch do workflow. Não configurar `E2E_QA_BASE_URL` nem `E2E_QA_ALLOWED_HOST`: o workflow passou a exigir inputs e validação do deployment correspondente.

## Como executar a suíte de escrita QA

1. Abrir GitHub Actions → `E2E QA — conta isolada` → `Run workflow`.
2. Selecionar a branch `security/vault-idb-migration-foundation-20261228` (ou a branch `qa`, quando esse for o alvo).
3. Informar `preview_url` com a origem HTTPS do alias Preview aprovado da branch.
4. Informar `expected_sha` com o SHA completo do mesmo commit selecionado.
5. Marcar exatamente `SIM — CONTA EXCLUSIVA` somente depois de confirmar que `E2E_QA_EMAIL` é conta exclusiva, contém somente dados sintéticos e está ligada ao backend QA independente.
6. Executar e conferir todos os testes e o artefato `playwright-qa-isolated-report`.

O job termina antes do Playwright se branch, SHA, deployment, host, CSP, segredo, conta ou backend não corresponderem aos valores autorizados. Não substituir esses controles por testes manuais usando dados reais.

## Critérios de aprovação

1. CI do HEAD do PR: ESLint, Vitest, build, reprodutibilidade do lockfile, Deno check e auditoria de dependências aprovados.
2. CodeQL Actions e JavaScript/TypeScript aprovado, sem novos alertas.
3. Cobertura gerada e publicada como artefato.
4. Preview read-only aprovado no deployment vinculado ao SHA exato, com zero mutações financeiras.
5. E2E QA de escrita aprovado após confirmação explícita da conta isolada; relatório Playwright anexado.
6. Validação manual no Safari/iPhone: configuração inicial, guardar a chave de recuperação, desbloqueio, logout/login, recuperação, navegação e comportamento offline. Essa etapa requer o dispositivo do usuário.
7. Somente depois de todos os gates aprovados, converter o PR de Draft e solicitar revisão/merge.

## Estado registrado em 29/12/2026

- PR #227 continua Draft; nenhum merge foi feito.
- O Preview read-only já foi executado com sucesso no HEAD `58a9d7189f3a130d2a545b481ca28047cc26d875`: 11 testes passaram; CSP e origem Supabase QA foram verificadas.
- CI, cobertura e CodeQL desse HEAD passaram: 250 testes unitários, build, lint, auditoria e Deno check aprovados.
- Foi acrescentada cobertura E2E de recuperação do cofre para a suíte QA isolada, mas o workflow de escrita não foi disparado. Ele depende da confirmação explícita `SIM — CONTA EXCLUSIVA`.
- O HEAD atual ainda precisa concluir seus próprios gates CI/Preview depois das alterações mais recentes.
- A validação Safari/iPhone permanece pendente, pois depende do dispositivo do usuário.

Nenhuma alteração de layout, dados financeiros, migration de banco, Supabase Production ou variável de Production Vercel faz parte deste lote. O cofre local usa IndexedDB e criptografia no cliente; dados existentes só são removidos do armazenamento antigo depois de leitura, autenticação e conferência semântica.
