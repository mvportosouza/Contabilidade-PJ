/**
 * Calculates INSS + IRRF for a competence using the same precedence as the
 * Taxation screen: manual PL override -> accounting reference -> automatic PL.
 *
 * Payment/expense transactions are never consulted to determine this DARF.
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

  const proLabore = hasManualPL
    ? Math.max(0, Number(plManualMap[key]) || 0)
    : hasAccountingPL
      ? Math.max(0, Number(accountingPlMap[key]) || 0)
      : Math.max(0, Number(automaticPL) || 0);

  const inss = typeof calcINSS === "function"
    ? Math.max(0, Number(calcINSS(proLabore)) || 0)
    : Math.round((proLabore * 0.11 + Number.EPSILON) * 100) / 100;

  const manualIRRF = Number(irrfMap?.[key]);
  const hasManualIRRF = Number.isFinite(manualIRRF) && manualIRRF > 0;
  const automaticIRRF = typeof calcIRRF === "function"
    ? Math.max(0, Number(calcIRRF(proLabore, { inss })?.valor) || 0)
    : 0;
  const irrf = hasManualIRRF ? manualIRRF : automaticIRRF;

  return {
    competenceKey: key,
    proLabore,
    inss,
    irrf,
    total: Math.round((inss + irrf + Number.EPSILON) * 100) / 100,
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

  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== Number(cashYear) ||
    date.getMonth() !== Number(cashMonth)
  ) return false;

  const description = normalizeExpenseText(transaction.descricao);
  if (!/(referente|ref\.?)/.test(description)) return false;

  const monthName = PAYABLE_MONTHS[Number(competenceMonth)];
  if (!monthName) return false;
  const monthPattern = new RegExp("(?:^|[^a-z])" + monthName + "(?:$|[^a-z])");
  if (!monthPattern.test(description)) return false;

  const yearMatch = description.match(/\b(20\d{2})\b/);
  return !yearMatch || Number(yearMatch[1]) === Number(competenceYear);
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
  const paid = target > 0 && paidAmount + 0.01 >= target;
  const latestDate = selected.map(tx => tx.date).sort().at(-1) || null;

  return {
    status: paid ? "paid" : paidAmount > 0 ? "partial" : "unpaid",
    paid,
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
  const paid = target > 0 && paidAmount + 0.01 >= target;
  const latestDate = selected.map(tx => tx.date).sort().at(-1) || null;

  return {
    status: paid ? "paid" : paidAmount > 0 ? "partial" : "unpaid",
    paid,
    paidAmount,
    expectedAmount: target,
    latestDate,
  };
}
