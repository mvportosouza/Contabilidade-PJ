import { describe, expect, it, vi } from "vitest";
import { calcINSS, calcIRRF } from "../../lib/taxes";
import { calculateCompetenceDarf } from "../../lib/payables";

describe("DARF por competência no Contas a Pagar", () => {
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
