-- Retire the optional DARF documentary reconciliation storage.
-- The application no longer collects documents or persists reconciliation
-- metadata. Both environments were verified to contain zero objects.

drop policy if exists "Darf docs owner read" on storage.objects;
drop policy if exists "Darf docs owner upload" on storage.objects;
drop policy if exists "Darf docs owner update" on storage.objects;
drop policy if exists "Darf docs owner delete" on storage.objects;

delete from storage.buckets b
where b.id = 'darf-documents'
  and not exists (
    select 1
    from storage.objects o
    where o.bucket_id = b.id
  );
