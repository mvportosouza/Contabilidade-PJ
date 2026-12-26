-- Retire the unused DARF documentary reconciliation feature and its private Storage bucket.
-- The application feature has been removed; no user data should exist in this bucket.
-- Fail closed if any object is present so no document is deleted by this migration.

do $$
begin
  if exists (
    select 1
    from storage.objects
    where bucket_id = 'darf-documents'
  ) then
    raise exception 'DARF document bucket contains files; manual review is required before removal.';
  end if;
end
$$;

drop policy if exists "Darf docs owner read" on storage.objects;
drop policy if exists "Darf docs owner upload" on storage.objects;
drop policy if exists "Darf docs owner update" on storage.objects;
drop policy if exists "Darf docs owner delete" on storage.objects;

-- Supabase protects direct bucket deletion in SQL. The bucket is left empty,
-- private and without owner policies; physical deletion must use the Storage API.

update public.app_state
set state = state - 'pj_darf_reconciliation',
    updated_at = clock_timestamp()
where state ? 'pj_darf_reconciliation';

comment on view analytics.das_payments is
  'DAS payment events derived from expense transactions and unmatched explicit manual payment records.';

comment on view analytics.monthly_inputs is
  'Monthly input projection with one effective pro_labore row per competence. Identical calculated/manual copies are represented once.';
