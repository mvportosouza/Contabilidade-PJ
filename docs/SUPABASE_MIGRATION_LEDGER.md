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

The production migration history contains **20 applied entries**, verified live on 2026-12-23 after the read-only analytics refinement:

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

### Cleanup migration — important operational note

The forward migration `20261126103509_remove_nfse_automation_artifacts` was already applied to production. Its SQL removes only:
- `public.consume_nfse_otp(uuid)`
- `public.nfse_automation_runs`

The SQL file included in this repository upload pack is provided solely to restore GitHub migration traceability. **Do not reapply it to production.** Historical migration rows `20261119220623`, `20261119224301` and `20261122142512` remain in Supabase's migration ledger intentionally; do not delete or rewrite them.

### Historical drift

1. The first six production entries have no corresponding SQL file in the current repository.
2. Several later entries have repository files with a different timestamp and/or filename.

These are immutable historical records. Do not rename or rewrite files/migration history to make them appear sequential. Use new forward migrations for future changes.

### QA branch note — environment-specific migration source

The Production-only SQL file `supabase/migrations/20261221224744_refine_read_only_analytics_received_state.sql` is retained on `main` as the exact source of the migration applied to Production. It is intentionally not copied into the QA migration directory: QA already has the equivalent schema definition registered and applied under its own version `20261221224724_refine_read_only_analytics_received_state.sql`. Do not add or apply the Production timestamp to QA. This preserves independent migration ledgers for the two Supabase projects.

---

## 7. Baseline and reconciliation rules

The baseline consists of production schema state, production migration history, repository migration directory and recorded security configuration. Where detailed schema properties are only available from the 2026-09-01 snapshot, that older observation is explicitly labeled; do not interpret it as a fresh 2026-11-26 re-audit.

The production cleanup verification confirmed that `public.nfse_automation_runs` and `public.consume_nfse_otp(uuid)` no longer exist. `public.app_state` remained present with 3 rows at the time of verification; `public.profiles` remained present. The Edge Function `delete-account` was confirmed ACTIVE (version 10, `verify_jwt=true`) on 2026-12-04.

Security advisor: one warning remains for Leaked Password Protection in Supabase Auth. Performance advisor: no findings. Health advisor: no findings. No changes to these settings were made by the NFS-e cleanup.

---

## 8. Default privileges review — last detailed snapshot 2026-09-01

For the application `public` schema, the prior audit recorded:
- defaults owned by `postgres` grant table privileges to `postgres` and `service_role`; function defaults grant execution to `postgres` and `service_role`;
- separate defaults owned by `supabase_admin` remain broader and include `anon`, `authenticated` and `service_role`.

Decision: document these platform-managed defaults; do not make blanket `ALTER DEFAULT PRIVILEGES` changes without a separate review of ownership and impact.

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

After the Lote 03 addition, the QA project's remote migration ledger contains three entries. The first two are the original bootstrap entries:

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

The QA project's remote ledger currently contains the two bootstrap entries above. The repository's `supabase/migrations/` directory still contains ten historical SQL files for the production migration lineage, and those ten versions are **not** recorded as applied in the QA project's remote ledger.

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

The forward migration `20261209205522_lote_03_distributed_edge_rate_limit.sql` was applied to QA project `iuthzochhxqhqawvymvu`. The QA migration ledger contains three entries:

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

## 15. Lote 13 — read-only analytics layer (QA only, 2026-12-20)

### Environment and scope

- Supabase project: `contabilidade-pj-qa`
- Project ref: `iuthzochhxqhqawvymvu`
- Database: PostgreSQL 17
- Production project `qthvrxnldlttvyspnesc` was not modified.
- No production records were copied into QA.
- No application layout, client code, authentication flow, or financial records were changed.

### QA migration records

The QA remote migration ledger now contains five entries. The first three are the earlier QA bootstrap and Lote 03 entries. The two new forward migrations are:

| QA version | Migration name | Repository SQL |
|---|---|---|
| `20261220124511` | `create_read_only_analytics_layer` | `supabase/migrations/20261220124511_create_read_only_analytics_layer.sql` |
| `20261220124635` | `fix_das_payment_analytics_keys` | `supabase/migrations/20261220124635_fix_das_payment_analytics_keys.sql` |

These entries are QA-only. They must not be marked as applied in production or copied into the production ledger without a separate review and production rollout.

### Analytics schema and views

The migration creates a separate `analytics` schema. It is not added to the Supabase Data API exposed-schema configuration. The views are ordinary, non-updatable views and use `security_invoker = true`, so the underlying `public.app_state` row-level security policy is applied to authenticated callers.

| View | Purpose |
|---|---|
| `analytics.transactions` | Financial transaction projection with date, amount, type, category, received status and invoice/accounting flags |
| `analytics.monthly_financial_summary` | Monthly totals, received vs outstanding revenue, expenses, distributions and app-aligned result calculations |
| `analytics.monthly_inputs` | Monthly payroll map, manual payroll override, accounting cost, IRRF override and opening-balance inputs |
| `analytics.das_payments` | DAS payment status, payment month, paid principal, CPP share and available tax calculation metadata; supports multiple payments per competence |
| `analytics.pf_other_income_annual` | Annual numeric PF other-income inputs and tax flags |

The projection intentionally excludes patient/client names, personal contact details, CPF/CNPJ, invoice numbers, addresses and free-text descriptions. The source `public.app_state` remains unchanged.

### Permission and RLS verification

Live QA checks after the migrations confirmed:

- RLS remains enabled on `public.app_state` and `public.profiles`.
- `authenticated` has SELECT on the analytics views and no INSERT, UPDATE or DELETE privileges.
- `anon` has no USAGE on schema `analytics` and no SELECT on its views.
- Every analytics view has `security_invoker=true`.
- An authenticated-role simulation with the QA user's JWT subject could query the views and saw only the row set permitted by the underlying `app_state` policy.
- A Supabase issue scan found no new analytics-layer security or performance finding. The pre-existing Auth warning `auth_leaked_password_protection` remains.

### QA data availability at verification

The QA application state had no transaction rows. The view row counts were:

| View | Rows |
|---|---:|
| `analytics.transactions` | 0 |
| `analytics.monthly_financial_summary` | 0 |
| `analytics.monthly_inputs` | 9 |
| `analytics.das_payments` | 0 |
| `analytics.pf_other_income_annual` | 0 |

This is a structural and permission validation, not a financial reconciliation. Production data was not copied to QA, so transaction calculations still need test data or a separately approved safe dataset before they can be compared end-to-end.

### Remaining Data connection boundary

The Supabase connector can query the QA views directly from this ChatGPT session. This does not create a separate persistent native source connection inside the Data analytics plugin, nor a scheduled refresh or dashboard. Any further Data-side publishing/refresh integration requires a supported source connection or an explicitly approved server-side bridge; no credentials or production data were exported for this phase.


---

## 16. Lote 14 — authenticated analytics export bridge (QA only, 2026-12-20/21)

### Scope and migration

- Supabase QA project: `contabilidade-pj-qa` (`iuthzochhxqhqawvymvu`).
- Remote migration version: `20261221010556`, name `export_authenticated_analytics_bundle`.
- Repository SQL: `supabase/migrations/20261221010556_export_authenticated_analytics_bundle.sql`.
- Production project `qthvrxnldlttvyspnesc` was not accessed or modified.
- The five existing analytics views were not changed.
- No data rows were inserted, updated, or deleted by this migration.

### RPC security model

The migration adds `public.export_analytics_bundle()` as a narrow read-only RPC:

- `SECURITY INVOKER`, not `SECURITY DEFINER`.
- `search_path = ''` and `row_security = on`.
- Rejects calls when `auth.uid()` is null.
- Filters every view explicitly by `user_id = auth.uid()`.
- Removes `user_id` from every exported record.
- Grants EXECUTE only to `authenticated`; `anon`, `PUBLIC`, and `service_role` do not receive EXECUTE.
- Reads only the five approved `analytics` views. It does not expose `analytics` itself in Supabase Data API settings, and does not read `public.app_state` directly in the RPC body.

### Verification

- Catalog inspection: `prosecdef = false`, `search_path = ""`, `row_security = on`.
- Privileges: `anon_can_execute = false`, `authenticated_can_execute = true`, `service_role_can_execute = false`.
- Authenticated-role database simulation with a synthetic QA JWT claim ran as `current_user = authenticated`, where `rolbypassrls = false`; the test account returned 9 baseline monthly-input rows and zero rows for empty transaction/DAS views.
- A different synthetic user UUID returned zero transactions and zero monthly-input rows.
- The test confirmed `user_id` is absent from exported records.
- Security advisor scan introduced no new finding. Existing findings remain: the accepted leaked-password-protection warning and the existing informational `private.edge_rate_limits` RLS/no-policy notice.

The role simulation verifies the database invocation context and RLS behavior, but is not a substitute for the end-to-end browser session test against the Vercel Preview.

### Browser export page and Data workflow

- Added `pages/analytics-export.js`, a separate page at `/analytics-export`; the existing application layout and home screen are unchanged.
- The page accepts only the exact QA Supabase hostname `iuthzochhxqhqawvymvu.supabase.co`; it blocks any other environment.
- It uses the logged-in browser session and calls the RPC through the existing publishable-key Supabase client.
- It generates five CSV downloads locally in the browser. The CSV contract is defined in `lib/analyticsExport.js`; unit tests cover view inventory, removal of `user_id`, malformed payloads and CSV escaping.
- The files are not written to Supabase Storage or server logs. They must be attached manually to Data.
- This is a secure manual export bridge, not a persistent native Supabase source connection or automatic Data refresh.
- The QA data remains synthetic/baseline only: monthly_inputs has 9 rows; the other four views currently have zero rows.


### End-to-end verification completed

The final Preview deployment for commit `e06206642feacfdf0574192d754b01c91366a630` passed the read-only E2E workflow:

- Vercel Preview deployment and CSP were verified against QA project `iuthzochhxqhqawvymvu`; Production Supabase origin was not present.
- CI passed ESLint, all 84 unit tests, production build, dependency audit and lockfile reproducibility.
- Playwright result: **10 passed (12.5s)**.
- The added test authenticated through the browser, opened `/analytics-export`, invoked `export_analytics_bundle` and downloaded all five CSV files.
- The read-only network guard allowed only the exact QA RPC POST at `/rest/v1/rpc/export_analytics_bundle` plus the existing authentication and sanitized observability endpoints; no other Supabase/app write attempt was recorded.
- Preview URL: `https://contabilidade-pj-git-feat-qa-analytics-laye-1dc477-mvportosouza.vercel.app/analytics-export`.

This validates the manual QA export bridge end-to-end. It does not create a native persistent Data connector or automatic refresh. Production remains unchanged.


---

## 17. Lote 15 — camada analítica read-only em Production (2026-12-21)

### Escopo e execução

- Supabase Production: `qthvrxnldlttvyspnesc`.
- Migration registrada em Production: `20261221224744`, `refine_read_only_analytics_received_state`.
- QA recebeu a mesma definição SQL para validação; a execução pelo conector registrou a versão `20261221224724`.
- Criado/atualizado o schema privado `analytics` com cinco views: `transactions`, `monthly_financial_summary`, `monthly_inputs`, `das_payments` e `pf_other_income_annual`.
- Nenhuma linha de `public.app_state` foi inserida, atualizada ou excluída.
- Nenhuma configuração de autenticação, Storage, Data API expostos ou layout do aplicativo foi alterada.

### Segurança

- Todas as cinco views usam `security_invoker = true` e `security_barrier = true`.
- `authenticated` recebe somente SELECT nas views; `anon` e `service_role` não recebem SELECT nem USAGE no schema.
- O RLS de `public.app_state` permanece habilitado.
- Teste sob a role `authenticated`, com o JWT subject da conta autorizada, retornou os 308 lançamentos.
- Simulação com outro UUID retornou zero lançamentos.
- As views permanecem no schema `analytics`; a lista de schemas expostos da Data API não foi modificada.

### Correção semântica de recebimento

- Receita com `recebido = true`: `received`.
- Receita com `recebido = false`: `outstanding`.
- Receita sem boolean explícito: `legacy_unclassified`, com `is_received = NULL`.
- O resumo mensal agora separa `revenue_unclassified`; assim, receita legada não é presumida como recebida nem como pendente.
- Fórmula de reconciliação: `revenue_total = revenue_received + revenue_outstanding + revenue_unclassified`.

### Verificação dos dados da conta autorizada

- 308 lançamentos: 246 receitas, 46 despesas e 16 distribuições.
- Recebimento de receitas: 46 explicitamente recebidas, 3 explicitamente pendentes e 197 legadas sem flag explícita.
- Nenhuma data ou valor ausente na projeção; período observado de 2026-04-20 a 2026-12-24. A data futura foi preservada.
- 9 competências no resumo financeiro mensal.
- 24 parâmetros mensais válidos: 9 entradas de pró-labore calculado, 4 substituições manuais de pró-labore, 9 custos contábeis e 2 saldos iniciais; o mapa manual de IRRF está vazio no estado atual.
- 2 eventos de pagamento DAS e 1 registro anual de outros rendimentos PF.
- O total de receitas da projeção reconcilia com os três estados de recebimento: R$ 182.050,25 = R$ 36.411,00 recebidas + R$ 3.323,00 pendentes + R$ 142.316,25 não classificadas.

### Advisor e limites da conexão

- Security advisor não apontou novos problemas decorrentes da camada. Permanecem os avisos preexistentes: proteção contra senhas vazadas desativada e aviso informativo da tabela `private.edge_rate_limits`.
- Performance advisor sem novos apontamentos.
- O conector Supabase disponível nesta sessão executa consultas diretamente no banco, sem exportação CSV. Consultas analíticas devem usar somente as views `analytics` e filtrar explicitamente a conta autorizada.
- Isso permite leitura atualizada sob demanda nesta conversa; não configura uma fonte nativa persistente do Data, sincronização em segundo plano nem atualização agendada.
- Conexões MCP personalizadas do ChatGPT não estão disponíveis no plano atual. Nenhuma credencial de banco, `service_role` ou chave privilegiada foi adicionada ao aplicativo ou a um cliente externo.

### QA/main ancestry reconciliation — 2026-12-23

The `main` commit `84bbe554193488a5dc18b07f017188fc2da06621` adds the GitHub Deployments API fallback used by the Preview E2E workflow when Vercel omits its feedback URL. The QA branch already contains the same implementation from its earlier QA workflow hardening; `.github/workflows/e2e-preview.yml` is byte-identical between `main` and `qa`. This note records that the commit is integrated into QA ancestry without changing the QA workflow, Supabase target, or migration files.

## QA branch lineage — 2026-12-23

The QA branch has incorporated the current Production `main` history through a two-parent merge commit. Main revision: `d9d8e53f953e590fe8d4b3c1d09f594e06b768aa`. QA keeps its own Supabase project reference and QA-specific migration timestamp `20261221224724`; Production migration `20261221224744` remains exclusive to `main`.
