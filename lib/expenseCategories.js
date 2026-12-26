const ACCOUNT_CATEGORY = "Conta Bancária";

function categoryKey(value) {
  return String(value ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

/**
 * Unifica o nome legado "Conta" com a categoria canônica "Conta Bancária".
 * A comparação é exata após normalização, para não alterar descrições como
 * "Cesta conta Bradesco" nem outras categorias que apenas contenham a palavra.
 */
export function normalizeExpenseCategory(value) {
  if (categoryKey(value) === "conta") return ACCOUNT_CATEGORY;
  return value;
}

export function normalizeExpenseTransaction(transaction) {
  if (!transaction || typeof transaction !== "object" || Array.isArray(transaction) || transaction.tipo !== "despesa") {
    return transaction;
  }

  const categoria = normalizeExpenseCategory(transaction.categoria);
  const nome = normalizeExpenseCategory(transaction.nome);

  if (categoria === transaction.categoria && nome === transaction.nome) return transaction;
  return { ...transaction, categoria, nome };
}

export function normalizeExpenseFavorite(favorite) {
  if (!favorite || typeof favorite !== "object" || Array.isArray(favorite) || favorite.tipo !== "despesa") {
    return favorite;
  }

  const nome = normalizeExpenseCategory(favorite.nome);
  const categoria = normalizeExpenseCategory(favorite.categoria);

  if (nome === favorite.nome && categoria === favorite.categoria) return favorite;
  return { ...favorite, nome, categoria };
}
