import { calcINSSDetails } from "./taxes";

/**
 * Calculates INSS + IRRF for a competence using the same precedence as the
 * Taxation screen: manual PL override -> accounting reference -> automatic PL.
 *
 * Payment/expense transactions are never consulted to determine this DARF.
 * The returned bases and sources are the calculation layer of the audit trail;
 * the official guide and bank payment are reconciled separately.
 */
export function calculateCompetenceDarf({
  transactions = [],
  year,
  month,
  effectivePlMap = {},
  plManualMap = {},
  accountingPlMap = {},
  irrfMap = {},
  calcRecommendedPL,
  calcINSS,
  calcIRRF,
  taxOptions = {},
}) {
  const date = new Date(Number(year), Number(month), 1);
  const competenceYear = date.getFullYear();
  const competenceMonth = date.getMonth();
  const key = String(competenceYear) + "-" + String(competenceMonth + 1).padStart(2, "0");

  const hasManualPL = Object.prototype.hasOwnProperty.call(plManualMap || {}, key);
  const hasAccountingPL = Object.prototype.hasOwnProperty.call(accountingPlMap || {}, key);
  const automaticPL = typeof calcRecommendedPL === "function"
    ? calcRecommendedPL(transactions, effectivePlMap, competenceYear, competenceMonth, taxOptions)
    : Math.max(0, Number(effectivePlMap?.[key]) || 0);

  const proLaboreSource = hasManualPL
    ? "manual_override"
    : hasAccountingPL
      ? "accounting_reference"
      : "automatic_calculation";
  const proLabore = hasManualPL
    ? Math.max(0, Number(plManualMap[key]) || 0)
    : hasAccountingPL
      ? Math.max(0, Number(accountingPlMap[key]) || 0)
      : Math.max(0, Number(automaticPL) || 0);

  const inssCalculation = calcINSSDetails(proLabore);
  const inss = typeof calcINSS === "function"
    ? Math.max(0, Number(calcINSS(proLabore)) || 0)
    : inssCalculation.valor;

  const manualIRRF = Number(irrfMap?.[key]);
  const hasManualIRRF = Number.isFinite(manualIRRF) && manualIRRF > 0;
  const irrfCalculation = typeof calcIRRF === "function"
    ? calcIRRF(proLabore, { inss })
    : { valor: 0, base: 0, deducao: 0, aliquota: 0, impostoNormal: 0, reducao: 0 };
  const automaticIRRF = Math.max(0, Number(irrfCalculation?.valor) || 0);
  const irrf = hasManualIRRF ? manualIRRF : automaticIRRF;

  const round2 = value => Math.round((Math.max(0, Number(value) || 0) + Number.EPSILON) * 100) / 100;

  return {
    competenceKey: key,
    proLabore,
    proLaboreSource,
    inss,
    inssBase: inssCalculation.base,
    inssRate: inssCalculation.aliquota,
    irrf,
    irrfSource: hasManualIRRF ? "manual_override" : "automatic_calculation",
    irrfBase: round2(irrfCalculation?.base),
    irrfDeduction: round2(irrfCalculation?.deducao),
    irrfLegalDeductions: round2(irrfCalculation?.deducoesLegais),
    irrfSimplifiedDeduction: round2(irrfCalculation?.descontoSimplificado),
    irrfDeductionMethod: String(irrfCalculation?.metodoDeducao || ""),
    irrfDependents: Math.max(0, Math.floor(Number(irrfCalculation?.dependentes) || 0)),
    irrfPension: round2(irrfCalculation?.pensao),
    irrfRate: Number(irrfCalculation?.aliquota) || 0,
    irrfBracketLimit: irrfCalculation?.faixaLimite ?? null,
    irrfBracketDeduction: round2(irrfCalculation?.deducaoFaixa),
    irrfNormalTax: round2(irrfCalculation?.impostoNormal),
    irrfReduction: round2(irrfCalculation?.reducao),
    total: round2(inss + irrf),
  };
}


function normalizeExpenseText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const PAYABLE_MONTHS = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function previousMonthKey(date) {
  const previous = new Date(date.getFullYear(), date.getMonth() - 1, 1);
  return `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`;
}

function monthKeyFromDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

const PAYMENT_TOLERANCE_CENTS = 10;

function getPaymentMatchStatus(paidAmount, expectedAmount) {
  const paidCents = Math.round((Math.max(0, Number(paidAmount) || 0) + Number.EPSILON) * 100);
  const expectedCents = Math.round((Math.max(0, Number(expectedAmount) || 0) + Number.EPSILON) * 100);
  if (expectedCents <= 0) {
    return { paid: false, status: paidCents > 0 ? "partial" : "unpaid" };
  }

  // A payment is considered settled when it is no more than R$ 0,10 below
  // the calculated amount. Any amount above the payable also settles it.
  if (paidCents + PAYMENT_TOLERANCE_CENTS >= expectedCents) {
    return { paid: true, status: "paid" };
  }
  return { paid: false, status: paidCents > 0 ? "partial" : "unpaid" };
}

function parseCompetenceFromDescription(description, paymentDate) {
  const text = normalizeExpenseText(description);
  const paymentYear = paymentDate.getFullYear();
  const paymentMonth = paymentDate.getMonth() + 1;

  let match = text.match(/\b(20\d{2})\s*[-/.]\s*(0?[1-9]|1[0-2])\b/);
  if (match) return {
    key: `${Number(match[1])}-${String(Number(match[2])).padStart(2, "0")}`,
    source: "numeric_separated",
  };

  match = text.match(/\b(0?[1-9]|1[0-2])\s*[-/.]\s*(20\d{2})\b/);
  if (match) return {
    key: `${Number(match[2])}-${String(Number(match[1])).padStart(2, "0")}`,
    source: "numeric_separated",
  };

  match = text.match(/\b(0[1-9]|1[0-2])(20\d{2})\b/);
  if (match) return {
    key: `${Number(match[2])}-${String(Number(match[1])).padStart(2, "0")}`,
    source: "numeric_compact",
  };

  const monthIndex = PAYABLE_MONTHS.findIndex(month => {
    const monthPattern = new RegExp("(?:^|[^a-z])" + month + "(?:$|[^a-z])");
    return monthPattern.test(text);
  });
  if (monthIndex >= 0) {
    const yearMatch = text.match(/\b(20\d{2})\b/);
    const referenceYear = yearMatch
      ? Number(yearMatch[1])
      : (monthIndex + 1 > paymentMonth ? paymentYear - 1 : paymentYear);
    return {
      key: `${referenceYear}-${String(monthIndex + 1).padStart(2, "0")}`,
      source: "month_name",
    };
  }

  return null;
}

function isDarfExpenseForCompetence(transaction, {
  competenceYear,
  competenceMonth,
  cashYear,
  cashMonth,
}) {
  if (transaction?.tipo !== "despesa" || !transaction?.data) return false;

  const dateText = String(transaction.data).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
  const date = new Date(dateText + "T12:00:00");
  if (Number.isNaN(date.getTime())) return false;

  const categories = [transaction.categoria, transaction.nome]
    .map(normalizeExpenseText)
    .filter(Boolean)
    .map(value => value.replace(/[^a-z]/g, ""));
  const isSupportedPayable = categories.some(value =>
    value === "das" || value.startsWith("dassimples") ||
    value === "darf" || value.startsWith("darf") ||
    value === "inss" || value.startsWith("inss") ||
    value === "irrf" || value.startsWith("irrf") ||
    value === "contabilidade" || value.startsWith("contabilidade")
  );
  if (!isSupportedPayable) return false;

  const expectedCompetence = `${Number(competenceYear)}-${String(Number(competenceMonth) + 1).padStart(2, "0")}`;
  const paymentMonth = monthKeyFromDate(date);
  const expectedCashMonth = `${Number(cashYear)}-${String(Number(cashMonth) + 1).padStart(2, "0")}`;
  const explicitCompetence = parseCompetenceFromDescription(transaction.descricao, date);

  if (explicitCompetence) {
    if (explicitCompetence.key !== expectedCompetence) return false;

    // Legacy accounting entries sometimes encode the competence as MMYYYY
    // and were recorded within that same month. Keep this narrow exception;
    // DAS/DARF and month-name references still need the expected cash month.
    return paymentMonth === expectedCashMonth
      || (explicitCompetence.source === "numeric_compact"
        && paymentMonth === expectedCompetence
        && categories.some(value => value === "contabilidade" || value.startsWith("contabilidade")));
  }

  // Description-less legacy records (e.g. "Contabilizei") are only inferred
  // when their transaction date falls in the selected cash month.
  return paymentMonth === expectedCashMonth && previousMonthKey(date) === expectedCompetence;
}

/**
 * Reads expense transactions only to display whether the DARF payable has
 * been settled. It never supplies or changes the calculated tax amount.
 */
export function getDarfPaymentStatus(transactions, {
  competenceYear,
  competenceMonth,
  cashYear,
  cashMonth,
  expectedAmount,
}) {
  const matches = (Array.isArray(transactions) ? transactions : [])
    .filter(tx => isDarfExpenseForCompetence(tx, {
      competenceYear,
      competenceMonth,
      cashYear,
      cashMonth,
    }))
    .map(tx => {
      const categories = [tx.categoria, tx.nome]
        .map(normalizeExpenseText)
        .filter(Boolean);
      const isCombinedDarf = categories.some(value => value.includes("darf"));
      const isInss = categories.some(value => value === "inss" || value.startsWith("inss "));
      const isIrrf = categories.some(value => value === "irrf" || value.startsWith("irrf "));
      const amount = Math.max(0, Number(tx.valor) || 0);

      return {
        isCombinedDarf,
        isInss,
        isIrrf,
        amount,
        date: String(tx.data).slice(0, 10),
      };
    })
    .filter(tx => tx.amount > 0 && (tx.isCombinedDarf || tx.isInss || tx.isIrrf));

  const combined = matches.filter(tx => tx.isCombinedDarf);
  const selected = combined.length
    ? combined
    : matches.filter(tx => tx.isInss || tx.isIrrf);

  const paidAmount = Math.round((
    selected.reduce((sum, tx) => sum + tx.amount, 0) + Number.EPSILON
  ) * 100) / 100;
  const target = Math.max(0, Number(expectedAmount) || 0);
  const paymentStatus = getPaymentMatchStatus(paidAmount, target);
  const latestDate = selected.map(tx => tx.date).sort().at(-1) || null;

  return {
    status: paymentStatus.status,
    paid: paymentStatus.paid,
    paidAmount,
    expectedAmount: target,
    latestDate,
  };
}

/**
 * Generic display-only payment status for a payable row.
 * The payable amount is calculated elsewhere and is never read from expenses.
 */
export function getObligationPaymentStatus(transactions, {
  payableType,
  competenceYear,
  competenceMonth,
  cashYear,
  cashMonth,
  expectedAmount,
}) {
  const matches = (Array.isArray(transactions) ? transactions : [])
    .filter(tx => isDarfExpenseForCompetence(tx, {
      competenceYear,
      competenceMonth,
      cashYear,
      cashMonth,
    }))
    .map(tx => {
      const categories = [tx.categoria, tx.nome]
        .map(normalizeExpenseText)
        .filter(Boolean)
        .map(value => value.replace(/[^a-z]/g, ""));
      const isCombinedDarf = categories.some(value => value.includes("darf"));
      const isInss = categories.some(value => value === "inss" || value.startsWith("inss"));
      const isIrrf = categories.some(value => value === "irrf" || value.startsWith("irrf"));
      const isDas = categories.some(value => value === "das" || value.startsWith("dassimples"));
      const isAccounting = categories.some(value => value === "contabilidade" || value.startsWith("contabilidade"));

      return {
        isCombinedDarf,
        isInss,
        isIrrf,
        isDas,
        isAccounting,
        amount: Math.max(0, Number(tx.valor) || 0),
        date: String(tx.data).slice(0, 10),
      };
    })
    .filter(tx => tx.amount > 0);

  let selected = [];
  if (payableType === "darf") {
    const combined = matches.filter(tx => tx.isCombinedDarf);
    selected = combined.length
      ? combined
      : matches.filter(tx => tx.isInss || tx.isIrrf);
  } else if (payableType === "das") {
    selected = matches.filter(tx => tx.isDas);
  } else if (payableType === "accounting") {
    selected = matches.filter(tx => tx.isAccounting);
  }

  const paidAmount = Math.round((
    selected.reduce((sum, tx) => sum + tx.amount, 0) + Number.EPSILON
  ) * 100) / 100;
  const target = Math.max(0, Number(expectedAmount) || 0);
  const paymentStatus = getPaymentMatchStatus(paidAmount, target);
  const latestDate = selected.map(tx => tx.date).sort().at(-1) || null;

  return {
    status: paymentStatus.status,
    paid: paymentStatus.paid,
    paidAmount,
    expectedAmount: target,
    latestDate,
  };
}
