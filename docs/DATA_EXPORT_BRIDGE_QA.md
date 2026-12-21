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

## Validação necessária antes do uso

1. Aplicar a migration somente no projeto QA.
2. Testar a função por uma sessão autenticada não privilegiada.
3. Confirmar leitura isolada pelo usuário correto e negação para anon/sem JWT.
4. Verificar a página no Preview/QA e os cinco arquivos CSV.
