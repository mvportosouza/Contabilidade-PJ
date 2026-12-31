import { describe, expect, it } from 'vitest'
import {
  calcFatorR,
  calcRecommendedPL,
  calcTributacao,
  FATOR_R_MINIMO,
  SALARIO_MINIMO_2026,
  SALARIO_MINIMO_2027,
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

  it('mantém o histórico anterior e só inclui CPP nova quando paga a partir de novembro', async () => {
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
    const base = calcFatorR(txs, pl, 2026, 11)
    const withOctoberCash = calcFatorR(txs, pl, 2026, 11, {
      dasPaidMap: {
        '2026-09': {
          principalPaidAmount: 1500.02,
          paid: true,
          status: 'paid',
          paymentDate: '2026-10-20',
          cppPartilha: 0.434,
        },
      },
    })
    const pendingNovemberCash = calcFatorR(txs, pl, 2026, 11, {
      dasPaidMap: {
        '2026-10': {
          principalPaidAmount: 2012.19,
          paid: false,
          status: 'pending',
          paymentDate: '',
          cppPartilha: 0.434,
        },
      },
    })
    const paidNovemberCash = calcFatorR(txs, pl, 2026, 11, {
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

    // October cash remains in the reconciled legacy history. The October
    // competence is replaced by the actual CPP paid in November for PA Dec.
    expect(withOctoberCash.cpp12).toBe(base.cpp12)
    expect(pendingNovemberCash.cpp12).toBeLessThan(paidNovemberCash.cpp12)
    expect(paidNovemberCash.cpp12 - pendingNovemberCash.cpp12).toBeCloseTo(873.29, 2)
  })

  it('preserva janela antiga em jan-fev e desloca o Fator R a partir de março/2027', async () => {
    const { fatorRPolicy, calcTributacao } = await import('../../lib/taxes')
    const januaryPolicy = fatorRPolicy(2027, 0)
    const marchPolicy = fatorRPolicy(2027, 2)
    expect(januaryPolicy.policy).toBe('2026-11-cpp-actual')
    expect(januaryPolicy.shiftedWindow).toBe(false)
    expect(marchPolicy.policy).toBe('2027-shifted')
    expect(marchPolicy.shiftedWindow).toBe(true)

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
    const january = calcTributacao(txs, {}, 2027, 0, 0, { dasPaidMap: {} })
    expect(january.rbt12).toBe(90000)
    expect(january.periodo).toBe('normal')
    expect(january.janelaFatorR.inicio).toBe('2026-01')
    expect(january.janelaFatorR.fim).toBe('2026-12')

    const march = calcTributacao(txs, {}, 2027, 2, 0, { dasPaidMap: {} })
    expect(march.rbt12).toBe(88000)
    expect(march.periodo).toBe('normal-deslocado-2027')
    expect(march.janelaFatorR.inicio).toBe('2026-02')
    expect(march.janelaFatorR.fim).toBe('2027-01')
  })
})

it('CPP pago em novembro entra no PA de dezembro, sem recontar o pagamento feito em outubro', () => {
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
  const oldCashAndNewCash = {
    '2026-09': {
      principalPaidAmount: 1500.02,
      paid: true,
      status: 'paid',
      paymentDate: '2026-10-20',
      cppPartilha: 0.434,
    },
    '2026-10': {
      principalPaidAmount: 2012.19,
      paid: true,
      status: 'paid',
      paymentDate: '2026-11-20',
      cppPartilha: 0.434,
    },
  }
  const noPayments = calcFatorR(txs, pl, 2026, 10)
  const novemberPA = calcFatorR(txs, pl, 2026, 10, { dasPaidMap: oldCashAndNewCash })
  const decemberPA = calcFatorR(txs, pl, 2026, 11, { dasPaidMap: oldCashAndNewCash })
  const decemberWithoutNewPayment = calcFatorR(txs, pl, 2026, 11, {
    dasPaidMap: {
      '2026-09': oldCashAndNewCash['2026-09'],
    },
  })

  // PA Nov keeps the previous historic window; PA Dec replaces October's
  // estimated CPP with the actual amount settled in November.
  expect(novemberPA.cpp12).toBe(noPayments.cpp12)
  expect(decemberPA.cpp12 - decemberWithoutNewPayment.cpp12).toBeCloseTo(873.29, 2)
})


it('recomendação de PL considera apenas CPP paga em caixa a partir de novembro/2026', () => {
  const txs = [receita('2026-11-15', 22387.35)]
  const paidGuides = {
    '2026-09': {
      principalPaidAmount: 1500.02,
      paid: true,
      status: 'paid',
      paymentDate: '2026-10-20',
      cppPartilha: 0.434,
    },
    '2026-10': {
      principalPaidAmount: 2012.19,
      paid: true,
      status: 'paid',
      paymentDate: '2026-11-20',
      cppPartilha: 0.434,
    },
  }
  expect(calcRecommendedPL(txs, {}, 2026, 10, { dasPaidMap: paidGuides })).toBe(5395.17)
})

describe('Fator R no início de atividade a partir de 2027', () => {
  it('usa a data de inscrição no CNPJ para contar o NMIA, mesmo sem receita no mês de abertura', () => {
    const txs = [
      receita('2026-05-15', 1000),
      receita('2026-06-15', 1000),
      receita('2026-07-15', 1000),
      receita('2026-08-15', 1000),
      receita('2026-09-15', 1000),
      receita('2026-10-15', 1000),
      receita('2026-11-15', 1000),
      receita('2027-01-15', 1000),
    ];
    const result = calcTributacao(txs, {}, 2027, 0, 1000, {
      activityStartDate: '2026-04-17',
      dasPaidMap: {},
    });

    // April is month 1 legally, so Jan/2027 is NMIA 10. Jan-Feb retain
    // the pre-transition reference window through December 2026.
    expect(result.mesesAtividade).toBe(10);
    expect(result.mesesNoPeriodoReferencia).toBe(9);
    expect(result.janelaFatorR.inicio).toBe('2026-04');
    expect(result.janelaFatorR.fim).toBe('2026-12');
    expect(result.rbt12).toBe(10500);
  });

  it('recognizes CPP paid in November through paymentMonth without inventing a day', () => {
    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
      receita('2026-06-15', 21100.90),
      receita('2026-07-15', 22380),
      receita('2026-08-15', 22658),
      receita('2026-09-15', 22323),
      receita('2026-10-15', 29074),
      receita('2026-11-15', 22387.35),
    ];
    const pl = {
      '2026-04': 1621,
      '2026-05': 4233.24,
      '2026-06': 5883.61,
      '2026-07': 6266.40,
      '2026-08': 6368.88,
      '2026-09': 6250.44,
      '2026-10': 8140.72,
    };
    const withoutPayment = calcRecommendedPL(txs, pl, 2026, 10, {
      activityStartDate: '2026-04-01',
      dasPaidMap: {},
    });
    const withPayment = calcRecommendedPL(txs, pl, 2026, 10, {
      activityStartDate: '2026-04-01',
      dasPaidMap: {
        '2026-10': {
          principalPaidAmount: 2012.19,
          paid: true,
          status: 'paid',
          paymentMonth: '2026-11',
          cppPartilha: 0.434,
        },
      },
    });

    expect(withoutPayment - withPayment).toBeCloseTo(873.29, 2);
  });

  it('fixa Fator R em 28% nos dois primeiros meses desde janeiro/2027', () => {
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


  it('aplica a primeira faixa e mantém o pró-labore mínimo nos dois primeiros PAs de 2027', () => {
    const january = calcTributacao([], {}, 2027, 0, 10000, {
      activityStartDate: '2027-01-01',
    });
    const february = calcTributacao([], {}, 2027, 1, 12000, {
      activityStartDate: '2027-01-01',
    });

    expect(january.fatorR).toBe(0.28);
    expect(february.fatorR).toBe(0.28);
    expect(january.rbt12).toBe(0);
    expect(february.rbt12).toBe(0);
    expect(january.faixa).toBe(1);
    expect(february.faixa).toBe(1);
    expect(january.das).toBe(600);
    expect(february.das).toBe(720);
    expect(calcRecommendedPL([], {}, 2027, 0, { activityStartDate: '2027-01-01' }))
      .toBe(SALARIO_MINIMO_2027);
    expect(calcRecommendedPL([], {}, 2027, 1, { activityStartDate: '2027-01-01' }))
      .toBe(SALARIO_MINIMO_2027);
  });

  it('mantém o fator R fixo em 28% para novas empresas em março/abril de 2027', () => {
    const txs = [
      receita('2027-03-15', 10000),
      receita('2027-04-15', 12000),
    ];
    const result = calcFatorR(txs, { '2027-03': 0, '2027-04': 0 }, 2027, 2, {
      activityStartDate: '2027-03-01',
    });
    expect(result.fatorR).toBe(0.28);
    expect(result.atingiu).toBe(true);
  });

  it('usa a primeira faixa do Anexo III nos dois primeiros meses pós-transição', () => {
    const txs = [
      receita('2027-03-15', 40000),
      receita('2027-04-15', 50000),
    ]

    const firstMonth = calcTributacao(txs, {}, 2027, 2, 40000)
    const secondMonth = calcTributacao(txs, {}, 2027, 3, 50000)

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
    // Historical CPP estimates through Oct/2026 remain in the window;
    // the Nov/2026 cash cutover replaces Oct competence with actual paid CPP.
    expect(month13.fatorR).toBeCloseTo(0.3165708333333333, 10)
    expect(month13.janelaFatorR.inicio).toBe('2026-03')
    expect(month13.janelaFatorR.fim).toBe('2027-01')

    expect(month14.mesesAtividade).toBe(14)
    expect(month14.rbt12).toBe(14000)
    expect(month14.fatorR).toBeCloseTo(4482.28 / 14000, 10)
    expect(month14.janelaFatorR.inicio).toBe('2026-03')
    expect(month14.janelaFatorR.fim).toBe('2027-02')
  })

  it('substitui a CPP histórica da competência mesmo quando a parcela tardia usa chave sufixada', () => {
    const txs = [
      receita('2026-04-15', 3500),
      receita('2026-05-15', 17408),
      receita('2026-06-15', 21100.90),
      receita('2026-07-15', 22380),
      receita('2026-08-15', 22658),
      receita('2026-09-15', 22323),
      receita('2026-10-15', 29074),
      receita('2026-11-15', 22387.35),
    ];
    const pl = {
      '2026-04': 1621,
      '2026-05': 4233.24,
      '2026-06': 5883.61,
      '2026-07': 6266.40,
      '2026-08': 6368.88,
      '2026-09': 6250.44,
      '2026-10': 8140.72,
    };
    const base = calcFatorR(txs, pl, 2027, 1, {
      activityStartDate: '2026-04-01',
      dasPaidMap: {},
    });
    const partialGuidePayments = calcFatorR(txs, pl, 2027, 1, {
      activityStartDate: '2026-04-01',
      dasPaidMap: {
        '2026-10': {
          principalPaidAmount: 500,
          paid: true,
          status: 'paid',
          paymentMonth: '2026-10',
          cppPartilha: 0.434,
        },
        '2026-10#2026-11': {
          principalPaidAmount: 1000,
          paid: true,
          status: 'paid',
          paymentMonth: '2026-11',
          cppPartilha: 0.434,
        },
      },
    });

    // The Oct cash event predates the actual-CPP cutover. The Nov partial
    // settles the same guide and must replace Oct's legacy estimate once.
    expect(partialGuidePayments.cpp12).toBeCloseTo(
      base.cpp12 + 434,
      2,
    );
  });

  it('passa a usar FS12/RBT12 anualizados a partir do terceiro mês', () => {
    const txs = [receita('2026-11-15', 10000)]
    const pl = { '2026-11': 3000 }

    const result = calcFatorR(txs, pl, 2027, 0)

    expect(result.fatorR).toBeCloseTo(0.30, 10)
    expect(result.atingiu).toBe(true)
    expect(result.janelaFatorR.inicio).toBe('2026-11')
    expect(result.janelaFatorR.fim).toBe('2026-12')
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
