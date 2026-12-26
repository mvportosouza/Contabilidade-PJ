export function sortByPaymentDate(items) {
  const source = Array.isArray(items) ? items : []
  return source
    .map((item, index) => ({
      item,
      index,
      paymentDate: /^\d{4}-\d{2}-\d{2}$/.test(String(item?.data || ''))
        ? String(item.data)
        : '',
    }))
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || a.index - b.index)
    .map(entry => entry.item)
}
