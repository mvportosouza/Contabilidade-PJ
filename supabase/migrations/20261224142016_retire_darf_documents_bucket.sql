-- Retire the optional DARF documentary reconciliation storage.
-- The application no longer collects documents or persists reconciliation
-- metadata. Both environments were verified to contain zero objects.

drop policy if exists "Darf docs owner read" on storage.objects;
drop policy if exists "Darf docs owner upload" on storage.objects;
drop policy if exists "Darf docs owner update" on storage.objects;
drop policy if exists "Darf docs owner delete" on storage.objects;

-- Supabase protects direct bucket deletion in SQL. The bucket remains private,
-- empty and without owner policies until it can be removed through the Storage API.
