# Data Semantic Layer — Contabilidade-PJ

Status: definitions and source contract for the read-only analytics views validated in Supabase QA. This document describes the application's current calculations; it is not a substitute for accounting or tax records.

## Authoritative analytical source

Use the `analytics` schema only. Do not query `public.app_state` directly for business reporting: it is an application-state JSON document and may contain personal or free-text information that is intentionally excluded from the analytical projection.

The supported views are:

| View | Grain | Use |
|---|---|---|
| `analytics.transactions` | One row per financial transaction | Transaction-level revenue, expense, distribution and status analysis |
| `analytics.monthly_financial_summary` | One row per user and transaction month | Monthly financial totals and app-aligned result calculations |
| `analytics.monthly_inputs` | One row per user, competence and input name | Monthly payroll, accounting-cost, IRRF and opening-balance inputs |
| `analytics.das_payments` | One row per stored DAS payment event | Paid status, payment month, principal, CPP and tax calculation metadata |
| `analytics.pf_other_income_annual` | One row per user and tax year | Annual other-income inputs and tax flags |

All measures are BRL unless a column or source value states otherwise. Dates are stored as PostgreSQL `date` values. Monetary aggregates should be displayed with two decimal places.

## Financial metric definitions

- **Revenue total**: sum of `amount` where `transaction_type = 'receita'` for the transaction month.
- **Revenue received**: revenue total for rows where `is_received = true`.
- **Revenue outstanding**: revenue total for rows where `is_received = false`.
- **Expense total**: sum of `amount` where `transaction_type = 'despesa'`.
- **Distributions total**: sum of `amount` where `transaction_type = 'distribuicao'`.
- **App accounting result**: revenue total minus expense total. Distributions are not deducted from this result.
- **App balance movement before opening balance**: revenue total minus expense total minus distributions total.
- **Accumulated app balance**: opening balance plus accumulated revenue minus accumulated expenses and distributions. The monthly summary's `app_balance_movement_before_opening_balance` does not itself include the opening balance.
- **Tax obligations versus cash**: an estimated tax or obligation is not a cash outflow merely because it was calculated. It changes app cash only when the payment is recorded as an expense. Do not subtract DAS, IRRF or other calculated obligations automatically from cash.

## Field interpretation and caveats

### Transactions

- `transaction_date` determines the competence/month used by `monthly_financial_summary`.
- `amount` is the transaction amount. Do not replace it with `net_distribution_amount`.
- `is_received` distinguishes received and outstanding revenue. For legacy records with no explicit received flag, the view defaults it to true; treat this as an application compatibility default, not independent proof of bank settlement.
- `has_invoice` and `reported_to_accountant` are Boolean workflow flags. A false value means the flag is not recorded as true; it does not prove a legal or accounting conclusion.
- `invoice_issue_date` is separate from `transaction_date`.
- Distributions are a separate transaction type and affect balance movement, not the app accounting result.

### Monthly inputs

The `input_name` column identifies separate source maps:
- `pro_labore_calculated_map`: calculated payroll input by month.
- `pro_labore_manual_override`: manual payroll override by month.
- `accounting_cost`: accounting cost input by month.
- `irrf_manual_override`: manual IRRF input by month.
- `opening_balance`: opening-balance input by month.

Do not add the calculated payroll map and the manual override together. They are separate inputs; use the application's active precedence rule when an analysis needs a single payroll figure. These rows are inputs, not proof that an amount was paid.

### DAS payments

- `competence` is the tax competence; `payment_month` is the payment month.
- One competence may have multiple payment events. Count and sum payment rows at the event grain; do not collapse them to one payment per competence.
- Use `is_paid`, `principal_paid_amount`, and `cpp_partilha` for recorded payment analysis. Do not treat estimated DAS as paid merely because a competence exists.
- `effective_rate` is a decimal ratio (for example, 0.065 means 6.5%), not a percentage-point value.

### Other PF income

- `tax_year` is the calendar tax year.
- `amount`, `income_tax_withheld`, and `exclusive_income_tax` are separate values.
- Preserve `include_in_tax_base` and `taxable` when calculating an annual tax-base view; do not assume all other income is taxable or included.

## Privacy and access constraints

- Do not attempt to join back to patient/client identity, CPF/CNPJ, contact details, invoice numbers, addresses or free-text descriptions. Those fields are intentionally not present in the analytics projection.
- The current QA views use `security_invoker = true` and rely on RLS from `public.app_state`.
- A direct PostgreSQL client such as a hosted notebook may not carry a Supabase end-user JWT. In that case, `auth.uid()`-based RLS can return no rows. Do not work around this by using a project owner, `service_role`, or a generic `BYPASSRLS` connection.
- Before any direct PostgreSQL analytics connection to production, create and review a separate read-only projection/role that is restricted to the intended account at the database layer. The connection must have no access to `public.app_state`, Auth tables, or other users' rows. Never put Supabase owner, service-role, or unrestricted database credentials into a notebook integration.
- This document records the QA-validated view contract. The analytics views have not been deployed to Production.

## Reconciliation expectations

For each reporting period, reconcile:
1. Revenue total = received revenue + outstanding revenue.
2. App accounting result = revenue total - expense total.
3. Balance movement before opening balance = app accounting result - distributions total.
4. DAS paid totals are sums of payment events, grouped by competence and payment month as needed.

Always state the source, period, grain, filters and any application defaults that materially affect interpretation.


## Authenticated QA export bridge

For manual Data analysis in the QA environment, the application provides a separate `/analytics-export` page. It calls `public.export_analytics_bundle()` through the existing browser Supabase client and the currently signed-in user's session.

The RPC is `SECURITY INVOKER`, requires `auth.uid()`, filters every view by the authenticated user, relies on the underlying RLS policies, and removes `user_id` from exported rows. The browser page accepts only the exact QA project hostname and blocks Production.

The page creates five separate CSV files locally in the browser for manual upload to Data. It does not create a persistent Data connector, scheduled refresh, database export table, Storage object, or server-side copy. Never replace this flow with a PostgreSQL owner, service-role, or `BYPASSRLS` connection.
