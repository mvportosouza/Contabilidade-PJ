import { describe, expect, it } from 'vitest'
import { filterLaunchTransactions } from '../../lib/transactionFilters'

const transactions = [
  { id: 'dec-income', tipo: 'receita', nome: 'Clinica Selecionada', especialidade: 'Endodontia', descricao: '', categoria: '', data: '2026-12-26' },
  { id: 'nov-expense', tipo: 'despesa', nome: 'Conta Bancária', especialidade: '', descricao: 'Cesta conta Bradesco', categoria: 'Conta Bancária', data: '2026-11-15' },
  { id: 'last-year', tipo: 'receita', nome: 'Clinica Antiga', especialidade: 'Ortodontia', descricao: '', categoria: '', data: '2025-12-10' },
]

describe('filtros dos lançamentos', () => {
  it('mantém somente o mês e ano selecionados no modo padrão', () => {
    const result = filterLaunchTransactions(transactions, {
      period: 'mes', kind: 'todos', search: '', month: 11, year: 2026,
    })
    expect(result.map(item => item.id)).toEqual(['dec-income'])
  })

  it('mostra todo o histórico quando Todos os períodos está selecionado', () => {
    const result = filterLaunchTransactions(transactions, {
      period: 'todos', kind: 'todos', search: '', month: 11, year: 2026,
    })
    expect(result).toEqual(transactions)
  })

  it('combina a pesquisa com o período e o tipo selecionados', () => {
    const result = filterLaunchTransactions(transactions, {
      period: 'todos', kind: 'todos', search: 'clinica selecionada', month: 11, year: 2026,
    })
    expect(result.map(item => item.id)).toEqual(['dec-income'])
  })

  it('combina pesquisa, ano e tipo sem incluir registros fora do filtro', () => {
    const result = filterLaunchTransactions(transactions, {
      period: 'ano', kind: 'despesa', search: 'conta', month: 11, year: 2026,
    })
    expect(result.map(item => item.id)).toEqual(['nov-expense'])
  })

  it('não cria registros quando a pesquisa não encontra resultados', () => {
    expect(filterLaunchTransactions(transactions, {
      period: 'todos', kind: 'todos', search: 'clinica inexistente', month: 11, year: 2026,
    })).toEqual([])
  })
})
