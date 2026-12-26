# Ponte de exportação analítica — QA

Status: implementação QA-only, sem conexão permanente do Data ao banco.

## Objetivo

Permitir que o usuário autenticado do Contabilidade-PJ gere CSVs das cinco views do schema `analytics` para carregamento manual no Data. O caminho utiliza a sessão Supabase já estabelecida no navegador; não usa a sessão privilegiada do conector SQL.

## Segurança

- Página disponível em `/analytics-export` no deployment Preview/QA.
- A página verifica que `NEXT_PUBLIC_SUPABASE_URL` corresponde exatamente ao projeto QA `iuthzochhxqhqawvymvu`; em Production, a exportação é bloqueada.
- A chamada utiliza `supabase.rpc('export_analytics_bundle')` com a sessão atual do usuário.
- A função `public.export_analytics_bundle()` é `SECURITY INVOKER`, define `row_security = on`, exige `auth.uid()` e filtra cada view pelo UUID autenticado.
- O privilégio EXECUTE é concedido somente a `authenticated`; `PUBLIC`, `anon` e demais roles não recebem acesso.
- A role autenticada já tem somente SELECT nas views. O schema `analytics` continua fora dos schemas expostos pela Data API; apenas a RPC em `public` é chamada.
- O identificador interno `user_id` é removido no SQL e novamente no cliente antes de gerar os CSVs.
- A página não persiste o pacote, não grava em Storage, não cria tabelas e não envia dados a outro serviço.

## Arquivos

A página apresenta cinco downloads CSV independentes:
- `transactions`
- `monthly_financial_summary`
- `monthly_inputs`
- `das_payments`
- `pf_other_income_annual`

Os cabeçalhos são fixos e documentados em `lib/analyticsExport.js`. CSV usa UTF-8 BOM e escaping de aspas/campos para facilitar importação em ferramentas de planilha e análise.

## Limites conhecidos

- Não cria uma fonte nativa permanente do Supabase dentro do plugin Data.
- O usuário precisa entrar no deployment QA, abrir `/analytics-export`, gerar e baixar os CSVs, e anexá-los manualmente ao Data.
- Views sem linhas geram CSV somente com cabeçalho. O QA atual não possui lançamentos financeiros de teste; `monthly_inputs` contém apenas os registros baseline verificados.
- Nenhum dado de Production deve ser exportado por esse mecanismo.

## Validação concluída

- Migration aplicada somente no projeto QA e registrada como versão `20261221010556`.
- Verificação do catálogo confirmou `SECURITY INVOKER`, `row_security = on`, `search_path = ""` e EXECUTE somente para `authenticated`.
- Simulação com role `authenticated` confirmou `rolbypassrls = false`, leitura restrita pelo `auth.uid()` e ausência de `user_id` no pacote.
- Uma sessão com UUID diferente recebeu zero linhas.
- CI aprovado: ESLint, 84 testes unitários, build de produção, auditoria de dependências e reprodutibilidade do lockfile.
- E2E Preview read-only aprovado em 10 testes. O novo teste chamou a RPC autenticada e baixou os cinco CSVs; o guard confirmou que nenhuma outra mutação foi realizada.
- Preview validado exclusivamente contra o Supabase QA.
- SHA testado: `e06206642feacfdf0574192d754b01c91366a630`.
- URL do Preview QA: `https://contabilidade-pj-git-feat-qa-analytics-laye-1dc477-mvportosouza.vercel.app/analytics-export`.

A validação confirma o fluxo do exportador no ambiente QA. Não confirma conexão nativa permanente nem atualização automática dentro do Data; os CSVs continuam sendo anexados manualmente.
