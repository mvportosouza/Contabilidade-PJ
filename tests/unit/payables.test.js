import { describe, expect, it, vi } from "vitest";
import { calcINSS, calcIRRF, calcRecommendedPL } from "../../lib/taxes";
import { calculateCompetenceDarf, getDarfPaymentStatus, getObligationPaymentStatus } from "../../lib/payables";

describe("DARF por competência no Contas a Pagar", () => {
  it("reproduz novembro/2026 da conta: pró-labore automático de R$ 5.395,17 e DARF de R$ 741,15", () => {
    const transactions = [
      { tipo: "receita", data: "2026-04-15", valor: 3500 },
      { tipo: "receita", data: "2026-05-15", valor: 17408 },
      { tipo: "receita", data: "2026-06-15", valor: 21100.90 },
      { tipo: "receita", data: "2026-07-15", valor: 22380 },
      { tipo: "receita", data: "2026-08-15", valor: 22658 },
      { tipo: "receita", data: "2026-09-15", valor: 22323 },
      { tipo: "receita", data: "2026-10-15", valor: 29074 },
      { tipo: "receita", data: "2026-11-15", valor: 22387.35 },
    ];
    const effectivePlMap = {
      "2026-04": 1621,
      "2026-05": 4233.24,
      "2026-06": 5883.61,
      "2026-07": 6266.40,
      "2026-08": 6368.88,
      "2026-09": 6250.44,
      "2026-10": 8140.72,
      // Cached value is intentionally stale; the Taxation screen recalculates it.
      "2026-11": 5708.07,
    };
    const taxOptions = {
      activityStartDate: "2026-04-01",
      dasPaidMap: {
        "2026-10": {
          principalPaidAmount: 2012.19,
          paid: true,
          status: "paid",
          paymentMonth: "2026-11",
          cppPartilha: 0.434,
        },
      },
    };
    const result = calculateCompetenceDarf({
      transactions,
      year: 2026,
      month: 10,
      effectivePlMap,
      plManualMap: {},
      accountingPlMap: {},
      irrfMap: {},
      calcRecommendedPL,
      calcINSS,
      calcIRRF,
      taxOptions,
    });

    expect(result).toMatchObject({
      competenceKey: "2026-11",
      proLabore: 5395.17,
      proLaboreSource: "automatic_calculation",
      inss: 593.47,
      inssBase: 5395.17,
      inssRate: 0.11,
      irrf: 147.68,
      irrfSource: "automatic_calculation",
      irrfBase: expect.any(Number),
      irrfDeduction: expect.any(Number),
      irrfRate: expect.any(Number),
      irrfNormalTax: expect.any(Number),
      irrfReduction: expect.any(Number),
      total: 741.15,
    });
  });

  it("repete o cálculo automático exibido na Tributação e ignora cache antigo de pró-labore", () => {
    const calcRecommendedPL = vi.fn(() => 5395.17);
    const result = calculateCompetenceDarf({
      transactions: [],
      year: 2026,
      month: 10,
      effectivePlMap: { "2026-11": 5708.07 },
      plManualMap: {},
      accountingPlMap: {},
      irrfMap: {},
      calcRecommendedPL,
      calcINSS,
      calcIRRF,
    });

    expect(calcRecommendedPL).toHaveBeenCalledWith(
      [],
      { "2026-11": 5708.07 },
      2026,
      10,
      {},
    );
    expect(result).toMatchObject({
      competenceKey: "2026-11",
      proLabore: 5395.17,
      inss: 593.47,
      irrf: 147.68,
      total: 741.15,
    });
  });

  it("respeita um override manual de pró-labore da competência anterior", () => {
    const result = calculateCompetenceDarf({
      year: 2026,
      month: 10,
      effectivePlMap: { "2026-11": 5708.07 },
      plManualMap: { "2026-11": 5395.17 },
      accountingPlMap: {},
      irrfMap: {},
      calcRecommendedPL: () => 4000,
      calcINSS,
      calcIRRF,
    });

    expect(result.proLabore).toBe(5395.17);
    expect(result.total).toBe(741.15);
  });

  it("prioriza a referência contábil quando não existe override manual", () => {
    const result = calculateCompetenceDarf({
      year: 2026,
      month: 10,
      effectivePlMap: {},
      plManualMap: {},
      accountingPlMap: { "2026-11": 4233.24 },
      irrfMap: {},
      calcRecommendedPL: () => 9999,
      calcINSS,
      calcIRRF,
    });

    expect(result.proLabore).toBe(4233.24);
    expect(result.inss).toBe(465.66);
    expect(result.irrf).toBe(0);
    expect(result.total).toBe(465.66);
  });

  it("respeita IRRF manual positivo, mas usa cálculo automático sem override", () => {
    const result = calculateCompetenceDarf({
      year: 2026,
      month: 10,
      effectivePlMap: {},
      plManualMap: { "2026-11": 5395.17 },
      accountingPlMap: {},
      irrfMap: { "2026-11": 100 },
      calcRecommendedPL: () => 0,
      calcINSS,
      calcIRRF,
    });

    expect(result.inss).toBe(593.47);
    expect(result.irrf).toBe(100);
    expect(result.total).toBe(693.47);
  });

  it("não altera o DARF quando existe ou não existe uma despesa de pagamento", () => {
    const base = {
      year: 2026,
      month: 10,
      effectivePlMap: {},
      plManualMap: { "2026-11": 5395.17 },
      accountingPlMap: {},
      irrfMap: {},
      calcRecommendedPL: () => 0,
      calcINSS,
      calcIRRF,
    };
    const withExpense = calculateCompetenceDarf({
      ...base,
      transactions: [{ tipo: "despesa", data: "2026-12-18", categoria: "INSS", valor: 741.15, descricao: "Referente à Novembro" }],
    });
    const withoutExpense = calculateCompetenceDarf({
      ...base,
      transactions: [],
    });

    expect(withExpense.total).toBe(741.15);
    expect(withoutExpense.total).toBe(741.15);
  });
});



describe("Status de pagamento do DARF no card Contas a Pagar", () => {
  const reference = {
    competenceYear: 2026,
    competenceMonth: 10,
    cashYear: 2026,
    cashMonth: 11,
    expectedAmount: 741.15,
  };

  const expense = (overrides = {}) => ({
    tipo: "despesa",
    data: "2026-12-18",
    categoria: "INSS",
    nome: "INSS",
    valor: 741.15,
    descricao: "Referente à Novembro",
    ...overrides,
  });

  it("marca como pago quando a despesa de INSS correspondente cobre o DARF", () => {
    const status = getDarfPaymentStatus([expense()], reference);
    expect(status).toMatchObject({
      status: "paid",
      paid: true,
      paidAmount: 741.15,
      expectedAmount: 741.15,
      latestDate: "2026-12-18",
    });
  });

  it("marca como pago quando INSS e IRRF são registrados separadamente", () => {
    const status = getDarfPaymentStatus([
      expense({ categoria: "INSS", valor: 593.47 }),
      expense({ categoria: "IRRF", nome: "IRRF", valor: 147.68 }),
    ], reference);
    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(741.15);
  });

  it("indica pagamento parcial sem alterar o valor calculado", () => {
    const status = getDarfPaymentStatus([
      expense({ valor: 593.47 }),
    ], reference);
    expect(status.status).toBe("partial");
    expect(status.paid).toBe(false);
    expect(status.paidAmount).toBe(593.47);
  });

  it("aceita diferença de até R$ 0,10 para menos ou para mais por arredondamento", () => {
    const lower = getDarfPaymentStatus([expense({ valor: 741.05 })], reference);
    const higher = getDarfPaymentStatus([expense({ valor: 741.25 })], reference);
    expect(lower.status).toBe("paid");
    expect(higher.status).toBe("paid");
  });

  it("aceita exatamente R$ 0,10 abaixo e trata R$ 0,11 abaixo como parcial", () => {
    expect(getDarfPaymentStatus([expense({ valor: 741.05 })], reference).paid).toBe(true);
    expect(getDarfPaymentStatus([expense({ valor: 741.04 })], reference).paid).toBe(false);
  });

  it("mantém parcial a diferença de R$ 0,11 abaixo e quitado qualquer valor acima", () => {
    const lower = getDarfPaymentStatus([expense({ valor: 741.04 })], reference);
    const higher = getDarfPaymentStatus([expense({ valor: 741.26 })], reference);
    expect(lower.status).toBe("partial");
    expect(higher.status).toBe("paid");
  });

  it("prioriza uma despesa combinada para não contar lançamentos duplicados", () => {
    const status = getDarfPaymentStatus([
      expense({ categoria: "INSS", valor: 593.47 }),
      expense({ categoria: "IRRF", nome: "IRRF", valor: 147.68 }),
      expense({ categoria: "DARF", nome: "DARF (INSS + IRRF PF)", valor: 741.15 }),
    ], reference);
    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(741.15);
  });

  it("não marca como pago quando a despesa refere-se a outra competência ou outro mês", () => {
    const status = getDarfPaymentStatus([
      expense({ descricao: "Referente à Outubro" }),
      expense({ data: "2026-11-19" }),
    ], reference);
    expect(status.status).toBe("unpaid");
    expect(status.paid).toBe(false);
  });

  it("volta a pendente quando o lançamento é excluído", () => {
    expect(getDarfPaymentStatus([expense()], reference).paid).toBe(true);
    expect(getDarfPaymentStatus([], reference).status).toBe("unpaid");
  });

  it("não considera despesas que não sejam INSS, IRRF ou DARF", () => {
    const status = getDarfPaymentStatus([
      expense({ categoria: "DAS", nome: "DAS" }),
      expense({ categoria: "Contabilidade", nome: "Contabilidade" }),
    ], reference);
    expect(status.status).toBe("unpaid");
  });
});


describe("Status de pagamento das três obrigações em Contas a Pagar", () => {
  const reference = {
    competenceYear: 2026,
    competenceMonth: 8,
    cashYear: 2026,
    cashMonth: 9,
  };
  const makeExpense = (category, amount, overrides = {}) => ({
    tipo: "despesa",
    data: "2026-10-20",
    categoria: category,
    nome: category,
    valor: amount,
    descricao: "Referente à Setembro",
    ...overrides,
  });

  it("marca DAS como pago pelo lançamento de despesa DAS sem alterar o valor calculado", () => {
    const status = getObligationPaymentStatus(
      [makeExpense("DAS", 1500.02)],
      { ...reference, payableType: "das", expectedAmount: 1500.02 },
    );
    expect(status).toMatchObject({
      status: "paid",
      paid: true,
      paidAmount: 1500.02,
      expectedAmount: 1500.02,
      latestDate: "2026-10-20",
    });
  });

  it("marca DARF como pago pela despesa de INSS correspondente", () => {
    const status = getObligationPaymentStatus(
      [makeExpense("INSS", 741.15)],
      { ...reference, payableType: "darf", expectedAmount: 741.15 },
    );
    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(741.15);
  });

  it("marca DARF como pago pela nova categoria combinada", () => {
    const status = getObligationPaymentStatus(
      [makeExpense("DARF (INSS + IRRF PF)", 741.15)],
      { ...reference, payableType: "darf", expectedAmount: 741.15 },
    );

    expect(status).toMatchObject({
      status: "paid",
      paid: true,
      paidAmount: 741.15,
      expectedAmount: 741.15,
      latestDate: "2026-10-20",
    });
  });

  it("aplica tolerância de R$ 0,10 nas obrigações DAS, DARF e Contabilidade", () => {
    for (const payableType of ["das", "darf", "accounting"]) {
      const target = 195.00;
      const status = getObligationPaymentStatus(
        [makeExpense(payableType === "das" ? "DAS" : payableType === "darf" ? "DARF (INSS + IRRF PF)" : "Contabilidade", 195.10)],
        { ...reference, payableType, expectedAmount: target },
      );
      expect(status.status).toBe("paid");
    }
  });

  it("continua considerando paga quando o valor ultrapassa a obrigação", () => {
    const higher = getObligationPaymentStatus(
      [makeExpense("Contabilidade", 195.11)],
      { ...reference, payableType: "accounting", expectedAmount: 195.00 },
    );
    const shortfall = getObligationPaymentStatus(
      [makeExpense("Contabilidade", 194.89)],
      { ...reference, payableType: "accounting", expectedAmount: 195.00 },
    );
    expect(higher.status).toBe("paid");
    expect(shortfall.status).toBe("partial");
  });

  it("marca DARF como pago ao somar INSS e IRRF separados", () => {
    const status = getObligationPaymentStatus([
      makeExpense("INSS", 593.47),
      makeExpense("IRRF", 147.68),
    ], { ...reference, payableType: "darf", expectedAmount: 741.15 });
    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(741.15);
  });

  it("marca Contabilidade como paga pelo lançamento da categoria correspondente", () => {
    const status = getObligationPaymentStatus(
      [makeExpense("Contabilidade", 195)],
      { ...reference, payableType: "accounting", expectedAmount: 195 },
    );
    expect(status).toMatchObject({
      status: "paid",
      paid: true,
      paidAmount: 195,
      expectedAmount: 195,
      latestDate: "2026-10-20",
    });
  });

  it("mantém cada obrigação independente das outras categorias", () => {
    const transactions = [
      makeExpense("DAS", 1500.02),
      makeExpense("INSS", 741.15),
      makeExpense("Contabilidade", 195),
    ];
    expect(getObligationPaymentStatus(transactions, {
      ...reference, payableType: "das", expectedAmount: 1500.02,
    }).status).toBe("paid");
    expect(getObligationPaymentStatus(transactions, {
      ...reference, payableType: "darf", expectedAmount: 741.15,
    }).status).toBe("paid");
    expect(getObligationPaymentStatus(transactions, {
      ...reference, payableType: "accounting", expectedAmount: 195,
    }).status).toBe("paid");
  });

  it("não marca como pago se a competência descrita ou o mês do pagamento estiver errado", () => {
    const wrongCompetence = makeExpense("DAS", 1500.02, {
      descricao: "Referente à Agosto",
    });
    const wrongCashMonth = makeExpense("Contabilidade", 195, {
      data: "2026-09-15",
    });
    expect(getObligationPaymentStatus([wrongCompetence], {
      ...reference, payableType: "das", expectedAmount: 1500.02,
    }).status).toBe("unpaid");
    expect(getObligationPaymentStatus([wrongCashMonth], {
      ...reference, payableType: "accounting", expectedAmount: 195,
    }).status).toBe("unpaid");
  });

  it("retorna a obrigação para pendente quando o lançamento é excluído", () => {
    const expense = makeExpense("Contabilidade", 195);
    expect(getObligationPaymentStatus([expense], {
      ...reference, payableType: "accounting", expectedAmount: 195,
    }).status).toBe("paid");
    expect(getObligationPaymentStatus([], {
      ...reference, payableType: "accounting", expectedAmount: 195,
    }).status).toBe("unpaid");
  });
});
