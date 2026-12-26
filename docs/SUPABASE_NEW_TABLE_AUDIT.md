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

## 10. Historical configuration — DARF private Storage bucket (retired 2026-12-24; physically deleted 2026-12-26)

This section is a historical record of the documentary DARF feature. It does not describe current Storage state.

- The original `darf-documents` bucket was private and allowed PDF, JPEG, and PNG files up to 15 MiB.
- Its four owner-folder policies scoped SELECT, INSERT, UPDATE, and DELETE to the authenticated user's first-level folder.
- No application feature uses the bucket after the DARF reconciliation retirement.
- The physical buckets were subsequently removed from both Production and QA; the post-removal verification is recorded in Section 13.

The former bucket stored supporting evidence for per-competence DARF reconciliation. The feature and its Storage resources are retired.

---

## 12. DARF private document bucket retired (2026-12-24; physical removal completed 2026-12-26)

The user requested complete removal of the documentary DARF reconciliation feature. Migrations `20261224141000_remove_darf_document_reconciliation.sql` and `20261224142016_retire_darf_documents_bucket.sql` retire its access policies and remove its app-state key.

- Production and QA had zero objects before physical bucket removal.
- The migrations fail closed if an object is present, remove the four owner-folder Storage policies, and remove the unused `pj_darf_reconciliation` app-state key.
- The physical `darf-documents` bucket was deleted through the Supabase Dashboard in Production and QA on 2026-12-26.
- Post-removal SQL verification confirmed no `darf-documents` record in `storage.buckets`, no matching objects in `storage.objects`, and no remaining Storage policies referencing the bucket in either project.
- No direct SQL DELETE was executed against Supabase Storage internal tables; the built-in Storage protections were preserved.
- Historical creation/retirement migrations remain immutable. No other bucket was deleted.


---

## 13. Physical removal verified in Production and QA (2026-12-26)

Read-only verification after the Dashboard deletion confirmed:

| Verification | Production | QA |
|---|---:|---:|
| `darf-documents` in `storage.buckets` | Absent | Absent |
| Matching `storage.objects` rows | 0 | 0 |
| Storage policies referencing the bucket | 0 | 0 |
| Project status | ACTIVE_HEALTHY | ACTIVE_HEALTHY |

The physical removal is complete. The application's remaining references are historical migration and audit documentation only. No data or Storage resource other than the retired DARF bucket was changed.