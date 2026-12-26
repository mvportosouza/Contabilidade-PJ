function parseTransactionDate(value) {
  if (!value) return null;
  const raw = String(value);
  const date = /^\\d{4}-\\d{2}-\\d{2}$/.test(raw)
    ? new Date(`${raw}T12:00:00`)
    : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function filterLaunchTransactions(
  transactions,
  { period = "mes", kind = "todos", search = "", month, year } = {},
) {
  const source = Array.isArray(transactions) ? transactions : [];
  const selectedYear = Number(year);
  const selectedMonth = Number(month);

  const withinPeriod = source.filter(transaction => {
    if (period === "todos") return true;
    const date = parseTransactionDate(transaction?.data);
    if (!date || date.getFullYear() !== selectedYear) return false;
    return period === "ano" || date.getMonth() === selectedMonth;
  });

  const query = String(search || "").toLowerCase();
  return withinPeriod.filter(transaction => {
    const matchesKind = kind === "todos"
      || (kind === "distribuicao"
        ? transaction?.tipo === "distribuicao"
        : transaction?.tipo === kind);
    const searchable = `${transaction?.nome || ""} ${transaction?.especialidade || ""} ${transaction?.descricao || ""} ${transaction?.categoria || ""} ${transaction?.data || ""}`.toLowerCase();
    return matchesKind && searchable.includes(query);
  });
}
