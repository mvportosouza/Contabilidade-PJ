/*
 * Motor tributário — Simples Nacional / 2026
 *
 * Regras-base:
 * - RBT12: receita bruta acumulada dos 12 meses anteriores ao PA.
 * - Início de atividade: RBT12 proporcional conforme art. 21 da Resolução
 *   CGSN 140/2018 (1º mês = receita do mês x 12; meses 2–12 =
 *   média dos meses anteriores x 12).
 * - Fator R = FS12 / RBT12; >= 28% => Anexo III; < 28% => Anexo V.
 * - FS12 considera remuneração/pró-labore e, quando disponível no próprio
 *   Simples, a parcela efetivamente recolhida de CPP; o aplicativo não
 *   possui dados de empregados/FGTS, portanto esses componentes não são
 *   inventados.
 *
 * Fontes normativas:
 * - LC 123/2006, art. 18.
 * - Resolução CGSN 140/2018, arts. 21 e 26.
 * - Tabelas dos Anexos III e V vigentes para 2026.
 */

export const TAX_YEAR = 2026;
export const SALARIO_MINIMO_2026 = 1621.00;
export const SALARIO_MINIMO_2027 = 1743.00;

/**
 * Returns the latest registered national minimum wage for the selected year.
 * The 2027 value follows the Ministry of Planning announcement of 18/12/2026;
 * update this table when a later year's minimum wage is formally set.
 */
export function getSalarioMinimo(year) {
  return Number(year) >= 2027 ? SALARIO_MINIMO_2027 : SALARIO_MINIMO_2026;
}
export const INSS_TETO_2026 = 8475.55;
export const INSS_PROLABORE_ALIQUOTA = 0.11;
export const IRRF_DEDUCAO_DEPENDENTE_2026 = 189.59;
export const IRRF_DESCONTO_SIMPLIFICADO_2026 = 607.20;
export const FATOR_R_MINIMO = 0.28;
export const CPP_ACTUAL_DATA_START = '2026-11';
export const FATOR_R_SHIFTED_WINDOW_START = '2027-03';
export const FATOR_R_FIXED_STARTUP_START = '2027-01';

/**
 * Temporal policy:
 * - Through 2026-10: preserve the legacy calculation byte-for-byte.
 * - From 2026-11: include CPP only when an amount is explicitly supplied
 *   as effectively paid. Estimated DAS apportionment is never treated as
 *   actual paid CPP.
 * - From 2027-03: use the revised 12-month reference window after the
 *   two-month transition in Resolução CGSN 200/2026; Jan-Feb/2027 preserve
 *   the 31-Dec-2026 annex and reference-period system.
 * - From 2027-01: apply the independent fixed 28% factor-r rule for the
 *   first two activity months (Resolução CGSN 190/2026, art. 26, §6º).
 */
export function fatorRPolicy(year, month) {
  const key = monthKey(year, month);
  return {
    includeActualCpp: key >= CPP_ACTUAL_DATA_START,
    shiftedWindow: key >= FATOR_R_SHIFTED_WINDOW_START,
    fixedStartupFactor: key >= FATOR_R_FIXED_STARTUP_START,
    policy: key >= FATOR_R_SHIFTED_WINDOW_START
      ? '2027-shifted'
      : key >= CPP_ACTUAL_DATA_START
        ? '2026-11-cpp-actual'
        : 'legacy-2026',
  };
}

export const SIMPLES_ANEXO_III = [
  { limite: 180000, aliquotaNominal: 0.06, deducao: 0, cppPartilha: 0.4340 },
  { limite: 360000, aliquotaNominal: 0.112, deducao: 9360, cppPartilha: 0.4340 },
  { limite: 720000, aliquotaNominal: 0.135, deducao: 17640, cppPartilha: 0.4340 },
  { limite: 1800000, aliquotaNominal: 0.16, deducao: 35640, cppPartilha: 0.4340 },
  { limite: 3600000, aliquotaNominal: 0.21, deducao: 125640, cppPartilha: 0.4340 },
  { limite: 4800000, aliquotaNominal: 0.33, deducao: 648000, cppPartilha: 0.3050 },
];

export const SIMPLES_ANEXO_V = [
  { limite: 180000, aliquotaNominal: 0.155, deducao: 0, cppPartilha: 0.2885 },
  { limite: 360000, aliquotaNominal: 0.18, deducao: 4500, cppPartilha: 0.2785 },
  { limite: 720000, aliquotaNominal: 0.195, deducao: 9900, cppPartilha: 0.2385 },
  { limite: 1800000, aliquotaNominal: 0.205, deducao: 17100, cppPartilha: 0.2385 },
  { limite: 3600000, aliquotaNominal: 0.23, deducao: 62100, cppPartilha: 0.2385 },
  { limite: 4800000, aliquotaNominal: 0.305, deducao: 540000, cppPartilha: 0.2950 },
];

// Tabelas dos Anexos III e V vigentes em 2027 e 2028 (Resolução CGSN 196/2026).
// As tabelas antigas acima permanecem intactas para preservar competências até 2026.
export const SIMPLES_ANEXO_III_2027 = [
  { limite: 180000, aliquotaNominal: 0.06, deducao: 0, cppPartilha: 0.4340, partilha: { irpj: 0.0400, csll: 0.0350, cbs: 0.1543, cpp: 0.4340, iss: 0.3350, ibs: 0.0017 } },
  { limite: 360000, aliquotaNominal: 0.112, deducao: 9360, cppPartilha: 0.4340, partilha: { irpj: 0.0400, csll: 0.0350, cbs: 0.1691, cpp: 0.4340, iss: 0.3200, ibs: 0.0019 } },
  { limite: 720000, aliquotaNominal: 0.135, deducao: 17640, cppPartilha: 0.4340, partilha: { irpj: 0.0400, csll: 0.0350, cbs: 0.1641, cpp: 0.4340, iss: 0.3250, ibs: 0.0019 } },
  { limite: 1800000, aliquotaNominal: 0.16, deducao: 35640, cppPartilha: 0.4340, partilha: { irpj: 0.0400, csll: 0.0350, cbs: 0.1641, cpp: 0.4340, iss: 0.3250, ibs: 0.0019 } },
  { limite: 3600000, aliquotaNominal: 0.21, deducao: 125640, cppPartilha: 0.4340, partilha: { irpj: 0.0400, csll: 0.0350, cbs: 0.1543, cpp: 0.4340, iss: 0.3350, ibs: 0.0017 } },
  { limite: 4800000, aliquotaNominal: 0.329, deducao: 648000, cppPartilha: 0.3058, partilha: { irpj: 0.3509, csll: 0.1504, cbs: 0.1929, cpp: 0.3058, iss: 0, ibs: 0 } },
];

export const SIMPLES_ANEXO_V_2027 = [
  { limite: 180000, aliquotaNominal: 0.155, deducao: 0, cppPartilha: 0.2885, partilha: { irpj: 0.2500, csll: 0.1500, cbs: 0.1696, cpp: 0.2885, iss: 0.1400, ibs: 0.0019 } },
  { limite: 360000, aliquotaNominal: 0.18, deducao: 4500, cppPartilha: 0.2785, partilha: { irpj: 0.2300, csll: 0.1500, cbs: 0.1696, cpp: 0.2785, iss: 0.1700, ibs: 0.0019 } },
  { limite: 720000, aliquotaNominal: 0.195, deducao: 9900, cppPartilha: 0.2385, partilha: { irpj: 0.2400, csll: 0.1500, cbs: 0.1795, cpp: 0.2385, iss: 0.1900, ibs: 0.0020 } },
  { limite: 1800000, aliquotaNominal: 0.205, deducao: 17100, cppPartilha: 0.2385, partilha: { irpj: 0.2100, csll: 0.1500, cbs: 0.1894, cpp: 0.2385, iss: 0.2100, ibs: 0.0021 } },
  { limite: 3600000, aliquotaNominal: 0.23, deducao: 62100, cppPartilha: 0.2385, partilha: { irpj: 0.2300, csll: 0.1250, cbs: 0.1696, cpp: 0.2385, iss: 0.2350, ibs: 0.0019 } },
  { limite: 4800000, aliquotaNominal: 0.304, deducao: 540000, cppPartilha: 0.2958, partilha: { irpj: 0.3510, csll: 0.1554, cbs: 0.1978, cpp: 0.2958, iss: 0, ibs: 0 } },
];

export const CBS_REFERENCE_RATE_2027 = 0.105;
export const CBS_FALLBACK_RATE_2027 = 0.104;
export const IBS_STATE_RATE_2027 = 0.0005;
export const IBS_MUNICIPAL_RATE_2027 = 0.0005;
export const IBS_TOTAL_RATE_2027 = IBS_STATE_RATE_2027 + IBS_MUNICIPAL_RATE_2027;
export const CBS_IBS_COLLECTION_START_2027 = '2027-03-01';

export function getSimplesAnnexTables(year = 2026, month = 11) {
  const selectedYear = Number(year);
  const monthIndex = Number.isInteger(Number(month)) ? Number(month) : 11;
  // Resolução CGSN 200/2026 suspended the new Simples rules in Jan-Feb/2027.
  // The 2026 annex tables and tax apportionment remain in force through Feb.
  const transition2027 = selectedYear === 2027 && monthIndex < 2;
  if ((selectedYear >= 2028 || (selectedYear === 2027 && !transition2027)) && selectedYear <= 2028) {
    return {
      referenceYear: 2027,
      III: SIMPLES_ANEXO_III_2027,
      V: SIMPLES_ANEXO_V_2027,
      official: true,
    };
  }
  return {
    referenceYear: 2026,
    III: SIMPLES_ANEXO_III,
    V: SIMPLES_ANEXO_V,
    official: selectedYear <= 2026 || transition2027,
  };
}

export function getINSSCeilingReference(year = 2026, override = null) {
  if (Number.isFinite(Number(override)) && Number(override) > 0) {
    return { value: Number(override), referenceYear: Number(year), provisional: false };
  }
  return {
    value: INSS_TETO_2026,
    referenceYear: 2026,
    provisional: Number(year) >= 2027,
  };
}


export const IRRF_2026 = [
  { limite: 2428.80, aliquota: 0, deducao: 0 },
  { limite: 2826.65, aliquota: 0.075, deducao: 182.16 },
  { limite: 3751.05, aliquota: 0.15, deducao: 394.16 },
  { limite: 4664.68, aliquota: 0.225, deducao: 675.49 },
  { limite: Infinity, aliquota: 0.275, deducao: 908.73 },
];

export function clampNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function validDate(value) {
  const d = new Date(`${value}T12:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function monthKey(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function monthStart(year, monthIndex) {
  return new Date(Number(year), Number(monthIndex), 1);
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function monthDiff(a, b) {
  return (b.getFullYear() - a.getFullYear()) * 12 +
    (b.getMonth() - a.getMonth());
}

function monthlyRevenueMap(transactions) {
  const map = {};
  for (const item of transactions || []) {
    if (item?.tipo !== 'receita' || !item?.data) continue;
    const d = validDate(item.data);
    if (!d) continue;
    const key = monthKey(d.getFullYear(), d.getMonth());
    map[key] = (map[key] || 0) + Math.max(0, clampNumber(item.valor));
  }
  return map;
}

function firstRevenueMonth(transactions) {
  let first = null;
  for (const item of transactions || []) {
    if (item?.tipo !== 'receita' || !item?.data) continue;
    const d = validDate(item.data);
    if (!d) continue;
    if (!first || d < first) first = d;
  }
  return first ? monthStart(first.getFullYear(), first.getMonth()) : null;
}

function getActivityStartMonth(transactions, options = {}) {
  const configured = String(options.activityStartDate || '').trim();
  const match = configured.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (match) {
    const date = validDate(`${match[1]}-${match[2]}-${match[3] || '01'}`);
    if (date) return monthStart(date.getFullYear(), date.getMonth());
  }
  return firstRevenueMonth(transactions);
}

/**
 * RBT12 correto para o período de apuração (PA).
 *
 * Importante: o mês do PA NÃO entra no RBT12 da regra normal.
 * Nos 12 primeiros meses há a proporcionalização legal.
 */
export function calcRBT12(transactions, year, month, options = {}) {
  const revenue = monthlyRevenueMap(transactions);
  const firstMonth = getActivityStartMonth(transactions, options);

  if (!firstMonth) {
    return {
      rbt12: 0,
      rbt12Anualizado: 0,
      receitaAcumulada: 0,
      mesesAtividade: 0,
      inicio: null,
      periodo: 'sem_atividade',
    };
  }

  const pa = monthStart(year, month);
  const monthsSinceStart = monthDiff(firstMonth, pa) + 1;

  // Ainda não iniciou a atividade no PA.
  if (monthsSinceStart <= 0) {
    return {
      rbt12: 0,
      rbt12Anualizado: 0,
      receitaAcumulada: 0,
      mesesAtividade: 0,
      inicio: firstMonth.toISOString().slice(0, 10),
      periodo: 'antes_da_atividade',
    };
  }

  const currentRevenue = revenue[monthKey(pa.getFullYear(), pa.getMonth())] || 0;

  // 1º mês de atividade: receita do próprio mês × 12.
  if (monthsSinceStart === 1) {
    const anualizado = round2(currentRevenue * 12);
    return {
      rbt12: anualizado,
      rbt12Anualizado: anualizado,
      receitaAcumulada: round2(currentRevenue),
      mesesAtividade: 1,
      inicio: firstMonth.toISOString().slice(0, 10),
      periodo: 'primeiro_mes',
    };
  }

  // Meses 2–12: média da receita dos meses anteriores ao PA × 12.
  if (monthsSinceStart <= 12) {
    let acumuladaAnterior = 0;
    for (let i = 1; i < monthsSinceStart; i += 1) {
      const d = addMonths(pa, -i);
      acumuladaAnterior += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
    }

    const media = acumuladaAnterior / (monthsSinceStart - 1);
    const anualizado = round2(media * 12);

    return {
      rbt12: anualizado,
      rbt12Anualizado: anualizado,
      receitaAcumulada: round2(acumuladaAnterior + currentRevenue),
      mesesAtividade: monthsSinceStart,
      inicio: firstMonth.toISOString().slice(0, 10),
      periodo: 'inicio_atividade',
    };
  }

  // A partir do 13º mês: soma dos 12 meses anteriores ao PA.
  let rbt12 = 0;
  for (let i = 1; i <= 12; i += 1) {
    const d = addMonths(pa, -i);
    rbt12 += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
  }

  return {
    rbt12: round2(rbt12),
    rbt12Anualizado: round2(rbt12),
    receitaAcumulada: round2(rbt12),
    mesesAtividade: monthsSinceStart,
    inicio: firstMonth.toISOString().slice(0, 10),
    periodo: 'normal',
  };
}

function getRbt12ForMonth(transactions, year, month) {
  return calcRBT12(transactions, year, month).rbt12;
}

function getPayrollForMonth(plMap, year, month) {
  const key = monthKey(year, month);
  return Math.max(0, clampNumber(plMap?.[key]));
}

function getActualCppForMonth(dasPaidMap, year, month) {
  const cashMonth = monthKey(year, month);
  if (cashMonth < CPP_ACTUAL_DATA_START) return 0;
  let total = 0;

  for (const payment of Object.values(dasPaidMap || {})) {
    if (!payment || payment.paid !== true || payment.status !== 'paid') continue;
    const paymentCashMonth = String(payment.paymentMonth || payment.paymentDate || '').slice(0, 7);
    if (paymentCashMonth !== cashMonth) continue;

    const principal = Math.max(
      0,
      clampNumber(payment.principalPaidAmount ?? payment.amount),
    );
    const cppPartilha = Math.min(
      1,
      Math.max(0, clampNumber(payment.cppPartilha)),
    );
    // Round each paid DAS partition to cents before aggregating payments.
    total += round2(principal * cppPartilha);
  }

  return round2(total);
}

function getFatorRWindow(year, month) {
  const policy = fatorRPolicy(year, month);
  const pa = monthStart(year, month);
  const end = addMonths(pa, policy.shiftedWindow ? -2 : -1);
  const start = addMonths(end, -11);
  return { start, end, policy };
}

function calcRBT12ForWindow(transactions, start, end) {
  const revenue = monthlyRevenueMap(transactions);
  let total = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = addMonths(end, -i);
    total += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
  }
  return {
    rbt12: round2(total),
    rbt12Anualizado: round2(total),
    receitaAcumulada: round2(total),
    mesesAtividade: 12,
    inicio: monthKey(start.getFullYear(), start.getMonth()),
    periodo: 'normal-deslocado-2027',
  };
}

function calcRBT12ForStartupWindow(transactions, firstMonth, end, activityMonths = null, options = {}) {
  const revenue = monthlyRevenueMap(transactions);
  const months = monthDiff(firstMonth, end) + 1;
  if (months <= 0) return calcRBT12(transactions, end.getFullYear(), end.getMonth() + 1, options);

  let total = 0;
  for (let i = 0; i < months; i += 1) {
    const d = addMonths(firstMonth, i);
    total += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
  }

  const annualized = round2((total / months) * 12);
  return {
    rbt12: annualized,
    rbt12Anualizado: annualized,
    receitaAcumulada: round2(total),
    mesesAtividade: Number.isInteger(activityMonths) && activityMonths > 0 ? activityMonths : months,
    mesesNoPeriodoReferencia: months,
    inicio: monthKey(firstMonth.getFullYear(), firstMonth.getMonth()),
    periodo: 'inicio_atividade_deslocado_2027',
  };
}

function findFaixa(rbt12, table) {
  const rbt = Math.max(0, clampNumber(rbt12));
  const index = table.findIndex((f) => rbt <= f.limite);
  return {
    index: index >= 0 ? index : table.length - 1,
    faixa: index >= 0 ? index + 1 : table.length,
    faixaData: table[index >= 0 ? index : table.length - 1],
  };
}

function effectiveRate(rbt12, table) {
  const { index, faixa, faixaData } = findFaixa(rbt12, table);
  const rbt = Math.max(0, clampNumber(rbt12));

  if (!rbt) {
    return {
      aliquota: faixaData.aliquotaNominal,
      nominal: faixaData.aliquotaNominal,
      deducao: faixaData.deducao,
      faixa,
      index,
      cppPartilha: faixaData.cppPartilha,
    };
  }

  const aliquota = Math.max(
    0,
    (rbt * faixaData.aliquotaNominal - faixaData.deducao) / rbt,
  );

  return {
    aliquota,
    nominal: faixaData.aliquotaNominal,
    deducao: faixaData.deducao,
    faixa,
    index,
    cppPartilha: faixaData.cppPartilha,
  };
}


function getTaxDistributionAmounts(receita, rate, band, anexo, year, month = 11) {
  if (Number(year) < 2027 || Number(year) > 2028 || (Number(year) === 2027 && Number(month) < 2) || !band?.partilha) return null;
  const effective = Math.max(0, Number(rate.aliquota) || 0);
  const percentages = band.partilha;

  // Regra especial de limitação do ISS na 5ª faixa do Anexo III.
  if (anexo === 'III' && rate.faixa === 5 && effective > 0.1492537) {
    const excess = effective - 0.05;
    return {
      irpj: round2(receita * excess * 0.0602),
      csll: round2(receita * excess * 0.0526),
      cbs: round2(receita * excess * 0.2320),
      cpp: round2(receita * excess * 0.6526),
      iss: round2(receita * 0.05),
      ibs: round2(receita * excess * 0.0026),
    };
  }
  const total = receita * effective;
  return Object.fromEntries(
    Object.entries(percentages).map(([key, percentage]) => [key, round2(total * percentage)]),
  );
}

function isCbsIbsCollectionActive(year, month) {
  return Number(year) > 2027 || (Number(year) === 2027 && Number(month) >= 2);
}

function calculateRegularCBSIBS(options = {}) {
  const required = [
    ['cbsRate', 'alíquota CBS regular'],
    ['ibsRate', 'alíquota IBS regular'],
    ['cbsTaxableBase', 'base tributável CBS'],
    ['ibsTaxableBase', 'base tributável IBS'],
  ];
  const missing = required.filter(([key]) => !Number.isFinite(Number(options[key])) || Number(options[key]) < 0)
    .map(([, label]) => label);
  if (missing.length) return { available: false, missing, total: null };

  const cbs = Math.max(0, Number(options.cbsTaxableBase) * Number(options.cbsRate) - Math.max(0, Number(options.cbsCredits) || 0));
  const ibs = Math.max(0, Number(options.ibsTaxableBase) * Number(options.ibsRate) - Math.max(0, Number(options.ibsCredits) || 0));
  return {
    available: true,
    cbs: round2(cbs),
    ibs: round2(ibs),
    total: round2(cbs + ibs),
    cbsTaxableBase: round2(Number(options.cbsTaxableBase)),
    ibsTaxableBase: round2(Number(options.ibsTaxableBase)),
  };
}

function buildLegacyCppHistory(transactions, plMap, revenue, firstMonth, endMonth, options = {}) {
  const history = new Map();
  const totalMonths = monthDiff(firstMonth, endMonth) + 1;

  for (let offset = 0; offset < totalMonths; offset += 1) {
    const d = addMonths(firstMonth, offset);
    const y = d.getFullYear();
    const m = d.getMonth();
    const key = monthKey(y, m);
    const rbt = calcRBT12(transactions, y, m, options).rbt12;
    const monthsSinceStart = offset + 1;
    const receitaMes = revenue[key] || 0;
    const proLaboreMes = getPayrollForMonth(plMap, y, m);
    let folha12 = 0;
    let cpp12 = 0;
    const monthsToLookBack = Math.min(12, Math.max(0, monthsSinceStart - 1));
    for (let i = 1; i <= monthsToLookBack; i += 1) {
      const prev = addMonths(d, -i);
      const prevKey = monthKey(prev.getFullYear(), prev.getMonth());
      folha12 += getPayrollForMonth(plMap, prev.getFullYear(), prev.getMonth());
      cpp12 += history.get(prevKey)?.cpp || 0;
    }

    let fs12 = folha12 + cpp12;
    if (monthsSinceStart === 1) fs12 = proLaboreMes;
    else if (monthsSinceStart <= 12) fs12 = (folha12 + cpp12) / Math.max(1, monthsSinceStart - 1) * 12;

    let fatorR;
    if (monthsSinceStart === 1) {
      if (proLaboreMes > 0 && receitaMes === 0) fatorR = 0.28;
      else if (proLaboreMes === 0 && receitaMes > 0) fatorR = 0.01;
      else if (proLaboreMes > 0 && receitaMes > 0) fatorR = proLaboreMes / receitaMes;
      else fatorR = 0.01;
    } else if (fs12 === 0 && rbt === 0) fatorR = 0.01;
    else if (fs12 > 0 && rbt === 0) fatorR = 0.28;
    else if (fs12 === 0 && rbt > 0) fatorR = 0.01;
    else fatorR = fs12 / rbt;

    const anexo = fatorR >= FATOR_R_MINIMO ? 'III' : 'V';
    const tables = getSimplesAnnexTables(y, m);
    const table = anexo === 'III' ? tables.III : tables.V;
    const rate = effectiveRate(rbt, table);
    const cppMes = receitaMes * rate.aliquota * rate.cppPartilha;
    history.set(key, {
      fatorR, anexo, cpp: round2(cppMes), fs12: round2(fs12), rbt12: round2(rbt),
    });
  }

  return history;
}

function calcFatorRLegacy(transactions, plMap, year, month, revenue, firstMonth, rbtData, options = {}) {
  // Historic implementation preserved for PA through October/2026.
  const pa = monthStart(year, month);
  const endBeforePA = addMonths(pa, -1);
  const history = buildLegacyCppHistory(
    transactions, plMap, revenue, firstMonth, endBeforePA, options,
  );
  let folhaProLabore12 = 0;
  let cpp12 = 0;
  for (let i = 1; i <= 12; i += 1) {
    const d = addMonths(pa, -i);
    folhaProLabore12 += getPayrollForMonth(plMap, d.getFullYear(), d.getMonth());
    cpp12 += history.get(monthKey(d.getFullYear(), d.getMonth()))?.cpp || 0;
  }

  const monthsSinceStart = monthDiff(firstMonth, pa) + 1;
  let fs12 = folhaProLabore12 + cpp12;
  if (monthsSinceStart === 1) fs12 = getPayrollForMonth(plMap, year, month);
  else if (monthsSinceStart > 1 && monthsSinceStart <= 12) {
    fs12 = (folhaProLabore12 + cpp12) / Math.max(1, monthsSinceStart - 1) * 12;
  }
  fs12 = round2(fs12);

  let fatorR;
  if (monthsSinceStart === 1) {
    const receitaPA = revenue[monthKey(year, month)] || 0;
    const folhaPA = getPayrollForMonth(plMap, year, month);
    if (folhaPA > 0 && receitaPA === 0) fatorR = 0.28;
    else if (folhaPA === 0 && receitaPA > 0) fatorR = 0.01;
    else if (folhaPA > 0 && receitaPA > 0) fatorR = folhaPA / receitaPA;
    else fatorR = 0.01;
  } else if (fs12 === 0 && rbtData.rbt12 === 0) fatorR = 0.01;
  else if (fs12 > 0 && rbtData.rbt12 === 0) fatorR = 0.28;
  else if (fs12 === 0 && rbtData.rbt12 > 0) fatorR = 0.01;
  else fatorR = fs12 / rbtData.rbt12;

  const receitaPA = revenue[monthKey(year, month)] || 0;
  const meta = monthsSinceStart === 1
    ? Math.max(0, receitaPA * FATOR_R_MINIMO)
    : Math.max(0, rbtData.rbt12 * FATOR_R_MINIMO);

  return {
    fs12,
    rbt12: rbtData.rbt12,
    fatorR,
    atingiu: fatorR >= FATOR_R_MINIMO,
    faltante: round2(Math.max(0, meta - fs12)),
    folhaProLabore12: round2(monthsSinceStart === 1
      ? getPayrollForMonth(plMap, year, month)
      : folhaProLabore12),
    cpp12: round2(cpp12),
    metaFolha: round2(meta),
    aviso: 'FS12 considera pró-labore e a CPP estimada pela partilha do DAS, preservando a metodologia histórica até outubro/2026.',
    politicaFatorR: 'legacy-2026',
    cppFonte: 'Estimativa histórica legada; não apresentada como CPP efetivamente recolhida.',
  };
}



function getCppForFatorRWindow(
  transactions, plMap, revenue, firstMonth, windowStart, windowEnd, dasPaidMap, options = {},
) {
  if (monthDiff(windowStart, windowEnd) < 0) return 0;

  const legacyHistory = buildLegacyCppHistory(
    transactions, plMap, revenue, firstMonth, windowEnd, options,
  );
  const replacedCompetencies = new Set();

  // A cash payment from Nov/2026 normally settles the previous competence.
  // Remove that competence's legacy estimate and place the CPP in its actual
  // cash month, avoiding both a retroactive rewrite and double counting.
  for (let offset = 0; offset <= monthDiff(windowStart, windowEnd); offset += 1) {
    const d = addMonths(windowStart, offset);
    const key = monthKey(d.getFullYear(), d.getMonth());
    if (key < CPP_ACTUAL_DATA_START) continue;

    const previous = addMonths(d, -1);
    replacedCompetencies.add(monthKey(previous.getFullYear(), previous.getMonth()));

    for (const [competence, payment] of Object.entries(dasPaidMap || {})) {
      if (!payment || payment.paid !== true || payment.status !== 'paid') continue;
      const paymentMonth = String(payment.paymentMonth || payment.paymentDate || '').slice(0, 7);
      if (paymentMonth === key && competence) {
        // A competence can have multiple cash payments; suffixed keys are
        // storage identities, not distinct tax competences.
        replacedCompetencies.add(String(competence).split('#')[0]);
      }
    }
  }

  let total = 0;
  for (let offset = 0; offset <= monthDiff(windowStart, windowEnd); offset += 1) {
    const d = addMonths(windowStart, offset);
    const y = d.getFullYear();
    const m = d.getMonth();
    const key = monthKey(y, m);

    if (key < CPP_ACTUAL_DATA_START) {
      if (!replacedCompetencies.has(key)) {
        total += legacyHistory.get(key)?.cpp || 0;
      }
    } else {
      total += getActualCppForMonth(dasPaidMap, y, m);
    }
  }

  return round2(total);
}

/**
 * Calcula o fator R do PA.
 *
 * FS12 é apurada sobre os 12 meses anteriores ao PA. Para este aplicativo,
 * a folha disponível é o pró-labore informado no pj_pl. A CPP do Simples
 * de cada mês é adicionada à FS12 quando ela puder ser derivada da própria
 * apuração. Não são inventados empregados, FGTS ou outros pagamentos.
 */
export function calcFatorR(transactions, plMap, year, month, options = {}) {
  const revenue = monthlyRevenueMap(transactions);
  const firstMonth = getActivityStartMonth(transactions, options);
  const pa = monthStart(year, month);
  const policy = fatorRPolicy(year, month);
  const window = getFatorRWindow(year, month);

  if (!firstMonth || monthDiff(firstMonth, pa) < 0) {
    return {
      fs12: 0, rbt12: 0, fatorR: 0, atingiu: false, faltante: 0,
      folhaProLabore12: 0, cpp12: 0, metaFolha: 0,
      aviso: 'Período anterior ao início da atividade.',
      politicaFatorR: policy.policy,
    };
  }

  if (!policy.includeActualCpp && !policy.shiftedWindow) {
    const rbtData = calcRBT12(transactions, year, month, options);
    return calcFatorRLegacy(
      transactions, plMap, year, month, revenue, firstMonth, rbtData, options,
    );
  }

  const dasPaidMap = options.dasPaidMap || {};
  const monthsSinceStart = monthDiff(firstMonth, pa) + 1;

  // From Jan/2027, the first two activity months have a fixed factor R of
  // 28%, regardless of the payroll-to-revenue ratio. The new reference
  // window itself remains suspended until March/2027.
  if (policy.fixedStartupFactor && monthsSinceStart > 0 && monthsSinceStart <= 2) {
    let revenueToDate = 0;
    for (let offset = 0; offset < monthsSinceStart; offset += 1) {
      const d = addMonths(firstMonth, offset);
      revenueToDate += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
    }

    const rbtData = {
      rbt12: 0,
      rbt12Anualizado: 0,
      receitaAcumulada: round2(revenueToDate),
      mesesAtividade: monthsSinceStart,
      inicio: monthKey(firstMonth.getFullYear(), firstMonth.getMonth()),
      periodo: 'inicio_atividade_primeiros_dois_meses_2027_sem_rbt12p',
      rbt12Proporcional: false,
    };

    return {
      ...rbtData,
      fs12: 0,
      fatorR: FATOR_R_MINIMO,
      atingiu: true,
      faltante: 0,
      folhaProLabore12: 0,
      cpp12: 0,
      metaFolha: 0,
      janelaFatorR: {
        inicio: monthKey(window.start.getFullYear(), window.start.getMonth()),
        fim: monthKey(window.end.getFullYear(), window.end.getMonth()),
      },
      politicaFatorR: policy.policy,
      cppFonte: 'Sem integração de CPP no Fator R fixado em 28% nos dois primeiros meses de atividade.',
      aviso: 'Nos dois primeiros meses de atividade a partir de 2027, o Fator R é fixado em 28% e não há RBT12 proporcional; a tributação usa a primeira faixa do anexo.',
    };
  }

  const effectiveStart = monthsSinceStart < 14 ? firstMonth : window.start;
  const effectiveEnd = window.end;
  const monthsInWindow = Math.max(0, monthDiff(effectiveStart, effectiveEnd) + 1);

  let folhaProLabore12 = 0;
  for (let offset = 0; offset < monthsInWindow; offset += 1) {
    const d = addMonths(effectiveStart, offset);
    const y = d.getFullYear();
    const m = d.getMonth();
    folhaProLabore12 += getPayrollForMonth(plMap, y, m);
  }
  const cpp12 = policy.includeActualCpp
    ? getCppForFatorRWindow(
      transactions, plMap, revenue, firstMonth, effectiveStart, effectiveEnd, dasPaidMap, options,
    )
    : 0;

  let rbtData;
  if (monthsSinceStart === 1) {
    rbtData = calcRBT12(transactions, year, month, options);
  } else if (monthsSinceStart < 14 && policy.shiftedWindow) {
    rbtData = calcRBT12ForStartupWindow(transactions, firstMonth, effectiveEnd, monthsSinceStart, options);
  } else if (monthsSinceStart < 14) {
    rbtData = calcRBT12(transactions, year, month);
  } else {
    rbtData = policy.shiftedWindow
      ? calcRBT12ForWindow(transactions, window.start, window.end)
      : calcRBT12(transactions, year, month);
  }

  let fs12 = folhaProLabore12 + cpp12;
  if (monthsSinceStart === 1) {
    fs12 = getPayrollForMonth(plMap, year, month);
  } else if (monthsSinceStart < 14) {
    fs12 = ((folhaProLabore12 + cpp12) / Math.max(1, monthsInWindow)) * 12;
  }
  fs12 = round2(fs12);

  const receitaPA = revenue[monthKey(year, month)] || 0;
  const folhaPA = getPayrollForMonth(plMap, year, month);
  let fatorR;
  if (monthsSinceStart === 1) {
    const fspa = fs12;
    if (fspa > 0 && receitaPA === 0) fatorR = 0.28;
    else if (fspa === 0 && receitaPA > 0) fatorR = 0.01;
    else if (fspa > 0 && receitaPA > 0) fatorR = fspa / receitaPA;
    else fatorR = 0.01;
  } else if (fs12 === 0 && rbtData.rbt12 === 0) fatorR = 0.01;
  else if (fs12 > 0 && rbtData.rbt12 === 0) fatorR = 0.28;
  else if (fs12 === 0 && rbtData.rbt12 > 0) fatorR = 0.01;
  else fatorR = fs12 / rbtData.rbt12;

  const meta = monthsSinceStart === 1
    ? Math.max(0, receitaPA * FATOR_R_MINIMO)
    : Math.max(0, rbtData.rbt12 * FATOR_R_MINIMO);

  return {
    ...rbtData,
    mesesAtividade: monthsSinceStart,
    mesesNoPeriodoReferencia: monthsInWindow,
    fs12,
    rbt12: rbtData.rbt12,
    fatorR,
    atingiu: fatorR >= FATOR_R_MINIMO,
    faltante: round2(Math.max(0, meta - fs12)),
    folhaProLabore12: round2(monthsSinceStart === 1 ? folhaPA : folhaProLabore12),
    cpp12: round2(cpp12),
    metaFolha: round2(meta),
    janelaFatorR: {
      inicio: monthKey(effectiveStart.getFullYear(), effectiveStart.getMonth()),
      fim: monthsInWindow > 0
        ? monthKey(effectiveEnd.getFullYear(), effectiveEnd.getMonth())
        : null,
    },
    politicaFatorR: policy.policy,
    cppFonte: policy.includeActualCpp
      ? 'Somente valores de CPP efetivamente recolhidos informados no mapa mensal.'
      : 'CPP não integrada nesta competência.',
    aviso: 'O cálculo inclui CPP somente quando seu recolhimento efetivo estiver informado. Não há inferência de pagamento a partir da partilha estimada do DAS.',
  };
}

/**
 * Retorna a tributação completa do PA.
 */
export function calcTributacao(transactions, plMap, year, month, receitaMes, options = {}) {
  const policy = fatorRPolicy(year, month);
  const window = getFatorRWindow(year, month);
  const firstMonth = getActivityStartMonth(transactions, options);
  const monthsSinceStart = firstMonth
    ? monthDiff(firstMonth, monthStart(year, month)) + 1
    : 0;
  // The separate first-two-month Fator R/first-band startup treatment is
  // effective Jan/2027; the shifted 12-month reference window starts Mar/2027.
  const startupFirstTwoMonths = policy.fixedStartupFactor
    && monthsSinceStart > 0
    && monthsSinceStart <= 2;
  let startupRevenueToDate = 0;
  if (startupFirstTwoMonths) {
    const revenue = monthlyRevenueMap(transactions);
    for (let offset = 0; offset < monthsSinceStart; offset += 1) {
      const d = addMonths(firstMonth, offset);
      startupRevenueToDate += revenue[monthKey(d.getFullYear(), d.getMonth())] || 0;
    }
  }
  const rbt = startupFirstTwoMonths
    ? {
      rbt12: 0,
      rbt12Anualizado: 0,
      receitaAcumulada: round2(startupRevenueToDate),
      mesesAtividade: monthsSinceStart,
      inicio: monthKey(firstMonth.getFullYear(), firstMonth.getMonth()),
      periodo: 'inicio_atividade_primeiros_dois_meses_2027_sem_rbt12p',
      rbt12Proporcional: false,
    }
     : policy.shiftedWindow && monthsSinceStart >= 14
      ? calcRBT12ForWindow(transactions, window.start, window.end)
      : policy.shiftedWindow && monthsSinceStart > 1
        ? calcRBT12ForStartupWindow(transactions, firstMonth, window.end, monthsSinceStart, options)
        : calcRBT12(transactions, year, month, options);
  const fator = calcFatorR(transactions, plMap, year, month, options);

  const anexo = fator.fatorR >= FATOR_R_MINIMO ? 'III' : 'V';
  const tables = getSimplesAnnexTables(year, month);
  const tabela = anexo === 'III' ? tables.III : tables.V;
  const rate = effectiveRate(rbt.rbt12, tabela);
  const receita = Math.max(0, clampNumber(receitaMes));
  const dasBrutoSimples = round2(receita * rate.aliquota);
  const taxPartilha = getTaxDistributionAmounts(receita, rate, tabela[rate.index], anexo, year, month);
  const cbsIbsCollectionActive = Number(year) >= 2027 && isCbsIbsCollectionActive(year, month);
  const regularMode = Number(year) >= 2027
    && (options.cbsIbsRegime === 'regular' || options.regimeTributario === 'simples_hibrido');
  const cbsIbsRegular = regularMode && cbsIbsCollectionActive
    ? calculateRegularCBSIBS(options)
    : null;
  const cbsIbsCalculationAvailable = !regularMode
    || !cbsIbsCollectionActive
    || cbsIbsRegular?.available === true;
  const cbsRemoved = regularMode && cbsIbsCollectionActive && cbsIbsCalculationAvailable
    ? (taxPartilha?.cbs || 0)
    : 0;
  const ibsRemoved = regularMode && cbsIbsCollectionActive && cbsIbsCalculationAvailable
    ? (taxPartilha?.ibs || 0)
    : 0;
  // In hybrid mode, do not present a final DAS before operation-specific
  // CBS/IBS bases, rates and credits are available.
  const das = cbsIbsCalculationAvailable
    ? round2(Math.max(0, dasBrutoSimples - cbsRemoved - ibsRemoved))
    : null;

  return {
    ...rbt,
    ...fator,
    anexo,
    aliquota: rate.aliquota,
    aliquotaNominal: rate.nominal,
    deducao: rate.deducao,
    faixa: rate.faixa,
    das,
    dasBrutoSimples,
    cppPartilha: rate.cppPartilha,
    taxPartilha,
    cbsIbsRegime: regularMode ? 'regular' : 'simples',
    cbsIbsCollectionActive,
    cbsIbsCollectionStart: CBS_IBS_COLLECTION_START_2027,
    cbsIbsIncludedInDas: cbsIbsCollectionActive && !regularMode
      ? { cbs: taxPartilha?.cbs || 0, ibs: taxPartilha?.ibs || 0 }
      : { cbs: 0, ibs: 0 },
    cbsIbsRemovedFromDas: { cbs: cbsRemoved, ibs: ibsRemoved },
    cbsIbsRegular,
    cbsIbsCalculationAvailable,
    totalTributos: !cbsIbsCalculationAvailable
      ? null
      : regularMode && cbsIbsCollectionActive
        ? round2(das + cbsIbsRegular.total)
        : das,
    taxTableReferenceYear: tables.referenceYear,
    taxTableOfficial: tables.official,
  };
}

/**
 * Compatibilidade com o App atual.
 * Se o chamador não fornecer contexto para o Fator R, o cálculo usa
 * explicitamente o Anexo III (mantendo a API antiga). O App.jsx do Lote B
 * passa pelo calcTributacao e, portanto, usa III/V corretamente.
 */
export function calcDAS(rbt12, receitaMes, options = {}) {
  const receita = Math.max(0, clampNumber(receitaMes));
  const rbt = Math.max(0, clampNumber(rbt12));
  const year = Number(options.year) || 2026;
  const month = Number.isInteger(options.month) ? options.month : 0;
  const tables = getSimplesAnnexTables(year, month);
  const anexo = options.anexo === 'V' ? 'V' : 'III';
  const tabela = anexo === 'V' ? tables.V : tables.III;
  const rate = effectiveRate(rbt, tabela);
  const taxPartilha = getTaxDistributionAmounts(receita, rate, tabela[rate.index], anexo, year, month);
  const collectionActive = Number(year) >= 2027 && isCbsIbsCollectionActive(year, month);
  const regularMode = Number(year) >= 2027
    && options.cbsIbsRegime === 'regular'
    && collectionActive;
  const cbsIbsRegular = regularMode ? calculateRegularCBSIBS(options) : null;
  const cbsIbsCalculationAvailable = !regularMode || cbsIbsRegular?.available === true;
  const cbsRemoved = regularMode && cbsIbsCalculationAvailable ? (taxPartilha?.cbs || 0) : 0;
  const ibsRemoved = regularMode && cbsIbsCalculationAvailable ? (taxPartilha?.ibs || 0) : 0;
  const gross = round2(receita * rate.aliquota);
  const valor = cbsIbsCalculationAvailable
    ? round2(Math.max(0, gross - cbsRemoved - ibsRemoved))
    : null;

  return {
    valor,
    aliquota: rate.aliquota,
    faixa: rate.faixa,
    nominal: rate.nominal,
    deducao: rate.deducao,
    rbt12: rbt,
    anexo,
    cppPartilha: rate.cppPartilha,
    dasBrutoSimples: gross,
    taxPartilha,
    cbsIbsRegime: options.cbsIbsRegime === 'regular' && Number(year) >= 2027 ? 'regular' : 'simples',
    cbsIbsCollectionActive: collectionActive,
    cbsIbsIncludedInDas: collectionActive && !regularMode
      ? { cbs: taxPartilha?.cbs || 0, ibs: taxPartilha?.ibs || 0 }
      : { cbs: 0, ibs: 0 },
    cbsIbsRemovedFromDas: { cbs: cbsRemoved, ibs: ibsRemoved },
    cbsIbsRegular,
    cbsIbsCalculationAvailable,
    totalTributos: !cbsIbsCalculationAvailable
      ? null
      : regularMode
        ? round2(valor + cbsIbsRegular.total)
        : valor,
    taxTableReferenceYear: tables.referenceYear,
    taxTableOfficial: tables.official,
  };
}

/**
 * Pró-labore recomendado para planejamento:
 * procura o valor mensal que, somado ao pró-labore dos 11 meses anteriores
 * e à CPP estimada, leva o FS12 do próximo PA a 28%.
 *
 * O piso de referência é selecionado conforme o ano da competência.
 * Se o usuário tiver override manual, o App mantém esse override.
 */
export function calcRecommendedPL(transactions, plMap, year, month, options = {}) {
  const receitas = monthlyRevenueMap(transactions);
  const firstMonth = getActivityStartMonth(transactions, options);
  const salarioMinimo = getSalarioMinimo(year);
  if (!firstMonth) return salarioMinimo;

  const current = monthStart(year, month);
  if (monthDiff(firstMonth, current) < 0) return salarioMinimo;

  const currentKey = monthKey(year, month);
  const currentPolicy = fatorRPolicy(year, month);
  const dasPaidMap = options.dasPaidMap || {};
  const currentMonthsSinceStart = monthDiff(firstMonth, current) + 1;
  if (currentPolicy.fixedStartupFactor && currentMonthsSinceStart > 0 && currentMonthsSinceStart <= 2) {
    // The legal 0.28 startup factor is fixed regardless of payroll in these PAs;
    // do not suggest extra pró-labore merely to meet a threshold that does not apply.
    return salarioMinimo;
  }

  // Keep the already reconciled historic recommendation unchanged up to
  // November/2026. The new cash CPP treatment starts with the November PA.
  if (!currentPolicy.includeActualCpp && !currentPolicy.shiftedWindow) {
    const monthsInWindow = Math.min(12, monthDiff(firstMonth, current) + 1);
    let revenueBase = 0;
    let previousPayroll = 0;

    for (let i = 0; i < monthsInWindow; i += 1) {
      const d = addMonths(current, -i);
      const key = monthKey(d.getFullYear(), d.getMonth());
      revenueBase += receitas[key] || 0;
      if (key !== currentKey) {
        previousPayroll += getPayrollForMonth(plMap, d.getFullYear(), d.getMonth());
      }
    }

    return round2(Math.max(
      salarioMinimo,
      revenueBase * FATOR_R_MINIMO - previousPayroll,
    ));
  }

  // A payment made in a month becomes part of the Fator R window only
  // when that cash month is inside the PA's statutory reference window.
  // Through Jan/2027, the next PA still uses the prior 12-month window, so
  // this month's payroll enters the next PA. From Feb/2027 onward, the next
  // shifted PA excludes the current month; payroll then enters two PAs ahead.
  const monthsAhead = currentKey >= '2027-02' ? 2 : 1;
  const targetPA = addMonths(current, monthsAhead);
  const targetWindow = getFatorRWindow(targetPA.getFullYear(), targetPA.getMonth());
  const targetPolicy = targetWindow.policy;
  const targetMonthsSinceStart = monthDiff(firstMonth, targetPA) + 1;
  const targetStart = targetMonthsSinceStart < 14 ? firstMonth : targetWindow.start;
  const targetEnd = targetWindow.end;
  const targetWindowLength = Math.max(0, monthDiff(targetStart, targetEnd) + 1);

  let revenueBase = 0;
  let previousPayroll = 0;
  let previousCpp = 0;

  for (let i = 0; i < targetWindowLength; i += 1) {
    const d = addMonths(targetStart, i);
    const key = monthKey(d.getFullYear(), d.getMonth());
    revenueBase += receitas[key] || 0;

    // The selected month's pró-labore is the unknown being calculated.
    if (key !== currentKey) {
      previousPayroll += getPayrollForMonth(plMap, d.getFullYear(), d.getMonth());
    }

    if (targetPolicy.includeActualCpp) {
      previousCpp += getActualCppForMonth(
        dasPaidMap,
        d.getFullYear(),
        d.getMonth(),
      );
    }
  }

  // For startup periods the same average is used in numerator and
  // denominator, so the required aggregate is still 28% of the sum of the
  // revenues in the reference window; do not annualize this sum a second time.
  const requiredPayrollTotal = revenueBase * FATOR_R_MINIMO;

  return round2(Math.max(
    salarioMinimo,
    requiredPayrollTotal - previousPayroll - previousCpp,
  ));
}

/**
 * Rebuilds the monthly automatic pró-labore history in chronological order.
 *
 * Values in plMap are a derived cache, not source-of-truth payroll inputs.
 * Only explicit manual entries and accounting references are locked.
 */
export function calculateProLaboreMap(transactions, fixedMap = {}, options = {}) {
  const keys = new Set();

  for (const transaction of Array.isArray(transactions) ? transactions : []) {
    if (transaction?.tipo !== 'receita' || !transaction?.data) continue;
    const date = validDate(String(transaction.data).slice(0, 10));
    if (!date) continue;
    keys.add(monthKey(date.getFullYear(), date.getMonth()));
  }

  for (const key of Object.keys(fixedMap || {})) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) keys.add(key);
  }

  const result = {};
  for (const key of [...keys].sort()) {
    if (Object.prototype.hasOwnProperty.call(fixedMap || {}, key)
      && Number.isFinite(Number(fixedMap[key]))) {
      result[key] = Math.max(0, clampNumber(fixedMap[key]));
      continue;
    }

    const [year, month] = key.split('-').map(Number);
    result[key] = calcRecommendedPL(
      transactions,
      result,
      year,
      month - 1,
      options,
    );
  }

  return result;
}

export function calcINSS(proLabore, options = {}) {
  const year = Number(options.year) || 2026;
  const ceiling = getINSSCeilingReference(year, options.inssCeiling);
  const base = Math.min(
    Math.max(0, clampNumber(proLabore)),
    ceiling.value,
  );

  return round2(base * INSS_PROLABORE_ALIQUOTA);
}

export function calcIRRF(proLabore, options = {}) {
  const year = Number(options.year) || 2026;
  const ceiling = getINSSCeilingReference(year, options.inssCeiling);
  const rendimento = Math.max(0, clampNumber(proLabore));
  const inss = Math.min(
    Math.max(0, clampNumber(options.inss ?? calcINSS(rendimento, { year, inssCeiling: options.inssCeiling }))),
    ceiling.value * INSS_PROLABORE_ALIQUOTA,
  );
  const dependentes = Math.max(0, Math.floor(clampNumber(options.dependentes, 0)));
  const pensao = Math.max(0, clampNumber(options.pensao, 0));
  const deducoesLegais =
    inss +
    dependentes * IRRF_DEDUCAO_DEPENDENTE_2026 +
    pensao;
  const deducao = Math.max(deducoesLegais, IRRF_DESCONTO_SIMPLIFICADO_2026);
  const base = Math.max(0, rendimento - deducao);

  const faixa =
    IRRF_2026.find((item) => base <= item.limite) ||
    IRRF_2026[IRRF_2026.length - 1];

  const impostoNormal = Math.max(
    0,
    base * faixa.aliquota - faixa.deducao,
  );

  let reducao = 0;
  if (rendimento <= 5000) {
    reducao = impostoNormal;
  } else if (rendimento <= 7350) {
    reducao = Math.max(0, 978.62 - 0.133145 * rendimento);
  }

  const imposto = Math.max(0, impostoNormal - reducao);

  return {
    valor: round2(imposto),
    base: round2(base),
    inss: round2(inss),
    deducao: round2(deducao),
    impostoNormal: round2(impostoNormal),
    reducao: round2(Math.min(reducao, impostoNormal)),
    dependentes,
    referenceYear: 2026,
    provisional: year >= 2027 || ceiling.provisional,
    inssCeilingReferenceYear: ceiling.referenceYear,
  };
}

export function round2(value) {
  return Math.round(
    (clampNumber(value) + Number.EPSILON) * 100,
  ) / 100;
}
