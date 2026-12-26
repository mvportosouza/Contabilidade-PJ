# Supabase New Table Audit

## Purpose

This checklist is mandatory for every new application table in an exposed schema.

It is intentionally read-only: it describes what must be verified before a table is considered complete.

## Required sequence

```text
new table
   ↓
RLS?
   ↓
policies?
   ↓
grants?
   ↓
indexes?
   ↓
migration?
   ↓
review
   ↓
CI
   ↓
production
```

## 1. RLS

For every new table in `public`:

- [ ] RLS is enabled.
- [ ] `FORCE ROW LEVEL SECURITY` is considered where appropriate.
- [ ] Anonymous access is explicitly justified or absent.
- [ ] Policies use the intended ownership/authorization predicate.
- [ ] UPDATE policies have both `USING` and `WITH CHECK` where applicable.

## 2. Policies

For every operation that the application needs:

- [ ] SELECT policy exists.
- [ ] INSERT policy exists.
- [ ] UPDATE policy exists.
- [ ] DELETE policy exists.
- [ ] Policy role targets are explicit (`TO authenticated`, `TO anon`, etc.).
- [ ] No policy relies on user-editable `user_metadata` for authorization.

## 3. Grants

Verify the effective privileges for:

- `anon`
- `authenticated`
- `service_role`

Apply least privilege.

RLS and grants are separate controls: a grant makes an object reachable through the Data API; RLS controls which rows are accessible.

## 4. Indexes

Review:

- [ ] primary key index;
- [ ] foreign-key lookup indexes where justified;
- [ ] indexes used by frequent RLS predicates;
- [ ] indexes used by common filters/sorts;
- [ ] no redundant indexes.

Do not add indexes merely to satisfy the checklist; justify them from actual query patterns.

## 5. Migration

Every structural change must have a migration file under:

`supabase/migrations/`

The migration must:

- [ ] be new, never a rewrite of an applied migration;
- [ ] contain the structural change;
- [ ] include required RLS/policies/grants when those are part of the table's security model;
- [ ] be reviewed before production;
- [ ] be verifiable against Supabase migration history.

## 6. Production verification

After applying a migration:

- [ ] table exists;
- [ ] columns/defaults are correct;
- [ ] constraints are correct;
- [ ] indexes are correct;
- [ ] RLS is enabled;
- [ ] policies are correct;
- [ ] grants are correct;
- [ ] migration appears in `supabase_migrations.schema_migrations`;
- [ ] application smoke test passes.

## 7. Drift rule

If a table exists in production but no repository migration can account for it:

**STOP.**

Do not create an arbitrary new migration that pretends to be the original history.

Instead:

1. record the table as production-only historical state;
2. capture its schema/security state;
3. reconcile it deliberately;
4. use a new forward migration for any future modification.

## 8. Read-only audit SQL

The following query can be used against production to inspect all application tables without changing anything:

```sql
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls,
  (
    select count(*)
    from pg_policies p
    where p.schemaname = n.nspname
      and p.tablename = c.relname
  ) as policy_count,
  (
    select count(*)
    from pg_indexes i
    where i.schemaname = n.nspname
      and i.tablename = c.relname
  ) as index_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;
```

This query is an audit aid only. It does not establish migration provenance by itself; migration provenance must be reconciled against the repository and Supabase migration history.

## 9. Private schema objects — Lote 03 rate limit

The production and QA projects now include `private.edge_rate_limits`, a backend-only counter table used by the `delete-account` Edge Function. It is not an application-facing table and must not be exposed through the Data API.

Production verification (2026-12-09):

- [x] Table exists in schema `private`; RLS is enabled.
- [x] Primary key is the SHA-256 subject hash; raw Auth user IDs are not stored.
- [x] `anon`, `authenticated`, and `service_role` have no direct table privileges.
- [x] Those client/service roles have no USAGE on schema `private`.
- [x] The only access path is `public.consume_edge_rate_limit(text, integer, integer)`.
- [x] The RPC is SECURITY DEFINER, owned by `postgres`, and uses an empty `search_path`.
- [x] EXECUTE is revoked from PUBLIC, `anon`, and `authenticated`; only `service_role` can execute it.
- [x] The index on `updated_at` supports removal of stale counters; inactive counters older than 24 hours are deleted during rate-limit calls.
- [x] Production concurrency check: 10 simultaneous calls produced 5 allowed and 5 blocked decisions. The synthetic counter was removed afterward.

The production migration is recorded as `20261209213749_lote_03_distributed_edge_rate_limit`. Its source SQL is the repository file `supabase/migrations/20261209205522_lote_03_distributed_edge_rate_limit.sql`; the remote timestamp was generated during application and is intentionally documented as a timestamp difference. The QA project records the same migration under the repository/QA version `20261209205522`.



### Accepted exception — `private.edge_rate_limits`

The no-policy state on this table is an intentional backend-only security design, not a missing setup step and not a Free-plan restriction.

- Keep RLS enabled and keep the table without RLS policies.
- Do not add broad policies or direct table grants to silence the informational `rls_enabled_no_policy` advisor finding.
- `anon`, `authenticated`, and `service_role` must have no direct `USAGE` on schema `private` and no direct table privileges.
- The only access path is the `public.consume_edge_rate_limit(text, integer, integer)` RPC, configured as `SECURITY DEFINER` with an empty `search_path`; only `service_role` may execute it.
- This exception was reverified in Production (`qthvrxnldlttvyspnesc`) and QA (`iuthzochhxqhqawvymvu`) on 2026-12-23.

The separate Auth limitation is `auth_leaked_password_protection`: Supabase lists Leaked Password Protection as available on Pro and above, not Free. It remains disabled in both projects until an explicit plan upgrade and review. See [`SUPABASE_MIGRATION_LEDGER.md` — Section 15](./SUPABASE_MIGRATION_LEDGER.md#15-accepted-security-constraints--free-plan-and-backend-only-rate-limit-table-2026-12-23).

---

## 10. Histórico — Storage DARF antes da aposentadoria (2026-12-24)

Esta seção é exclusivamente histórica. Ela registra a configuração original criada para a conciliação documental DARF; não descreve o estado atual. As policies e a funcionalidade foram aposentadas na Seção 12. A exclusão física foi concluída em Production e QA em 2026-12-26, conforme a Seção 19 do `SUPABASE_MIGRATION_LEDGER.md`.

- O bucket `darf-documents` foi criado privado, com allowlist PDF/JPEG/PNG e limite de 15 MiB.
- As quatro policies originais limitavam SELECT, INSERT, UPDATE e DELETE à pasta de primeiro nível do usuário autenticado.
- Nenhum arquivo foi criado durante a verificação inicial.
- Esta configuração não deve ser recriada nem utilizada pela aplicação atual.

---

## 12. DARF private document bucket retired (2026-12-24)

The user requested complete removal of the documentary DARF reconciliation feature. Migrations `20261224141000_remove_darf_document_reconciliation.sql` and `20261224142016_retire_darf_documents_bucket.sql` retire its access policies and remove its app-state key.

- Production and QA were confirmed to contain 0 objects in the bucket before removal.
- The migration raises an exception if any object exists; production and QA both had zero objects.
- All four owner-folder Storage policies are dropped, leaving the bucket private and inaccessible to authenticated clients through RLS.
- The unused `pj_darf_reconciliation` app-state key is removed.
- A exclusão SQL direta permanece bloqueada pelo trigger de proteção do Supabase. Na verificação inicial de 2026-12-26, antes da remoção física, o bucket ainda existia em Production e QA, privado e vazio. Após a exclusão pelo Dashboard, a verificação pós-remoção confirmou ausência do bucket, de objetos e de policies nos dois projetos; ver a Seção 19 do `SUPABASE_MIGRATION_LEDGER.md`.
- The previous sections document the historical creation and verification; this section supersedes their current-state status after the retirement migration is applied.


---

## 13. Physical removal confirmed in Production and QA (2026-12-26)

After the user removed the legacy bucket through the Supabase Dashboard, read-only verification confirmed:

- Production project (`qthvrxnldlttvyspnesc`): no `darf-documents` row in `storage.buckets`.
- QA project (`iuthzochhxqhqawvymvu`): no `darf-documents` row in `storage.buckets`.
- Both projects: zero remaining rows in `storage.objects` for the bucket id.
- Both projects: zero Storage object policies referencing `darf-documents`.
- Both projects remained `ACTIVE_HEALTHY`.
- No SQL deletion or mutation of Supabase Storage internal tables was performed.

The physical bucket removal is complete. Historical migration files and creation records remain immutable and are retained for auditability.
