/**
 * Motor de estatísticas mensais e anuais.
 * Mantém os cálculos fora do JSX; não define nem altera layout.
 */

import { normalizeExpenseCategory } from "./expenseCategories";

function number(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function dateOf(value) {
  if (!value) return null
  const d = new Date(String(value).slice(0, 10) + 'T12:00:00')
  return Number.isNaN(d.getTime()) ? null : d
}

function monthKey(year, monthIndex) {
  return String(year) + '-' + String(monthIndex + 1).padStart(2, '0')
}

function normalizedLabel(value) {
  return String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function isDASExpense(transaction) {
  if (transaction?.tipo !== 'despesa') return false
  return [transaction.categoria, transaction.nome].some(value => normalizedLabel(value) === 'das')
}

function isProLaboreExpense(transaction) {
  if (transaction?.tipo !== 'despesa') return false
  return [transaction.categoria, transaction.nome].some(value => normalizedLabel(value).includes('prolabore'))
}

function isProLaboreWithholdingExpense(transaction) {
  if (transaction?.tipo !== 'despesa') return false
  return [transaction.categoria, transaction.nome].some(value => {
    const normalized = normalizedLabel(value)
    return normalized === 'inss' || normalized.startsWith('irrf') || (normalized.includes('inss') && normalized.includes('irrf'))
  })
}

function expenseCategory(transaction) {
  const category = normalizeExpenseCategory(String(transaction?.categoria || '').trim())
  if (category) return category
  const name = normalizeExpenseCategory(String(transaction?.nome || '').trim())
  return name || 'Sem categoria'
}

function monthlyAmount(transactions, year, monthIndex, predicate) {
  return (Array.isArray(transactions) ? transactions : [])
    .filter(t => {
      const d = dateOf(t?.data)
      return d && d.getMonth() === monthIndex && d.getFullYear() === Number(year) && predicate(t)
    })
    .reduce((s, t) => s + Math.max(0, number(t.valor)), 0)
}

function monthlyExpenseCategoryTotals(transactions, year, monthIndex) {
  const totals = {}
  for (const transaction of Array.isArray(transactions) ? transactions : []) {
    const d = dateOf(transaction?.data)
    if (!d || d.getMonth() !== monthIndex || d.getFullYear() !== Number(year)) continue
    if (transaction?.tipo !== 'despesa' || isDASExpense(transaction) || isProLaboreExpense(transaction) || isProLaboreWithholdingExpense(transaction)) continue
    const category = expenseCategory(transaction)
    totals[category] = (totals[category] || 0) + Math.max(0, number(transaction.valor))
  }
  return totals
}

export function getMonthlyStatistics(transactions) {
  const valid = Array.isArray(transactions) ? transactions : []
  const receitas = valid.filter(t => t?.tipo === 'receita')
  const despesas = valid.filter(t => t?.tipo === 'despesa')
  const distribuicoes = valid.filter(t => t?.tipo === 'distribuicao')

  const receitaTotal = receitas.reduce((s, t) => s + Math.max(0, number(t.valor)), 0)
  const despesaTotal = despesas.reduce((s, t) => s + Math.max(0, number(t.valor)), 0)
  const distribuicaoTotal = distribuicoes.reduce((s, t) => s + Math.max(0, number(t.valor)), 0)

  const porEspecialidade = {
    Endodontia: receitas.filter(t => t.especialidade === 'Endodontia').reduce((s,t)=>s+Math.max(0,number(t.valor)),0),
    Ortodontia: receitas.filter(t => t.especialidade === 'Ortodontia').reduce((s,t)=>s+Math.max(0,number(t.valor)),0),
    Outros: receitas.filter(t => !t.especialidade).reduce((s,t)=>s+Math.max(0,number(t.valor)),0),
  }

  return {
    receitas,
    despesas,
    distribuicoes,
    receitaTotal,
    despesaTotal,
    distribuicaoTotal,
    resultado: receitaTotal - despesaTotal,
    quantidadeReceitas: receitas.length,
    quantidadeDespesas: despesas.length,
    quantidadeDistribuicoes: distribuicoes.length,
    ticketMedio: receitas.length ? receitaTotal / receitas.length : 0,
    porEspecialidade,
  }
}

export function getAnnualStatistics(
  transactions,
  plMap,
  irrfMap,
  year,
  calcIRRF,
  calcTributacao,
  calcINSS,
  taxOptions = {},
) {
  const txs = Array.isArray(transactions) ? transactions : []
  const rows = Array.from({ length: 12 }, (_, i) => {
    const key = monthKey(year, i)
    const receita = monthlyAmount(txs, year, i, t => t?.tipo === 'receita')
    const despesa = monthlyAmount(txs, year, i, t => t?.tipo === 'despesa')
    const despesaExcetoDAS = monthlyAmount(txs, year, i, t => t?.tipo === 'despesa' && !isDASExpense(t))
    const despesaOperacional = monthlyAmount(
      txs,
      year,
      i,
      t => t?.tipo === 'despesa' && !isDASExpense(t) && !isProLaboreExpense(t) && !isProLaboreWithholdingExpense(t),
    )
    const proLaboreLancado = monthlyAmount(txs, year, i, isProLaboreExpense)
    const distribuicao = monthlyAmount(txs, year, i, t => t?.tipo === 'distribuicao')
    const pl = Math.max(0, number(plMap?.[key]))
    const proLaboreDRE = pl > 0 ? pl : proLaboreLancado
    const despesasPorCategoria = monthlyExpenseCategoryTotals(txs, year, i)
    const inss = typeof calcINSS === 'function' ? Math.max(0, number(calcINSS(pl, { year }))) : pl * 0.11
    const irrf = Object.prototype.hasOwnProperty.call(irrfMap || {}, key)
      ? Math.max(0, number(irrfMap[key]))
      : (typeof calcIRRF === 'function'
        ? Math.max(0, number(calcIRRF(pl, { inss, year }).valor))
        : 0)

    let das = 0
    if (typeof calcTributacao === 'function') {
      const taxation = calcTributacao(txs, plMap || {}, Number(year), i, receita, taxOptions)
      das = taxation?.das == null ? null : Math.max(0, number(taxation.das))
    }

    const lucro = receita - despesa
    const margem = receita > 0 ? (lucro / receita) * 100 : 0
    const despesaDRE = despesaOperacional + proLaboreDRE
    const resultadoDRE = das == null ? null : receita - das - despesaDRE
    const cargaTributaria = das == null ? null : das + inss + irrf

    return {
      mesIndex: i,
      key,
      mes: i,
      receita,
      despesa,
      despesaExcetoDAS,
      despesaOperacional,
      custosOperacionaisSobreReceita: receita > 0 ? (despesaOperacional / receita) * 100 : 0,
      margemGerencial: das == null ? null : receita > 0 ? (resultadoDRE / receita) * 100 : 0,
      cargaTributariaSobreReceita: receita > 0 ? (cargaTributaria / receita) * 100 : 0,
      despesasPorCategoria,
      proLaboreLancado,
      proLaboreDRE,
      despesaDRE,
      resultadoDRE,
      pl,
      inss,
      irrf,
      das,
      impostos: das == null ? null : das + inss + irrf,
      distribuicao,
      lucro,
      margem,
      mediaReceitaAcumulada: 0,
      isMelhor: false,
      isPior: false,
      ativo: receita > 0 || despesa > 0 || pl > 0 || proLaboreLancado > 0 || distribuicao > 0,
    }
  })

  let receitaAcumulada = 0
  let mesesComReceita = 0
  rows.forEach((row) => {
    if (row.receita > 0) {
      receitaAcumulada += row.receita
      mesesComReceita += 1
    }
    row.mediaReceitaAcumulada = mesesComReceita > 0
      ? receitaAcumulada / mesesComReceita
      : 0
  })

  const active = rows.filter(row => row.ativo)
  if (active.length) {
    const best = active.reduce((a, b) => b.lucro > a.lucro ? b : a)
    const worst = active.reduce((a, b) => b.lucro < a.lucro ? b : a)
    rows[best.mesIndex].isMelhor = true
    rows[worst.mesIndex].isPior = true
  }

  return rows
}

/**
 * Consolida a composição anual dos custos operacionais a partir das mesmas
 * categorias usadas pela DRE. Quando há muitas categorias, agrupa o excedente.
 */
export function getAnnualExpenseComposition(monthRows, limit = 8) {
  const totals = new Map()
  for (const row of Array.isArray(monthRows) ? monthRows : []) {
    for (const [rawCategory, rawValue] of Object.entries(row?.despesasPorCategoria || {})) {
      const category = normalizeExpenseCategory(rawCategory)
      totals.set(category, (totals.get(category) || 0) + Math.max(0, number(rawValue)))
    }
  }

  const sorted = [...totals.entries()]
    .map(([categoria, valor]) => ({ categoria, valor }))
    .filter(item => item.valor > 0)
    .sort((a, b) => b.valor - a.valor || a.categoria.localeCompare(b.categoria, 'pt-BR'))

  const safeLimit = Math.max(1, Math.floor(number(limit)) || 8)
  if (sorted.length <= safeLimit) return sorted

  const visible = sorted.slice(0, safeLimit - 1)
  const remaining = sorted.slice(safeLimit - 1)
  const otherTotal = remaining.reduce((sum, item) => sum + item.valor, 0)
  return [...visible, { categoria: 'Outras categorias', valor: otherTotal }]
}

/**
 * Constrói a mesma DRE trimestral para a interface e para o PDF.
 * O resultado é gerencial: os lançamentos ainda não distinguem automaticamente
 * custos diretos, despesas administrativas e despesas financeiras. Retenções de INSS/IRRF
 * associadas ao pró-labore são tratadas como obrigações, não como despesas adicionais.
 */
export function getQuarterlyManagementDre(monthRows) {
  const allRows = Array.isArray(monthRows) ? monthRows : []
  const quarterDefinitions = [
    { key: 'q1', label: '1 TRI (JAN-MAR)', start: 0, end: 3 },
    { key: 'q2', label: '2 TRI (ABR-JUN)', start: 3, end: 6 },
    { key: 'q3', label: '3 TRI (JUL-SET)', start: 6, end: 9 },
    { key: 'q4', label: '4 TRI (OUT-DEZ)', start: 9, end: 12 },
  ]
  const periods = quarterDefinitions.map(period => ({
    key: period.key,
    label: period.label,
    rows: allRows.slice(period.start, period.end),
  }))
  periods.push({ key: 'year', label: 'TOTAL ANO', rows: allRows })

  const sum = (periodRows, getter) => periodRows.reduce((total, row) => total + number(getter(row)), 0)
  const metricRow = (key, label, getter, kind) => ({
    key,
    label,
    kind: kind || 'normal',
    values: periods.map(period => period.rows.some(row => getter(row) === null)
      ? null
      : sum(period.rows, getter)),
  })
  const unavailableRow = (key, label, kind) => ({
    key,
    label,
    kind: kind || 'normal',
    unavailable: true,
    values: [],
  })
  const sectionRow = (key, label) => ({ key, label, section: true })

  const categoryTotals = new Map()
  allRows.forEach(row => {
    for (const [rawCategory, rawValue] of Object.entries(row?.despesasPorCategoria || {})) {
      const category = normalizeExpenseCategory(rawCategory)
      categoryTotals.set(category, (categoryTotals.get(category) || 0) + number(rawValue))
    }
  })
  const categories = [...categoryTotals.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category, 'pt-BR'))

  const rows = [
    metricRow('gross-revenue', 'Receita bruta de serviços', row => row?.receita),
    metricRow('das', '(-) DAS calculado - Simples Nacional', row => row?.das),
    metricRow('net-revenue', '(=) Receita líquida estimada após DAS', row => row?.das == null ? null : number(row?.receita) - number(row?.das), 'subtotal'),
    sectionRow('expense-categories', 'CUSTOS E DESPESAS REGISTRADOS POR CATEGORIA (EXCETO DAS E PRÓ-LABORE)'),
  ]

  categories.forEach(({ category }) => {
    rows.push(metricRow(
      'expense-category-' + normalizedLabel(category),
      '(-) ' + category,
      row => row?.despesasPorCategoria?.[category],
    ))
  })

  rows.push(
    metricRow('operating-expenses', 'Total de custos/despesas registrados', row => row?.despesaOperacional, 'subtotal'),
    metricRow('pro-labore', '(-) Pró-labore (despesa)', row => row?.proLaboreDRE),
    metricRow('total-expenses', '(=) Total de despesas + pró-labore', row => row?.despesaDRE, 'subtotal'),
    metricRow('managerial-result', '(=) Resultado gerencial após DAS e despesas', row => row?.resultadoDRE, 'total'),
    sectionRow('complementary', 'INFORMAÇÕES COMPLEMENTARES (NÃO DEDUZIDAS NOVAMENTE)'),
    metricRow('inss', 'INSS sobre pró-labore (informativo)', row => row?.inss),
    metricRow('irrf', 'IRRF PF sobre pró-labore (informativo)', row => row?.irrf),
    metricRow('distribution', 'Distribuição de lucros (não é despesa)', row => row?.distribuicao),
    sectionRow('unavailable', 'INDICADORES CONTÁBEIS NÃO DISPONÍVEIS'),
    unavailableRow('cost-expense-allocation', 'Separação entre custos diretos e despesas'),
    unavailableRow('gross-profit', 'Lucro bruto', 'subtotal'),
    unavailableRow('depreciation', 'Depreciação e amortização'),
    unavailableRow('ebitda', 'EBITDA', 'subtotal'),
    unavailableRow('ebit', 'EBIT', 'subtotal'),
    unavailableRow('financial-result', 'Resultado financeiro líquido'),
    unavailableRow('profit-taxes', 'Tributos sobre o lucro fora do DAS'),
    unavailableRow('accounting-net-income', 'Lucro líquido contábil', 'total'),
    unavailableRow('loans', 'Empréstimos e financiamentos (saldo)'),
    unavailableRow('cash', 'Caixa e aplicações (saldo trimestral)'),
  )

  return {
    periods: periods.map(({ key, label }) => ({ key, label })),
    rows,
  }
}
