-- Support multiple DAS payments for a single competence.
-- The application stores additional entries using competence#paymentMonth.

create or replace view analytics.das_payments
with (security_invoker = true)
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
    when coalesce(nullif(e.value->>'paymentMonth', ''), nullif(split_part(e.key, '#', 2), ''))
         ~ '^\d{4}-(0[1-9]|1[0-2])$'
    then to_date(
      coalesce(nullif(e.value->>'paymentMonth', ''), split_part(e.key, '#', 2)) || '-01',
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
from public.app_state s
cross join lateral jsonb_each(
  case
    when jsonb_typeof(s.state->'pj_das_paid') = 'object' then s.state->'pj_das_paid'
    else '{}'::jsonb
  end
) as e(key, value)
where split_part(e.key, '#', 1) ~ '^\d{4}-(0[1-9]|1[0-2])$'
  and (
    position('#' in e.key) = 0
    or split_part(e.key, '#', 2) ~ '^\d{4}-(0[1-9]|1[0-2])$'
  )
  and jsonb_typeof(e.value) = 'object';

comment on view analytics.das_payments is
  'DAS payment records, including multiple payment entries per competence. Personal taxpayer identifiers and free-text descriptions are excluded.';
