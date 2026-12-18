import { describe, expect, it } from "vitest";
import { getRecordedDarfPayment } from "../../lib/payables";

const payment = (overrides = {}) => ({
  tipo: "despesa",
  data: "2026-12-18",
  categoria: "INSS",
  nome: "INSS",
  valor: 741.14,
  descricao: "Referente à Novembro",
  ...overrides,
});

const reference = {
  competenceYear: 2026,
  competenceMonthName: "Novembro",
  cashYear: 2026,
  cashMonth: 11,
};

describe("DARF em Contas a Pagar", () => {
  it("prefere o valor efetivamente lançado para a competência anterior", () => {
    expect(getRecordedDarfPayment([payment()], reference)).toBe(741.14);
  });

  it("soma INSS e IRRF quando foram lançados em despesas separadas", () => {
    const transactions = [
      payment({ valor: 600, categoria: "INSS", nome: "INSS" }),
      payment({ valor: 141.15, categoria: "IRRF", nome: "IRRF" }),
    ];
    expect(getRecordedDarfPayment(transactions, reference)).toBe(741.15);
  });

  it("prioriza um lançamento combinado de DARF para não duplicar INSS/IRRF", () => {
    const transactions = [
      payment({ valor: 600, categoria: "INSS", nome: "INSS" }),
      payment({ valor: 141.15, categoria: "IRRF", nome: "IRRF" }),
      payment({ valor: 741.14, categoria: "Darf (INSS + IRRF PF)", nome: "DARF" }),
    ];
    expect(getRecordedDarfPayment(transactions, reference)).toBe(741.14);
  });

  it("ignora pagamento de outra competência ou de outro mês de caixa", () => {
    const transactions = [
      payment({ descricao: "Referente à Outubro" }),
      payment({ data: "2026-11-19" }),
    ];
    expect(getRecordedDarfPayment(transactions, reference)).toBeNull();
  });

  it("ignora despesas sem referência explícita à competência", () => {
    expect(getRecordedDarfPayment(
      [payment({ descricao: "Pagamento de imposto" })],
      reference,
    )).toBeNull();
  });

  it("aceita descrição com mês e ano de competência explícitos", () => {
    expect(getRecordedDarfPayment(
      [payment({ descricao: "DARF referente a Novembro/2026" })],
      reference,
    )).toBe(741.14);
  });
});
