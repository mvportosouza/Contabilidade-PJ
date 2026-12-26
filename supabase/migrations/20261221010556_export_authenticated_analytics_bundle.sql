-- Authenticated, read-only export bundle for the QA analytics projections.
-- This function is intentionally SECURITY INVOKER: the caller's JWT role and RLS apply.
-- It is exposed only through public RPC; the analytics schema remains unexposed.
-- The result is filtered to auth.uid() and omits user_id from every exported row.

create or replace function public.export_analytics_bundle()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set row_security = on
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required'
      using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'version', 1,
    'generated_at', pg_catalog.now(),
    'data', pg_catalog.jsonb_build_object(
      'transactions',
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.to_jsonb(t) - 'user_id'
            order by t.transaction_date, t.transaction_id
          )
          from analytics.transactions as t
          where t.user_id = v_user_id
        ),
        '[]'::jsonb
      ),
      'monthly_financial_summary',
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.to_jsonb(m) - 'user_id'
            order by m.competence
          )
          from analytics.monthly_financial_summary as m
          where m.user_id = v_user_id
        ),
        '[]'::jsonb
      ),
      'monthly_inputs',
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.to_jsonb(i) - 'user_id'
            order by i.competence, i.input_name
          )
          from analytics.monthly_inputs as i
          where i.user_id = v_user_id
        ),
        '[]'::jsonb
      ),
      'das_payments',
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.to_jsonb(d) - 'user_id'
            order by d.competence, d.payment_month
          )
          from analytics.das_payments as d
          where d.user_id = v_user_id
        ),
        '[]'::jsonb
      ),
      'pf_other_income_annual',
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.to_jsonb(p) - 'user_id'
            order by p.tax_year
          )
          from analytics.pf_other_income_annual as p
          where p.user_id = v_user_id
        ),
        '[]'::jsonb
      )
    )
  );
end;
$function$;

revoke all on function public.export_analytics_bundle()
  from public, anon, authenticated, service_role;
grant execute on function public.export_analytics_bundle()
  to authenticated;

comment on function public.export_analytics_bundle() is
  'QA-only read-only export of analytics projections for auth.uid(); SECURITY INVOKER, RLS enforced, user_id omitted from exported rows.';
