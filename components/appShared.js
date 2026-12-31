import { sSet } from "../lib/storage";
import { calcINSS, calcIRRF, calcRecommendedPL, getSalarioMinimo } from "../lib/taxes";
import { calculateCompetenceDarf, getObligationPaymentStatus } from "../lib/payables";

/* ─── Logo ─────────────────────────────────────── */
const LOGO = "/assets/logo-horizontal.jpeg";

/* ─── Constants ─────────────────────────────────── */
const MONTHS = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
const TIPOS_DESP = ["DAS","DARF (INSS + IRRF PF)","Pró-Labore","Taxa","Imposto","Conta Bancária","Contabilidade","Escritório Virtual","Material","Outros"];
const TIPOS_REC  = ["Recebimento de Clientes","Estorno"];
const ESPS       = ["Endodontia","Ortodontia"];
const SAL_MIN    = getSalarioMinimo;

/* ─── Theme ──────────────────────────────────────── */
const C = {
  bg:"#F2F0ED", navy:"#0F1E35", navyMid:"#1A3055", navyLight:"#E8EEF5",
  gold:"#C8A96E", red:"#C0392B", redLight:"#FFF0EE",
  text:"#1A1A1A", muted:"#8B7F72", border:"#E0D8CE",
};
const iSt = { width:"100%", background:"white", border:"1px solid #E0D8CE", borderRadius:12, padding:"12px 14px", fontSize:15, fontFamily:"inherit", color:"#1A1A1A", outline:"none", boxSizing:"border-box" };

/* ─── Helpers ────────────────────────────────────── */
const fmtBRL  = v => new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(v||0);
const parseBRL= v => parseFloat(String(v).replace(/\./g,"").replace(",","."))||0;
const fmtIn   = v => { const d=String(v).replace(/\D/g,""); if(!d)return""; return(parseInt(d,10)/100).toFixed(2).replace(".",",").replace(/\B(?=(\d{3})+(?!\d))/g,"."); };
const fmtDoc = v => {
  const d=v.replace(/\D/g,"");
  if(d.length<=11){
    // CPF: 000.000.000-00
    return d.slice(0,11).replace(/(\d{3})(\d)/,"$1.$2").replace(/(\d{3})(\d)/,"$1.$2").replace(/(\d{3})(\d{1,2})$/,"$1-$2");
  } else {
    // CNPJ: 00.000.000/0000-00
    return d.slice(0,14).replace(/^(\d{2})(\d)/,"$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/,"$1.$2.$3").replace(/\.(\d{3})(\d)/,".$1/$2").replace(/(\d{4})(\d)/,"$1-$2");
  }
};

const createBlankForm = (date = new Date()) => ({
  valor: "",
  data: date.toISOString().split("T")[0],
  competencia: "",
  nome: "",
  cnpj: "",
  telefone: "",
  cep: "",
  endereco: "",
  email: "",
  especialidade: "",
  dente: "",
  categoria: "",
  descricao: "",
  notaGerada: false,
  numeroNota: "",
  recebido: false,
  municipioPrestacao: "Aracaju/SE",
  cnae: "8630-5/04",
  codigoServico: "04.12.01",
  nbs: "1.2301.23.00",
  indOp: "030102",
  descontoAtivo: false,
  descontoTipo: "valor",
  descontoValor: "",
  issMunicipal: false,
  descricaoServico: "Prestação de serviço odontológico (8630-5/04) nos dias: ",
  saveAsFav: false,
  beneficiarioNome: "",
  beneficiarioCpf: "",
  pjCnpj: "",
  origemLucro: "apurados_2026",
  aprovacaoDistribuicao: "",
  pagamentoPrevistoOriginal: "",
});

const formatPhone = value => {
  const d = String(value || "").replace(/\D/g, "").slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3").replace(/-$/, "");
  return d.replace(/^(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3").replace(/-$/, "");
};

const formatCep = value => {
  const d = String(value || "").replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

const storedMoneyInput = value => value ? fmtIn(String(Math.round(Number(value) * 100))) : "";

/* ─── Storage / Supabase ─────────────────────────── */

/* ─── Tax Calculations ───────────────────────────── */
async function cascadePL(txs, manual = {}, { persist = true, ...taxOptions } = {}) {
  const keys = new Set();

  (txs || [])
    .filter(t => t?.tipo === "receita" && t?.data)
    .forEach(t => {
      const d = new Date(t.data + "T12:00:00");
      if (!Number.isNaN(d.getTime())) {
        keys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
      }
    });

  Object.keys(manual || {}).forEach(key => keys.add(key));

  const map = {};

  for (const key of [...keys].sort()) {
    if (manual?.[key] != null && Number.isFinite(Number(manual[key]))) {
      map[key] = Math.max(0, Number(manual[key]));
      continue;
    }

    const [y, ms] = key.split("-");
    const yNum = Number(y);
    const mNum = Number(ms) - 1;

    if (!Number.isFinite(yNum) || !Number.isFinite(mNum)) continue;

    map[key] = calcRecommendedPL(txs, map, yNum, mNum, taxOptions);
  }

  // Durante hidratação e cálculos de apresentação, o mapa é derivado em memória.
  // A persistência só ocorre quando a chamada vem de uma ação explícita.
  if (persist) await sSet("pj_pl", map);
  return map;
}

/* ─── Ordenação estável ───────────────────────────── */
const sortTransactions = list => [...(Array.isArray(list) ? list : [])].sort((a,b)=>{
  const da=String(a?.data||"");
  const db=String(b?.data||"");
  if(da!==db) return db.localeCompare(da);
  return String(b?.id||"").localeCompare(String(a?.id||""));
});

const sortFavorites = list => [...(Array.isArray(list) ? list : [])].sort((a,b)=>{
  const na=String(a?.nome||"").trim();
  const nb=String(b?.nome||"").trim();
  return na.localeCompare(nb,"pt-BR",{sensitivity:"base",numeric:true});
});

/* ══════════════════════════════════════════════════ */
function getPreviousMonthPayables({txs, effectivePlMap, plManualMap = {}, accountingPlMap = {}, ctbMap, year, month, calcTributacao, calcIRRF, dasPaidMap = {}, activityStartDate, regimeTributario = 'simples_puro'}) {
  const previous = new Date(Number(year), Number(month) - 1, 1);
  const py = previous.getFullYear();
  const pm = previous.getMonth();
  const key = String(py) + "-" + String(pm + 1).padStart(2, "0");
  const revenue = (Array.isArray(txs) ? txs : [])
    .filter(t => t?.tipo === "receita" && t?.data)
    .filter(t => {
      const d = new Date(String(t.data).slice(0, 10) + "T12:00:00");
      return !Number.isNaN(d.getTime()) && d.getFullYear() === py && d.getMonth() === pm;
    })
    .reduce((s, t) => s + Math.max(0, Number(t.valor) || 0), 0);

  const taxation = typeof calcTributacao === "function"
    ? calcTributacao(txs, effectivePlMap || {}, py, pm, revenue, {
      dasPaidMap,
      activityStartDate,
      regimeTributario,
      cbsIbsRegime: regimeTributario === 'simples_hibrido' ? 'regular' : 'simples',
    })
    : { das: 0 };

  const payrollTaxes = calculateCompetenceDarf({
    transactions: txs,
    year: py,
    month: pm,
    effectivePlMap: effectivePlMap || {},
    plManualMap,
    accountingPlMap,
    calcRecommendedPL,
    calcINSS,
    calcIRRF,
    taxOptions: { dasPaidMap, activityStartDate },
  });
  const darfAmount = payrollTaxes.total;
  const ctb = Math.max(0, Number(ctbMap?.[key]) || 0);

  const due = (day, label, amount, paymentStatus = null) => {
    const d = new Date(Number(year), Number(month), day);
    const today = new Date();
    const selectedIsCurrentMonth = today.getFullYear() === Number(year) && today.getMonth() === Number(month);
    let timing = "Vencimento dia " + day;
    if (selectedIsCurrentMonth) {
      const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const diff = Math.round((d - todayStart) / 86400000);
      if (diff === 0) timing = "Vence hoje";
      else if (diff > 0) timing = "Vence em " + diff + " dia" + (diff === 1 ? "" : "s");
      else timing = "Vencido há " + Math.abs(diff) + " dia" + (Math.abs(diff) === 1 ? "" : "s");
    }
    return {
      label,
      amount: amount == null ? null : Math.max(0, Number(amount) || 0),
      dueDate: d,
      timing: amount == null ? 'Pendente de parâmetros CBS/IBS' : timing,
      paymentStatus,
    };
  };

  const paymentReference = {
    competenceYear: py,
    competenceMonth: pm,
    cashYear: Number(year),
    cashMonth: Number(month),
  };
  const dasAmount = taxation?.das == null
    ? null
    : Math.max(0, Number(taxation.das) || 0);
  const dasPaymentStatus = dasAmount == null ? null : getObligationPaymentStatus(txs, {
    ...paymentReference,
    payableType: "das",
    expectedAmount: dasAmount,
  });
  const darfPaymentStatus = getObligationPaymentStatus(txs, {
    ...paymentReference,
    payableType: "darf",
    expectedAmount: darfAmount,
  });
  const accountingPaymentStatus = getObligationPaymentStatus(txs, {
    ...paymentReference,
    payableType: "accounting",
    expectedAmount: ctb,
  });

  const items = [
    due(20, "DAS", dasAmount, dasPaymentStatus),
    due(20, "DARF (INSS + IRRF PF)", darfAmount, darfPaymentStatus),
    due(15, "Contabilidade", ctb, accountingPaymentStatus),
  ];

  return {
    competenceLabel: MONTHS[pm] + " " + py,
    items,
    total: items.some(item => item.amount == null)
      ? null
      : items.reduce((s, item) => s + item.amount, 0),
  };
}

/* ─── Tab Components ─────────────────────────────── */


export {
  LOGO, MONTHS, TIPOS_DESP, TIPOS_REC, ESPS, SAL_MIN, C, iSt,
  fmtBRL, parseBRL, fmtIn, fmtDoc, createBlankForm, formatPhone, formatCep,
  storedMoneyInput, cascadePL, sortTransactions, sortFavorites,
  getPreviousMonthPayables,
};
