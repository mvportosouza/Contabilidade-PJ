import { describe, expect, it } from 'vitest'
import {
  getAnnualStatistics,
  getAnnualExpenseComposition,
  getQuarterlyManagementDre,
} from '../../lib/statistics'

describe('estatísticas anuais', () => {
  const calcIRRF = () => ({ valor: 10 })
  const calcTributacao = () => ({ das: 60 })

  it('separa DAS das demais despesas e mantém as estatísticas originais', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20', categoria: 'Aluguel' },
      { tipo: 'despesa', valor: 60, data: '2026-01-25', categoria: 'DAS' },
      { tipo: 'despesa', valor: 30, data: '2026-01-26', nome: ' das ' },
      { tipo: 'despesa', valor: 20, data: '2026-01-27', categoria: 'DÁS' },
    ], {}, {}, 2026, calcIRRF, calcTributacao)

    expect(rows).toHaveLength(12)
    expect(rows[0].despesa).toBe(360)
    expect(rows[0].despesaExcetoDAS).toBe(250)
    expect(rows[0].despesaOperacional).toBe(250)
    expect(rows[0].despesasPorCategoria).toEqual({ Aluguel: 250 })
    expect(rows[0].resultadoDRE).toBe(690)
    expect(rows[1].ativo).toBe(false)
  })

  it('deduz o pró-labore bruto uma única vez e não soma retenções de INSS/IRRF como novas despesas', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20', categoria: 'Aluguel' },
      { tipo: 'despesa', valor: 60, data: '2026-01-21', categoria: 'DAS' },
      { tipo: 'despesa', valor: 450, data: '2026-01-22', categoria: 'Pró-labore' },
      { tipo: 'despesa', valor: 55, data: '2026-01-23', categoria: 'INSS' },
      { tipo: 'despesa', valor: 10, data: '2026-01-24', categoria: 'IRRF PF' },
      { tipo: 'despesa', valor: 65, data: '2026-01-25', categoria: 'DARF', nome: 'DARF (INSS + IRRF PF)' },
    ], { '2026-01': 500 }, {}, 2026, calcIRRF, calcTributacao)

    expect(rows[0].despesa).toBe(890)
    expect(rows[0].despesaOperacional).toBe(250)
    expect(rows[0].proLaboreLancado).toBe(450)
    expect(rows[0].proLaboreDRE).toBe(500)
    expect(rows[0].despesaDRE).toBe(750)
    expect(rows[0].despesasPorCategoria).toEqual({ Aluguel: 250 })
    expect(rows[0].resultadoDRE).toBe(190)
  })

  it('separa distribuição de lucros das despesas e mantém 12 meses', () => {
    const txs = [
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20' },
      { tipo: 'distribuicao', valor: 100, data: '2026-01-25' },
      { tipo: 'receita', valor: 2000, data: '2026-02-10' },
    ]
    const rows = getAnnualStatistics(txs, { '2026-01': 500 }, {}, 2026, calcIRRF, calcTributacao)
    expect(rows).toHaveLength(12)
    expect(rows[0].receita).toBe(1000)
    expect(rows[0].despesa).toBe(250)
    expect(rows[0].distribuicao).toBe(100)
    expect(rows[0].lucro).toBe(750)
    expect(rows[0].impostos).toBe(10 + 60 + 55)
    expect(rows[1].receita).toBe(2000)
    expect(rows[2].ativo).toBe(false)
  })

  it('usa o mapa de pró-labore quando não existe lançamento específico', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 100, data: '2026-01-20', categoria: 'Material odontológico' },
    ], { '2026-01': 400 }, {}, 2026, calcIRRF, calcTributacao)

    expect(rows[0].proLaboreLancado).toBe(0)
    expect(rows[0].proLaboreDRE).toBe(400)
    expect(rows[0].despesaDRE).toBe(500)
    expect(rows[0].resultadoDRE).toBe(440)
  })


  it('calcula custos sobre receita, margem gerencial e carga tributária estimada', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20', categoria: 'Aluguel' },
    ], { '2026-01': 500 }, {}, 2026, calcIRRF, calcTributacao)

    expect(rows[0].custosOperacionaisSobreReceita).toBe(25)
    expect(rows[0].margemGerencial).toBe(19)
    expect(rows[0].cargaTributariaSobreReceita).toBe(12.5)
    expect(rows[1].custosOperacionaisSobreReceita).toBe(0)
    expect(rows[1].margemGerencial).toBe(0)
    expect(rows[1].cargaTributariaSobreReceita).toBe(0)
  })

  it('agrupa lançamentos legados Conta e Conta Bancária na mesma categoria da DRE e dos gráficos', () => {
    const rows = getAnnualStatistics([
      { tipo: 'despesa', valor: 168.50, data: '2026-12-15', nome: 'Conta', categoria: 'Conta' },
      { tipo: 'despesa', valor: 195, data: '2026-12-16', nome: 'Conta Bancária', categoria: 'Conta Bancária' },
    ], {}, {}, 2026, calcIRRF, calcTributacao)

    expect(rows[11].despesasPorCategoria).toEqual({ 'Conta Bancária': 363.50 })
    const composition = getAnnualExpenseComposition(rows)
    expect(composition).toEqual([{ categoria: 'Conta Bancária', valor: 363.50 }])

    const dre = getQuarterlyManagementDre(rows)
    expect(dre.rows.filter(row => row.key.startsWith('expense-category-')).map(row => row.label)).toEqual([
      '(-) Conta Bancária',
    ])
  })

  it('consolida composição de custos por categoria e agrupa categorias excedentes', () => {
    const composition = getAnnualExpenseComposition([
      { despesasPorCategoria: { Aluguel: 300, Materiais: 200, Contabilidade: 100 } },
      { despesasPorCategoria: { Aluguel: 50, Materiais: 30, Energia: 20 } },
    ], 3)

    expect(composition).toEqual([
      { categoria: 'Aluguel', valor: 350 },
      { categoria: 'Materiais', valor: 230 },
      { categoria: 'Outras categorias', valor: 120 },
    ])
  })

  it('monta os quatro trimestres e o total anual com categorias detalhadas', () => {
    const rows = getAnnualStatistics([
      { tipo: 'receita', valor: 1000, data: '2026-01-10' },
      { tipo: 'despesa', valor: 250, data: '2026-01-20', categoria: 'Aluguel' },
      { tipo: 'despesa', valor: 150, data: '2026-02-20', categoria: 'Material odontológico' },
    ], { '2026-01': 500 }, {}, 2026, calcIRRF, (txs, map, year, monthIndex, receita) => ({ das: receita > 0 ? 60 : 0 }))
    const dre = getQuarterlyManagementDre(rows)

    expect(dre.periods.map(period => period.label)).toEqual([
      '1 TRI (JAN-MAR)',
      '2 TRI (ABR-JUN)',
      '3 TRI (JUL-SET)',
      '4 TRI (OUT-DEZ)',
      'TOTAL ANO',
    ])
    expect(dre.rows.find(row => row.key === 'expense-category-aluguel').values).toEqual([250, 0, 0, 0, 250])
    expect(dre.rows.find(row => row.key === 'expense-category-materialodontologico').values).toEqual([150, 0, 0, 0, 150])
    expect(dre.rows.find(row => row.key === 'pro-labore').values).toEqual([500, 0, 0, 0, 500])
    expect(dre.rows.find(row => row.key === 'managerial-result').values).toEqual([40, 0, 0, 0, 40])
  })
})
