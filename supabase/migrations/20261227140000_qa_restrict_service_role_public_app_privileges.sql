-- Restrict service_role access to public application data in QA.
-- The browser continues to use authenticated + RLS for app_state/profiles.
-- The delete-account Edge Function keeps its explicit RPC/Auth Admin path.
-- Only defaults owned by postgres in public are changed; supabase_admin
-- defaults and Supabase-managed schemas are intentionally untouched.

begin;

-- service_role does not need direct table access for the current application
-- flows. delete-account uses Auth Admin and the dedicated rate-limit RPC.
revoke all privileges
  on table public.app_state, public.profiles
  from service_role;

-- Prevent future application objects created by postgres in public from
-- granting service_role implicit table/sequence/function privileges.
alter default privileges for role postgres in schema public
  revoke all privileges on tables from service_role;

alter default privileges for role postgres in schema public
  revoke all privileges on sequences from service_role;

alter default privileges for role postgres in schema public
  revoke execute on functions from service_role;

-- Fail closed if this migration removes a required browser permission,
-- leaves direct service_role table access, or breaks the dedicated RPC path.
do $verification$
begin
  if has_table_privilege('service_role', 'public.app_state', 'SELECT')
     or has_table_privilege('service_role', 'public.app_state', 'INSERT')
     or has_table_privilege('service_role', 'public.app_state', 'UPDATE')
     or has_table_privilege('service_role', 'public.app_state', 'DELETE')
     or has_table_privilege('service_role', 'public.app_state', 'TRUNCATE')
     or has_table_privilege('service_role', 'public.app_state', 'REFERENCES')
     or has_table_privilege('service_role', 'public.app_state', 'TRIGGER')
     or has_table_privilege('service_role', 'public.app_state', 'MAINTAIN')
     or has_table_privilege('service_role', 'public.profiles', 'SELECT')
     or has_table_privilege('service_role', 'public.profiles', 'INSERT')
     or has_table_privilege('service_role', 'public.profiles', 'UPDATE')
     or has_table_privilege('service_role', 'public.profiles', 'DELETE')
     or has_table_privilege('service_role', 'public.profiles', 'TRUNCATE')
     or has_table_privilege('service_role', 'public.profiles', 'REFERENCES')
     or has_table_privilege('service_role', 'public.profiles', 'TRIGGER')
     or has_table_privilege('service_role', 'public.profiles', 'MAINTAIN') then
    raise exception 'service_role still has direct privileges on application tables';
  end if;

  if not has_table_privilege('authenticated', 'public.app_state', 'SELECT')
     or not has_table_privilege('authenticated', 'public.app_state', 'INSERT')
     or not has_table_privilege('authenticated', 'public.app_state', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.app_state', 'DELETE')
     or not has_table_privilege('authenticated', 'public.profiles', 'SELECT')
     or not has_table_privilege('authenticated', 'public.profiles', 'INSERT')
     or not has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_table_privilege('authenticated', 'public.profiles', 'DELETE') then
    raise exception 'authenticated application privileges differ from the approved RLS contract';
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

  if exists (
    select 1
    from pg_default_acl defaults
    cross join lateral aclexplode(defaults.defaclacl) acl
    where defaults.defaclrole = 'postgres'::regrole
      and defaults.defaclnamespace = 'public'::regnamespace
      and defaults.defaclobjtype in ('r', 'S', 'f')
      and acl.grantee = 'service_role'::regrole
  ) then
    raise exception 'postgres defaults in public still grant privileges to service_role';
  end if;

  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname in ('app_state', 'profiles')
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  ) then
    raise exception 'RLS must remain enabled on app_state and profiles';
  end if;
end;
$verification$;

commit;
