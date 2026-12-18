import { describe, expect, it, vi } from "vitest";
import { calcINSS, calcIRRF, calcRecommendedPL } from "../../lib/taxes";
import { calculateCompetenceDarf } from "../../lib/payables";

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
      inss: 593.47,
      irrf: 147.68,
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
