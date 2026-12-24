"use client";

import { useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { calculateDarfReconciliation, DARF_DOCUMENT_TYPES } from "../lib/darfReconciliation";

const BUCKET = "darf-documents";
const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const EMPTY_RECORD = {
  guideReference: "",
  guideInssCode: "",
  guideIrrfCode: "",
  guideDeclaredTotal: "",
  guideIssueDate: "",
  guideDueDate: "",
  guideInssAmount: "",
  guideIrrfAmount: "",
  guideOtherCharges: "",
  guideOffsets: "",
  paymentDate: "",
  paymentAmount: "",
  paymentReference: "",
  notes: "",
  documents: [],
};

const FIELD_STYLE = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid #E0D8CE",
  borderRadius: 9,
  padding: "9px 10px",
  fontSize: 12,
  color: "#1A1A1A",
  background: "#fff",
  fontFamily: "inherit",
};

function money(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number(value) || 0);
}

function safeName(value) {
  return String(value || "documento")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90) || "documento";
}

function statusLabel(status) {
  const labels = {
    missing_guide: "Aguardando guia oficial",
    payment_without_guide: "Pagamento informado sem guia anexada",
    payment_incomplete: "Dados de pagamento incompletos",
    guide_matches_calculation: "Guia confere com o cálculo",
    guide_divergence: "Divergência: cálculo × guia",
    payment_matches_guide: "Pagamento confere com a guia; cálculo diverge",
    payment_divergence: "Divergência: guia × pagamento",
    fully_reconciled: "Cálculo, guia e pagamento conciliados",
  };
  return labels[status] || "Em conferência";
}

function Field({ label, name, value, onChange, type = "text", step }) {
  return (
    <label style={{ display: "block", minWidth: 0 }}>
      <span style={{ display: "block", fontSize: 10, color: "#8B7F72", marginBottom: 4 }}>{label}</span>
      <input
        type={type}
        step={step}
        value={value ?? ""}
        onChange={event => onChange(name, event.target.value)}
        style={FIELD_STYLE}
      />
    </label>
  );
}

export function DarfReconciliation({ competence, calculation, record, onSave }) {
  const [draft, setDraft] = useState({ ...EMPTY_RECORD, ...(record || {}) });
  const [documentType, setDocumentType] = useState("darf_guide");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const reconciliation = useMemo(
    () => calculateDarfReconciliation(draft.calculationSnapshot || calculation || {}, draft),
    [calculation, draft],
  );
  const auditCalculation = draft.calculationSnapshot || calculation;

  const update = (name, value) => setDraft(current => ({ ...current, [name]: value }));

  const save = async (nextDraft = draft) => {
    setBusy(true);
    setMessage("");
    try {
      const snapshot = {
        ...nextDraft,
        calculationSnapshot: { ...(calculation || {}) },
        calculatedAt: new Date().toISOString(),
      };
      await onSave(competence, snapshot);
      setDraft(snapshot);
      setMessage("Conciliação salva com memória de cálculo.");
    } catch (error) {
      setMessage(error?.message || "Não foi possível salvar a conciliação.");
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const uploadDocument = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setMessage("Formato não permitido. Use PDF, JPG ou PNG.");
      return;
    }
    if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
      setMessage("O documento deve ter até 15 MB.");
      return;
    }

    setBusy(true);
    setMessage("");
    let storagePath = "";
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData?.user?.id) throw userError || new Error("Sessão indisponível.");
      const id = crypto.randomUUID();
      storagePath = `${userData.user.id}/darf/${competence}/${id}-${safeName(file.name)}`;
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, file, {
          contentType: file.type,
          upsert: false,
        });
      if (uploadError) throw uploadError;

      const document = {
        id,
        type: documentType,
        name: file.name.slice(0, 180),
        storagePath,
        mimeType: file.type,
        size: file.size,
        uploadedAt: new Date().toISOString(),
      };
      const next = {
        ...draft,
        documents: [...(draft.documents || []), document],
        calculationSnapshot: { ...(calculation || {}) },
        calculatedAt: new Date().toISOString(),
      };
      await onSave(competence, next);
      setDraft(next);
      setMessage("Documento anexado e registrado na conciliação.");
    } catch (error) {
      if (storagePath) {
        await supabase.storage.from(BUCKET).remove([storagePath]).catch(() => {});
      }
      setMessage(error?.message || "Falha ao anexar o documento. Confirme se a migração de storage foi aplicada.");
    } finally {
      setBusy(false);
    }
  };

  const openDocument = async document => {
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setMessage("O navegador bloqueou a nova aba. Permita a abertura de links e tente novamente.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(document.storagePath, 600);
      if (error) throw error;
      if (!data?.signedUrl) throw new Error("Link temporário não disponível.");
      popup.location.href = data.signedUrl;
    } catch (error) {
      popup.close();
      setMessage(error?.message || "Não foi possível abrir o documento.");
    } finally {
      setBusy(false);
    }
  };

  const removeDocument = async document => {
    if (!window.confirm(`Excluir o documento “${document.name}” do armazenamento privado?`)) return;
    setBusy(true);
    setMessage("");
    try {
      const next = {
        ...draft,
        documents: (draft.documents || []).filter(item => item.id !== document.id),
        calculationSnapshot: { ...(calculation || {}) },
        calculatedAt: new Date().toISOString(),
      };
      await onSave(competence, next);
      setDraft(next);
      const { error } = await supabase.storage.from(BUCKET).remove([document.storagePath]);
      if (error) {
        setMessage("Referência removida da conciliação, mas o arquivo permaneceu no armazenamento. A exclusão física pode ser tentada novamente.");
        return;
      }
      setMessage("Documento removido.");
    } catch (error) {
      setMessage(error?.message || "Não foi possível remover o documento.");
    } finally {
      setBusy(false);
    }
  };

  const calculationRows = [
    ["Pró-labore utilizado", money(auditCalculation?.proLabore)],
    ["Origem do pró-labore", auditCalculation?.proLaboreSource || "—"],
    ["Base do INSS", money(auditCalculation?.inssBase)],
    [`INSS (${((Number(auditCalculation?.inssRate) || 0) * 100).toFixed(2)}%)`, money(auditCalculation?.inss)],
    ["Base de cálculo do IRRF", money(auditCalculation?.irrfBase)],
    ["Deduções legais (INSS, dependentes e pensão)", money(auditCalculation?.irrfLegalDeductions)],
    ["Desconto simplificado de referência", money(auditCalculation?.irrfSimplifiedDeduction)],
    ["Deduções escolhidas", auditCalculation?.irrfDeductionMethod === "legal_deductions" ? "Legais" : "Simplificado"],
    ["Dependentes considerados", String(auditCalculation?.irrfDependents ?? 0)],
    ["Pensão alimentícia dedutível", money(auditCalculation?.irrfPension)],
    ["Dedução da faixa da tabela", money(auditCalculation?.irrfBracketDeduction)],
    [`Alíquota da faixa do IRRF (${((Number(auditCalculation?.irrfRate) || 0) * 100).toFixed(2)}%)`, money(auditCalculation?.irrfNormalTax)],
    ["Redução legal do IRRF", money(auditCalculation?.irrfReduction)],
    [`IRRF (${auditCalculation?.irrfSource || "—"})`, money(auditCalculation?.irrf)],
  ];

  const statusColor = reconciliation.status === "fully_reconciled"
    ? "#26734D"
    : ["guide_divergence", "payment_divergence", "payment_matches_guide"].includes(reconciliation.status)
      ? "#B54735"
      : "#8A6A28";

  return (
    <div style={{ marginTop: 14, border: "1px solid #E0D8CE", borderRadius: 14, background: "#fff", padding: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <div>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "#0F1E35" }}>Conciliação documental do DARF</p>
          <p style={{ margin: "3px 0 0", fontSize: 10, color: "#8B7F72" }}>Competência {competence} · memória de cálculo, guia oficial e pagamento</p>
        </div>
        <span style={{ fontSize: 9, lineHeight: 1.35, color: statusColor, background: "#F7F5F2", borderRadius: 8, padding: "6px 8px", textAlign: "right", maxWidth: 130 }}>
          {statusLabel(reconciliation.status)}
        </span>
      </div>

      <div style={{ background: "#F7F9FC", borderRadius: 10, padding: 10, marginBottom: 12 }}>
        <p style={{ margin: "0 0 7px", fontSize: 10, color: "#1A3055", fontWeight: 700, letterSpacing: 0.6 }}>1. COMPOSIÇÃO CALCULADA PELO APLICATIVO</p>
        {calculationRows.map(([label, value]) => (
          <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "3px 0", borderBottom: "1px solid #E8EEF5" }}>
            <span style={{ fontSize: 10, color: "#586579" }}>{label}</span>
            <span style={{ fontSize: 10, color: "#1A1A1A", fontWeight: 600, textAlign: "right" }}>{value}</span>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "#0F1E35" }}>DARF calculado</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#0F1E35" }}>{money(auditCalculation?.total)}</span>
        </div>
      </div>

      <p style={{ margin: "12px 0 7px", fontSize: 10, color: "#1A3055", fontWeight: 700, letterSpacing: 0.6 }}>2. VALORES DA GUIA OFICIAL</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Field label="Número / referência da guia" name="guideReference" value={draft.guideReference} onChange={update}/>
        <Field label="Código de receita do INSS" name="guideInssCode" value={draft.guideInssCode} onChange={update}/>
        <Field label="Código de receita do IRRF" name="guideIrrfCode" value={draft.guideIrrfCode} onChange={update}/>
        <Field label="Emissão da guia" name="guideIssueDate" value={draft.guideIssueDate} onChange={update} type="date"/>
        <Field label="Vencimento" name="guideDueDate" value={draft.guideDueDate} onChange={update} type="date"/>
        <Field label="INSS na guia (R$)" name="guideInssAmount" value={draft.guideInssAmount} onChange={update} type="number" step="0.01"/>
        <Field label="IRRF na guia (R$)" name="guideIrrfAmount" value={draft.guideIrrfAmount} onChange={update} type="number" step="0.01"/>
        <Field label="Multa / juros / outros (R$)" name="guideOtherCharges" value={draft.guideOtherCharges} onChange={update} type="number" step="0.01"/>
        <Field label="Compensações / abatimentos (R$)" name="guideOffsets" value={draft.guideOffsets} onChange={update} type="number" step="0.01"/>
        <Field label="Total declarado na guia (R$)" name="guideDeclaredTotal" value={draft.guideDeclaredTotal} onChange={update} type="number" step="0.01"/>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #EEE" }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: "#444" }}>Soma dos componentes informados</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: "#0F1E35" }}>{money(reconciliation.guideComponentsTotal)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "7px 0" }}>
        <span style={{ fontSize: 10, color: "#666" }}>Diferença entre soma e total declarado na guia</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: reconciliation.guideComponentsDifference > 0.10 ? "#B54735" : "#26734D" }}>{reconciliation.guideComponentsDifference == null ? "—" : money(reconciliation.guideComponentsDifference)}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #EEE" }}>
        <span style={{ fontSize: 11, fontWeight: 600, color: "#444" }}>Total oficial da guia</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: "#0F1E35" }}>{reconciliation.hasGuide ? money(reconciliation.guideTotal) : "—"}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "7px 0" }}>
        <span style={{ fontSize: 10, color: "#666" }}>Diferença absoluta para o cálculo</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: reconciliation.hasGuide && reconciliation.guideDifference > 0.10 ? "#B54735" : "#26734D" }}>{reconciliation.hasGuide ? money(reconciliation.guideDifference) : "—"}</span>
      </div>

      <p style={{ margin: "12px 0 7px", fontSize: 10, color: "#1A3055", fontWeight: 700, letterSpacing: 0.6 }}>3. PAGAMENTO EFETIVO</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <Field label="Data do pagamento" name="paymentDate" value={draft.paymentDate} onChange={update} type="date"/>
        <Field label="Valor efetivamente pago (R$)" name="paymentAmount" value={draft.paymentAmount} onChange={update} type="number" step="0.01"/>
        <div style={{ gridColumn: "1 / -1" }}>
          <Field label="Identificação / referência bancária" name="paymentReference" value={draft.paymentReference} onChange={update}/>
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "7px 0" }}>
        <span style={{ fontSize: 10, color: "#666" }}>Diferença absoluta para o valor da guia</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: reconciliation.hasPaymentAmount && reconciliation.hasGuide && reconciliation.paymentDifference > 0.10 ? "#B54735" : "#26734D" }}>{reconciliation.hasPaymentAmount && reconciliation.hasGuide ? money(reconciliation.paymentDifference) : "—"}</span>
      </div>

      <p style={{ margin: "12px 0 7px", fontSize: 10, color: "#1A3055", fontWeight: 700, letterSpacing: 0.6 }}>4. DOCUMENTOS COMPROBATÓRIOS</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, alignItems: "end" }}>
        <label style={{ display: "block" }}>
          <span style={{ display: "block", fontSize: 10, color: "#8B7F72", marginBottom: 4 }}>Tipo de documento</span>
          <select value={documentType} onChange={event => setDocumentType(event.target.value)} style={FIELD_STYLE}>
            {DARF_DOCUMENT_TYPES.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <label style={{ display: "block" }}>
          <span style={{ display: "block", fontSize: 10, color: "#8B7F72", marginBottom: 4 }}>Anexar PDF / JPG / PNG (até 15 MB)</span>
          <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={uploadDocument} disabled={busy} style={{ ...FIELD_STYLE, padding: "6px 7px", fontSize: 10 }}/>
        </label>
      </div>
      {(draft.documents || []).length > 0 ? (
        <div style={{ marginTop: 9, display: "grid", gap: 6 }}>
          {(draft.documents || []).map(document => (
            <div key={document.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "#F8F7F5", borderRadius: 8, padding: "7px 9px" }}>
              <div style={{ minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 10, color: "#333", overflowWrap: "anywhere" }}>{document.name}</p>
                <p style={{ margin: "2px 0 0", fontSize: 9, color: "#8B7F72" }}>{DARF_DOCUMENT_TYPES.find(item => item.value === document.type)?.label || "Documento"}</p>
              </div>
              <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                <button type="button" onClick={() => openDocument(document)} disabled={busy} style={{ border: 0, borderRadius: 7, padding: "6px 8px", background: "#E8EEF5", color: "#1A3055", fontSize: 9 }}>Abrir</button>
                <button type="button" onClick={() => removeDocument(document)} disabled={busy} style={{ border: 0, borderRadius: 7, padding: "6px 8px", background: "#FFF0EE", color: "#B54735", fontSize: 9 }}>Excluir</button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p style={{ margin: "7px 0 0", fontSize: 10, color: "#999" }}>Nenhum documento anexado nesta competência.</p>
      )}

      <label style={{ display: "block", marginTop: 10 }}>
        <span style={{ display: "block", fontSize: 10, color: "#8B7F72", marginBottom: 4 }}>Observações / justificativa de diferenças</span>
        <textarea
          value={draft.notes || ""}
          onChange={event => update("notes", event.target.value)}
          rows={3}
          maxLength={2000}
          style={{ ...FIELD_STYLE, resize: "vertical" }}
        />
      </label>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 11 }}>
        <span style={{ fontSize: 9, color: "#8B7F72", lineHeight: 1.4 }}>
          Arquivos em armazenamento privado. Links temporários expiram em 10 minutos. O backup inclui metadados, não os arquivos binários.
          {draft.calculatedAt ? ` Memória de cálculo salva em ${new Date(draft.calculatedAt).toLocaleString("pt-BR")}.` : ""}
        </span>
        <button type="button" onClick={() => save()} disabled={busy} style={{ background: "linear-gradient(135deg,#0F1E35,#1A3055)", border: 0, borderRadius: 9, padding: "9px 13px", color: "#fff", fontSize: 10, fontWeight: 700, opacity: busy ? 0.6 : 1 }}>
          {busy ? "Salvando…" : "Salvar conciliação"}
        </button>
      </div>
      {message && <p role="status" style={{ margin: "8px 0 0", fontSize: 10, color: message.includes("não foi possível") || message.includes("Falha") ? "#B54735" : "#26734D" }}>{message}</p>}
    </div>
  );
}
