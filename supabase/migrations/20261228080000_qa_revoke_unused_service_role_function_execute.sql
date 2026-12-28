-- QA-only forward migration: remove unused service_role EXECUTE grants.
-- save_app_state remains callable by authenticated users only; its body
-- validates auth.uid() and remains SECURITY INVOKER.
-- set_updated_at remains attached to the existing app_state/profiles triggers.
-- The service_role grants are not needed by either application path.

begin;

revoke execute
  on function public.save_app_state(jsonb, timestamptz, boolean)
  from service_role;

revoke execute
  on function public.set_updated_at()
  from service_role;

-- Fail closed if this privilege-only change breaks the intended contract.
do $verification$
declare
  v_trigger_count integer;
begin
  if has_function_privilege(
    'service_role',
    'public.save_app_state(jsonb, timestamptz, boolean)',
    'EXECUTE'
  ) then
    raise exception 'service_role must not execute public.save_app_state';
  end if;

  if not has_function_privilege(
    'authenticated',
    'public.save_app_state(jsonb, timestamptz, boolean)',
    'EXECUTE'
  ) then
    raise exception 'authenticated lost EXECUTE on public.save_app_state';
  end if;

  if has_function_privilege(
    'anon',
    'public.save_app_state(jsonb, timestamptz, boolean)',
    'EXECUTE'
  ) then
    raise exception 'anon must remain unable to execute public.save_app_state';
  end if;

  if has_function_privilege(
    'service_role',
    'public.set_updated_at()',
    'EXECUTE'
  ) then
    raise exception 'service_role must not directly execute public.set_updated_at';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.consume_edge_rate_limit(text, integer, integer)',
    'EXECUTE'
  ) then
    raise exception 'service_role lost EXECUTE on the dedicated rate-limit RPC';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.rls_auto_enable()',
    'EXECUTE'
  ) then
    raise exception 'service_role lost EXECUTE on the RLS event-trigger helper';
  end if;

  if (
    select prosecdef
    from pg_proc
    where oid = 'public.save_app_state(jsonb, timestamptz, boolean)'::regprocedure
  ) then
    raise exception 'public.save_app_state must remain SECURITY INVOKER';
  end if;

  select count(*)
    into v_trigger_count
  from pg_trigger t
  where not t.tgisinternal
    and t.tgfoid = 'public.set_updated_at()'::regprocedure
    and t.tgrelid in ('public.app_state'::regclass, 'public.profiles'::regclass)
    and t.tgenabled = 'O';

  if v_trigger_count <> 2 then
    raise exception 'Expected the two enabled app_state/profiles updated_at triggers; found %', v_trigger_count;
  end if;

  if not exists (
    select 1
    from pg_event_trigger e
    where e.evtname = 'ensure_rls'
      and e.evtenabled = 'O'
      and e.evtfoid = 'public.rls_auto_enable()'::regprocedure
  ) then
    raise exception 'The ensure_rls event trigger must remain enabled';
  end if;
end;
$verification$;

commit;
