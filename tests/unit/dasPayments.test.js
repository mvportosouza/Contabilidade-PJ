import { describe, expect, it } from "vitest";
import { deriveDASPaidMapFromTransactions } from "../../lib/dasPayments";

const receita = (data, valor) => ({ tipo: "receita", data, valor });
const das = (data, valor, categoria = "DAS") => ({
  tipo: "despesa",
  data,
  valor,
  categoria,
  nome: categoria,
});

describe("Conciliação automática de DAS por lançamento", () => {
  it("vincula o pagamento à competência imediatamente anterior", () => {
    const result = deriveDASPaidMapFromTransactions(
      [receita("2026-10-15", 22000), das("2026-11-20", 2012.19)],
      {},
      {},
      { activityStartDate: "2026-04-01" },
    );

    expect(result["2026-10"]).toMatchObject({
      principalPaidAmount: 2012.19,
      paid: true,
      status: "paid",
      paymentMonth: "2026-11",
      cppPartilha: 0.434,
      source: "transaction",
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
