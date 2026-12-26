import { describe, expect, it } from 'vitest'
import {
  normalizeExpenseCategory,
  normalizeExpenseTransaction,
  normalizeExpenseFavorite,
} from '../../lib/expenseCategories'

describe('categoria canônica Conta Bancária', () => {
  it('converte somente o rótulo legado exato Conta', () => {
    expect(normalizeExpenseCategory('Conta')).toBe('Conta Bancária')
    expect(normalizeExpenseCategory(' conta ')).toBe('Conta Bancária')
    expect(normalizeExpenseCategory('CONTA')).toBe('Conta Bancária')
    expect(normalizeExpenseCategory('Conta Bancária')).toBe('Conta Bancária')
    expect(normalizeExpenseCategory('Cesta conta Bradesco')).toBe('Cesta conta Bradesco')
    expect(normalizeExpenseCategory('Contabilidade')).toBe('Contabilidade')
  })

  it('normaliza despesas sem modificar descrição, valor, data ou identificador', () => {
    const transaction = {
      id: 'expense-1',
      tipo: 'despesa',
      nome: 'Conta',
      categoria: ' Conta ',
      descricao: 'Cesta conta Bradesco',
      valor: 168.5,
      data: '2026-12-15',
    }

    expect(normalizeExpenseTransaction(transaction)).toEqual({
      ...transaction,
      nome: 'Conta Bancária',
      categoria: 'Conta Bancária',
    })
    expect(transaction.categoria).toBe(' Conta ')
  })

  it('não modifica receitas nem texto livre que apenas contenha a palavra conta', () => {
    const income = { id: 'income-1', tipo: 'receita', nome: 'Conta', categoria: 'Conta' }
    expect(normalizeExpenseTransaction(income)).toBe(income)

    const transaction = {
      id: 'expense-2',
      tipo: 'despesa',
      nome: 'Cesta conta Bradesco',
      categoria: 'Conta Bancária',
      descricao: 'Conta',
    }
    expect(normalizeExpenseTransaction(transaction)).toBe(transaction)
  })

  it('normaliza favoritos de despesa e preserva favoritos de receita', () => {
    const expenseFavorite = { id: 'fav-1', tipo: 'despesa', nome: 'Conta', categoria: 'Conta' }
    expect(normalizeExpenseFavorite(expenseFavorite)).toEqual({
      ...expenseFavorite,
      nome: 'Conta Bancária',
      categoria: 'Conta Bancária',
    })

    const incomeFavorite = { id: 'fav-2', tipo: 'receita', nome: 'Conta', categoria: 'Conta' }
    expect(normalizeExpenseFavorite(incomeFavorite)).toBe(incomeFavorite)
  })
})
