const round2 = value => Math.round((Math.max(0, Number(value) || 0) + Number.EPSILON) * 100) / 100;

const DOCUMENT_TYPES = new Set([
  "payroll_summary",
  "dctfweb_receipt",
  "darf_guide",
  "payment_receipt",
  "accounting_statement",
  "other",
]);

export const DARF_DOCUMENT_TYPES = Object.freeze([
  { value: "payroll_summary", label: "Resumo de pró-labore / folha" },
  { value: "dctfweb_receipt", label: "Recibo DCTFWeb" },
  { value: "darf_guide", label: "DARF / guia emitida" },
  { value: "payment_receipt", label: "Comprovante bancário" },
  { value: "accounting_statement", label: "Demonstrativo da contabilidade" },
  { value: "other", label: "Outro documento" },
]);

function optionalDate(value) {
  if (value == null || value === "") return "";
  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const parsed = new Date(text + "T12:00:00");
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.getFullYear() === Number(text.slice(0, 4))
    && parsed.getMonth() + 1 === Number(text.slice(5, 7))
    && parsed.getDate() === Number(text.slice(8, 10))
    ? text
    : "";
}

function optionalMoney(raw, key) {
  return raw[key] == null || raw[key] === "" ? null : round2(raw[key]);
}

export function normalizeDarfReconciliationMap(value) {
  if (value == null) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Conciliação DARF: mapa inválido.");
  }

  const output = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) {
      throw new Error(`Conciliação DARF: competência inválida (${key}).`);
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Conciliação DARF: registro inválido em ${key}.`);
    }

    const documents = Array.isArray(raw.documents) ? raw.documents : [];
    if (documents.length > 100) {
      throw new Error(`Conciliação DARF: limite de documentos excedido em ${key}.`);
    }

    output[key] = {
      guideReference: String(raw.guideReference || "").slice(0, 100),
      guideInssCode: String(raw.guideInssCode || "").slice(0, 40),
      guideIrrfCode: String(raw.guideIrrfCode || "").slice(0, 40),
      guideDeclaredTotal: optionalMoney(raw, "guideDeclaredTotal"),
      guideIssueDate: optionalDate(raw.guideIssueDate),
      guideDueDate: optionalDate(raw.guideDueDate),
      guideInssAmount: optionalMoney(raw, "guideInssAmount"),
      guideIrrfAmount: optionalMoney(raw, "guideIrrfAmount"),
      guideOtherCharges: optionalMoney(raw, "guideOtherCharges"),
      guideOffsets: optionalMoney(raw, "guideOffsets"),
      paymentDate: optionalDate(raw.paymentDate),
      paymentAmount: optionalMoney(raw, "paymentAmount"),
      paymentReference: String(raw.paymentReference || "").slice(0, 120),
      notes: String(raw.notes || "").slice(0, 2000),
      calculatedAt: String(raw.calculatedAt || "").slice(0, 40),
      calculationSnapshot: raw.calculationSnapshot && typeof raw.calculationSnapshot === "object"
        && !Array.isArray(raw.calculationSnapshot)
        ? {
            competenceKey: String(raw.calculationSnapshot.competenceKey || key),
            proLabore: round2(raw.calculationSnapshot.proLabore),
            proLaboreSource: String(raw.calculationSnapshot.proLaboreSource || ""),
            inss: round2(raw.calculationSnapshot.inss),
            inssBase: round2(raw.calculationSnapshot.inssBase),
            inssRate: Math.max(0, Number(raw.calculationSnapshot.inssRate) || 0),
            irrf: round2(raw.calculationSnapshot.irrf),
            irrfSource: String(raw.calculationSnapshot.irrfSource || ""),
            irrfBase: round2(raw.calculationSnapshot.irrfBase),
            irrfDeduction: round2(raw.calculationSnapshot.irrfDeduction),
            irrfLegalDeductions: round2(raw.calculationSnapshot.irrfLegalDeductions),
            irrfSimplifiedDeduction: round2(raw.calculationSnapshot.irrfSimplifiedDeduction),
            irrfDeductionMethod: String(raw.calculationSnapshot.irrfDeductionMethod || ""),
            irrfDependents: Math.max(0, Math.floor(Number(raw.calculationSnapshot.irrfDependents) || 0)),
            irrfPension: round2(raw.calculationSnapshot.irrfPension),
            irrfRate: Math.max(0, Number(raw.calculationSnapshot.irrfRate) || 0),
            irrfBracketLimit: raw.calculationSnapshot.irrfBracketLimit == null
              ? null : round2(raw.calculationSnapshot.irrfBracketLimit),
            irrfBracketDeduction: round2(raw.calculationSnapshot.irrfBracketDeduction),
            irrfNormalTax: round2(raw.calculationSnapshot.irrfNormalTax),
            irrfReduction: round2(raw.calculationSnapshot.irrfReduction),
            total: round2(raw.calculationSnapshot.total),
          }
        : null,
      documents: documents.map((document, index) => {
        if (!document || typeof document !== "object" || Array.isArray(document)) {
          throw new Error(`Conciliação DARF: documento ${index + 1} inválido em ${key}.`);
        }
        const type = String(document.type || "other");
        if (!DOCUMENT_TYPES.has(type)) {
          throw new Error(`Conciliação DARF: tipo de documento inválido em ${key}.`);
        }
        const storagePath = String(document.storagePath || "");
        if (!storagePath || storagePath.length > 500 || !storagePath.includes(`/darf/${key}/`)) {
          throw new Error(`Conciliação DARF: caminho de documento inválido em ${key}.`);
        }
        const mimeType = String(document.mimeType || "");
        if (!["application/pdf", "image/jpeg", "image/png"].includes(mimeType)) {
          throw new Error(`Conciliação DARF: formato de documento inválido em ${key}.`);
        }
        return {
          id: String(document.id || `${key}-doc-${index + 1}`).slice(0, 100),
          type,
          name: String(document.name || "Documento").slice(0, 180),
          storagePath,
          mimeType,
          size: Math.max(0, Math.floor(Number(document.size) || 0)),
          uploadedAt: String(document.uploadedAt || "").slice(0, 40),
        };
      }),
    };
  }

  return output;
}

/**
 * Compares three independent layers: payroll/tax calculation, official DARF
 * guide, and actual bank settlement. It does not replace source documents.
 */
export function calculateDarfReconciliation(calculated = {}, record = {}) {
  const estimatedTotal = round2(calculated.total);
  const hasGuideComposition = record.guideInssAmount != null
    && record.guideIrrfAmount != null;
  const hasGuide = hasGuideComposition || record.guideDeclaredTotal != null;
  const guideInss = round2(record.guideInssAmount);
  const guideIrrf = round2(record.guideIrrfAmount);
  const guideOther = round2(record.guideOtherCharges);
  const guideOffsets = round2(record.guideOffsets);
  const guideComponentsTotal = round2(guideInss + guideIrrf + guideOther - guideOffsets);
  const guideTotal = record.guideDeclaredTotal == null
    ? guideComponentsTotal
    : round2(record.guideDeclaredTotal);
  const guideComponentsDifference = record.guideDeclaredTotal != null && hasGuideComposition
    ? round2(Math.abs(guideTotal - guideComponentsTotal))
    : null;
  const guideDifference = hasGuide ? round2(Math.abs(guideTotal - estimatedTotal)) : null;
  const paymentAmount = round2(record.paymentAmount);
  const hasPaymentAmount = record.paymentAmount != null && record.paymentAmount !== "";
  const hasPaymentDate = Boolean(record.paymentDate);
  const hasPaymentDetails = hasPaymentAmount || hasPaymentDate;
  const hasPayment = hasPaymentAmount && hasPaymentDate;
  const paymentDifference = hasGuide && hasPaymentAmount
    ? round2(Math.abs(paymentAmount - guideTotal))
    : null;
  const tolerance = 0.10;

  let status = "missing_guide";
  if (hasPaymentDetails && !hasGuide) status = "payment_without_guide";
  if (hasGuide) {
    status = guideDifference <= tolerance ? "guide_matches_calculation" : "guide_divergence";
  }
  if (hasGuide && hasPaymentDetails && !hasPayment) status = "payment_incomplete";
  if (hasGuide && hasPayment) {
    status = paymentDifference <= tolerance
      ? (guideDifference <= tolerance ? "fully_reconciled" : "payment_matches_guide")
      : "payment_divergence";
  }

  return {
    estimatedTotal,
    guideComponentsTotal,
    guideDeclaredTotal: record.guideDeclaredTotal == null ? null : round2(record.guideDeclaredTotal),
    guideComponentsDifference,
    guideTotal,
    guideDifference,
    paymentAmount,
    paymentDifference,
    hasGuide,
    hasGuideComposition,
    hasPayment,
    hasPaymentDetails,
    hasPaymentAmount,
    hasPaymentDate,
    status,
  };
}
