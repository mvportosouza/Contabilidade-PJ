-- Lote 03: distributed rate limiting for the delete-account Edge Function.
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated, service_role;

create table private.edge_rate_limits (
  subject_hash text primary key check (subject_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 1),
  updated_at timestamptz not null default clock_timestamp()
);
alter table private.edge_rate_limits enable row level security;
revoke all on table private.edge_rate_limits from public, anon, authenticated, service_role;
create index edge_rate_limits_updated_at_idx on private.edge_rate_limits (updated_at);
comment on table private.edge_rate_limits is
  'Private distributed rate-limit counters keyed by a SHA-256 pseudonym; accessible only through service-role RPC.';

create or replace function public.consume_edge_rate_limit(
  p_subject_hash text,
  p_limit integer default 5,
  p_window_seconds integer default 600
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_window_started_at timestamptz;
  v_request_count integer;
  v_retry_after integer;
begin
  if p_subject_hash is null
     or p_subject_hash !~ '^[0-9a-f]{64}$'
     or p_limit is null or p_limit < 1 or p_limit > 1000
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid_rate_limit_arguments' using errcode = '22023';
  end if;

  insert into private.edge_rate_limits as rate_row (
    subject_hash, window_started_at, request_count, updated_at
  ) values (p_subject_hash, v_now, 1, v_now)
  on conflict (subject_hash) do update
    set window_started_at = case
          when rate_row.window_started_at + make_interval(secs => p_window_seconds) <= v_now
            then v_now else rate_row.window_started_at end,
        request_count = case
          when rate_row.window_started_at + make_interval(secs => p_window_seconds) <= v_now
            then 1 else least(rate_row.request_count + 1, p_limit + 1) end,
        updated_at = v_now
  returning rate_row.window_started_at, rate_row.request_count
    into v_window_started_at, v_request_count;

  delete from private.edge_rate_limits
  where updated_at < v_now - interval '24 hours';

  if v_request_count <= p_limit then
    return query select true, 0;
  else
    v_retry_after := greatest(1, ceil(extract(epoch from (
      v_window_started_at + make_interval(secs => p_window_seconds) - v_now
    )))::integer);
    return query select false, v_retry_after;
  end if;
end;
$function$;

revoke all on function public.consume_edge_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text, integer, integer)
  to service_role;
comment on function public.consume_edge_rate_limit(text, integer, integer) is
  'Atomically consumes a fixed-window rate-limit slot for a SHA-256 subject hash; service_role only.';
