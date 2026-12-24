-- Consolidate financial analytics with runtime-compatible payment derivation.
-- This migration changes analytical projections only; it does not rewrite app_state.
-- It also creates a private bucket for source documents supporting DARF reconciliation.

create or replace view analytics.monthly_inputs
with (security_invoker = true, security_barrier = true)
as
with state_maps as (
  select
    s.user_id,
    s.state->'pj_pl' as calculated_map,
    s.state->'pj_plm' as manual_map,
    s.state->'pj_ctb' as accounting_map,
    s.state->'pj_irrf' as irrf_map,
    s.state->'pj_saldos' as opening_map
  from public.app_state s
),
pl_keys as (
  select user_id, key as period_key
  from state_maps
  cross join lateral (
    select key from jsonb_each(
      case when jsonb_typeof(calculated_map)='object' then calculated_map else '{}'::jsonb end
    )
    union
    select key from jsonb_each(
      case when jsonb_typeof(manual_map)='object' then manual_map else '{}'::jsonb end
    )
  ) keys
  where key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
),
pl_values as (
  select
    k.user_id,
    k.period_key,
    case when jsonb_typeof(s.calculated_map->k.period_key)='number'
      and pg_input_is_valid(s.calculated_map->>k.period_key,'numeric')
      then (s.calculated_map->>k.period_key)::numeric(18,2) else null end as calculated_amount,
    case when jsonb_typeof(s.manual_map->k.period_key)='number'
      and pg_input_is_valid(s.manual_map->>k.period_key,'numeric')
      then (s.manual_map->>k.period_key)::numeric(18,2) else null end as manual_amount
  from pl_keys k
  join state_maps s using (user_id)
),
resolved_pl as (
  select
    user_id,
    to_date(period_key || '-01','YYYY-MM-DD') as competence,
    case
      when manual_amount is not null
        and (calculated_amount is null or manual_amount <> calculated_amount)
        then 'pro_labore_manual_override'::text
      else 'pro_labore_calculated_map'::text
    end as input_name,
    case
      when manual_amount is not null
        and (calculated_amount is null or manual_amount <> calculated_amount)
        then manual_amount
      else calculated_amount
    end::numeric(18,2) as amount,
    calculated_amount,
    manual_amount,
    case
      when manual_amount is null then 'calculated'
      when calculated_amount is null then 'manual_override'
      when manual_amount = calculated_amount then 'calculated_equals_manual_copy'
      else 'manual_override'
    end::text as amount_source,
    (manual_amount is not null and calculated_amount is not null
      and manual_amount = calculated_amount) as manual_matches_calculated
  from pl_values
  where calculated_amount is not null or manual_amount is not null
),
other_inputs as (
  select
    s.user_id,
    m.input_name,
    e.key as period_key,
    e.value as amount_value
  from state_maps s
  cross join lateral (
    values
      ('accounting_cost'::text, s.accounting_map),
      ('irrf_manual_override'::text, s.irrf_map),
      ('opening_balance'::text, s.opening_map)
  ) as m(input_name, source_map)
  cross join lateral jsonb_each(
    case when jsonb_typeof(m.source_map)='object' then m.source_map else '{}'::jsonb end
  ) as e(key,value)
  where e.key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
    and jsonb_typeof(e.value)='number'
    and pg_input_is_valid(e.value #>> '{}','numeric')
)
select
  user_id,
  competence,
  input_name,
  amount,
  calculated_amount,
  manual_amount,
  amount_source,
  manual_matches_calculated
from resolved_pl
union all
select
  user_id,
  to_date(period_key || '-01','YYYY-MM-DD') as competence,
  input_name,
  (amount_value #>> '{}')::numeric(18,2) as amount,
  null::numeric(18,2) as calculated_amount,
  null::numeric(18,2) as manual_amount,
  'single_source'::text as amount_source,
  false as manual_matches_calculated
from other_inputs;

create or replace view analytics.das_payments
with (security_invoker = true, security_barrier = true)
as
with app_state_maps as (
  select
    s.user_id,
    case when jsonb_typeof(s.state->'pj_das_paid')='object'
      then s.state->'pj_das_paid' else '{}'::jsonb end as saved_map,
    case when jsonb_typeof(s.state->'pj_tx2')='array'
      then s.state->'pj_tx2' else '[]'::jsonb end as transactions
  from public.app_state s
),
saved as (
  select
    s.user_id,
    e.key as record_key,
    e.value as metadata
  from app_state_maps s
  cross join lateral jsonb_each(s.saved_map) e
  where split_part(e.key,'#',1) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
),
das_transactions as (
  select
    s.user_id,
    t.item,
    case
      when pg_input_is_valid(t.item->>'data','date')
      then (t.item->>'data')::date else null end as transaction_date,
    case
      when pg_input_is_valid(t.item->>'valor','numeric')
      then (t.item->>'valor')::numeric else 0::numeric end as amount
  from app_state_maps s
  cross join lateral jsonb_array_elements(s.transactions) t(item)
  where t.item->>'tipo'='despesa'
    and jsonb_typeof(t.item)='object'
    and (upper(trim(coalesce(t.item->>'categoria','')))='DAS' or upper(trim(coalesce(t.item->>'nome','')))='DAS')
    and pg_input_is_valid(t.item->>'data','date')
    and pg_input_is_valid(t.item->>'valor','numeric')
),
payment_groups as (
  select
    user_id,
    (date_trunc('month',transaction_date)::date - interval '1 month')::date as competence,
    date_trunc('month',transaction_date)::date as payment_month,
    sum(amount)::numeric as principal_paid_amount
  from das_transactions
  where amount > 0
  group by user_id, date_trunc('month',transaction_date)::date
),
ranked_groups as (
  select
    *,
    to_char(competence,'YYYY-MM') as competence_key,
    to_char(payment_month,'YYYY-MM') as payment_month_key,
    row_number() over (partition by user_id, competence order by payment_month) as occurrence
  from payment_groups
),
derived as (
  select
    r.user_id,
    case when r.occurrence=1 then r.competence_key
      else r.competence_key || '#' || r.payment_month_key end as record_key,
    r.competence_key,
    r.competence,
    r.payment_month,
    r.principal_paid_amount,
    s.metadata
  from ranked_groups r
  left join saved s
    on s.user_id=r.user_id
   and s.record_key=case when r.occurrence=1 then r.competence_key
     else r.competence_key || '#' || r.payment_month_key end
),
effective_rows as (
  -- Runtime semantics are {...saved, ...derived}: transaction-derived
  -- payments replace a manual row with the same key; unrelated manual rows stay.
  select
    user_id,
    record_key,
    competence_key,
    competence,
    true as is_paid,
    payment_month,
    principal_paid_amount,
    metadata,
    true as is_derived
  from derived
  union all
  select
    s.user_id,
    s.record_key,
    split_part(s.record_key,'#',1) as competence_key,
    to_date(split_part(s.record_key,'#',1) || '-01','YYYY-MM-DD') as competence,
    case when jsonb_typeof(s.metadata->'paid')='boolean'
      then (s.metadata->>'paid')::boolean else false end as is_paid,
    case
      when pg_input_is_valid(
        coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')),
        'date'
      )
      then coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2))::date
      when coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')) ~ '^[0-9]{4}-(0[1-9]|1[0-2])
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

    and (
      position('#' in e.key)=0
      or split_part(e.key,'#',2) ~ '^[0-9]{4}-(0[1-9]|1[0-2])
),
das_transactions as (
  select
    s.user_id,
    t.item,
    case
      when pg_input_is_valid(t.item->>'data','date')
      then (t.item->>'data')::date else null end as transaction_date,
    case
      when pg_input_is_valid(t.item->>'valor','numeric')
      then (t.item->>'valor')::numeric else 0::numeric end as amount
  from app_state_maps s
  cross join lateral jsonb_array_elements(s.transactions) t(item)
  where t.item->>'tipo'='despesa'
    and jsonb_typeof(t.item)='object'
    and (upper(trim(coalesce(t.item->>'categoria','')))='DAS' or upper(trim(coalesce(t.item->>'nome','')))='DAS')
    and pg_input_is_valid(t.item->>'data','date')
    and pg_input_is_valid(t.item->>'valor','numeric')
),
payment_groups as (
  select
    user_id,
    (date_trunc('month',transaction_date)::date - interval '1 month')::date as competence,
    date_trunc('month',transaction_date)::date as payment_month,
    sum(amount)::numeric as principal_paid_amount
  from das_transactions
  where amount > 0
  group by user_id, date_trunc('month',transaction_date)::date
),
ranked_groups as (
  select
    *,
    to_char(competence,'YYYY-MM') as competence_key,
    to_char(payment_month,'YYYY-MM') as payment_month_key,
    row_number() over (partition by user_id, competence order by payment_month) as occurrence
  from payment_groups
),
derived as (
  select
    r.user_id,
    case when r.occurrence=1 then r.competence_key
      else r.competence_key || '#' || r.payment_month_key end as record_key,
    r.competence_key,
    r.competence,
    r.payment_month,
    r.principal_paid_amount,
    s.metadata
  from ranked_groups r
  left join saved s
    on s.user_id=r.user_id
   and s.record_key=case when r.occurrence=1 then r.competence_key
     else r.competence_key || '#' || r.payment_month_key end
),
effective_rows as (
  -- Runtime semantics are {...saved, ...derived}: transaction-derived
  -- payments replace a manual row with the same key; unrelated manual rows stay.
  select
    user_id,
    record_key,
    competence_key,
    competence,
    true as is_paid,
    payment_month,
    principal_paid_amount,
    metadata,
    true as is_derived
  from derived
  union all
  select
    s.user_id,
    s.record_key,
    split_part(s.record_key,'#',1) as competence_key,
    to_date(split_part(s.record_key,'#',1) || '-01','YYYY-MM-DD') as competence,
    case when jsonb_typeof(s.metadata->'paid')='boolean'
      then (s.metadata->>'paid')::boolean else false end as is_paid,
    case
      when coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      then to_date(coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2)) || '-01','YYYY-MM-DD')
      else null
    end as payment_month,
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

    )
    and jsonb_typeof(e.value)='object'
),
das_transactions as (
  select
    s.user_id,
    t.item,
    case
      when pg_input_is_valid(t.item->>'data','date')
      then (t.item->>'data')::date else null end as transaction_date,
    case
      when pg_input_is_valid(t.item->>'valor','numeric')
      then (t.item->>'valor')::numeric else 0::numeric end as amount
  from app_state_maps s
  cross join lateral jsonb_array_elements(s.transactions) t(item)
  where t.item->>'tipo'='despesa'
    and jsonb_typeof(t.item)='object'
    and (upper(trim(coalesce(t.item->>'categoria','')))='DAS' or upper(trim(coalesce(t.item->>'nome','')))='DAS')
    and pg_input_is_valid(t.item->>'data','date')
    and pg_input_is_valid(t.item->>'valor','numeric')
),
payment_groups as (
  select
    user_id,
    (date_trunc('month',transaction_date)::date - interval '1 month')::date as competence,
    date_trunc('month',transaction_date)::date as payment_month,
    sum(amount)::numeric as principal_paid_amount
  from das_transactions
  where amount > 0
  group by user_id, date_trunc('month',transaction_date)::date
),
ranked_groups as (
  select
    *,
    to_char(competence,'YYYY-MM') as competence_key,
    to_char(payment_month,'YYYY-MM') as payment_month_key,
    row_number() over (partition by user_id, competence order by payment_month) as occurrence
  from payment_groups
),
derived as (
  select
    r.user_id,
    case when r.occurrence=1 then r.competence_key
      else r.competence_key || '#' || r.payment_month_key end as record_key,
    r.competence_key,
    r.competence,
    r.payment_month,
    r.principal_paid_amount,
    s.metadata
  from ranked_groups r
  left join saved s
    on s.user_id=r.user_id
   and s.record_key=case when r.occurrence=1 then r.competence_key
     else r.competence_key || '#' || r.payment_month_key end
),
effective_rows as (
  -- Runtime semantics are {...saved, ...derived}: transaction-derived
  -- payments replace a manual row with the same key; unrelated manual rows stay.
  select
    user_id,
    record_key,
    competence_key,
    competence,
    true as is_paid,
    payment_month,
    principal_paid_amount,
    metadata,
    true as is_derived
  from derived
  union all
  select
    s.user_id,
    s.record_key,
    split_part(s.record_key,'#',1) as competence_key,
    to_date(split_part(s.record_key,'#',1) || '-01','YYYY-MM-DD') as competence,
    case when jsonb_typeof(s.metadata->'paid')='boolean'
      then (s.metadata->>'paid')::boolean else false end as is_paid,
    case
      when coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      then to_date(coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2)) || '-01','YYYY-MM-DD')
      else null
    end as payment_month,
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

      then to_date(coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2)) || '-01','YYYY-MM-DD')
      else null
    end as payment_month,
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

    and (
      position('#' in e.key)=0
      or split_part(e.key,'#',2) ~ '^[0-9]{4}-(0[1-9]|1[0-2])
),
das_transactions as (
  select
    s.user_id,
    t.item,
    case
      when pg_input_is_valid(t.item->>'data','date')
      then (t.item->>'data')::date else null end as transaction_date,
    case
      when pg_input_is_valid(t.item->>'valor','numeric')
      then (t.item->>'valor')::numeric else 0::numeric end as amount
  from app_state_maps s
  cross join lateral jsonb_array_elements(s.transactions) t(item)
  where t.item->>'tipo'='despesa'
    and jsonb_typeof(t.item)='object'
    and (upper(trim(coalesce(t.item->>'categoria','')))='DAS' or upper(trim(coalesce(t.item->>'nome','')))='DAS')
    and pg_input_is_valid(t.item->>'data','date')
    and pg_input_is_valid(t.item->>'valor','numeric')
),
payment_groups as (
  select
    user_id,
    (date_trunc('month',transaction_date)::date - interval '1 month')::date as competence,
    date_trunc('month',transaction_date)::date as payment_month,
    sum(amount)::numeric as principal_paid_amount
  from das_transactions
  where amount > 0
  group by user_id, date_trunc('month',transaction_date)::date
),
ranked_groups as (
  select
    *,
    to_char(competence,'YYYY-MM') as competence_key,
    to_char(payment_month,'YYYY-MM') as payment_month_key,
    row_number() over (partition by user_id, competence order by payment_month) as occurrence
  from payment_groups
),
derived as (
  select
    r.user_id,
    case when r.occurrence=1 then r.competence_key
      else r.competence_key || '#' || r.payment_month_key end as record_key,
    r.competence_key,
    r.competence,
    r.payment_month,
    r.principal_paid_amount,
    s.metadata
  from ranked_groups r
  left join saved s
    on s.user_id=r.user_id
   and s.record_key=case when r.occurrence=1 then r.competence_key
     else r.competence_key || '#' || r.payment_month_key end
),
effective_rows as (
  -- Runtime semantics are {...saved, ...derived}: transaction-derived
  -- payments replace a manual row with the same key; unrelated manual rows stay.
  select
    user_id,
    record_key,
    competence_key,
    competence,
    true as is_paid,
    payment_month,
    principal_paid_amount,
    metadata,
    true as is_derived
  from derived
  union all
  select
    s.user_id,
    s.record_key,
    split_part(s.record_key,'#',1) as competence_key,
    to_date(split_part(s.record_key,'#',1) || '-01','YYYY-MM-DD') as competence,
    case when jsonb_typeof(s.metadata->'paid')='boolean'
      then (s.metadata->>'paid')::boolean else false end as is_paid,
    case
      when coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      then to_date(coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2)) || '-01','YYYY-MM-DD')
      else null
    end as payment_month,
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

    )
    and jsonb_typeof(e.value)='object'
),
das_transactions as (
  select
    s.user_id,
    t.item,
    case
      when pg_input_is_valid(t.item->>'data','date')
      then (t.item->>'data')::date else null end as transaction_date,
    case
      when pg_input_is_valid(t.item->>'valor','numeric')
      then (t.item->>'valor')::numeric else 0::numeric end as amount
  from app_state_maps s
  cross join lateral jsonb_array_elements(s.transactions) t(item)
  where t.item->>'tipo'='despesa'
    and jsonb_typeof(t.item)='object'
    and (upper(trim(coalesce(t.item->>'categoria','')))='DAS' or upper(trim(coalesce(t.item->>'nome','')))='DAS')
    and pg_input_is_valid(t.item->>'data','date')
    and pg_input_is_valid(t.item->>'valor','numeric')
),
payment_groups as (
  select
    user_id,
    (date_trunc('month',transaction_date)::date - interval '1 month')::date as competence,
    date_trunc('month',transaction_date)::date as payment_month,
    sum(amount)::numeric as principal_paid_amount
  from das_transactions
  where amount > 0
  group by user_id, date_trunc('month',transaction_date)::date
),
ranked_groups as (
  select
    *,
    to_char(competence,'YYYY-MM') as competence_key,
    to_char(payment_month,'YYYY-MM') as payment_month_key,
    row_number() over (partition by user_id, competence order by payment_month) as occurrence
  from payment_groups
),
derived as (
  select
    r.user_id,
    case when r.occurrence=1 then r.competence_key
      else r.competence_key || '#' || r.payment_month_key end as record_key,
    r.competence_key,
    r.competence,
    r.payment_month,
    r.principal_paid_amount,
    s.metadata
  from ranked_groups r
  left join saved s
    on s.user_id=r.user_id
   and s.record_key=case when r.occurrence=1 then r.competence_key
     else r.competence_key || '#' || r.payment_month_key end
),
effective_rows as (
  -- Runtime semantics are {...saved, ...derived}: transaction-derived
  -- payments replace a manual row with the same key; unrelated manual rows stay.
  select
    user_id,
    record_key,
    competence_key,
    competence,
    true as is_paid,
    payment_month,
    principal_paid_amount,
    metadata,
    true as is_derived
  from derived
  union all
  select
    s.user_id,
    s.record_key,
    split_part(s.record_key,'#',1) as competence_key,
    to_date(split_part(s.record_key,'#',1) || '-01','YYYY-MM-DD') as competence,
    case when jsonb_typeof(s.metadata->'paid')='boolean'
      then (s.metadata->>'paid')::boolean else false end as is_paid,
    case
      when coalesce(nullif(s.metadata->>'paymentMonth',''),nullif(split_part(s.record_key,'#',2),'')) ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      then to_date(coalesce(nullif(s.metadata->>'paymentMonth',''),split_part(s.record_key,'#',2)) || '-01','YYYY-MM-DD')
      else null
    end as payment_month,
    case when pg_input_is_valid(s.metadata->>'principalPaidAmount','numeric')
      then (s.metadata->>'principalPaidAmount')::numeric else null end as principal_paid_amount,
    s.metadata,
    false as is_derived
  from saved s
  where not exists (
    select 1 from derived d
    where d.user_id=s.user_id and d.record_key=s.record_key
  )
)
select
  e.user_id,
  e.competence_key,
  e.competence,
  e.is_paid,
  e.payment_month,
  e.principal_paid_amount,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'cppPartilha','numeric')
    then (e.metadata->>'cppPartilha')::numeric else null end as cpp_partilha,
  case when e.is_paid then 'paid' else coalesce(nullif(e.metadata->>'status',''),'pending') end as payment_status,
  case when e.is_derived then 'transaction'
    else coalesce(nullif(e.metadata->>'source',''),'manual') end as record_source,
  case when not e.is_derived then nullif(e.metadata->>'anexo','') else null end as tax_annex,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'faixa','integer')
    then (e.metadata->>'faixa')::integer else null end as tax_bracket,
  case when not e.is_derived and pg_input_is_valid(e.metadata->>'aliquotaEfetiva','numeric')
    then (e.metadata->>'aliquotaEfetiva')::numeric else null end as effective_rate
from effective_rows e;

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Existing input_name values are preserved; identical calculated/manual copies are represented once and identified with manual_matches_calculated.';
comment on view analytics.das_payments is
  'DAS cash payments derived from expense transactions using the app month-to-previous-competence rule, with unmatched explicit manual records retained. Tax-calculation metadata is exposed only for manual records; transaction-derived rows leave it null rather than reuse stale manual estimates.';

-- Private object storage for supporting documents attached to DARF reconciliations.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'darf-documents',
  'darf-documents',
  false,
  15728640,
  array['application/pdf','image/jpeg','image/png']
)
on conflict (id) do update set
  public=false,
  file_size_limit=15728640,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

drop policy if exists "Darf docs owner read" on storage.objects;
create policy "Darf docs owner read"
on storage.objects for select to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner upload" on storage.objects;
create policy "Darf docs owner upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner update" on storage.objects;
create policy "Darf docs owner update"
on storage.objects for update to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
)
with check (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);

drop policy if exists "Darf docs owner delete" on storage.objects;
create policy "Darf docs owner delete"
on storage.objects for delete to authenticated
using (
  bucket_id='darf-documents'
  and (storage.foldername(name))[1]=(select auth.uid())::text
);
