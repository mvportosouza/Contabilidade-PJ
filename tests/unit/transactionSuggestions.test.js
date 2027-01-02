import { describe, expect, it } from "vitest";
import { calcRecommendedPL } from "../../lib/taxes";
import { reconcileProLaboreAndDAS } from "../../lib/dasPayments";
import { getFixedExpenseObservation, getLaunchSuggestion, getMonthlyProLaboreProgress } from "../../lib/transactionSuggestions";

describe("getLaunchSuggestion", () => {
  it("uses the previous competence for DAS, including the year boundary", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "DAS",
      data: "2027-01-20",
      transactions: [{ tipo: "receita", data: "2026-12-10", valor: 20000 }],
      effectivePlMap: { "2026-12": 6000 },
      plManualMap: {},
      accountingPlMap: {},
      irrfMap: {},
    });

    expect(suggestion.kind).toBe("das");
    expect(suggestion.competenceKey).toBe("2026-12");
    expect(suggestion.description).toBe("Referente ao mês de Dezembro 2026");
    expect(suggestion.amount).toBeGreaterThan(0);
  });

  it("suggests combined INSS + IR using automatic values, ignoring legacy IR overrides", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "DARF (INSS + IRRF PF)",
      data: "2026-12-20",
      transactions: [],
      effectivePlMap: { "2026-11": 5000 },
      plManualMap: { "2026-11": 5000 },
      accountingPlMap: {},
      irrfMap: { "2026-11": 120 },
    });

    expect(suggestion.kind).toBe("darf");
    expect(suggestion.competenceKey).toBe("2026-11");
    expect(suggestion.amount).toBe(550);
    expect(suggestion.description).toBe("Referente ao mês de Novembro 2026");
  });

  it("locks Contabilidade, DAS and DARF observations to the previous month", () => {
    expect(getFixedExpenseObservation("Contabilidade", "2027-01-15"))
      .toBe("Referente ao mês de Dezembro 2026");
    expect(getFixedExpenseObservation("DAS", "2027-01-15"))
      .toBe("Referente ao mês de Dezembro 2026");
    expect(getFixedExpenseObservation("DARF (INSS + IRRF PF)", "2027-01-15"))
      .toBe("Referente ao mês de Dezembro 2026");
    expect(getFixedExpenseObservation("Material", "2027-01-15")).toBeNull();
  });

  it("uses the manual pró-labore value before the accounting reference", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "Pró-Labore",
      data: "2026-12-28",
      transactions: [],
      effectivePlMap: { "2026-12": 6500 },
      plManualMap: { "2026-12": 6500 },
      accountingPlMap: { "2026-12": 5742.30 },
    });

    expect(suggestion.kind).toBe("pro-labore");
    expect(suggestion.amount).toBe(6500);
    expect(suggestion.description).toBe("Pró-labore referente a Dezembro 2026");
  });


  it("recalculates automatic pró-labore instead of reusing a stale current-month map value", () => {
    const transactions = [
      { tipo: "receita", data: "2026-04-15", valor: 3500 },
      { tipo: "receita", data: "2026-05-15", valor: 17408 },
      { tipo: "receita", data: "2026-06-15", valor: 21012.90 },
      { tipo: "receita", data: "2026-07-15", valor: 22450 },
      { tipo: "receita", data: "2026-08-15", valor: 23500 },
      { tipo: "receita", data: "2026-09-15", valor: 22000 },
      { tipo: "receita", data: "2026-10-15", valor: 23000 },
      { tipo: "receita", data: "2026-11-15", valor: 22387.35 },
      { tipo: "receita", data: "2026-12-15", valor: 23025 },
    ];
    const effectivePlMap = {
      "2026-04": 1621,
      "2026-05": 4233.24,
      "2026-06": 5883.61,
      "2026-07": 6266.40,
      "2026-08": 6368.88,
      "2026-09": 6250.44,
      "2026-10": 8140.72,
      "2026-11": 6000,
      // Simulates the stale value previously produced by cascadePL.
      "2026-12": 5994.58,
    };
    const accountingPlMap = {
      "2026-04": 1621,
      "2026-05": 4233.24,
      "2026-06": 5883.61,
      "2026-07": 6266.40,
    };
    const taxOptions = {
      activityStartDate: "2026-04-01",
      dasPaidMap: {},
    };
    const payrollReconciliation = reconcileProLaboreAndDAS(
      transactions,
      {},
      accountingPlMap,
      taxOptions,
    );
    const dashboardValue = calcRecommendedPL(
      transactions,
      payrollReconciliation.proLaboreMap,
      2026,
      11,
      { ...taxOptions, dasPaidMap: payrollReconciliation.dasPaidMap },
    );

    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "Pró-Labore",
      data: "2026-12-26",
      transactions,
      effectivePlMap,
      plManualMap: {},
      accountingPlMap,
      taxOptions,
    });

    expect(suggestion.kind).toBe("pro-labore");
    expect(suggestion.amount).toBe(dashboardValue);
    expect(suggestion.amount).not.toBe(5994.58);
  });

  it("uses the payment month itself for pró-labore, not the previous month", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "Pró-Labore",
      data: "2027-01-31",
      transactions: [],
      effectivePlMap: { "2026-12": 7500, "2027-01": 6100 },
      plManualMap: { "2027-01": 6100 },
      accountingPlMap: { "2026-12": 7500, "2027-01": 5900 },
    });

    expect(suggestion.kind).toBe("pro-labore");
    expect(suggestion.competenceKey).toBe("2027-01");
    expect(suggestion.amount).toBe(6100);
    expect(suggestion.description).toBe("Pró-labore referente a Janeiro 2027");
    expect(suggestion.hint).toContain("competência do próprio mês");
  });

  it("suggests only retained result up to today, excluding future-dated records", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "distribuicao",
      data: "2026-12-31",
      asOfDate: "2026-12-22",
      transactions: [
        { tipo: "receita", data: "2026-12-15", valor: 20000 },
        { tipo: "despesa", data: "2026-12-10", valor: 3000 },
        { tipo: "distribuicao", data: "2026-11-25", valor: 5000 },
        { tipo: "receita", data: "2026-12-24", valor: 1488 },
      ],
    });

    expect(suggestion.kind).toBe("distribuicao");
    expect(suggestion.amount).toBe(12000);
    expect(suggestion.description).toBe("Distribuição de lucros");
    expect(suggestion.hint).toContain("Não representa saldo bancário");
  });

  it("suggests only the remaining monthly pró-labore after subtracting same-competence launches", () => {
    const transactions = [
      { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-28", valor: 2500 },
      { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-30", valor: 3032.68 },
      { tipo: "despesa", categoria: "Pró-Labore", data: "2026-11-30", valor: 900 },
      { tipo: "despesa", categoria: "Material", data: "2026-12-30", valor: 700 },
      { tipo: "receita", categoria: "Pró-Labore", data: "2026-12-30", valor: 400 },
    ];
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "Pró-Labore",
      data: "2026-12-31",
      transactions,
      effectivePlMap: {},
      plManualMap: { "2026-12": 5644.68 },
      accountingPlMap: {},
    });

    expect(suggestion.kind).toBe("pro-labore");
    expect(suggestion.targetAmount).toBe(5644.68);
    expect(suggestion.alreadyLaunchedAmount).toBe(5532.68);
    expect(suggestion.amount).toBe(112);
    expect(suggestion.hint).toContain("diferença restante");
  });

  it("never suggests a negative pró-labore balance when the monthly target was exceeded", () => {
    const suggestion = getLaunchSuggestion({
      tipo: "despesa",
      categoria: "Pró-Labore",
      data: "2026-12-31",
      transactions: [
        { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-28", valor: 6500 },
      ],
      effectivePlMap: {},
      plManualMap: { "2026-12": 5000 },
      accountingPlMap: {},
    });

    expect(suggestion.targetAmount).toBe(5000);
    expect(suggestion.alreadyLaunchedAmount).toBe(6500);
    expect(suggestion.amount).toBe(0);
    expect(suggestion.hint).toContain("Saldo restante sugerido: R$ 0,00");
  });

  it("calculates the monthly pró-labore amount still missing using only expenses from the selected competence", () => {
    const progress = getMonthlyProLaboreProgress({
      year: 2026,
      month: 11,
      targetAmount: 5644.68,
      transactions: [
        { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-28", valor: 2500 },
        { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-30", valor: 3032.68 },
        { tipo: "despesa", categoria: "Pró-Labore", data: "2026-11-30", valor: 900 },
        { tipo: "despesa", categoria: "Material", data: "2026-12-30", valor: 700 },
        { tipo: "receita", categoria: "Pró-Labore", data: "2026-12-30", valor: 400 },
      ],
    });

    expect(progress.targetAmount).toBe(5644.68);
    expect(progress.alreadyLaunchedAmount).toBe(5532.68);
    expect(progress.remainingAmount).toBe(112);
    expect(progress.progressPercent).toBeCloseTo((5532.68 / 5644.68) * 100, 6);
  });

  it("reports zero remaining and 100 percent progress when the pró-labore goal is reached or exceeded", () => {
    const progress = getMonthlyProLaboreProgress({
      year: 2026,
      month: 11,
      targetAmount: 5000,
      transactions: [
        { tipo: "despesa", categoria: "Pró-Labore", data: "2026-12-28", valor: 5200 },
      ],
    });

    expect(progress.remainingAmount).toBe(0);
    expect(progress.progressPercent).toBe(100);
  });
});
