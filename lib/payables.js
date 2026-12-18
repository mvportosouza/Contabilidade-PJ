const MONTH_NAMES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function normalizeReferenceText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isPaymentForCompetence(transaction, {
  competenceYear,
  competenceMonthName,
  cashYear,
  cashMonth,
}) {
  if (transaction?.tipo !== "despesa" || !transaction?.data) return false;

  const date = new Date(String(transaction.data).slice(0, 10) + "T12:00:00");
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== Number(cashYear) ||
    date.getMonth() !== Number(cashMonth)
  ) return false;

  const description = normalizeReferenceText(transaction.descricao);
  if (!/(referente|ref\.?)/.test(description)) return false;

  const monthName = normalizeReferenceText(competenceMonthName);
  const monthPattern = new RegExp("(?:^|[^a-z])" + monthName + "(?:$|[^a-z])");
  if (!monthPattern.test(description)) return false;

  const yearMatch = description.match(/\b(20\d{2})\b/);
  return !yearMatch || Number(yearMatch[1]) === Number(competenceYear);
}

/**
 * Uses explicit financial expenses recorded in the cash month as the source
 * of truth for the DARF that settles the previous competence.
 *
 * A combined DARF transaction has priority. Otherwise separate INSS and IRRF
 * transactions are summed. Returns null when there is no explicit matching
 * payment, allowing the caller to use its calculated fallback.
 */
export function getRecordedDarfPayment(transactions, reference) {
  const matches = (Array.isArray(transactions) ? transactions : [])
    .filter(tx => isPaymentForCompetence(tx, reference))
    .map(tx => {
      const category = normalizeReferenceText(tx.categoria || tx.nome)
        .replace(/[^a-z]/g, "");
      return {
        category,
        amount: Math.max(0, Number(tx.valor) || 0),
      };
    })
    .filter(tx => tx.amount > 0);

  const combinedDarf = matches.filter(tx => tx.category.includes("darf"));
  const selected = combinedDarf.length
    ? combinedDarf
    : matches.filter(tx => ["inss", "irrf", "impostoderenda"].includes(tx.category));

  if (!selected.length) return null;
  return Math.round((selected.reduce((sum, tx) => sum + tx.amount, 0) + Number.EPSILON) * 100) / 100;
}
