-- Refine the read-only analytics layer for production reporting.
-- No application-state rows are inserted, updated, or deleted.
-- Views remain private to the Supabase Data API and use SECURITY INVOKER
-- so authenticated application users are still subject to app_state RLS.
--
-- Legacy revenue records without an explicit boolean "recebido" value are
-- classified as legacy_unclassified, never silently as received or outstanding.

create schema if not exists analytics;

comment on schema analytics is
  'Read-only, privacy-minimized analytical views over Contabilidade-PJ app_state. Not exposed through Supabase Data API.';

revoke all on schema analytics from public, anon, service_role;
grant usage on schema analytics to authenticated;

create or replace view analytics.transactions
with (security_invoker = true, security_barrier = true)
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
    then (t.item->>'valor')::numeric(18,2)
    else null
  end as amount,
  nullif(t.item->>'categoria', '') as category,
  case
    when t.item->>'tipo' <> 'receita' then null::boolean
    when jsonb_typeof(t.item->'recebido') = 'boolean'
    then (t.item->>'recebido')::boolean
    else null::boolean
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
    then (t.item->>'valorLiquidoDistribuicao')::numeric(18,2)
    else null
  end as net_distribution_amount,
  (t.item->>'tipo' = 'receita' and jsonb_typeof(t.item->'recebido') = 'boolean')
    as received_flag_explicit,
  case
    when t.item->>'tipo' <> 'receita' then 'not_applicable'
    when jsonb_typeof(t.item->'recebido') = 'boolean'
      and (t.item->>'recebido')::boolean then 'received'
    when jsonb_typeof(t.item->'recebido') = 'boolean'
      and not (t.item->>'recebido')::boolean then 'outstanding'
    else 'legacy_unclassified'
  end as received_status
from public.app_state as s
cross join lateral jsonb_array_elements(
  case
    when jsonb_typeof(s.state->'pj_tx2') = 'array' then s.state->'pj_tx2'
    else '[]'::jsonb
  end
) as t(item)
where jsonb_typeof(t.item) = 'object'
  and t.item->>'tipo' in ('receita', 'despesa', 'distribuicao');

create or replace view analytics.monthly_financial_summary
with (security_invoker = true, security_barrier = true)
as
select
  user_id,
  date_trunc('month', transaction_date)::date as competence,
  count(*) as transaction_count,
  count(*) filter (where transaction_type = 'receita') as revenue_count,
  count(*) filter (where transaction_type = 'despesa') as expense_count,
  count(*) filter (where transaction_type = 'distribuicao') as distribution_count,
  coalesce(sum(amount) filter (where transaction_type = 'receita'), 0)::numeric(18,2) as revenue_total,
  coalesce(sum(amount) filter (where transaction_type = 'receita' and is_received is true), 0)::numeric(18,2) as revenue_received,
  coalesce(sum(amount) filter (where transaction_type = 'receita' and is_received is false), 0)::numeric(18,2) as revenue_outstanding,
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
  )::numeric(18,2) as app_balance_movement_before_opening_balance,
  coalesce(sum(amount) filter (
    where transaction_type = 'receita' and is_received is null
  ), 0)::numeric(18,2) as revenue_unclassified
from analytics.transactions
where transaction_date is not null
  and amount is not null
group by user_id, date_trunc('month', transaction_date)::date;

create or replace view analytics.monthly_inputs
with (security_invoker = true, security_barrier = true)
as
with mapped_inputs as (
  select
    s.user_id,
    m.input_name,
    e.key as period_key,
    e.value as amount_value
  from public.app_state as s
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
where period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  and jsonb_typeof(amount_value) = 'number'
  and pg_input_is_valid(amount_value #>> '{}', 'numeric');

create or replace view analytics.das_payments
with (security_invoker = true, security_barrier = true)
as
select
  s.user_id,
  split_part(e.key, '#', 1) as competence_key,
  to_date(split_part(e.key, '#', 1) || '-01', 'YYYY-MM-DD') as competence,
  case
    when jsonb_typeof(e.value->'paid') = 'boolean'
    then (e.value->>'paid')::boolean
    else false
  end as is_paid,
  case
    when pg_input_is_valid(e.value->>'paymentMonth', 'date')
    then (e.value->>'paymentMonth')::date
    when coalesce(
      nullif(e.value->>'paymentMonth', ''),
      nullif(split_part(e.key, '#', 2), '')
    ) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    then to_date(
      coalesce(
        nullif(e.value->>'paymentMonth', ''),
        split_part(e.key, '#', 2)
      ) || '-01',
      'YYYY-MM-DD'
    )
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
  nullif(e.value->>'source', '') as record_source,
  nullif(e.value->>'anexo', '') as tax_annex,
  case
    when pg_input_is_valid(e.value->>'faixa', 'integer')
    then (e.value->>'faixa')::integer
    else null
  end as tax_bracket,
  case
    when pg_input_is_valid(e.value->>'aliquotaEfetiva', 'numeric')
    then (e.value->>'aliquotaEfetiva')::numeric(10,6)
    else null
  end as effective_rate
from public.app_state as s
cross join lateral jsonb_each(
  case
    when jsonb_typeof(s.state->'pj_das_paid') = 'object' then s.state->'pj_das_paid'
    else '{}'::jsonb
  end
) as e(key, value)
where split_part(e.key, '#', 1) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  and (
    position('#' in e.key) = 0
    or split_part(e.key, '#', 2) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  )
  and jsonb_typeof(e.value) = 'object';

create or replace view analytics.pf_other_income_annual
with (security_invoker = true, security_barrier = true)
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
from public.app_state as s
cross join lateral jsonb_each(
  case
    when jsonb_typeof(s.state->'pj_pf_outros') = 'object' then s.state->'pj_pf_outros'
    else '{}'::jsonb
  end
) as e(key, value)
where e.key ~ '^[0-9]{4}$'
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
  'Read-only financial transaction projection. Revenue rows without an explicit received boolean are marked legacy_unclassified. Personal identifiers, contact details, invoice numbers and free-text descriptions are excluded.';
comment on view analytics.monthly_financial_summary is
  'Monthly application-aligned financial summary. Revenue totals are reconciled across received, outstanding and legacy_unclassified amounts.';
comment on view analytics.monthly_inputs is
  'Monthly numeric input values by source map. Inputs are not proof of payment.';
comment on view analytics.das_payments is
  'DAS payment events, including multiple payments per competence, with numeric tax calculation metadata.';
comment on view analytics.pf_other_income_annual is
  'Annual numeric PF other-income inputs. Free-text descriptions and personal identifiers are excluded.';
