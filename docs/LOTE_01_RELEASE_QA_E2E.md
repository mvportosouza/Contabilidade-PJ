# LOTE 01 — E2E e isolamento

## Objetivo

Separar os três perfis de execução: produção (somente leitura), Preview (somente leitura) e QA (escrita sintética em ambiente isolado). Nenhum workflow de produção ou Preview pode executar `qa-isolated.spec.js`.

## Três workflows

| Workflow | Suíte | Permissão funcional |
|---|---|---|
| `e2e-real.yml` | `tests/e2e/qa-real.spec.js` | Produção, somente leitura |
| `e2e-preview.yml` | `tests/e2e/qa-real.spec.js` | Preview, somente leitura |
| `e2e-qa-isolated.yml` | `tests/e2e/qa-isolated.spec.js` | QA, operações sintéticas |

As suítes de produção e Preview são chamadas explicitamente por `qa-real.spec.js`. O workflow QA chama exclusivamente `qa-isolated.spec.js`.

## Barreiras

- `playwright.config.js` identifica três aliases conhecidos da produção e os rejeita para Preview e QA.
- QA exige HTTPS, host autorizado em correspondência exata (`E2E_QA_ALLOWED_HOST`) e identificadores do backend coincidentes.
- O job QA usa GitHub Environment `qa`.
- A suíte QA valida target, URL, backend e credenciais antes de escrever.
- A senha do backup é recebida por `E2E_QA_BACKUP_PASSWORD`, sem senha fixa no código.
- Produção/Preview executam somente testes read-only; são bloqueadas mutações Supabase REST/RPC, Storage, Edge Functions e no domínio da aplicação. O único POST permitido ao Supabase Auth é `/auth/v1/token`, necessário para autenticação de leitura.

## Seletores e diálogos

A suíte usa a navegação `.app-bottom-nav`, o botão acessível `Lançamentos`, o botão `+ Receita`, `[role="dialog"]`, placeholder da clínica `Ex: Clínica OralMax`, placeholder do valor `0,00`, `input[type="date"]` e `[data-testid="transaction-card"]`. Os prompts nativos são tratados e contados. A API `navigator.share` é desabilitada só no browser Playwright para testar o caminho de download, sem modificar a aplicação. O restore confirma o toast de sucesso.

## Configuração QA obrigatória

Criar um GitHub Environment `qa` e configurar:

**Secrets:**
- `E2E_QA_BASE_URL`: origem HTTPS do deployment QA dedicado.
- `E2E_QA_EMAIL`: conta exclusiva com dados sintéticos.
- `E2E_QA_PASSWORD`: senha da conta exclusiva.
- `E2E_QA_BACKUP_PASSWORD`: senha de backup de pelo menos 8 caracteres.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: segredo de bypass, se o deployment for protegido.

**Variables:**
- `E2E_QA_ALLOWED_HOST`: hostname exato da URL, sem protocolo/barra.
- `E2E_QA_BACKEND_ID`: identificador do projeto/branch Supabase usado pelo deployment QA.
- `E2E_QA_EXPECTED_BACKEND_ID`: identificador QA aprovado; deve ser igual ao anterior.

O projeto/deployment QA da Vercel deve usar `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` do backend QA, nunca de produção. Não utilizar Preview genérico ligado ao banco de produção.

## Infraestrutura verificada em 08/12/2026

Foi identificado um projeto Vercel `contabilidade-pj` e um projeto Supabase `qthvrxnldlttvyspnesc`. A lista de branches Supabase estava vazia. As variáveis públicas `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` estavam aplicadas a `production` e `preview`. Não foi identificado projeto/branch Supabase QA nem projeto Vercel QA.

As correções de código endurecem as barreiras, mas QA deve permanecer bloqueado até criar deployment QA e backend Supabase separado. Não marque o lote como aprovado antes disso.

## Critérios de aprovação

1. CI: lint, Vitest, build e auditoria aprovados.
2. Produção: suíte de leitura aprovada e zero mutações de dados.
3. Preview: suíte de leitura aprovada e aliases de produção rejeitados.
4. QA: somente depois do provisionamento, os testes sintéticos de criação/edição/exclusão, backup/restore e offline devem passar.
5. Os três workflows devem estar verdes, com relatórios Playwright anexados.

## Escopo

Nenhuma alteração de layout, componente visual, dados de usuário, migration, banco Supabase ou variável de produção Vercel. A criação do backend/deployment QA e os secrets/variables ficam pendentes até o ambiente isolado existir.
