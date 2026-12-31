import { calcTributacao } from "./taxes";

function previousCompetence(paymentMonth) {
  const [year, month] = String(paymentMonth || "").split("-").map(Number);
  if (!year || month < 1 || month > 12) return "";
  const previous = new Date(Date.UTC(year, month - 1, 1));
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  return String(previous.getUTCFullYear()) + "-" + String(previous.getUTCMonth() + 1).padStart(2, "0");
}

function isDASExpense(tx) {
  if (tx?.tipo !== "despesa") return false;
  return [tx.categoria, tx.nome].some(value => {
    const normalized = String(value || "")
      .trim()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase();
    return normalized === "DAS";
  });
}

const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/**
 * Deriva os pagamentos de DAS diretamente dos lançamentos de despesa.
 * A data define o mês de caixa. Quando informado, competencia identifica
 * a guia; registros antigos sem esse campo mantêm o fallback mês anterior.
 */
export function deriveDASPaidMapFromTransactions(
  transactions,
  savedPaidMap = {},
  effectivePlMap = {},
  options = {},
) {
  const txs = Array.isArray(transactions) ? transactions : [];
  const saved = savedPaidMap && typeof savedPaidMap === "object" && !Array.isArray(savedPaidMap)
    ? savedPaidMap
    : {};
  const groups = new Map();

  for (const tx of txs) {
    if (!isDASExpense(tx)) continue;
    const date = String(tx.data || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const paymentMonth = date.slice(0, 7);
    const explicitCompetence = String(tx.competencia || '');
    const guideKey = /^\\d{4}-(0[1-9]|1[0-2])$/.test(explicitCompetence)
      ? explicitCompetence
      : previousCompetence(paymentMonth);
    const amount = Math.max(0, Number(tx.valor) || 0);
    if (!guideKey || amount <= 0) continue;

    const groupKey = guideKey + "|" + paymentMonth;
    const current = groups.get(groupKey) || {
      guideKey,
      paymentMonth,
      principalPaidAmount: 0,
    };
    current.principalPaidAmount += amount;
    groups.set(groupKey, current);
  }

  const orderedGroups = [...groups.values()].sort((a, b) =>
    a.paymentMonth.localeCompare(b.paymentMonth) || a.guideKey.localeCompare(b.guideKey)
  );
  const derived = {};
  const guideOccurrences = new Map();

  for (const group of orderedGroups) {
    const [guideYear, guideMonthNumber] = group.guideKey.split("-").map(Number);
    const guideMonth = guideMonthNumber - 1;
    const guideRevenue = txs
      .filter(tx => tx?.tipo === "receita" && String(tx?.data || "").slice(0, 7) === group.guideKey)
      .reduce((total, tx) => total + Math.max(0, Number(tx.valor) || 0), 0);

    const taxation = calcTributacao(
      txs,
      effectivePlMap,
      guideYear,
      guideMonth,
      guideRevenue,
      { ...options, dasPaidMap: { ...saved, ...derived } },
    );

    const occurrence = guideOccurrences.get(group.guideKey) || 0;
    guideOccurrences.set(group.guideKey, occurrence + 1);
    const recordKey = occurrence === 0
      ? group.guideKey
      : group.guideKey + "#" + group.paymentMonth;

    derived[recordKey] = {
      principalPaidAmount: round2(group.principalPaidAmount),
      paid: true,
      status: "paid",
      paymentMonth: group.paymentMonth,
      cppPartilha: Math.max(0, Math.min(1, Number(taxation.cppPartilha) || 0)),
      anexo: taxation.anexo,
      faixa: taxation.faixa,
      aliquotaEfetiva: taxation.aliquota,
      source: "transaction",
    };
  }

  return { ...saved, ...derived };
}
