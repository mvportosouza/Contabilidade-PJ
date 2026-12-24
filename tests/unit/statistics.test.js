import { describe, expect, it } from 'vitest'
import { getAnnualStatistics } from '../../lib/statistics'

describe('estatísticas anuais', () => {
  const txs = [
    {tipo:'receita', valor:1000, data:'2026-01-10'},
    {tipo:'despesa', valor:250, data:'2026-01-20'},
    {tipo:'distribuicao', valor:100, data:'2026-01-25'},
    {tipo:'receita', valor:2000, data:'2026-02-10'},
  ]
  const calcIRRF = () => ({valor: 10})
  const calcTributacao = () => ({das: 60})

  it('separa pagamentos de DAS das demais despesas para evitar dupla dedução na DRE trimestral', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20', categoria: 'Aluguel' },
      { tipo: 'despesa', valor: 60, data: '2026-01-25', categoria: 'DAS' },
      { tipo: 'despesa', valor: 30, data: '2026-01-26', nome: ' das ' },
      { tipo: 'despesa', valor: 20, data: '2026-01-27', categoria: 'DÁS' },
    ], {}, {}, 2026, calcIRRF, calcTributacao)

    expect(rows[0].despesa).toBe(360)
    expect(rows[0].despesaExcetoDAS).toBe(250)
  })

  it('separa distribuição de lucros das despesas e mantém 12 meses', () => {
    const rows = getAnnualStatistics(txs, {'2026-01':500}, {}, 2026, calcIRRF, calcTributacao)
    expect(rows).toHaveLength(12)
    expect(rows[0].receita).toBe(1000)
    expect(rows[0].despesa).toBe(250)
    expect(rows[0].distribuicao).toBe(100)
    expect(rows[0].lucro).toBe(750)
    expect(rows[0].impostos).toBe(10 + 60 + 55)
    expect(rows[1].receita).toBe(2000)
    expect(rows[2].ativo).toBe(false)
  })
})
