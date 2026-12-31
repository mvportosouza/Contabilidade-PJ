import { describe, expect, it } from "vitest";
import { deriveDASPaidMapFromTransactions } from "../../lib/dasPayments";
import { calcTributacao } from "../../lib/taxes";

const receita = (data, valor) => ({ tipo: "receita", data, valor });
const das = (data, valor, categoria = "DAS") => ({
  tipo: "despesa",
  data,
  valor,
  categoria,
  nome: categoria,
});

const historicalTxs = [
  receita("2026-04-15", 3500),
  receita("2026-05-15", 17408),
  receita("2026-06-15", 21012.90),
  receita("2026-07-15", 22000),
  receita("2026-08-15", 22000),
  receita("2026-09-15", 22000),
  receita("2026-10-15", 22000),
];
const historicalPL = {
  "2026-04": 1621,
  "2026-05": 4233.24,
  "2026-06": 5883.61,
  "2026-07": 6266.40,
  "2026-08": 6160,
  "2026-09": 6160,
  "2026-10": 6160,
};

describe("Conciliação automática de DAS por lançamento", () => {
  it("vincula o pagamento à competência imediatamente anterior", () => {
    const txs = [...historicalTxs, das("2026-11-20", 2012.19)];
    const options = { activityStartDate: "2026-04-01" };
    const expectedTaxation = calcTributacao(
      txs,
      historicalPL,
      2026,
      9,
      22000,
      options,
    );
    const result = deriveDASPaidMapFromTransactions(txs, {}, historicalPL, options);

    expect(result["2026-10"]).toMatchObject({
      principalPaidAmount: 2012.19,
      paid: true,
      status: "paid",
      paymentMonth: "2026-11",
      cppPartilha: expectedTaxation.cppPartilha,
      source: "transaction",
    });
  });

  it("vincula pagamento atrasado à competência explícita, não ao mês anterior ao caixa", () => {
    const txs = [
      receita("2026-10-15", 22000),
      { ...das("2026-12-20", 2012.19), competencia: "2026-10" },
    ];
    const taxation = calcTributacao(
      txs, historicalPL, 2026, 9, 22000, { activityStartDate: "2026-04-01" },
    );
    const result = deriveDASPaidMapFromTransactions(
      txs, {}, historicalPL, { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-10"]).toMatchObject({
      principalPaidAmount: 2012.19,
      paymentMonth: "2026-12",
      cppPartilha: taxation.cppPartilha,
      source: "transaction",
    });
    expect(result["2026-11"]).toBeUndefined();
  });

  it("mantém pagamentos parciais da mesma competência em meses de caixa distintos", () => {
    const txs = [
      receita("2026-10-15", 22000),
      { ...das("2026-12-05", 1000), competencia: "2026-10" },
      { ...das("2027-01-05", 1012.19), competencia: "2026-10" },
    ];
    const result = deriveDASPaidMapFromTransactions(
      txs, {}, historicalPL, { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-10"]).toMatchObject({
      principalPaidAmount: 1000,
      paymentMonth: "2026-12",
    });
    expect(result["2026-10#2027-01"]).toMatchObject({
      principalPaidAmount: 1012.19,
      paymentMonth: "2027-01",
    });
  });

  it("soma despesas DAS da mesma competência e mês de caixa", () => {
    const result = deriveDASPaidMapFromTransactions(
      [receita("2026-10-15", 22000), das("2026-11-05", 1000), das("2026-11-20", 1012.19)],
      {},
      {},
      { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-10"].principalPaidAmount).toBe(2012.19);
    expect(result["2026-10"].paymentMonth).toBe("2026-11");
  });

  it("preserva registros históricos e ignora outras despesas e receitas chamadas DAS", () => {
    const historical = {
      "2026-09": {
        principalPaidAmount: 1500.02,
        paid: true,
        status: "paid",
        paymentMonth: "2026-10",
        cppPartilha: 0.434,
      },
    };
    const result = deriveDASPaidMapFromTransactions(
      [
        receita("2026-10-15", 22000),
        das("2026-11-20", 2012.19, "Imposto"),
        { tipo: "receita", data: "2026-11-20", valor: 999, categoria: "DAS", nome: "DAS" },
      ],
      historical,
      {},
      { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-09"]).toEqual(historical["2026-09"]);
    expect(result["2026-10"]).toBeUndefined();
  });

  it("substitui o valor manual da guia pelo valor do lançamento correspondente", () => {
    const historical = {
      "2026-10": {
        principalPaidAmount: 1999,
        paid: true,
        status: "paid",
        paymentMonth: "2026-11",
        cppPartilha: 0.434,
      },
    };
    const result = deriveDASPaidMapFromTransactions(
      [receita("2026-10-15", 22000), das("2026-11-20", 2012.19)],
      historical,
      {},
      { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-10"].principalPaidAmount).toBe(2012.19);
    expect(result["2026-10"].source).toBe("transaction");
  });
});
