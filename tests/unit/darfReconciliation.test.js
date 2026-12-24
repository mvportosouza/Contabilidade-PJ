import { describe, expect, it } from "vitest";
import {
  calculateDarfReconciliation,
  normalizeDarfReconciliationMap,
} from "../../lib/darfReconciliation";

describe("conciliação documental do DARF", () => {
  it("concilia cálculo, guia oficial e pagamento dentro da tolerância de R$ 0,10", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      {
        guideInssAmount: 593.47,
        guideIrrfAmount: 147.68,
        guideOtherCharges: 0,
        guideOffsets: 0,
        paymentDate: "2026-12-18",
        paymentAmount: 741.15,
      },
    );

    expect(result).toMatchObject({
      estimatedTotal: 741.15,
      guideTotal: 741.15,
      guideDifference: 0,
      paymentAmount: 741.15,
      paymentDifference: 0,
      status: "fully_reconciled",
    });
  });

  it("confere a soma dos componentes com o total declarado na guia", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      {
        guideInssAmount: 593.47,
        guideIrrfAmount: 147.68,
        guideOtherCharges: 5,
        guideOffsets: 0,
        guideDeclaredTotal: 746.15,
      },
    );

    expect(result).toMatchObject({
      guideComponentsTotal: 746.15,
      guideDeclaredTotal: 746.15,
      guideComponentsDifference: 0,
      guideDifference: 5,
      status: "guide_divergence",
    });
  });

  it("identifica diferença entre o cálculo e a guia", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      { guideInssAmount: 600, guideIrrfAmount: 147.68 },
    );

    expect(result.guideTotal).toBe(747.68);
    expect(result.guideDifference).toBe(6.53);
    expect(result.status).toBe("guide_divergence");
  });

  it("não calcula divergência de pagamento enquanto o valor estiver em branco", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      {
        guideInssAmount: 593.47,
        guideIrrfAmount: 147.68,
        paymentDate: "2026-12-18",
        paymentAmount: "",
      },
    );

    expect(result.hasPayment).toBe(false);
    expect(result.hasPaymentDetails).toBe(true);
    expect(result.paymentDifference).toBeNull();
    expect(result.status).toBe("payment_incomplete");
  });

  it("não considera composição da guia completa quando falta INSS ou IRRF", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      { guideInssAmount: 593.47 },
    );

    expect(result.hasGuide).toBe(false);
    expect(result.guideDifference).toBeNull();
    expect(result.status).toBe("missing_guide");
  });

  it("não classifica um lançamento de pagamento sem discriminação da guia como conciliado", () => {
    const result = calculateDarfReconciliation(
      { total: 741.15 },
      { paymentDate: "2026-12-18", paymentAmount: 741.15 },
    );

    expect(result.status).toBe("payment_without_guide");
  });

  it("preserva campos financeiros não preenchidos como null e normaliza anexos", () => {
    const result = normalizeDarfReconciliationMap({
      "2026-11": {
        guideInssAmount: 593.47,
        guideIrrfAmount: 147.68,
        paymentAmount: "",
        documents: [{
          id: "doc-1",
          type: "darf_guide",
          name: "DARF novembro.pdf",
          storagePath: "00000000-0000-0000-0000-000000000001/darf/2026-11/doc-1-darf.pdf",
          mimeType: "application/pdf",
          size: 1234,
          uploadedAt: "2026-12-18T12:00:00.000Z",
        }],
      },
    });

    expect(result["2026-11"].guideInssAmount).toBe(593.47);
    expect(result["2026-11"].guideIrrfAmount).toBe(147.68);
    expect(result["2026-11"].paymentAmount).toBeNull();
    expect(result["2026-11"].guideOtherCharges).toBeNull();
    expect(result["2026-11"].documents).toHaveLength(1);
  });

  it("rejeita caminho de arquivo de outra competência", () => {
    expect(() => normalizeDarfReconciliationMap({
      "2026-11": {
        documents: [{
          type: "darf_guide",
          name: "DARF.pdf",
          storagePath: "00000000-0000-0000-0000-000000000001/darf/2026-10/doc-darf.pdf",
          mimeType: "application/pdf",
        }],
      },
    })).toThrow(/caminho de documento inválido/i);
  });

  it("rejeita competências e tipos de documento inválidos", () => {
    expect(() => normalizeDarfReconciliationMap({ "2026-13": {} })).toThrow(/competência inválida/i);
    expect(() => normalizeDarfReconciliationMap({
      "2026-11": { documents: [{ type: "exe", storagePath: "x/darf/2026-11/a", mimeType: "application/pdf" }] },
    })).toThrow(/tipo de documento inválido/i);
  });
});
