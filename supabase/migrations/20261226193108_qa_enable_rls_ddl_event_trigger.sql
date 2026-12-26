-- QA-only hardening: keep automatic RLS activation aligned with Production.
-- This migration changes no existing application rows or table policies.
-- It adds the same DDL event trigger already present in Production.

begin;

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = pg_catalog
as $function$
declare
  cmd record;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name = 'public'
       and cmd.schema_name not in ('pg_catalog', 'information_schema')
       and cmd.schema_name not like 'pg_toast%'
       and cmd.schema_name not like 'pg_temp%' then
      begin
        execute format(
          'alter table if exists %s enable row level security',
          cmd.object_identity
        );
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception
        when others then
          -- Match Production's existing behavior: record an operational error
          -- without changing the outcome of unrelated DDL statements.
          raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log 'rls_auto_enable: skip % (schema: %)',
        cmd.object_identity, cmd.schema_name;
    end if;
  end loop;
end;
$function$;

revoke execute on function public.rls_auto_enable()
  from public, anon, authenticated;

-- Match Production: the backend service role retains EXECUTE on this
-- event-trigger function; browser roles remain explicitly denied.
grant execute on function public.rls_auto_enable()
  to service_role;

do $migration$
begin
  if not exists (
    select 1
    from pg_event_trigger
    where evtname = 'ensure_rls'
  ) then
    execute $event_trigger$
      create event trigger ensure_rls
      on ddl_command_end
      when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      execute function public.rls_auto_enable()
    $event_trigger$;
  end if;
end;
$migration$;

-- Fail the migration if the trigger is absent/disabled or any current public
-- application table is missing RLS. Existing tables are not otherwise changed.
do $audit$
declare
  unprotected_tables text;
begin
  if not exists (
    select 1
    from pg_event_trigger
    where evtname = 'ensure_rls'
      and evtevent = 'ddl_command_end'
      and evtenabled = 'O'
      and evttags @> array['CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO']
  ) then
    raise exception 'QA RLS event trigger ensure_rls is not enabled as expected';
  end if;

  select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by c.relname)
    into unprotected_tables
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not c.relrowsecurity;

  if unprotected_tables is not null then
    raise exception 'Public tables without RLS after QA hardening: %', unprotected_tables;
  end if;
end;
$audit$;

commit;
