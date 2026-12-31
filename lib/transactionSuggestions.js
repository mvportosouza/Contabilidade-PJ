import { calcINSS, calcIRRF, calcRecommendedPL, calcTributacao } from "./taxes";
import { calculateCompetenceDarf } from "./payables";

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function parseDateOnly(value) {
  const match = String(value || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { year, month: month - 1, day, key: `${match[1]}-${match[2]}`, iso: `${match[1]}-${match[2]}-${match[3]}` };
}

function previousMonth(date) {
  const previous = new Date(date.year, date.month - 1, 1);
  return {
    year: previous.getFullYear(),
    month: previous.getMonth(),
    key: `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}`,
  };
}

export function getFixedExpenseObservation(categoria, data, explicitCompetence = "") {
  const date = parseDateOnly(data);
  if (!date) return null;

  const normalizedCategory = String(categoria || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const isDAS = normalizedCategory === "das";
  const isFixedCategory = isDAS
    || normalizedCategory.includes("darf")
    || normalizedCategory === "contabilidade"
    || normalizedCategory.startsWith("contabilidade ");
  if (!isFixedCategory) return null;

  const match = isDAS && String(explicitCompetence || "").match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  const competence = match
    ? { year: Number(match[1]), month: Number(match[2]) - 1 }
    : previousMonth(date);
  return `Referente ao mês de ${MONTHS[competence.month]} ${competence.year}`;
}

function monthRevenue(transactions, year, month) {
  return (Array.isArray(transactions) ? transactions : [])
    .filter(tx => tx?.tipo === "receita" && parseDateOnly(tx.data)?.key === `${year}-${String(month + 1).padStart(2, "0")}`)
    .reduce((sum, tx) => sum + Math.max(0, Number(tx.valor) || 0), 0);
}

function normalizeCategory(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isProLaboreCategory(value) {
  const normalized = normalizeCategory(value);
  return normalized.includes("pro-labore") || normalized.includes("prolabore");
}

function monthProLaboreTotal(transactions, year, month) {
  const key = `${year}-${String(month + 1).padStart(2, "0")}`;
  const total = (Array.isArray(transactions) ? transactions : [])
    .filter(tx =>
      tx?.tipo === "despesa"
      && isProLaboreCategory(tx?.categoria)
      && parseDateOnly(tx?.data)?.key === key
    )
    .reduce((sum, tx) => sum + Math.max(0, Number(tx.valor) || 0), 0);
  return roundMoney(total);
}

export function getMonthlyProLaboreProgress({
  transactions = [],
  year,
  month,
  targetAmount = 0,
} = {}) {
  const target = roundMoney(targetAmount);
  const alreadyLaunchedAmount = monthProLaboreTotal(transactions, year, month);
  const remainingAmount = roundMoney(Math.max(0, target - alreadyLaunchedAmount));
  const progressPercent = target > 0
    ? Math.min(100, (alreadyLaunchedAmount / target) * 100)
    : 0;

  return {
    targetAmount: target,
    alreadyLaunchedAmount,
    remainingAmount,
    progressPercent,
  };
}

function formatMoneyHint(value) {
  return (Number(value) || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function roundMoney(value) {
  return Math.round((Math.max(0, Number(value) || 0) + Number.EPSILON) * 100) / 100;
}

function currentLocalDateKey() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function retainedResultSuggestion(transactions, selectedDate, asOfDate) {
  const selected = parseDateOnly(selectedDate);
  const actualToday = parseDateOnly(asOfDate || currentLocalDateKey());
  if (!selected || !actualToday) return { amount: 0, cutoff: null };

  const cutoff = selected.iso <= actualToday.iso ? selected.iso : actualToday.iso;
  let revenue = 0;
  let expenses = 0;
  let distributions = 0;

  for (const tx of Array.isArray(transactions) ? transactions : []) {
    const txDate = parseDateOnly(tx?.data);
    if (!txDate || txDate.iso > cutoff) continue;
    const amount = Math.max(0, Number(tx.valor) || 0);
    if (tx.tipo === "receita") revenue += amount;
    else if (tx.tipo === "despesa") expenses += amount;
    else if (tx.tipo === "distribuicao") distributions += amount;
  }

  return {
    amount: roundMoney(revenue - expenses - distributions),
    cutoff,
    revenue: roundMoney(revenue),
    expenses: roundMoney(expenses),
    distributions: roundMoney(distributions),
  };
}

/**
 * Returns an editable starting value for a new transaction.
 * Existing transactions are never recalculated by this helper.
 */
export function getLaunchSuggestion({
  tipo,
  categoria = "",
  data,
  transactions = [],
  effectivePlMap = {},
  plManualMap = {},
  accountingPlMap = {},
  taxOptions = {},
  asOfDate,
} = {}) {
  const date = parseDateOnly(data);
  if (!date) return null;

  const normalizedCategory = String(categoria || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (tipo === "despesa") {
    const isDAS = normalizedCategory === "das";
    const isDARF = normalizedCategory.includes("darf");
    const isProLabore = isProLaboreCategory(categoria);

    if (isDAS || isDARF) {
      const competence = previousMonth(date);
      const label = `${MONTHS[competence.month]} ${competence.year}`;
      const revenue = monthRevenue(transactions, competence.year, competence.month);
      let amount = 0;
      let hint = "";

      if (isDAS) {
        const taxation = calcTributacao(
          transactions,
          effectivePlMap || {},
          competence.year,
          competence.month,
          revenue,
          taxOptions,
        );
        amount = roundMoney(taxation?.das);
        hint = `Estimativa do DAS calculada sobre a receita e a tributação de ${label}. O valor permanece editável.`;
      } else {
        const payrollTaxes = calculateCompetenceDarf({
          transactions,
          year: competence.year,
          month: competence.month,
          effectivePlMap,
          plManualMap,
          accountingPlMap,
          calcRecommendedPL,
          calcINSS,
          calcIRRF,
          taxOptions,
        });
        amount = roundMoney(payrollTaxes?.total);
        hint = `Estimativa do DARF (INSS + IRRF PF) calculada sobre o pró-labore de ${label}. O valor permanece editável.`;
      }

      return {
        kind: isDAS ? "das" : "darf",
        amount,
        competenceKey: competence.key,
        description: `Referente ao mês de ${label}`,
        hint,
      };
    }

    if (isProLabore) {
      const key = date.key;
      const hasManual = Object.prototype.hasOwnProperty.call(plManualMap || {}, key);
      const hasAccounting = Object.prototype.hasOwnProperty.call(accountingPlMap || {}, key);
      // Recalculate the current competence with the same inputs as the
      // dashboard. effectivePlMap[key] may be a stale cascadePL snapshot
      // created with an earlier taxOptions state; it is not a manual value.
      const automatic = calcRecommendedPL(
        transactions,
        effectivePlMap || {},
        date.year,
        date.month,
        taxOptions,
      );
      const targetAmount = roundMoney(
        hasManual ? plManualMap[key] : hasAccounting ? accountingPlMap[key] : automatic,
      );
      const progress = getMonthlyProLaboreProgress({
        transactions,
        year: date.year,
        month: date.month,
        targetAmount,
      });
      const alreadyLaunchedAmount = progress.alreadyLaunchedAmount;
      const amount = progress.remainingAmount;
      const label = `${MONTHS[date.month]} ${date.year}`;
      const hint = alreadyLaunchedAmount > 0
        ? `Meta mensal de R$ ${formatMoneyHint(targetAmount)} para ${label}; já lançado no mês: R$ ${formatMoneyHint(alreadyLaunchedAmount)}. Saldo restante sugerido: R$ ${formatMoneyHint(amount)}. A sugestão considera somente a diferença restante.`
        : `Sugestão do pró-labore da competência do próprio mês (${label}), usado no cálculo do Fator R e transferido dentro desse mês. Você pode editar o valor antes de salvar.`;
      return {
        kind: "pro-labore",
        amount,
        targetAmount,
        alreadyLaunchedAmount,
        competenceKey: key,
        description: `Pró-labore referente a ${label}`,
        hint,
      };
    }
  }

  if (tipo === "distribuicao") {
    const retained = retainedResultSuggestion(transactions, date.iso, asOfDate);
    const cutoffLabel = retained.cutoff
      ? retained.cutoff.split("-").reverse().join("/")
      : date.iso.split("-").reverse().join("/");
    return {
      kind: "distribuicao",
      amount: retained.amount,
      description: "Distribuição de lucros",
      hint: `Sugestão pelo resultado retido nos lançamentos até ${cutoffLabel}: receitas menos despesas e distribuições já registradas. Não representa saldo bancário nem substitui a confirmação do lucro contábil disponível.`,
      retainedResult: retained,
    };
  }

  return null;
}
