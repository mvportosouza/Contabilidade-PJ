-- Retire the optional DARF documentary reconciliation storage.
-- The application no longer collects documents or persists reconciliation
-- metadata. Both environments were verified to contain zero objects.

drop policy if exists "Darf docs owner read" on storage.objects;
drop policy if exists "Darf docs owner upload" on storage.objects;
drop policy if exists "Darf docs owner update" on storage.objects;
drop policy if exists "Darf docs owner delete" on storage.objects;
 
-- The bucket contains zero objects in QA and Production. Direct deletion from
-- storage.buckets is protected by Supabase; the empty private bucket is retained
-- temporarily until it can be removed through the Storage management API.
