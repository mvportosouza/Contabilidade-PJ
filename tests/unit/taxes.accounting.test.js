import { describe, expect, it } from 'vitest'
import {
  calcFatorR,
  calcRecommendedPL,
  calcTributacao,
  FATOR_R_MINIMO,
  SALARIO_MINIMO_2026,
} from '../../lib/taxes'

const receita = (data, valor, id = data) => ({
  id,
  tipo: 'receita',
  valor,
  data,
})

describe('Pró-labore — metodologia da contabilidade', () => {
  it('primeiro PA: Fator R usa FSPA/RPA sem anualizar a folha', () => {
    const txs = [receita('2026-04-15', 3500)]
    const pl = { '2026-04': 1621 }

    const result = calcFatorR(txs, pl, 2026, 3)

    expect(result.fs12).toBe(1621)
    expect(result.rbt12).toBe(42000)
    expect(result.fatorR).toBeCloseTo(1621 / 3500, 10)
    expect(result.fatorR).toBeGreaterThan(FATOR_R_MINIMO)
    expect(result.atingiu).toBe(true)
  })

  it('primeiro PA sem pró-labore: mantém fator R mínimo de 1%', () => {
    const txs = [receita('2026-04-15', 3500)]

    const result = calcFatorR(txs, {}, 2026, 3)

    expect(result.fatorR).toBe(0.01)
    expect(result.atingiu).toBe(false)
  })

  it('abril: respeita o salário mínimo de 2026', () => {
    const txs = [receita('2026-04-15', 3500)]
    expect(calcRecommendedPL(txs, {}, 2026, 3)).toBe(SALARIO_MINIMO_2026)
  })

  it('maio: reproduz exatamente R$ 4.233,24', () => {
    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
    ]
    const pl = { '2026-04': 1621 }

    expect(calcRecommendedPL(txs, pl, 2026, 4)).toBe(4233.24)
  })

  it('junho: usa R$ 5.883,61 quando a diferença contábil é imaterial', () => {
    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
      receita('2026-06-15', 21012.90),
    ]
    const pl = {
      '2026-04': 1621,
      '2026-05': 4233.24,
    }

    // (3.500 + 17.408 + 21.012,90) × 28% − (1.621 + 4.233,24)
    // = R$ 5.883,61.
    //
    // A contabilidade havia informado R$ 5.908,26. A diferença de R$ 24,65
    // (0,42%) foi considerada imaterial e, conforme decisão do proprietário,
    // prevalece o valor calculado pelo motor do aplicativo.
    expect(calcRecommendedPL(txs, pl, 2026, 5)).toBe(5883.61)
  })

  it('a diferença entre o valor contábil original e o cálculo é imaterial', () => {
    const calculado = 5883.61
    const contabilOriginal = 5908.26
    const diferenca = Math.abs(contabilOriginal - calculado)

    expect(diferenca).toBeCloseTo(24.65, 2)
    expect(diferenca / contabilOriginal).toBeLessThan(0.01)
  })
})


describe('Lote 13 — regras temporais do Fator R', () => {
  it('preserva a política legada até outubro de 2026', async () => {
    const { fatorRPolicy } = await import('../../lib/taxes')
    expect(fatorRPolicy(2026, 9).policy).toBe('legacy-2026')
    expect(fatorRPolicy(2026, 9).includeActualCpp).toBe(false)
    expect(fatorRPolicy(2026, 9).shiftedWindow).toBe(false)
  })

  it('ativa CPP real a partir de novembro de 2026, sem estimá-la', async () => {
    const { calcFatorR, fatorRPolicy } = await import('../../lib/taxes')
    const policy = fatorRPolicy(2026, 10)
    expect(policy.policy).toBe('2026-11-cpp-actual')
    expect(policy.includeActualCpp).toBe(true)

    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
      receita('2026-06-15', 21012.90),
      receita('2026-07-15', 22000),
      receita('2026-08-15', 22000),
      receita('2026-09-15', 22000),
      receita('2026-10-15', 22000),
      receita('2026-11-15', 22387.35),
    ]
    const pl = {
      '2026-04': 1621,
      '2026-05': 4233.24,
      '2026-06': 5883.61,
      '2026-07': 6266.40,
    }
    const withoutCpp = calcFatorR(txs, pl, 2026, 11)
    const withCpp = calcFatorR(txs, pl, 2026, 11, {
      dasPaidMap: { '2026-10': { principalPaidAmount: 2012.19, paid: true, status: 'paid', paymentDate: '2026-11-20', cppPartilha: 0.434 } },
    })
    expect(withCpp.cpp12 - withoutCpp.cpp12).toBeCloseTo(873.29, 2)
    expect(withCpp.politicaFatorR).toBe('2026-11-cpp-actual')
  })

  it('não inclui CPP pendente, mas inclui a mesma guia quando paga no período', async () => {
    const { calcFatorR } = await import('../../lib/taxes')
    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
      receita('2026-06-15', 21012.90),
      receita('2026-07-15', 22000),
      receita('2026-08-15', 22000),
      receita('2026-09-15', 22000),
      receita('2026-10-15', 22000),
      receita('2026-11-15', 22387.35),
    ]
    const pl = {}
    const pending = calcFatorR(txs, pl, 2026, 10, {
      dasPaidMap: {
        '2026-09': {
          principalPaidAmount: 2012.19,
          paid: false,
          status: 'pending',
          paymentDate: '',
          cppPartilha: 0.434,
        },
      },
    })
    const paid = calcFatorR(txs, pl, 2026, 10, {
      dasPaidMap: {
        '2026-09': {
          principalPaidAmount: 2012.19,
          paid: true,
          status: 'paid',
          paymentDate: '2026-10-20',
          cppPartilha: 0.434,
        },
      },
    })
    expect(pending.cpp12).toBe(0)
    expect(paid.cpp12).toBe(873.29)
  })

  it('aplica a janela deslocada de 2027: janeiro usa dezembro/2025 a novembro/2026', async () => {
    const { fatorRPolicy, calcTributacao } = await import('../../lib/taxes')
    const policy = fatorRPolicy(2027, 0)
    expect(policy.policy).toBe('2027-shifted')
    expect(policy.shiftedWindow).toBe(true)

    const txs = [
      receita('2025-12-15', 1000),
      receita('2026-01-15', 2000),
      receita('2026-02-15', 3000),
      receita('2026-03-15', 4000),
      receita('2026-04-15', 5000),
      receita('2026-05-15', 6000),
      receita('2026-06-15', 7000),
      receita('2026-07-15', 8000),
      receita('2026-08-15', 9000),
      receita('2026-09-15', 10000),
      receita('2026-10-15', 11000),
      receita('2026-11-15', 12000),
      receita('2026-12-15', 13000),
    ]
    const result = calcTributacao(txs, {}, 2027, 0, 0, {
      dasPaidMap: {},
    })
    expect(result.rbt12).toBe(78000)
    expect(result.periodo).toBe('normal-deslocado-2027')
    expect(result.janelaFatorR.inicio).toBe('2025-12')
    expect(result.janelaFatorR.fim).toBe('2026-11')
  })
})

it('o CPP pago em novembro entra na janela do PA de dezembro, não retroage a outubro', () => {
  const txs = [
    receita('2025-12-15', 1000),
    receita('2026-01-15', 1000),
    receita('2026-02-15', 1000),
    receita('2026-03-15', 1000),
    receita('2026-04-15', 3500),
    receita('2026-05-15', 17408),
    receita('2026-06-15', 21012.90),
    receita('2026-07-15', 22000),
    receita('2026-08-15', 22000),
    receita('2026-09-15', 22000),
    receita('2026-10-15', 22000),
    receita('2026-11-15', 22387.35),
  ]
  const pl = {}
  const paidGuide = {
    '2026-10': {
      principalPaidAmount: 2012.19,
      paid: true,
      status: 'paid',
      paymentDate: '2026-11-20',
      cppPartilha: 0.434,
    },
  }
  const novemberPA = calcFatorR(txs, pl, 2026, 10, { dasPaidMap: paidGuide })
  const decemberPA = calcFatorR(txs, pl, 2026, 11, { dasPaidMap: paidGuide })
  expect(novemberPA.cpp12).toBe(0)
  expect(decemberPA.cpp12).toBe(873.29)
})

describe('Fator R no início de atividade a partir de 2027', () => {
  it('fixa o Fator R em 28% nos dois primeiros meses, independentemente de FSPA/RPAr', () => {
    const txs = [
      receita('2027-01-15', 10000),
      receita('2027-02-15', 12000),
    ]
    const pl = {
      '2027-01': 3000,
      '2027-02': 5000,
    }

    const firstMonth = calcFatorR(txs, pl, 2027, 0)
    const secondMonth = calcFatorR(txs, pl, 2027, 1)

    expect(firstMonth.fatorR).toBe(0.28)
    expect(secondMonth.fatorR).toBe(0.28)
    expect(firstMonth.atingiu).toBe(true)
    expect(secondMonth.atingiu).toBe(true)
  })

  it('usa a primeira faixa do Anexo III sem RBT12 proporcional nos dois primeiros meses', () => {
    const txs = [
      receita('2027-01-15', 40000),
      receita('2027-02-15', 50000),
    ]

    const firstMonth = calcTributacao(txs, {}, 2027, 0, 40000)
    const secondMonth = calcTributacao(txs, {}, 2027, 1, 50000)

    expect(firstMonth.fatorR).toBe(0.28)
    expect(secondMonth.fatorR).toBe(0.28)
    expect(firstMonth.anexo).toBe('III')
    expect(secondMonth.anexo).toBe('III')
    expect(firstMonth.rbt12).toBe(0)
    expect(secondMonth.rbt12).toBe(0)
    expect(firstMonth.faixa).toBe(1)
    expect(secondMonth.faixa).toBe(1)
    expect(firstMonth.aliquotaNominal).toBe(0.06)
    expect(secondMonth.aliquotaNominal).toBe(0.06)
    expect(firstMonth.das).toBe(2400)
    expect(secondMonth.das).toBe(3000)
  })

  it('mantém anualização no 13º mês e passa à janela cheia no 14º mês', () => {
    const txs = [
      receita('2026-03-15', 1000),
      receita('2026-04-15', 1000),
      receita('2026-05-15', 1000),
      receita('2026-06-15', 1000),
      receita('2026-07-15', 1000),
      receita('2026-08-15', 1000),
      receita('2026-09-15', 1000),
      receita('2026-10-15', 1000),
      receita('2026-11-15', 1000),
      receita('2026-12-15', 1000),
      receita('2027-01-15', 1000),
      receita('2027-02-15', 3000),
    ]
    const pl = {
      '2026-03': 300,
      '2026-04': 300,
      '2026-05': 300,
      '2026-06': 300,
      '2026-07': 300,
      '2026-08': 300,
      '2026-09': 300,
      '2026-10': 300,
      '2026-11': 300,
      '2026-12': 300,
      '2027-01': 300,
      '2027-02': 1000,
    }

    const month13 = calcTributacao(txs, pl, 2027, 2, 1000)
    const month14 = calcTributacao(txs, pl, 2027, 3, 1000)

    expect(month13.mesesAtividade).toBe(13)
    expect(month13.rbt12).toBe(12000)
    expect(month13.fatorR).toBeCloseTo(0.30, 10)
    expect(month13.janelaFatorR.inicio).toBe('2026-03')
    expect(month13.janelaFatorR.fim).toBe('2027-01')

    expect(month14.mesesAtividade).toBe(14)
    expect(month14.rbt12).toBe(14000)
    expect(month14.fatorR).toBeCloseTo(4300 / 14000, 10)
    expect(month14.janelaFatorR.inicio).toBe('2026-03')
    expect(month14.janelaFatorR.fim).toBe('2027-02')
  })

  it('passa a usar FS12/RBT12 anualizados a partir do terceiro mês', () => {
    const txs = [receita('2026-11-15', 10000)]
    const pl = { '2026-11': 3000 }

    const result = calcFatorR(txs, pl, 2027, 0)

    expect(result.fatorR).toBeCloseTo(0.30, 10)
    expect(result.atingiu).toBe(true)
    expect(result.janelaFatorR.inicio).toBe('2026-11')
    expect(result.janelaFatorR.fim).toBe('2026-11')
  })
})

it('reduz o pró-labore recomendado apenas pela CPP derivada de DAS pago dentro da janela', () => {
  const txs = [
    receita('2026-04-15', 3500),
    receita('2026-05-15', 17408),
    receita('2026-06-15', 21012.90),
    receita('2026-07-15', 22000),
    receita('2026-08-15', 22000),
    receita('2026-09-15', 22000),
    receita('2026-10-15', 22000),
    receita('2026-11-15', 22387.35),
  ]
  const base = calcRecommendedPL(txs, {}, 2026, 10)
  const withPaidDAS = calcRecommendedPL(txs, {}, 2026, 10, {
    dasPaidMap: {
      '2026-10': {
        principalPaidAmount: 2012.19,
        paid: true,
        status: 'paid',
        paymentDate: '2026-11-20',
        cppPartilha: 0.434,
      },
    },
  })
  expect(base - withPaidDAS).toBeCloseTo(873.29, 2)
})
