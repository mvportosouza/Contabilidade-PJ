import { describe, expect, it } from "vitest";
import { getObligationPaymentStatus } from "../../lib/payables";

describe("legacy payable reconciliation", () => {
  it("recognizes a DAS payment whose description uses MM/YYYY", () => {
    const status = getObligationPaymentStatus([
      { tipo: "despesa", data: "2026-05-18", categoria: "DAS", valor: 210, descricao: "DAS 04/2026" },
    ], {
      payableType: "das",
      competenceYear: 2026,
      competenceMonth: 3,
      cashYear: 2026,
      cashMonth: 4,
      expectedAmount: 210,
    });

    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(210);
  });

  it("recognizes a DARF payment recorded as separate INSS without the word Referente", () => {
    const status = getObligationPaymentStatus([
      { tipo: "despesa", data: "2026-06-16", categoria: "INSS", valor: 465.65, descricao: "MARCUS VINICIUS PORTO SOUZA - MAIO" },
    ], {
      payableType: "darf",
      competenceYear: 2026,
      competenceMonth: 4,
      cashYear: 2026,
      cashMonth: 5,
      expectedAmount: 465.65,
    });

    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(465.65);
  });

  it("recognizes an accounting expense identified with MMYYYY", () => {
    const status = getObligationPaymentStatus([
      { tipo: "despesa", data: "2026-07-07", categoria: "Contabilidade", valor: 195, descricao: "Contabilidade - 072026" },
    ], {
      payableType: "accounting",
      competenceYear: 2026,
      competenceMonth: 6,
      cashYear: 2026,
      cashMonth: 7,
      expectedAmount: 195,
    });

    expect(status.status).toBe("paid");
    expect(status.paidAmount).toBe(195);
  });

  it("does not infer payment from a non-obligation expense", () => {
    const status = getObligationPaymentStatus([
      { tipo: "despesa", data: "2026-05-18", categoria: "Pró-Labore", valor: 210, descricao: "" },
    ], {
      payableType: "das",
      competenceYear: 2026,
      competenceMonth: 3,
      cashYear: 2026,
      cashMonth: 4,
      expectedAmount: 210,
    });

    expect(status.status).toBe("unpaid");
  });
});
