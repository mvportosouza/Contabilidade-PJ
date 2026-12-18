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
