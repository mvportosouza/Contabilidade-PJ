# SUPABASE MIGRATION LEDGER

## Lote 07 — Migration Governance / Production Reconciliation

**Snapshot date:** 2026-11-26  
**Supabase project ref:** `qthvrxnldlttvyspnesc`  
**Database:** PostgreSQL 17.6  
**Baseline status:** production migration history verified through the NFS-e cleanup migration; historical migration records preserved.

> This document records observed production state. It does not claim every historical production migration has an identical SQL file in the repository. Never reconstruct historical migrations from memory or rename/rewrite migrations already applied.

---

## 1. Current production schema snapshot

### Public application tables

| Table | RLS | Rows at last verified count | Primary key | Foreign key |
|---|---|---:|---|---|
| `public.app_state` | enabled | 3 | `user_id` | `user_id → auth.users(id)` |
| `public.profiles` | enabled | not re-counted in this cleanup verification | `id` | `id → auth.users(id)` |

The cleanup verification confirmed that the application tables remained present. The count of `app_state` was 3 at the time of that check. Do not infer row counts for any later date from this snapshot.

The detailed column, index, RLS policy, grant and extension baseline below is retained from the 2026-09-01 schema audit. It was not re-enumerated as part of the 2026-11-26 cleanup, so treat those details as the last recorded baseline rather than a fresh re-audit.

### `public.app_state` — last detailed snapshot 2026-09-01

| Column | Type | Nullable | Default |
|---|---|---|---|
| `user_id` | uuid | no | — |
| `state` | jsonb | no | `'{}'::jsonb` |
| `created_at` | timestamptz | no | `now()` |
| `updated_at` | timestamptz | no | `now()` |

Indexes recorded: `app_state_pkey` (unique btree on `user_id`) and `app_state_updated_at_idx` (btree on `updated_at DESC`).

### `public.profiles` — last detailed snapshot 2026-09-01

| Column | Type | Nullable | Default |
|---|---|---|---|
| `id` | uuid | no | — |
| `display_name` | text | yes | — |
| `created_at` | timestamptz | no | `now()` |
| `updated_at` | timestamptz | no | `now()` |

Index recorded: `profiles_pkey` (unique btree on `id`).

---

## 2. RLS policies — last detailed snapshot 2026-09-01

### `public.app_state`
- `Users can view own app state` — SELECT — authenticated — `auth.uid() = user_id`
- `Users can insert own app state` — INSERT — authenticated — `auth.uid() = user_id`
- `Users can update own app state` — UPDATE — authenticated — `auth.uid() = user_id`, with matching `WITH CHECK`
- `Users can delete own app state` — DELETE — authenticated — `auth.uid() = user_id`

### `public.profiles`
- `Users can view own profile` — SELECT — authenticated — `auth.uid() = id`
- `Users can insert own profile` — INSERT — authenticated — `auth.uid() = id`
- `Users can update own profile` — UPDATE — authenticated — `auth.uid() = id`, with matching `WITH CHECK`

RLS was recorded enabled on both application tables in the prior baseline.

---

## 3. Functions / triggers relevant to application schema — last detailed snapshot 2026-09-01

- `public.save_app_state(jsonb, timestamptz, boolean)` — `SECURITY INVOKER`; executable by `authenticated` and `service_role`, not `anon`.
- `public.set_updated_at()` — trigger function.
- `public.rls_auto_enable()` — event-trigger function; `SECURITY DEFINER`; executable by `service_role`/`postgres`.

The following historical NFS-e function was removed by the cleanup migration described in Section 6:
- `public.consume_nfse_otp(uuid)` — no longer exists in production after migration `20261126103509`.

---

## 4. Object grants — last detailed snapshot 2026-09-01

### `public.app_state`
- `postgres`: full table privileges
- `authenticated`: SELECT, INSERT, UPDATE, DELETE
- `service_role`: full table privileges

### `public.profiles`
- `postgres`: full table privileges
- `authenticated`: SELECT, INSERT, UPDATE
- `service_role`: full table privileges

The prior baseline recorded no `TRUNCATE`, `TRIGGER`, or `REFERENCES` privileges for application roles on these tables.

---

## 5. Installed extensions — last detailed snapshot 2026-09-01

| Extension | Version | Schema |
|---|---:|---|
| `pg_stat_statements` | 1.11 | `extensions` |
| `pgcrypto` | 1.3 | `extensions` |
| `plpgsql` | 1.0 | `pg_catalog` |
| `supabase_vault` | 0.3.1 | `vault` |
| `uuid-ossp` | 1.1 | `extensions` |

---

## 6. Production migration history vs repository

The production migration history contains **25 applied entries**, verified live on 2026-12-28 after both `service_role` privilege reconciliations:

| Production version | Production migration name | Repository correspondence / current status |
|---|---|---|
| `20260816175545` | `create_app_state_and_profiles` | historical — SQL file not present in current repository |
| `20260816175554` | `harden_public_functions` | historical — SQL file not present in current repository |
| `20260816175602` | `revoke_rls_helper_execute` | historical — SQL file not present in current repository |
| `20260818161411` | `20260818_harden_app_state_rls_lote_a` | historical — SQL file not present in current repository |
| `20260818173145` | `20260818_fix_save_app_state_rpc_lote_a` | historical — SQL file not present in current repository |
| `20260819192927` | `20260819_harden_save_app_state_rpc_lote_i` | historical — SQL file not present in current repository |
| `20260820000510` | `20260819_200000_public_schema_baseline` | `supabase/migrations/20260819_200000_public_schema_baseline.sql` |
| `20260821101438` | `lote_n_supabase_security_final_v2` | production history entry; related repository security migration has different filename/version |
| `20260821140537` | `lote_q_least_privilege` | repository has `20260821_lote_q_least_privilege.sql`; production timestamp differs |
| `20260822101358` | `20260822_lote_q1_least_privilege_final_v2` | repository has `20260822_lote_q1_least_privilege_final.sql`; production timestamp differs |
| `20260827102052` | `reconcile_save_app_state_security` | `supabase/migrations/20260827102052_reconcile_save_app_state_security.sql` |
| `20260827200228` | `phase_3_security_hardening` | related repository file `20260827190000_phase_3_security_hardening.sql`; timestamp differs |
| `20260828004150` | `phase_3_edge_sdk_and_profiles_delete` | related repository file `20260828000000_phase_3_edge_sdk_and_profiles_delete.sql`; timestamp differs |
| `20260830202840` | `lote_03_enforce_account_cascade` | related repository file `20260830000000_lote_03_account_lifecycle.sql`; timestamp/name differs |
| `20261119220623` | `nfse_automation_runs` | historical NFS-e automation migration; table subsequently removed by forward migration |
| `20261119224301` | `nfse_consume_otp_atomic` | historical NFS-e OTP migration; function subsequently removed by forward migration |
| `20261122142512` | `nfse_draft_preview_phase` | historical migration retained as provenance; old NFS-e automation discontinued |
| `20261126103509` | `remove_nfse_automation_artifacts` | production-applied cleanup; matching SQL file: `supabase/migrations/20261126103509_remove_nfse_automation_artifacts.sql` |
| `20261209213749` | `lote_03_distributed_edge_rate_limit` | Lote 03 production release; corresponding repository SQL: `supabase/migrations/20261209205522_lote_03_distributed_edge_rate_limit.sql` (Supabase generated a distinct remote timestamp) |
| `20261221224744` | `refine_read_only_analytics_received_state` | `supabase/migrations/20261221224744_refine_read_only_analytics_received_state.sql` — original Production-applied SQL restored from PR #129; equivalent QA migration is recorded separately as `20261221224724`. |
| `20261224135837` | `reconcile_financial_analytics_views` | `supabase/migrations/20261224125200_reconcile_financial_analytics_views.sql` — applied to Production; Supabase generated a distinct remote timestamp. |
| `20261224165112` | `remove_darf_document_reconciliation` | `supabase/migrations/20261224141000_remove_darf_document_reconciliation.sql` — applied to Production; Supabase generated the remote timestamp at apply time. |
| `20261224165117` | `retire_darf_documents_bucket` | `supabase/migrations/20261224142016_retire_darf_documents_bucket.sql` — applied to Production; idempotently confirms that the four owner policies remain absent. |
| `20261228011711` | `restrict_service_role_public_app_privileges` | `supabase/migrations/20261227143000_restrict_service_role_public_app_privileges.sql` — applied to Production; remote timestamp generated by Supabase at apply time. |
| `20261228085405` | `restrict_unused_service_role_function_execute` | `supabase/migrations/20261228100000_restrict_unused_service_role_function_execute.sql` — applied to Production after QA write E2E passed 4/4; Supabase generated the remote timestamp at apply time. |

### Cleanup migration — important operational note

The forward migration `20261126103509_remove_nfse_automation_artifacts` was already applied to production. Its SQL removes only:
- `public.consume_nfse_otp(uuid)`
- `public.nfse_automation_runs`

The SQL file included in this repository upload pack is provided solely to restore GitHub migration traceability. **Do not reapply it to production.** Historical migration rows `20261119220623`, `20261119224301` and `20261122142512` remain in Supabase's migration ledger intentionally; do not delete or rewrite them.

### Historical drift

1. The first six production entries have no corresponding SQL file in the current repository.
2. Several later entries have repository files with a different timestamp and/or filename.

These are immutable historical records. Do not rename or rewrite files/migration history to make them appear sequential. Use new forward migrations for future changes.

---

## 7. Baseline and reconciliation rules

The baseline consists of production schema state, production migration history, repository migration directory and recorded security configuration. Where detailed schema properties are only available from the 2026-09-01 snapshot, that older observation is explicitly labeled; do not interpret it as a fresh 2026-11-26 re-audit.

The production cleanup verification confirmed that `public.nfse_automation_runs` and `public.consume_nfse_otp(uuid)` no longer exist. `public.app_state` remained present with 3 rows at the time of verification; `public.profiles` remained present. The Edge Function `delete-account` was confirmed ACTIVE (version 10, `verify_jwt=true`) on 2026-12-04.

Historical advisor note for the NFS-e cleanup checkpoint: the Auth warning for Leaked Password Protection remained enabled as a known limitation. The current accepted status of Auth and the private rate-limit table is recorded in Section 15. No changes to these settings were made by the NFS-e cleanup.

---

## 8. Default privileges review — last detailed snapshot 2026-09-01

For the application `public` schema, the prior audit recorded:
- defaults owned by `postgres` grant table privileges to `postgres` and `service_role`; function defaults grant execution to `postgres` and `service_role`;
- separate defaults owned by `supabase_admin` remain broader and include `anon`, `authenticated` and `service_role`.

Decision: document these platform-managed defaults; do not make blanket `ALTER DEFAULT PRIVILEGES` changes without a separate review of ownership and impact.

**Superseding verification (2026-12-28):** The forward migration `20261228011711 / restrict_service_role_public_app_privileges` removed `service_role` from defaults owned by `postgres` in schema `public` for future tables, sequences and functions. Defaults owned by `supabase_admin` were not changed. Existing grants to `anon`/`authenticated` on sequences and existing function ACLs were not changed by this migration.

---

## 9. Governance rule for future structural changes

Every future structural database change must have a corresponding migration committed to the repository.

Required flow:

`schema change → migration file → review → CI → apply to production → migration history verification`

Forbidden flow:

`production schema change → no migration → undocumented drift`

Already-applied migrations must not be edited retroactively. Corrections are implemented as new forward migrations.

---

## 10. Relationship between GitHub and Supabase

GitHub is the versioned source of migration intent. Supabase production is the runtime database. This ledger is the reconciliation layer connecting the two. For every future change, the repository migration and resulting production migration-history entry must be traceable to the same change.

---

## 11. Verification notes

- Migration count: 18 applied entries; the same 18-entry production history was rechecked live on 2026-12-04 (the detailed schema snapshot remains dated 2026-11-26).
- NFS-e cleanup: table and OTP function absent after forward migration.
- `delete-account`: Edge Function ACTIVE, version 10, `verify_jwt=true`, confirmed live on 2026-12-04.
- Supabase advisor: one existing Auth warning for Leaked Password Protection; no performance or health findings.
- No changes to application financial records or user authentication data were made as part of the cleanup.
- 2026-12-08 live verification: Edge Function `delete-account` is ACTIVE at version 10 with `verify_jwt=true`.
- Deployed source SHA-256: `36f55f0684f9223d4b4af2a8788de31e1c8e02f8ecabdefc7c7f6dd7a4d3dfb5`.
- The repository source was synchronized to the deployed version-10 source; no redeployment or database migration was performed.



---

## Appendix A — QA baseline (2026-12-09)

**Supabase project:** `contabilidade-pj-qa`  
**Project ref:** `iuthzochhxqhqawvymvu`  
**Region:** `us-east-2`  
**Database:** PostgreSQL 17.12.0.002  
**Status at verification:** `ACTIVE_HEALTHY`

This is a separate QA project. No production application records were copied into it.

### QA schema created

| Table | RLS | Primary key | Foreign key |
|---|---|---|---|
| `public.profiles` | enabled | `id` | `id → auth.users(id) ON DELETE CASCADE` |
| `public.app_state` | enabled | `user_id` | `user_id → auth.users(id) ON DELETE CASCADE` |

Both tables were verified with **0 rows** on 2026-12-09.

The QA bootstrap includes owner-scoped SELECT/INSERT/UPDATE policies for `public.profiles` and owner-scoped SELECT/INSERT/UPDATE/DELETE policies for `public.app_state`. The `save_app_state(jsonb, timestamptz, boolean)` RPC is SECURITY INVOKER and validates the authenticated user and JSON object payload. Updated-at triggers and the `app_state_updated_at_idx` index are present.

### QA migration ledger

Historical snapshot (2026-12-09): after the Lote 03 addition, the QA project's remote migration ledger contained three entries. The current 13-entry live ledger is recorded in Appendix A below:

| QA version | Migration name |
|---|---|
| `20261209152409` | `qa_bootstrap_schema_and_security` |
| `20261209152436` | `qa_bootstrap_privilege_hardening` |
| `20261209205522` | `lote_03_distributed_edge_rate_limit` |

### QA security and health verification

- Security Advisor: the only finding is `auth_leaked_password_protection` (WARN). Leaked Password Protection remains disabled because it is unavailable under the current Free-plan restriction; this documented limitation is explicitly accepted and is not a Lote 01 blocker.
- Health Advisor: no findings.
- Performance Advisor: one informational `unused_index` finding for `public.app_state.app_state_updated_at_idx`, expected on a newly created database. The index was retained.
- The platform-managed default privileges owned by `supabase_admin` were not broadly changed. The connector could not alter those platform-managed defaults; application-object grants and RLS policies were explicitly configured and verified.

### Important migration safety boundary

At the 2026-12-09 checkpoint, the QA remote ledger contained only its bootstrap entries and Lote 03. That statement is historical and is superseded by the current 13-entry live ledger in Appendix A. The ten historical production-lineage files were intentionally not bulk-applied to QA; the later QA-only migrations are listed separately in Appendix A.

Therefore:

1. Do **not** run `supabase db push`, `supabase migration up`, or another apply operation against QA until a separate reconciliation plan has been reviewed.
2. Use read-only migration history inspection only for QA in the meantime.
3. Do not mark historical migrations as applied merely to silence drift; first compare their effects with the observed QA schema.
4. `supabase/config.toml` on branch `qa` points to the QA project ref. Keep that branch-specific configuration out of `main`; the production branch must retain its production project ref.

This appendix documents the QA baseline and the current divergence. It does not claim that the QA bootstrap SQL has been reconstructed as repository migration files or that the two database histories are interchangeable.


---

## 12. Lote 02 — live verification and governance controls (2026-12-09; pre-Lote 03 production release)

### Live project inventory

| Environment | Project ref | Database | Status | Remote migration entries |
|---|---|---|---|---:|
| Production | qthvrxnldlttvyspnesc | PostgreSQL 17.6 | ACTIVE_HEALTHY | 18 |
| QA | iuthzochhxqhqawvymvu | PostgreSQL 17.12.0.002 | ACTIVE_HEALTHY | 3 |

Both project migration histories were read directly from Supabase at this pre-release Lote 02 checkpoint. Production then contained 18 entries; the subsequent 19th production entry is documented in Section 13. QA contains the two bootstrap entries and the QA-only Lote 03 rate-limit migration listed in Appendix A. The two histories are intentionally separate and must not be combined.

The production repository configuration remains associated with the production project ref. The QA-specific configuration remains isolated on the QA branch. No config.toml change was made.

### Current production application tables

| Table | RLS enabled | Rows observed on 2026-12-09 |
|---|---|---:|
| public.app_state | yes | 2 |
| public.profiles | yes | 0 |

These counts are a point-in-time metadata check only; no row contents were read or changed. The earlier 2026-11-26 count is retained above as historical context.

### Edge Function check

The production Edge Function delete-account was confirmed ACTIVE at version 10 with verify_jwt=true. Its deployed source SHA-256 remains 36f55f0684f9223d4b4af2a8788de31e1c8e02f8ecabdefc7c7f6dd7a4d3dfb5.

### Migration governance workflow

The GitHub workflow was reviewed and hardened in the Lote 02 branch. Its production comparison now:

1. Extracts expected versions only from Section 6 of this ledger, excluding QA entries in Appendix A.
2. Fails when a production remote version is undocumented or a documented production version is absent remotely.
3. Reports local-only versions and remote versions without an identical local timestamp as informational historical drift; it does not attempt to reconcile or rewrite them.
4. Blocks modifications, deletion, renaming, or copying of existing migration files and requires new migration files to use the YYYYMMDDHHMMSS_description.sql convention.
5. Uploads the CLI output and a separate read-only governance report as workflow artifacts.

The parity step runs only on main for manual dispatch, scheduled checks, and pushes resulting from relevant merges. It must use the GitHub secret SUPABASE_DB_URL pointing to the production database. QA is not queried by this production parity step.

The Supabase CLI migration-list operation is read-only. No db push, migration up, migration repair, DDL, DML, or migration-ledger mutation was run during this audit.

### Accepted authentication settings

Leaked Password Protection remains disabled because the feature is unavailable under the current Free-plan restriction. The minimum password length remains 6 characters by explicit decision. These two settings are accepted constraints, not pending Lote 02 remediation items; do not attempt to enable or change them as part of migration governance.

### Lote 02 change boundary

This audit changed only the GitHub workflow and governance documentation in a dedicated branch. No SQL migration was created, applied, repaired, deleted, or renamed. No production or QA table, row, function, Edge Function, Auth setting, secret, Vercel variable, or deployment configuration was changed.

---

## 13. Lote 03 — distributed rate limit (QA and production, 2026-12-09)

### QA deployment

The forward migration `20261209205522_lote_03_distributed_edge_rate_limit.sql` was applied to QA project `iuthzochhxqhqawvymvu`. At the 2026-12-09 checkpoint, the QA migration ledger contained three entries; the current 13-entry live ledger is recorded in Appendix A:

| QA version | Migration name |
|---|---|
| `20261209152409` | `qa_bootstrap_schema_and_security` |
| `20261209152436` | `qa_bootstrap_privilege_hardening` |
| `20261209205522` | `lote_03_distributed_edge_rate_limit` |

The QA Edge Function `delete-account` is ACTIVE at version 3 (`verify_jwt=true`; deployed source SHA-256 `006eafaac507601100fe169164979d48de8308c1599dfdf95d1dd0d94d5d053d`). The QA lifecycle workflow passed: it created a disposable Auth user, wrote synthetic `profiles` and `app_state` rows under the user JWT/RLS, validated the rate limit concurrently, invoked the real deletion function, verified Auth 404 and cascading row removal, and cleaned up. The concurrency assertion was exactly five allowed and five blocked from ten simultaneous calls.

### Production deployment

The same migration SQL was applied to production project `qthvrxnldlttvyspnesc`. Supabase recorded it as version `20261209213749`, named `lote_03_distributed_edge_rate_limit`. This remote timestamp differs from the repository/QA filename version `20261209205522`; no historical migration record was rewritten. Section 6 records the exact production version and its corresponding repository SQL file so the read-only governance workflow can compare the live production ledger.

Production verification confirmed:

- `private.edge_rate_limits` exists with RLS enabled.
- `anon`, `authenticated` and `service_role` have no direct table privileges; all three also lack USAGE on schema `private`.
- `public.consume_edge_rate_limit(text, integer, integer)` is SECURITY DEFINER, owned by `postgres`, configured with an empty `search_path`, and executable only by `service_role`.
- A production concurrency test ran ten simultaneous calls with one synthetic SHA-256 key: exactly five were allowed and five blocked, with positive retry intervals. The synthetic row was deleted; the table returned to zero rows.
- Production Edge Function `delete-account` is ACTIVE at version 11 with `verify_jwt=true`; deployed source SHA-256 `4a04b836c35d88ef94125201aeb55c911f2353e8894f1c9cee10aeac73667bbc`. Its `index.ts` content was compared with QA version 3 and is identical.
- No production Auth users, profiles, app_state rows, or financial records were created, deleted, or edited for this deployment. The production test used only a temporary synthetic rate-limit key.

Supabase security/performance/health checks completed. The only warning remains `auth_leaked_password_protection`, the previously accepted Free-plan limitation. No Auth settings or password requirements were changed.

---

## 14. Lote 11 — segurança e integridade final (2026-12-10)

### Production deployment and published bundle

- Production project: `contabilidade-pj`; deployment `dpl_A3NVggzWrqSJcSLXckKCZa7xvJth`; state `READY`; target `production`.
- The deployment is linked to GitHub branch `main` and exact source commit `7f16052370e6d9582664a4f61af4563819e18eaf`.
- The served HTML, `/_buildManifest.js`, `/_ssgManifest.js`, `/_clientMiddlewareManifest.js`, page bootstrap chunk, shared runtime chunks, Next.js error chunks, and `/sw.js` were fetched from the production alias on 2026-12-10.
- Static JavaScript inspection searched for privileged credential names and patterns, including `SUPABASE_SERVICE_ROLE_KEY`, `SERVICE_ROLE_KEY`, `service_role`, `SUPABASE_DB_URL`, `VERCEL_AUTOMATION_BYPASS_SECRET`, `sb_secret_*`, and JWT-shaped literals. No matches were found in the fetched browser assets.
- The published CSP limits `connect-src` to same-origin and the production Supabase HTTPS/WSS host. The response includes `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` disabling camera/microphone/geolocation, and HSTS.
- The public `env.example` contains only blank `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` placeholders. The source `next.config.js` references only `NEXT_PUBLIC_SUPABASE_URL` to derive CSP origins. The deployed Service Worker caches same-origin app/static assets and explicitly excludes API requests; it does not cache Supabase responses.
- Scope: this was a static browser-bundle scan of the files referenced by the served page and its build manifests, not a scan of Vercel server-side function bundles, deployment environment-variable storage, or source maps (none were referenced by the page manifest). No secret values were printed or copied into this ledger.

### GitHub protected branch rulesets

The GitHub ruleset API was read on 2026-12-10. Both rulesets are active, target only their named branches, have no bypass actors, and require strict status checks:

| Branch | Ruleset | Required checks | Other enforcement |
|---|---|---|---|
| `main` | `Protect main - Production` | `Test and build`; `Dependency audit` | Pull request required; conversation resolution; deletion and non-fast-forward blocked |
| `qa` | `qa` | `Test and build`; `Dependency audit`; `E2E Preview (read-only, Supabase QA)` | Pull request required; conversation resolution; deletion and non-fast-forward blocked |

The classic branch-protection endpoint was not readable by the connected GitHub integration (403); the active repository rulesets above were readable and are the protection evidence used here. Required approving-review count is configured as zero in both rulesets; PR workflow and required checks remain enforced.

### Current automated test evidence and revision boundary

- On production SHA `7f16052370e6d9582664a4f61af4563819e18eaf`, CI completed successfully: ESLint, unit tests, production build, lockfile reproducibility, and dependency audit. Production read-only E2E also completed successfully.
- The latest isolated QA write-suite run available on 2026-12-10 is run `48524167038`, on QA commit `fdeccc440914ae06b5ff87f0b3a80f3c2adcce83`. Its log reports **4 passed, 0 failed**: synthetic transaction create/edit/delete; encrypted fiscal backup export/import/restore; offline queue synchronization and cloud persistence; authenticated PWA offline/reconnect. The run validated the isolated QA branch, QA host and Supabase backend `iuthzochhxqhqawvymvu`.
- This QA run does **not** claim to test production SHA `7f160...`. Branch `qa` is currently divergent from `main` (18 commits behind and 8 ahead of the common base); its `supabase/config.toml` points to the QA project. No branch synchronization or database configuration change was performed during this audit because doing so could overwrite environment-specific Supabase configuration. A QA run against an updated app revision requires a separately reviewed synchronization path that preserves the QA project ref.

### Live Supabase migration-history verification

Read-only `list_migrations` calls on 2026-12-10 returned:

| Environment | Project ref | Remote migration records |
|---|---|---:|
| Production | `qthvrxnldlttvyspnesc` | 19 |
| QA | `iuthzochhxqhqawvymvu` | 3 |

Production's newest remote record is `20261209213749 / lote_03_distributed_edge_rate_limit`; the corresponding repository SQL remains `20261209205522_lote_03_distributed_edge_rate_limit.sql`. The remote history matches the 19 historical/forward entries enumerated in Section 6. QA's three records remain its two bootstrap entries and the Lote 03 rate-limit migration documented in Appendix A / Section 13. The two environments remain separate and are not reconciled by rewriting records.

No SQL, migration history, table, row, Auth user, Edge Function, Supabase setting, Vercel environment variable, deployment setting, or financial record was changed for this audit. This section is an append-only verification record; previous sections and historical migration records are retained unchanged.


---

## 15. Accepted security constraints — Free plan and backend-only rate-limit table (2026-12-23)

This section records two reviewed, intentional conditions in both Production (`qthvrxnldlttvyspnesc`) and QA (`iuthzochhxqhqawvymvu`). Routine security-advisor remediation must not change either condition automatically.

### 15.1 Leaked Password Protection — unavailable on the Free plan

- Supabase Auth Leaked Password Protection remains **disabled** in Production and QA.
- This is a **plan limitation**: Supabase documents that leaked-password protection is available on the Pro plan and above; it is not included in the Free plan. References: [Supabase Password security](https://supabase.com/docs/guides/auth/password-security) and [Supabase pricing](https://supabase.com/pricing).
- The resulting `auth_leaked_password_protection` Security Advisor warning is expected and accepted while the projects remain on the Free plan.
- Do not attempt to enable this setting or treat the warning as an actionable defect while the plan remains Free. Revisit it only after an explicit plan upgrade and security review.

### 15.2 `private.edge_rate_limits` — RLS enabled with no policy by design

- Row Level Security remains **enabled**, and the table intentionally has **no RLS policy** in either environment.
- This is **not a Free-plan limitation**. It is an intentional least-privilege design for a backend-only table. No direct schema usage or table privileges are granted to `anon`, `authenticated`, or `service_role`.
- The only supported access path is `public.consume_edge_rate_limit(text, integer, integer)`: a `SECURITY DEFINER` RPC with an empty `search_path`, whose EXECUTE privilege is granted only to `service_role`. The Edge Function calls this RPC after validating the caller's JWT.
- With RLS enabled and no policy, direct row access is denied by default. The absence of a policy must not be “fixed” by adding a broad policy or direct table grants.
- The `rls_enabled_no_policy` informational Security Advisor finding for this table is therefore expected and accepted. Reconsider only if the architecture changes through a separately reviewed security design and forward migration.

### 15.3 Live verification — 2026-12-23

Read-only checks against both Supabase projects confirmed:

- `private.edge_rate_limits`: RLS enabled; policy count = 0.
- No `USAGE` on schema `private` and no direct table privileges for `anon`, `authenticated`, or `service_role`.
- `public.consume_edge_rate_limit`: SECURITY DEFINER, empty `search_path`; EXECUTE denied to `anon` and `authenticated`, allowed to `service_role`.
- Both projects report the expected Auth warning and the informational RLS-without-policy finding. Performance and health checks completed without findings.
- Both projects remain `ACTIVE_HEALTHY`.

These are accepted, documented conditions, not open remediation tasks. Preserve them during future audits, migrations, dependency work, and automated maintenance unless an explicitly reviewed decision changes the plan or access architecture.

---

## 16. Financial analytics reconciliation and private DARF evidence storage — QA and Production (2026-12-24)

The migration source is `supabase/migrations/20261224125200_reconcile_financial_analytics_views.sql`.

- QA project `iuthzochhxqhqawvymvu`: applied successfully. Supabase recorded remote migration version `20261224135320 / reconcile_financial_analytics_views`; the remote timestamp differs from the repository filename because the migration was applied later.
- Production project `qthvrxnldlttvyspnesc`: applied and recorded as remote version `20261224135837 / reconcile_financial_analytics_views`; the remote timestamp differs from the repository filename. The production views `analytics.das_payments` and `analytics.monthly_inputs` were confirmed present during the DARF retirement review.
- `analytics.das_payments` now derives cash payments from `pj_tx2` DAS expense transactions using the same payment-month-to-previous-competence convention used by the application, while preserving unmatched manual payment records.
- `analytics.monthly_inputs` now emits one effective pro-labore row per competence. Identical calculated/manual copies are represented once and marked `calculated_equals_manual_copy`; genuine manual overrides retain the legacy `pro_labore_manual_override` source identifier.
- QA synthetic verification returned DAS cash records with expected competence, payment month, amount, paid flag, and `record_source=transaction`. The synthetic transaction array was restored to empty after the test.
- QA synthetic verification seeded identical calculated/manual pro-labore values for April–July 2026. The view returned four rows (not eight) and marked all four as identical copies. The temporary manual map was reset to its prior empty state.
- Private Storage bucket `darf-documents` was created with a 15 MiB object limit and PDF/JPEG/PNG allowlist. Four policies scope select, insert, update, and delete to the authenticated user's first-level folder. No document objects were created during verification.
- Both analytics views retain `security_invoker=true` and `security_barrier=true`. Their existing column order and types were preserved; the new monthly-input diagnostic columns are appended.
- QA post-migration read-only checks found no duplicate pro-labore competence rows. The security issue list still shows only the accepted Free-plan Leaked Password Protection warning; no new security warning was surfaced for this migration.

The analytics schema migration is present in Production as documented above. Preserve the accepted constraints in Section 15: do not enable Leaked Password Protection on the Free plan and do not add a policy to `private.edge_rate_limits`.

---

## 18. Retirement of DARF documentary reconciliation (2026-12-24)

At the user's request, the documentary DARF reconciliation UI, calculation snapshot, metadata model, and private document bucket were retired.

- The application now displays only automatically calculated INSS and IR (IRRF PF) in the Taxation panel; the IR value is read-only and uses the existing tax engine.
- The historical pro-labore maps and financial transactions are intentionally preserved without value changes.
- Backup schema advances to v11. The v10 DARF metadata key remains accepted as a legacy input but is discarded during normalization; new backups do not export this retired feature.
- The retirement migrations are `supabase/migrations/20261224141000_remove_darf_document_reconciliation.sql` and `supabase/migrations/20261224142016_retire_darf_documents_bucket.sql`. They fail closed if any object is present, drop the four owner policies, and remove the unused app-state key. At the time of migration (2026-12-24), physical bucket deletion was still pending; the bucket was subsequently deleted from Production and QA on 2026-12-26, as recorded in Section 19.
- Before cleanup, Production and QA had 0 records under `pj_darf_reconciliation` and 0 objects in `darf-documents`. Production retirement migrations are recorded as `20261224165112 / remove_darf_document_reconciliation` and `20261224165117 / retire_darf_documents_bucket`; QA retirement migrations are recorded as `20261224141940` and `20261224142016` respectively. Post-migration Production verification confirmed 0 legacy state rows, 0 bucket objects, and 0 of the four DARF owner policies. QA policies were also removed.
- Existing analytics fixes from PR #166 remain in place: `analytics.das_payments` derives payments from transactions; `analytics.monthly_inputs` deduplicates identical pro-labore map copies.


---

## 19. Exclusão física concluída e verificação pós-remoção do bucket DARF (2026-12-26)

Após o usuário confirmar a exclusão pelo Supabase Dashboard, foram realizadas verificações read-only nos projetos Production (`qthvrxnldlttvyspnesc`) e QA (`iuthzochhxqhqawvymvu`). Ambas confirmaram a ausência do registro do bucket `darf-documents`.

| Verificação pós-exclusão | Production | QA |
|---|---:|---:|
| Registro em `storage.buckets` com id `darf-documents` | Ausente | Ausente |
| Linhas em `storage.objects` com `bucket_id='darf-documents'` | 0 | 0 |
| Policies em `storage.objects` que referenciam `darf-documents` | 0 | 0 |
| Status do projeto | ACTIVE_HEALTHY | ACTIVE_HEALTHY |

- A exclusão física foi concluída pelo Dashboard/Storage API, não por SQL.
- Busca no repositório não encontrou uso do bucket em código ativo. As referências restantes são migrations históricas e documentação.
- As migrations `20261224141000_remove_darf_document_reconciliation.sql` e `20261224142016_retire_darf_documents_bucket.sql` permanecem preservadas e imutáveis. Não foi criada migration adicional.
- O trigger `storage.protect_delete()` e as proteções nativas do Storage foram preservados; não houve manipulação de `storage.allow_delete_query` ou exclusão direta de linhas das tabelas internas.
- Não há objeto ou policy órfã referente ao bucket nos dois projetos.
- Não foi solicitada a exclusão de nenhum outro bucket.

Nenhum dado financeiro, schema de aplicação, migration, policy de aplicação, segredo ou configuração de plano foi alterado na remoção/verificação. A limpeza física do bucket DARF está **concluída em Production e QA**.

---

## 20. Production service_role least-privilege reconciliation (2026-12-28)

Production PR #200 was merged as commit `acfc3114f15b87fdd78f6f56e33bef456ce59b44`. The repository migration `supabase/migrations/20261227143000_restrict_service_role_public_app_privileges.sql` was applied successfully to project `qthvrxnldlttvyspnesc`; Supabase recorded remote version `20261228011711 / restrict_service_role_public_app_privileges`.

### Live post-migration verification

Read-only SQL against Production confirmed:

- `service_role` has no SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN privileges on `public.app_state` or `public.profiles`.
- `authenticated` retained SELECT/INSERT/UPDATE/DELETE on `app_state`, and SELECT/INSERT/UPDATE (without DELETE) on `profiles`.
- RLS remains enabled on both tables, with the existing owner-scoped policies unchanged.
- Defaults owned by `postgres` in schema `public` no longer grant privileges to `service_role` for future tables, sequences or functions.
- Explicit EXECUTE by `service_role` on `public.consume_edge_rate_limit(text, integer, integer)` and `public.rls_auto_enable()` remains available. Browser roles remain denied on the rate-limit RPC; `authenticated` retains EXECUTE on `public.save_app_state(jsonb, timestamptz, boolean)`.
- The event trigger `ensure_rls` remains enabled and bound to `public.rls_auto_enable()`.
- Table row counts at verification: `public.app_state = 2`, `public.profiles = 0`. These are metadata counts only; row contents were not queried or changed.
- Supabase project status: `ACTIVE_HEALTHY`.

### Existing function grants not changed by this migration

Historical observation immediately after the table/default-ACL migration and before PR #206: `service_role` still had EXECUTE on four public functions. That observation was superseded on 2026-12-28 by the separately reviewed forward function-ACL migration documented in Section 21; do not treat the old four-function grant set as current.

### Accepted security constraints preserved

The Security Advisor continues to report only the two previously accepted conditions:
- `auth_leaked_password_protection`: disabled because the Supabase projects remain on the Free plan.
- `rls_enabled_no_policy` on `private.edge_rate_limits`: intentional backend-only table design.

No policy was added to `private.edge_rate_limits`; no Auth setting, user row, financial record, Supabase-managed default ACL or billing setting was changed.


---

## 21. Final function EXECUTE least-privilege reconciliation and QA governance (2026-12-28)

### Matched function permissions in Production and QA

The follow-up least-privilege change was first applied and verified in QA, then separately reviewed and applied in Production after the QA write E2E passed 4/4.

| Environment | Remote migration version | Migration name | Repository SQL |
|---|---|---|---|
| QA | `20261228084022` | `qa_revoke_unused_service_role_function_execute` | `supabase/migrations/20261228080000_qa_revoke_unused_service_role_function_execute.sql` |
| Production | `20261228085405` | `restrict_unused_service_role_function_execute` | `supabase/migrations/20261228100000_restrict_unused_service_role_function_execute.sql` |

Production migration was promoted through PR #206, merged as part of mainline commit `8653bf15a0305383632a94625b2aa044ce042c20`. The documentation-only ledger update was subsequently merged through PR #208.

Live read-only SQL verification after application confirmed the same permission contract in both environments:

- `service_role` cannot execute `public.save_app_state(jsonb, timestamptz, boolean)` or `public.set_updated_at()`.
- `authenticated` retains EXECUTE on `save_app_state`; `anon` remains denied.
- `save_app_state` remains SECURITY INVOKER.
- `service_role` retains EXECUTE on `public.consume_edge_rate_limit(text, integer, integer)` and `public.rls_auto_enable()`.
- Both `set_updated_at` triggers remain enabled on `app_state` and `profiles`.
- The `ensure_rls` event trigger remains enabled; all seven owner-scoped policies remain present and RLS remains enabled on both application tables.

### Runtime and release verification

- QA write E2E: 4/4 passed in workflow run [52260211407](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52260211407). This suite deliberately remains manually dispatched with the explicit `SIM — CONTA EXCLUSIVA` confirmation because it creates, edits, restores and deletes synthetic records.
- Production read-only E2E: 9/9 passed in workflow run [52261303691](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52261303691).
- CI on the release mainline commit: 187/187 unit tests passed; lint, build, lockfile reproducibility, Deno type-check and dependency audit passed.
- Vercel Production deployment for the post-PR #208 mainline commit is READY.

### Current project versions and managed extension differences

Live project inventory on 2026-12-28:

| Environment | Project ref | PostgreSQL version | Status | Remote migrations |
|---|---|---|---|---:|
| Production | `qthvrxnldlttvyspnesc` | `17.6.1.155` | ACTIVE_HEALTHY | 25 |
| QA | `iuthzochhxqhqawvymvu` | `17.12.0.002` | ACTIVE_HEALTHY | 13 |

Live extension inventory:

| Extension | Production | QA |
|---|---:|---:|
| `pg_stat_statements` | 1.11 | 1.11 |
| `pgcrypto` | 1.3 | 1.3 |
| `supabase_vault` | 0.3.1 | 0.3.2 |
| `uuid-ossp` | 1.1 | 1.1 |

The PostgreSQL patch-level and `supabase_vault` differences are managed by Supabase. They are monitoring items, not instructions to run `ALTER EXTENSION`, execute database upgrades, change compute settings, or purchase an add-on. Reassess only when a supported maintenance action is offered by the platform and a safe backup/window is available.

### QA automatic migration governance

PR #207 introduced `.github/workflows/qa-migration-governance.yml` automatic read-only parity validation after pushes to `qa`; manual dispatch remains available for rechecks. The workflow uses only the GitHub Environment `qa` secret `QA_SUPABASE_DB_URL`, targeted to project `iuthzochhxqhqawvymvu`, and runs `supabase migration list`; it never applies or repairs migrations.

After the QA Session Pooler connection string was configured, workflow run [52261292795, attempt 4](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52261292795) passed and confirmed exact parity: 13 ledger versions, 13 remote versions, zero missing and zero undocumented entries. The Session Pooler is used for IPv4 compatibility on GitHub-hosted runners; the direct endpoint is IPv6-only on the current Free setup.

### Accepted findings retained

- `auth_leaked_password_protection` remains a known Free-plan limitation.
- `private.edge_rate_limits` remains RLS-enabled without a policy by deliberate backend-only design; access is through the dedicated RPC.
- No performance or health advisor findings were returned in the 2026-12-28 check.
- No financial row, user record, UI/layout, or Supabase billing/compute setting was changed by these least-privilege and governance changes.

---

## Appendix A — QA live migration ledger (verified 2026-12-28)

This is the current QA remote migration history. It is separate from Production and must not be merged into Section 6.

| QA remote version | Migration name | Repository correspondence |
|---|---|---|
| `20261209152409` | `qa_bootstrap_schema_and_security` | Original QA bootstrap; no standalone repository SQL file |
| `20261209152436` | `qa_bootstrap_privilege_hardening` | Original QA bootstrap; no standalone repository SQL file |
| `20261209205522` | `lote_03_distributed_edge_rate_limit` | `supabase/migrations/20261209205522_lote_03_distributed_edge_rate_limit.sql` |
| `20261220124511` | `create_read_only_analytics_layer` | `supabase/migrations/20261220124511_create_read_only_analytics_layer.sql` |
| `20261220124635` | `fix_das_payment_analytics_keys` | `supabase/migrations/20261220124635_fix_das_payment_analytics_keys.sql` |
| `20261221010556` | `export_authenticated_analytics_bundle` | `supabase/migrations/20261221010556_export_authenticated_analytics_bundle.sql` |
| `20261221224724` | `refine_read_only_analytics_received_state` | `supabase/migrations/20261221224724_refine_read_only_analytics_received_state.sql` |
| `20261224135320` | `reconcile_financial_analytics_views` | `supabase/migrations/20261224125200_reconcile_financial_analytics_views.sql` (remote timestamp differs) |
| `20261224141940` | `remove_darf_document_reconciliation` | `supabase/migrations/20261224141000_remove_darf_document_reconciliation.sql` (remote timestamp differs) |
| `20261224142016` | `retire_darf_documents_bucket` | `supabase/migrations/20261224142016_retire_darf_documents_bucket.sql` |
| `20261226223607` | `qa_enable_rls_ddl_event_trigger` | `supabase/migrations/20261226193108_qa_enable_rls_ddl_event_trigger.sql` (remote timestamp generated at apply time) |
| `20261228001658` | `qa_restrict_service_role_public_app_privileges` | `supabase/migrations/20261227140000_qa_restrict_service_role_public_app_privileges.sql` (remote timestamp generated at apply time) |
| `20261228084022` | `qa_revoke_unused_service_role_function_execute` | `supabase/migrations/20261228080000_qa_revoke_unused_service_role_function_execute.sql` (remote timestamp generated at apply time) |

### QA automatic RLS event-trigger alignment

QA migration `20261226223607 / qa_enable_rls_ddl_event_trigger` installs the `ensure_rls` event trigger and `public.rls_auto_enable()` helper, aligned with the Production mechanism. Live verification confirmed the event trigger is enabled, browser roles cannot execute the helper, `service_role` retains the required EXECUTE permission, the seven owner-scoped policies are preserved, and RLS is active on `app_state` and `profiles`.

### QA migration governance workflow

The QA-only workflow validates the project target and migration/ledger immutability, then automatically performs a read-only remote comparison after pushes to `qa`. Pull requests targeting QA run static checks only; they do not attempt remote parity before a migration is applied. The separate `workflow_dispatch` remains available for manual rechecks. Production uses its own `SUPABASE_DB_URL` and Section 6 ledger; the two environments are never compared as if their migration histories should be identical.

