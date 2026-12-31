const ELIGIBLE_BENEFICIARIES = new Set(['Titular', 'Dependente']);
export const IRPF_ANNUAL_DEPENDENT_DEDUCTION_2026 = 2275.08;
const MEDICAL_CATEGORIES = new Set(['Despesas médicas', 'Plano de saúde']);
const ALIMONY_LEGAL_BASES = new Set([
  'Decisão judicial',
  'Acordo homologado judicialmente',
  'Escritura pública',
]);
const EDUCATION_LIMIT_PER_PERSON = 3561.50;

const amount = value => Math.max(0, Number(value) || 0);

export function getPFTaxableOtherIncome(record) {
  // `incluirBase` controls the separate high-income calculation, not the
  // ordinary annual IRPF adjustment. Only `tributavel` gates this amount.
  if (!record || record.tributavel === false) return 0;
  return amount(record.valor);
}

export function getPFWithheldOtherIncome(record) {
  // IRRF on ordinary taxable income remains compensable even when it is
  // excluded from the distinct high-income base.
  if (!record || record.tributavel === false) return 0;
  // IRRF exclusivo/definitivo não é compensado no ajuste anual.
  return amount(record.irrf);
}

export function calculatePFExpenseDeductions(items, taxableIncome, inssTotal, dependentsCount = 0) {
  const rows = Array.isArray(items) ? items : [];
  const eligible = rows.filter(item =>
    item?.comprovante === 'Sim' && ELIGIBLE_BENEFICIARIES.has(item?.beneficiario),
  );
  const medical = eligible
    .filter(item => MEDICAL_CATEGORIES.has(item.categoria))
    .reduce((sum, item) => sum + Math.max(0, amount(item.valor) - amount(item.reembolso)), 0);
  const educationByBeneficiary = new Map();
  eligible
    .filter(item => item.categoria === 'Educação')
    .forEach(item => {
      const beneficiaryName = item.beneficiario === 'Titular'
        ? 'titular'
        : String(item.beneficiarioNome || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim().toLowerCase();
      // Legacy expense rows without a dependent name remain grouped together
      // as one unidentified person until the owner identifies each beneficiary.
      const key = item.beneficiario === 'Titular'
        ? 'titular'
        : `dependente:${beneficiaryName || 'sem-identificacao'}`;
      educationByBeneficiary.set(key, (educationByBeneficiary.get(key) || 0) + amount(item.valor));
    });
  const education = [...educationByBeneficiary.values()]
    .reduce((sum, paid) => sum + Math.min(EDUCATION_LIMIT_PER_PERSON, paid), 0);
  const alimony = rows
    .filter(item =>
      item?.categoria === 'Pensão alimentícia'
      && item?.comprovante === 'Sim'
      && item?.beneficiario === 'Outra pessoa'
      && Boolean(String(item?.beneficiarioNome || '').trim())
      && ALIMONY_LEGAL_BASES.has(item?.fundamentoLegal),
    )
    .reduce((sum, item) => sum + amount(item.valor), 0);
  const pgblPaid = eligible
    .filter(item => item.categoria === 'Previdência PGBL' && item.beneficiario === 'Titular')
    .reduce((sum, item) => sum + amount(item.valor), 0);
  const pgblLimit = amount(taxableIncome) * 0.12;
  const dependents = Math.min(30, Math.floor(amount(dependentsCount)));
  const dependentsDeduction = dependents * IRPF_ANNUAL_DEPENDENT_DEDUCTION_2026;
  // A dedução de contribuições PGBL exige contribuição ao regime oficial
  // de previdência; sem contribuição oficial comprovada, não é abatida.
  const pgblDeductible = amount(inssTotal) > 0 ? Math.min(pgblPaid, pgblLimit) : 0;

  return {
    medical,
    education,
    pgblPaid,
    pgblLimit,
    pgblDeductible,
    dependents,
    dependentsDeduction,
    alimony,
    legalDeductions: amount(inssTotal) + medical + education + alimony + pgblDeductible + dependentsDeduction,
  };
}

const IRPF_ANNUAL_2026 = [
  { limite: 29145.60, aliquota: 0, deducao: 0 },
  { limite: 33919.80, aliquota: 0.075, deducao: 2185.92 },
  { limite: 45012.60, aliquota: 0.15, deducao: 4729.91 },
  { limite: 55976.16, aliquota: 0.225, deducao: 8105.85 },
  { limite: Infinity, aliquota: 0.275, deducao: 10904.66 },
];

export function calculateAnnualPFIRPF({ year, taxableIncome, legalDeductions, withheld = 0 }) {
  const income = amount(taxableIncome);
  if (Number(year) !== 2026) {
    return {
      available: false,
      referenceYear: null,
      reason: 'A tabela anual aplicável ao ano-calendário selecionado ainda não foi publicada/validada no aplicativo.',
      withheld: amount(withheld),
      taxDue: null,
      balance: null,
    };
  }

  const legal = amount(legalDeductions);
  const simplified = 17640;
  const deductionUsed = Math.max(legal, simplified);
  const taxBase = Math.max(0, income - deductionUsed);
  const bracket = IRPF_ANNUAL_2026.find(item => taxBase <= item.limite)
    || IRPF_ANNUAL_2026[IRPF_ANNUAL_2026.length - 1];
  const normalTax = Math.max(0, taxBase * bracket.aliquota - bracket.deducao);
  const reduction = income <= 60000
    ? normalTax
    : income <= 88200
      ? Math.max(0, 8429.73 - 0.095575 * income)
      : 0;
  const taxDue = Math.max(0, normalTax - reduction);
  const withheldAmount = amount(withheld);

  return {
    available: true,
    referenceYear: 2026,
    deductionUsed,
    simplifiedDeduction: simplified,
    legalDeductions: legal,
    taxBase,
    normalTax,
    reduction: Math.min(reduction, normalTax),
    taxDue,
    withheld: withheldAmount,
    balance: withheldAmount - taxDue,
  };
}
