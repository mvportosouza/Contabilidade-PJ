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

The production migration history contains **19 applied entries**, verified live on 2026-12-09 after the Lote 03 production release:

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
