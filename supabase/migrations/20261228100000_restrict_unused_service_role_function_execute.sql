-- Production forward migration: remove unused service_role EXECUTE grants.
-- Mirrors the independently reviewed QA migration after QA write-E2E approval.
-- save_app_state remains executable by authenticated only; it is SECURITY INVOKER.
-- set_updated_at remains bound to the app_state/profiles update triggers.

begin;

revoke execute
  on function public.save_app_state(jsonb, timestamptz, boolean)
  from service_role;

revoke execute
  on function public.set_updated_at()
  from service_role;

-- Fail closed if the least-privilege change breaks the established contract.
do $verification$
declare
  v_trigger_count integer;
  v_policy_count integer;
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

  select count(*)
    into v_policy_count
  from pg_policies
  where schemaname = 'public'
    and (
      (tablename = 'app_state' and policyname in (
        'Users can view own app state',
        'Users can insert own app state',
        'Users can update own app state',
        'Users can delete own app state'
      ))
      or
      (tablename = 'profiles' and policyname in (
        'Users can view own profile',
        'Users can insert own profile',
        'Users can update own profile'
      ))
    );

  if v_policy_count <> 7 then
    raise exception 'Expected all seven approved owner-scoped RLS policies; found %', v_policy_count;
  end if;

  if exists (
    select 1
    from pg_class c
    where c.oid in ('public.app_state'::regclass, 'public.profiles'::regclass)
      and not c.relrowsecurity
  ) then
    raise exception 'RLS must remain enabled on app_state and profiles';
  end if;
end;
$verification$;

commit;
