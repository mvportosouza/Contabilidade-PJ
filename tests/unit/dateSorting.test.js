import { describe, expect, it } from 'vitest'
import { sortByPaymentDate } from '../../lib/dateSorting'

describe('ordenação de despesas pela data de pagamento', () => {
  it('exibe primeiro as datas mais recentes sem alterar a lista original', () => {
    const items = [
      { id: 'jul', data: '2026-07-02' },
      { id: 'dez', data: '2026-12-10' },
      { id: 'nov', data: '2026-11-10' },
      { id: 'jan', data: '2026-01-05' },
    ]

    const sorted = sortByPaymentDate(items)

    expect(sorted.map(item => item.id)).toEqual(['dez', 'nov', 'jul', 'jan'])
    expect(items.map(item => item.id)).toEqual(['jul', 'dez', 'nov', 'jan'])
  })

  it('mantém a ordem de cadastro em datas iguais e coloca datas inválidas no fim', () => {
    const items = [
      { id: 'first', data: '2026-05-10' },
      { id: 'invalid', data: '' },
      { id: 'second', data: '2026-05-10' },
    ]

    expect(sortByPaymentDate(items).map(item => item.id)).toEqual(['first', 'second', 'invalid'])
  })

  it('aceita uma lista vazia ou valor inválido', () => {
    expect(sortByPaymentDate([])).toEqual([])
    expect(sortByPaymentDate(null)).toEqual([])
  })
})
