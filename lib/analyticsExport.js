export const ANALYTICS_EXPORTS = Object.freeze([
  {
    key: 'transactions',
    label: 'Lançamentos',
    filename: 'transactions',
    columns: [
      'transaction_id',
      'transaction_type',
      'transaction_date',
      'amount',
      'category',
      'is_received',
      'has_invoice',
      'invoice_issue_date',
      'reported_to_accountant',
      'distribution_origin',
      'net_distribution_amount',
    ],
  },
  {
    key: 'monthly_financial_summary',
    label: 'Resumo financeiro mensal',
    filename: 'monthly-financial-summary',
    columns: [
      'competence',
      'transaction_count',
      'revenue_count',
      'expense_count',
      'distribution_count',
      'revenue_total',
      'revenue_received',
      'revenue_outstanding',
      'expense_total',
      'distributions_total',
      'app_accounting_result',
      'app_balance_movement_before_opening_balance',
    ],
  },
  {
    key: 'monthly_inputs',
    label: 'Parâmetros mensais',
    filename: 'monthly-inputs',
    columns: ['competence', 'input_name', 'amount'],
  },
  {
    key: 'das_payments',
    label: 'Pagamentos DAS',
    filename: 'das-payments',
    columns: [
      'competence_key',
      'competence',
      'is_paid',
      'payment_month',
      'principal_paid_amount',
      'cpp_partilha',
      'payment_status',
      'record_source',
      'tax_annex',
      'tax_bracket',
      'effective_rate',
    ],
  },
  {
    key: 'pf_other_income_annual',
    label: 'Outros rendimentos PF anuais',
    filename: 'pf-other-income-annual',
    columns: [
      'tax_year',
      'amount',
      'income_tax_withheld',
      'exclusive_income_tax',
      'include_in_tax_base',
      'taxable',
    ],
  },
]);

export function normalizeAnalyticsBundle(bundle) {
  if (!bundle || bundle.version !== 1 || !bundle.data || typeof bundle.data !== 'object') {
    throw new Error('O Supabase retornou um pacote analítico inválido.');
  }

  const normalized = {};

  for (const item of ANALYTICS_EXPORTS) {
    const rows = bundle.data[item.key];

    if (!Array.isArray(rows)) {
      throw new Error(`A view "${item.key}" não retornou uma lista válida.`);
    }

    normalized[item.key] = rows.map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        throw new Error(`A view "${item.key}" contém um registro inválido.`);
      }

      // Do not export the internal Supabase user identifier, even if the
      // RPC contract is accidentally widened in a future migration.
      const { user_id: _userId, ...safeRow } = row;
      return Object.fromEntries(
        item.columns.map((column) => [column, safeRow[column] ?? null]),
      );
    });
  }

  return {
    generatedAt: bundle.generated_at || null,
    data: normalized,
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '""';

  const text = typeof value === 'object'
    ? JSON.stringify(value)
    : String(value);

  return `"${text.replace(/"/g, '""')}"`;
}

export function rowsToCsv(rows, columns) {
  if (!Array.isArray(rows) || !Array.isArray(columns) || columns.length === 0) {
    throw new Error('Não foi possível preparar o CSV.');
  }

  const lines = [
    columns.map(csvCell).join(','),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')),
  ];

  // UTF-8 BOM helps spreadsheet apps correctly identify Portuguese accents.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
