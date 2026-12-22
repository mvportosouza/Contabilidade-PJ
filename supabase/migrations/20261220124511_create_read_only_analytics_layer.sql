-- Read-only analytics layer for Contabilidade-PJ.
-- This migration creates private, privacy-minimized views over app_state.
-- The schema is intentionally not added to Supabase's exposed Data API schemas.
-- Views use SECURITY INVOKER so underlying app_state RLS is honored.

create schema if not exists analytics;
comment on schema analytics is
  'Read-only, privacy-minimized analytical views over Contabilidade-PJ app_state. Not exposed through Supabase Data API.';

revoke all on schema analytics from public, anon, authenticated, service_role;
grant usage on schema analytics to authenticated;

create view analytics.transactions
with (security_invoker = true)
as
select
  s.user_id,
  nullif(t.item->>'id', '') as transaction_id,
  t.item->>'tipo' as transaction_type,
  case
    when pg_input_is_valid(t.item->>'data', 'date')
    then (t.item->>'data')::date
    else null
  end as transaction_date,
  case
    when pg_input_is_valid(t.item->>'valor', 'numeric')
    then (t.item->>'valor')::numeric
    else null
  end as amount,
  nullif(t.item->>'categoria', '') as category,
  case
    when jsonb_typeof(t.item->'recebido') = 'boolean'
    then (t.item->>'recebido')::boolean
    else true
  end as is_received,
  case
    when jsonb_typeof(t.item->'notaGerada') = 'boolean'
    then (t.item->>'notaGerada')::boolean
    else false
  end as has_invoice,
  case
    when pg_input_is_valid(t.item->>'dataEmissao', 'date')
    then (t.item->>'dataEmissao')::date
    else null
  end as invoice_issue_date,
  case
    when jsonb_typeof(t.item->'informadoContab') = 'boolean'
    then (t.item->>'informadoContab')::boolean
    else false
  end as reported_to_accountant,
  nullif(t.item->>'origemLucro', '') as distribution_origin,
  case
    when pg_input_is_valid(t.item->>'valorLiquidoDistribuicao', 'numeric')
    then (t.item->>'valorLiquidoDistribuicao')::numeric
    else null
  end as net_distribution_amount
from public.app_state s
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(s.state->'pj_tx2') = 'array' then s.state->'pj_tx2'
    else '[]'::jsonb
  end
) as t(item)
where jsonb_typeof(t.item) = 'object'
  and t.item->>'tipo' in ('receita', 'despesa', 'distribuicao');

create view analytics.monthly_financial_summary
with (security_invoker = true)
as
select
  user_id,
  date_trunc('month', transaction_date)::date as competence,
  count(*) as transaction_count,
  count(*) filter (where transaction_type = 'receita') as revenue_count,
  count(*) filter (where transaction_type = 'despesa') as expense_count,
  count(*) filter (where transaction_type = 'distribuicao') as distribution_count,
  coalesce(sum(amount) filter (where transaction_type = 'receita'), 0)::numeric(18,2) as revenue_total,
  coalesce(sum(amount) filter (where transaction_type = 'receita' and is_received), 0)::numeric(18,2) as revenue_received,
  coalesce(sum(amount) filter (where transaction_type = 'receita' and not is_received), 0)::numeric(18,2) as revenue_outstanding,
  coalesce(sum(amount) filter (where transaction_type = 'despesa'), 0)::numeric(18,2) as expense_total,
  coalesce(sum(amount) filter (where transaction_type = 'distribuicao'), 0)::numeric(18,2) as distributions_total,
  (
    coalesce(sum(amount) filter (where transaction_type = 'receita'), 0)
    - coalesce(sum(amount) filter (where transaction_type = 'despesa'), 0)
  )::numeric(18,2) as app_accounting_result,
  (
    coalesce(sum(amount) filter (where transaction_type = 'receita'), 0)
    - coalesce(sum(amount) filter (where transaction_type = 'despesa'), 0)
    - coalesce(sum(amount) filter (where transaction_type = 'distribuicao'), 0)
  )::numeric(18,2) as app_balance_movement_before_opening_balance
from analytics.transactions
where transaction_date is not null
  and amount is not null
group by user_id, date_trunc('month', transaction_date)::date;

create view analytics.monthly_inputs
with (security_invoker = true)
as
with mapped_inputs as (
  select
    s.user_id,
    m.input_name,
    e.key as period_key,
    e.value as amount_value
  from public.app_state s
  cross join lateral (
    values
      ('pro_labore_calculated_map'::text, 'pj_pl'::text),
      ('pro_labore_manual_override'::text, 'pj_plm'::text),
      ('accounting_cost'::text, 'pj_ctb'::text),
      ('irrf_manual_override'::text, 'pj_irrf'::text),
      ('opening_balance'::text, 'pj_saldos'::text)
  ) as m(input_name, state_key)
  cross join lateral jsonb_each(
    case
      when jsonb_typeof(s.state->m.state_key) = 'object' then s.state->m.state_key
      else '{}'::jsonb
    end
  ) as e(key, value)
)
select
  user_id,
  to_date(period_key || '-01', 'YYYY-MM-DD') as competence,
  input_name,
  (amount_value #>> '{}')::numeric(18,2) as amount
from mapped_inputs
where period_key ~ '^\d{4}-(0[1-9]|1[0-2])$'
  and jsonb_typeof(amount_value) = 'number'
  and pg_input_is_valid(amount_value #>> '{}', 'numeric');

create view analytics.das_payments
with (security_invoker = true)
as
select
  s.user_id,
  e.key as competence_key,
  to_date(e.key || '-01', 'YYYY-MM-DD') as competence,
  case
    when jsonb_typeof(e.value->'paid') = 'boolean'
    then (e.value->>'paid')::boolean
    else false
  end as is_paid,
  case
    when pg_input_is_valid(e.value->>'paymentMonth', 'date')
    then (e.value->>'paymentMonth')::date
    else null
  end as payment_month,
  case
    when pg_input_is_valid(e.value->>'principalPaidAmount', 'numeric')
    then (e.value->>'principalPaidAmount')::numeric(18,2)
    else null
  end as principal_paid_amount,
  case
    when pg_input_is_valid(e.value->>'cppPartilha', 'numeric')
    then (e.value->>'cppPartilha')::numeric(18,2)
    else null
  end as cpp_partilha,
  nullif(e.value->>'status', '') as payment_status,
  nullif(e.value->>'source', '') as record_source
from public.app_state s
cross join lateral jsonb_each(
  case
    when jsonb_typeof(s.state->'pj_das_paid') = 'object' then s.state->'pj_das_paid'
    else '{}'::jsonb
  end
) as e(key, value)
where e.key ~ '^\d{4}-(0[1-9]|1[0-2])$'
  and jsonb_typeof(e.value) = 'object';

create view analytics.pf_other_income_annual
with (security_invoker = true)
as
select
  s.user_id,
  e.key::integer as tax_year,
  case
    when pg_input_is_valid(e.value->>'valor', 'numeric')
    then (e.value->>'valor')::numeric(18,2)
    else 0::numeric(18,2)
  end as amount,
  case
    when pg_input_is_valid(e.value->>'irrf', 'numeric')
    then (e.value->>'irrf')::numeric(18,2)
    else 0::numeric(18,2)
  end as income_tax_withheld,
  case
    when pg_input_is_valid(e.value->>'irrfExclusive', 'numeric')
    then (e.value->>'irrfExclusive')::numeric(18,2)
    else 0::numeric(18,2)
  end as exclusive_income_tax,
  case
    when jsonb_typeof(e.value->'incluirBase') = 'boolean'
    then (e.value->>'incluirBase')::boolean
    else true
  end as include_in_tax_base,
  case
    when jsonb_typeof(e.value->'tributavel') = 'boolean'
    then (e.value->>'tributavel')::boolean
    else true
  end as taxable
from public.app_state s
cross join lateral jsonb_each(
  case
    when jsonb_typeof(s.state->'pj_pf_outros') = 'object' then s.state->'pj_pf_outros'
    else '{}'::jsonb
  end
) as e(key, value)
where e.key ~ '^\d{4}$'
  and jsonb_typeof(e.value) = 'object';

revoke all on all tables in schema analytics from public, anon, authenticated, service_role;
grant select on
  analytics.transactions,
  analytics.monthly_financial_summary,
  analytics.monthly_inputs,
  analytics.das_payments,
  analytics.pf_other_income_annual
to authenticated;

comment on view analytics.transactions is
  'Read-only transaction projection. Excludes customer/patient identity, contact details, tax identifiers, invoice numbers and free-text descriptions.';
comment on view analytics.monthly_financial_summary is
  'Monthly financial aggregates matching the app result and balance movement formulas; revenue received and outstanding are separated.';
comment on view analytics.monthly_inputs is
  'Monthly numeric inputs from app state, labeled by storage source without assuming all values are actual payments.';
comment on view analytics.das_payments is
  'DAS payment markers and amounts with no taxpayer identifiers.';
comment on view analytics.pf_other_income_annual is
  'Annual numeric PF other-income inputs; free-text descriptions are intentionally excluded.';
