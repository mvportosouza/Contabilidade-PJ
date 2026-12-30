'use client';
import Image from "next/image";
import { useState, useEffect, useRef, useMemo } from "react";
import { deleteAllAppData, sGet, sSet, replaceState, syncPendingChanges } from "../lib/storage";
import { useLocalVaultControls } from "../lib/localVaultContext";
import { inspectUnscopedLegacyStorage, createUnscopedLegacyArchivePayload } from "../lib/localLegacyArchive";
import { normalizeExpenseCategory, normalizeExpenseTransaction, normalizeExpenseFavorite } from "../lib/expenseCategories";
import { updatePassword, deleteAccount } from "../lib/auth";
import { ACCOUNTING_PL_BY_MONTH, COMPANY_ACTIVITY_START_DATE, reconcileLegacyAccountingPL, reconcileNoopManualPLOverrides } from "../lib/accounting";
import { BACKUP_VERSION, MAX_BACKUP_BYTES, cryptoId, formatCnpj, isValidCnpj, isValidCpf, normalizeBackup, normalizeCnpj, normalizeDateOnly, normalizeEmpresa, normalizeMonthKey, normalizeSocio } from "../lib/validators";
import { calculateMonthlyDividends, distributionObservation, updateDistributionCompanyData, withCalculatedDividendHistory } from "../lib/dividends";
import { calculateMonthlyFinance } from "../lib/finance";
import {
  calcINSS,
  calcIRRF,
  calcRecommendedPL,
  calcTributacao,
} from "../lib/taxes";
import { deriveDASPaidMapFromTransactions } from "../lib/dasPayments";
import { getFixedExpenseObservation, getLaunchSuggestion } from "../lib/transactionSuggestions";
import {
  LOGO, MONTHS, TIPOS_DESP, TIPOS_REC, ESPS, SAL_MIN, C, iSt,
  fmtBRL, parseBRL, fmtIn, fmtDoc, createBlankForm, formatPhone, formatCep,
  storedMoneyInput, cascadePL, sortTransactions, sortFavorites,
  getPreviousMonthPayables,
} from "./appShared";
import {
  Modal, Card, SmLabel, Field, Div, Pill, CloseBtn,
  TogBtn, ChkBox, MoneyIn,
} from "./AppUI";
import { DashTab } from "./Dashboard/HomeTab";
import { LancTab } from "./Dashboard/FinanceTab";
import { StatTab } from "./Dashboard/StatisticsTab";
import { AnualTab } from "./Dashboard/AnnualTab";
import { PlanejamentoPF } from "./Dashboard/PlanejamentoPF";
import { TxCard } from "./Transactions/TransactionCard";
import { supabase } from "../lib/supabaseClient";
import { generateTransactionsReportPdf } from "../lib/pdf";

function isProLaboreCategory(category) {
  const normalized = String(category || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return normalized.includes("pro-labore") || normalized.includes("prolabore");
}

function proLaboreObservation(data, partnerName) {
  const normalizedDate = normalizeDateOnly(data);
  if (!normalizedDate || !partnerName) return "";
  const [year, month] = normalizedDate.split("-").map(Number);
  return `Pró-Labore — ${partnerName} — referente ao mês de ${MONTHS[month - 1]} ${year}`;
}
function createBlankEmpresa() {
  return { cnpj:"", inscricaoMunicipal:"", razaoSocial:"", dataAbertura:"", endereco:"", cep:"", email:"", telefone:"" };
}

function App() {
  const now=new Date();
  const localVaultControls = useLocalVaultControls();
  const [tab,setTab]=useState("dashboard");
  const [month,setMonth]=useState(now.getMonth());
  const [year,setYear]=useState(now.getFullYear());
  const [txs,setTxs]=useState([]);
  const [favs,setFavs]=useState([]);
  const [socios,setSocios]=useState([]);
  const [empresa,setEmpresa]=useState(()=>createBlankEmpresa());
  const [empresaDraft,setEmpresaDraft]=useState(()=>createBlankEmpresa());
  const [plMap,setPlMap]=useState({});
  const [dasPaidMap,setDasPaidMap]=useState({});
  const [plInputDirty,setPlInputDirty]=useState(false);
  const [plManual,setPlManual]=useState({});
  const [ctbMap,setCtbMap]=useState({});
  const [irrfMap,setIrrfMap]=useState({});
  const [pfOtherIncomeMap,setPfOtherIncomeMap]=useState({});
  const [saldoDia01Map,setSaldoDia01Map]=useState({});
  const [saldoDia01In,setSaldoDia01In]=useState("");
  const [plIn,setPlIn]=useState("");
  const [ctbIn,setCtbIn]=useState("");
  const [showForm,setShowForm]=useState(false);
  const [formTipo,setFormTipo]=useState("receita");
  const [editId,setEditId]=useState(null);
  const [showFavPick,setShowFavPick]=useState(false);
  const [notaModal,setNotaModal]=useState(null);
  const [drillModal,setDrillModal]=useState(null);
  const [showSettings,setShowSettings]=useState(false);
  const [showEmpresa,setShowEmpresa]=useState(false);
  const [showSocios,setShowSocios]=useState(false);
  const [socioDraft,setSocioDraft]=useState({id:"",nome:"",cpf:""});
  const [showChangePassword,setShowChangePassword]=useState(false);
  const [newPassword,setNewPassword]=useState("");
  const [confirmPassword,setConfirmPassword]=useState("");
  const [showTaxation,setShowTaxation]=useState(false);
  const [showFavorites,setShowFavorites]=useState(false);
  const [favoriteEdit,setFavoriteEdit]=useState(null);
  const [accountActionBusy,setAccountActionBusy]=useState(false);
  const [syncActionBusy,setSyncActionBusy]=useState(false);
  const [showLegacyReview,setShowLegacyReview]=useState(false);
  const [legacyReview,setLegacyReview]=useState(null);
  const [legacyReviewBusy,setLegacyReviewBusy]=useState(false);
  const importFileRef = useRef(null);
  const [hideVal,setHideVal]=useState(false);
  const [toast,setToast]=useState(null);

  const [form,setForm]=useState(()=>createBlankForm(now));
  const [formSuggestion,setFormSuggestion]=useState(null);
  const [formValueTouched,setFormValueTouched]=useState(false);
  const [formDescriptionTouched,setFormDescriptionTouched]=useState(false);
  const hydratedRef = useRef(false);

  useEffect(()=>{
    (async()=>{
      const t=sortTransactions(withCalculatedDividendHistory(await sGet("pj_tx2")||[]));
      const fv=sortFavorites(await sGet("pj_favs2")||[]);
      const storedSocios=await sGet("pj_socios")||[];
      const storedEmpresa=await sGet("pj_empresa")||createBlankEmpresa();
      const normalizedEmpresa=normalizeEmpresa(storedEmpresa);
      const pl=await sGet("pj_pl")||{};
      const dasPaid=await sGet("pj_das_paid")||{};
      const pmStored=await sGet("pj_plm")||{};
      // Referências contábeis e cópias idênticas do mapa calculado não são
      // overrides manuais: limpá-las devolve o campo à atualização automática.
      const reconciledPL=reconcileLegacyAccountingPL(pmStored);
      const pm=reconcileNoopManualPLOverrides(reconciledPL);
      // Hidratação e reconciliação permanecem read-only. A limpeza só é
      // persistida quando o usuário confirmar uma alteração explícita.
      const ct=await sGet("pj_ctb")||{};
      const storedIrrf=await sGet("pj_irrf")||{};
      const pfOther=await sGet("pj_pf_outros")||{};
      const saldoMap=await sGet("pj_saldos")||{};
      // IRRF manual só existe quando há um valor efetivamente informado.
      // Zeros antigos não podem sobrescrever o cálculo automático de 2026.
      const irrf=Object.fromEntries(
        Object.entries(storedIrrf).filter(([, value]) => Number(value) > 0)
      );
      // A filtragem é aplicada em memória; não grava durante a hidratação.
      // Os valores de referência são semeados apenas em um estado
      // já existente do usuário. Assim, "Excluir Todos os Dados" realmente
      // deixa a conta sem dados e não recria valores automaticamente.
      const payrollInputs = t.length > 0
        ? { ...ACCOUNTING_PL_BY_MONTH, ...pm }
        : pm;
      // Referências históricas alimentam a FS12, mas não travam o campo como manual.
      setFavs(fv); setSocios(Array.isArray(storedSocios)?storedSocios:[]); setEmpresa(normalizedEmpresa); setEmpresaDraft(normalizedEmpresa); setCtbMap(ct); setIrrfMap(irrf); setPfOtherIncomeMap(pfOther); setSaldoDia01Map(saldoMap); setPlManual(pm); setDasPaidMap(dasPaid);
      const dasFromTransactions=deriveDASPaidMapFromTransactions(t,dasPaid,payrollInputs,{
        activityStartDate:COMPANY_ACTIVITY_START_DATE,
      });
      const updated=await cascadePL(t,payrollInputs,{
        persist:false,
        dasPaidMap:dasFromTransactions,
        activityStartDate:COMPANY_ACTIVITY_START_DATE,
      });
      setTxs(t); setPlMap(updated);
       hydratedRef.current = true;
    })();
  },[]);

  const plKey=`${year}-${String(month+1).padStart(2,"0")}`;


  useEffect(() => {
    // Sincroniza o saldo bancário informado para o dia 01 do mês selecionado.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaldoDia01In(storedMoneyInput(saldoDia01Map[plKey]));
  }, [plKey, saldoDia01Map]);

  useEffect(() => {
    // Necessário para sincronizar o campo de entrada com o mês selecionado.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCtbIn(storedMoneyInput(ctbMap[plKey]));
  }, [plKey, ctbMap]);

  /* ── Derived ── */
  const financeMonth = calculateMonthlyFinance(txs, year, month);
  const monthTxs = sortTransactions(financeMonth.lancamentos);
  const receitas = financeMonth.receitas;
  const despesas = financeMonth.despesas;
  const distribuicoes = financeMonth.distribuicoes || 0;
  const resultado = financeMonth.resultado;
  const dividendGroups = calculateMonthlyDividends(txs, year, month);
  const dividendSummary = {
    total: dividendGroups.reduce((s,g)=>s+g.total,0),
    taxableTotal: dividendGroups.reduce((s,g)=>s+g.taxableTotal,0),
    irrf: dividendGroups.reduce((s,g)=>s+g.irrf,0),
    groups: dividendGroups,
  };

  // Mapa efetivo do pró-labore: valores da contabilidade corrigem os meses
  // informados, enquanto um override manual do usuário continua tendo prioridade.
  const effectivePlMap = useMemo(
    () => ({ ...plMap, ...ACCOUNTING_PL_BY_MONTH, ...plManual }),
    [plMap,plManual],
  );
  const effectiveDasPaidMap = useMemo(
    () => deriveDASPaidMapFromTransactions(txs,dasPaidMap,effectivePlMap,{
      activityStartDate:COMPANY_ACTIVITY_START_DATE,
    }),
    [txs,dasPaidMap,effectivePlMap],
  );
  const taxOptions = { dasPaidMap:effectiveDasPaidMap, activityStartDate:COMPANY_ACTIVITY_START_DATE };
  const tributacao = calcTributacao(txs, effectivePlMap, year, month, receitas, taxOptions);
  const {
    rbt12,
    mesesAtividade,
    anexo,
    fatorR,
  } = tributacao;

  const mesesR = mesesAtividade;

  const DAS = tributacao.das;
  const aliq = tributacao.aliquota;

  const PLauto = calcRecommendedPL(txs, effectivePlMap, year, month, taxOptions);
  const hasManualPL = Object.prototype.hasOwnProperty.call(plManual, plKey);
  const PLautomatic = Object.prototype.hasOwnProperty.call(ACCOUNTING_PL_BY_MONTH, plKey)
    ? ACCOUNTING_PL_BY_MONTH[plKey]
    : PLauto;
  const PLef = hasManualPL
    ? Math.max(0, Number(plManual[plKey]) || 0)
    : PLautomatic;

  useEffect(() => {
    // O campo sempre acompanha a sugestão automática até o usuário alterá-lo.
    // Só uma edição real cria override manual.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlIn(storedMoneyInput(PLef));
    setPlInputDirty(false);
  }, [plKey, PLef]);



  const INSS = calcINSS(PLef);

  const CTB = Object.prototype.hasOwnProperty.call(ctbMap, plKey)
    ? Math.max(0, Number(ctbMap[plKey]) || 0)
    : 0;

  const IRRFautoData = calcIRRF(PLef, { inss: INSS });
  const IRRFauto = IRRFautoData.valor;
  // O IR é sempre calculado pelo motor a partir do pró-labore e do INSS.
  const IRRFef = IRRFauto;

  const totalObrig = DAS + INSS + CTB + IRRFef;

  // Saldo atual parte do saldo bancário informado no dia 01 do mês selecionado
  // e soma o resultado dos lançamentos do próprio mês. O saldo informado é
  // apenas uma base de abertura e não é tratado como receita.
  const saldoDia01 = Math.max(0, Number(saldoDia01Map?.[plKey]) || 0);
  const saldo = saldoDia01 + receitas - despesas - distribuicoes;

  const allYears = [...new Set([
    year,
    now.getFullYear(),
    now.getFullYear() + 1,
    ...txs
      .map(t => new Date(t.data + "T12:00:00").getFullYear())
      .filter(Number.isFinite),
    ...Object.keys(plMap || {}).map(k => Number(String(k).slice(0, 4))).filter(Number.isFinite),
    ...Object.keys(ACCOUNTING_PL_BY_MONTH).map(k => Number(String(k).slice(0, 4))).filter(Number.isFinite),
    ...Object.keys(ctbMap || {}).map(k => Number(String(k).slice(0, 4))).filter(Number.isFinite),
    ...Object.keys(irrfMap || {}).map(k => Number(String(k).slice(0, 4))).filter(Number.isFinite),
    ...Object.keys(saldoDia01Map || {}).map(k => Number(String(k).slice(0, 4))).filter(Number.isFinite),
    ...Object.keys(pfOtherIncomeMap || {}).map(k => Number(k)).filter(Number.isFinite),
  ])].sort((a, b) => b - a);

  /* ── Savers ── */
  const saveTxs=async d=>{
    const normalized=d.map(normalizeExpenseTransaction);
    const sorted=sortTransactions(withCalculatedDividendHistory(normalized));
    setTxs(sorted); await sSet("pj_tx2",sorted);
    const freshM=await sGet("pj_plm")||{};
    const payrollInputs={...ACCOUNTING_PL_BY_MONTH,...freshM};
    const dasFromTransactions=deriveDASPaidMapFromTransactions(sorted,dasPaidMap,payrollInputs,{
      activityStartDate:COMPANY_ACTIVITY_START_DATE,
    });
    const up=await cascadePL(sorted,payrollInputs,{
      dasPaidMap:dasFromTransactions,
      activityStartDate:COMPANY_ACTIVITY_START_DATE,
    });
    setPlMap(up);
  };
  const saveFavs=async d=>{const normalized=d.map(normalizeExpenseFavorite);const sorted=sortFavorites(normalized);setFavs(sorted);await sSet("pj_favs2",sorted);};
  const saveSocios=async d=>{const sorted=[...d].sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR",{sensitivity:"base"}));setSocios(sorted);await sSet("pj_socios",sorted);};
  const saveCtb=async d=>{setCtbMap(d);await sSet("pj_ctb",d);};
  const savePfOtherIncome=async d=>{setPfOtherIncomeMap(d);await sSet("pj_pf_outros",d);};
  const saveSaldoDia01=async d=>{setSaldoDia01Map(d);await sSet("pj_saldos",d);};
  const commitSaldoDia01=async()=>{
    const next={...saldoDia01Map};
    const v=parseBRL(saldoDia01In);
    if(v>0) next[plKey]=v;
    else delete next[plKey];
    await saveSaldoDia01(next);
    notify(v>0 ? "Saldo do dia 01 salvo!" : "Saldo do dia 01 removido.");
  };

  const syncNow = async () => {
    if (syncActionBusy) return;
    setSyncActionBusy(true);
    try {
      const synced = await syncPendingChanges();
      if (synced) {
        notify("Sincronização concluída. Não há alterações pendentes neste momento.", "ok");
      } else {
        notify("Não foi possível concluir a sincronização agora. Os dados locais foram preservados; verifique a conexão ou eventual conflito.", "warn");
      }
    } catch (error) {
      notify(error?.message || "Falha ao sincronizar. Os dados locais foram preservados.", "err");
    } finally {
      setSyncActionBusy(false);
    }
  };

  const notify=(msg,type="ok")=>{setToast({msg,type});setTimeout(()=>setToast(null),2800);};

  const resetPLToAutomatic=async()=>{
    const next={...plManual};
    delete next[plKey];
    setPlManual(next);
    setPlInputDirty(false);
    await sSet("pj_plm",next);
    const updated=await cascadePL(txs,{...ACCOUNTING_PL_BY_MONTH,...next},{
      dasPaidMap:effectiveDasPaidMap,
      activityStartDate:COMPANY_ACTIVITY_START_DATE,
    });
    setPlMap(updated);
    notify("Pró-labore automático reativado para esta competência.");
  };

  const commitPL=async()=>{
    if(!plInputDirty) return;
    const raw=plIn.trim();
    if(!raw){
      // Limpar override manual — volta ao automático
      const newManual={...plManual}; delete newManual[plKey];
      setPlManual(newManual); await sSet("pj_plm",newManual);
      setPlInputDirty(false);
      const up=await cascadePL(txs,{...ACCOUNTING_PL_BY_MONTH,...newManual},{dasPaidMap:effectiveDasPaidMap,activityStartDate:COMPANY_ACTIVITY_START_DATE});
      setPlMap(up); notify("Voltou ao valor automático/referência contábil.");
      return;
    }
    const v=parseBRL(raw);
    if(v<SAL_MIN(year)) notify("Abaixo do salário mínimo","warn");
    // Salva como override manual
    const newManual={...plManual,[plKey]:v};
    setPlManual(newManual); await sSet("pj_plm",newManual);
    setPlInputDirty(false);
    const up=await cascadePL(txs,{...ACCOUNTING_PL_BY_MONTH,...newManual},{
      dasPaidMap:effectiveDasPaidMap,
      activityStartDate:COMPANY_ACTIVITY_START_DATE,
    });
    setPlMap(up);
    notify("Override manual de pró-labore salvo!");
  };
  const commitCtb=async()=>{ await saveCtb({...ctbMap,[plKey]:parseBRL(ctbIn)}); };

  const saveSocioDraft = async () => {
    const id = socioDraft.id || cryptoId();
    const usedIds = new Set(socios.filter(socio => socio.id !== id).map(socio => socio.id));
    const usedCpfs = new Set(socios.filter(socio => socio.id !== id).map(socio => socio.cpf));
    let normalized;
    try {
      normalized = normalizeSocio({
        id,
        nome: String(socioDraft.nome || "").trim(),
        cpf: String(socioDraft.cpf || "").replace(/\D/g, ""),
      }, { usedIds, usedCpfs });
    } catch (error) {
      notify(error?.message || "Confira o nome completo e o CPF do sócio.", "err");
      return;
    }
    const next = socioDraft.id
      ? socios.map(socio => socio.id === socioDraft.id ? normalized : socio)
      : [...socios, normalized];
    await saveSocios(next);
    setSocioDraft({id:"",nome:"",cpf:""});
    notify(socioDraft.id ? "Sócio atualizado." : "Sócio cadastrado.");
  };

  const saveEmpresaDraft = async () => {
    let normalized;
    try { normalized = normalizeEmpresa(empresaDraft); }
    catch (error) { notify(error?.message || "Confira os dados da empresa.", "err"); return; }
    const distributions = txs.filter(tx => tx.tipo === "distribuicao");
    const updatedTxs = updateDistributionCompanyData(txs, normalized.cnpj);
    const changedCount = distributions.filter(tx => (
      tx.descricao !== distributionObservation(tx.data)
      || (normalized.cnpj && String(tx.pjCnpj || "").toUpperCase() !== normalized.cnpj)
    )).length;
    setEmpresa(normalized);
    setEmpresaDraft(normalized);
    await sSet("pj_empresa", normalized);
    if (distributions.length) {
      const sorted = sortTransactions(updatedTxs);
      setTxs(sorted);
      await sSet("pj_tx2", sorted);
    }
    setShowEmpresa(false);
    notify(distributions.length
      ? `Dados da empresa salvos. ${changedCount} lançamento(s) de distribuição atualizado(s).`
      : "Dados da empresa salvos.");
  };

  const deleteSocio = async id => {
    const socio = socios.find(item => item.id === id);
    if (!socio) return;
    if (!window.confirm(`Excluir o sócio ${socio.nome} do cadastro?\n\nOs lançamentos já salvos manterão o nome e o CPF registrados.`)) return;
    await saveSocios(socios.filter(item => item.id !== id));
    if (socioDraft.id === id) setSocioDraft({id:"",nome:"",cpf:""});
    notify("Sócio removido do cadastro.");
  };

  /* ── Form ── */
  const getFormSuggestion=(tipo,categoria,data)=>getLaunchSuggestion({
    tipo,categoria,data,transactions:txs,effectivePlMap,plManualMap:plManual,
    accountingPlMap:ACCOUNTING_PL_BY_MONTH,taxOptions,
  });
  const suggestionToInput=value=>fmtIn(String(Math.round((Number(value)||0)*100)));
  const activeFixedObservation = formTipo === "despesa"
    ? getFixedExpenseObservation(form.categoria, form.data)
    : null;
  const registeredSocio = socios.find(socio => socio.cpf === String(form.beneficiarioCpf || "").replace(/\D/g, ""));
  const legacySocioOption = editId && form.beneficiarioCpf
    && (!registeredSocio || registeredSocio.nome !== form.beneficiarioNome)
    ? `legacy:${String(form.beneficiarioCpf).replace(/\D/g, "")}`
    : "";
  const socioSelectValue = legacySocioOption || registeredSocio?.cpf || "";
  const selectSocio = (cpf, { proLabore = false } = {}) => {
    const digits = String(cpf || "").replace(/\D/g, "");
    const selected = socios.find(socio => socio.cpf === digits);
    if (!digits) {
      setForm(current => ({
        ...current,
        beneficiarioNome: "",
        beneficiarioCpf: "",
        ...(proLabore ? { descricao: "" } : {}),
      }));
      return;
    }
    if (!selected) return;
    setForm(current => ({
      ...current,
      beneficiarioNome: selected.nome,
      beneficiarioCpf: selected.cpf,
      ...(proLabore ? { descricao: proLaboreObservation(current.data, selected.nome) } : {}),
    }));
  };
  const openNew=tipo=>{
    const blank=createBlankForm();
    const suggestion=getFormSuggestion(tipo,"",blank.data);
    const suggestedInitial=suggestion
      ? {...blank,valor:suggestionToInput(suggestion.amount),descricao:suggestion.description||blank.descricao}
      : blank;
    const initial=tipo==="distribuicao"
      ? {...suggestedInitial,pjCnpj:empresa.cnpj,descricao:distributionObservation(blank.data)}
      : suggestedInitial;
    setEditId(null);setFormTipo(tipo);setForm(initial);setFormSuggestion(suggestion);
    setFormValueTouched(false);setFormDescriptionTouched(false);setShowForm(true);
  };
  const openEdit=tx=>{
    setEditId(tx.id);setFormTipo(tx.tipo);
    setFormSuggestion(null);setFormValueTouched(true);setFormDescriptionTouched(true);
    setForm({valor:fmtIn(String(Math.round(tx.valor*100))),data:tx.data,nome:tx.nome||"",cnpj:tx.cnpj||"",telefone:tx.telefone||"",cep:tx.cep||"",endereco:tx.endereco||"",email:tx.email||"",especialidade:tx.especialidade||"",dente:tx.dente||"",categoria:tx.categoria||"",descricao:tx.descricao||"",notaGerada:tx.notaGerada||false,numeroNota:tx.numeroNota||"",dataEmissao:tx.dataEmissao||"",taxaISS:tx.taxaISS||"",informadoContab:tx.informadoContab||false,recebido:tx.recebido!==false,
      cnae:tx.cnae||"8630-5/04",codigoServico:tx.codigoServico||"04.12.01",nbs:tx.nbs||"1.2301.23.00",indOp:tx.indOp||"030102",
      descontoAtivo:tx.descontoAtivo===true,descontoTipo:tx.descontoTipo||"valor",descontoValor:tx.descontoValor||"",issMunicipal:tx.issMunicipal===true,descricaoServico:tx.descricaoServico||"",
      saveAsFav:false,
      beneficiarioNome:tx.beneficiarioNome||(tx.tipo==="distribuicao"?tx.nome||"":""),beneficiarioCpf:tx.beneficiarioCpf||"",
      pjCnpj:tx.tipo==="distribuicao"?(empresa.cnpj||tx.pjCnpj||tx.cnpj||""):"",origemLucro:tx.origemLucro||"apurados_2026",
      ...(tx.tipo==="distribuicao"?{descricao:distributionObservation(tx.data)}:{}),
      aprovacaoDistribuicao:tx.aprovacaoDistribuicao||"",pagamentoPrevistoOriginal:tx.pagamentoPrevistoOriginal||""});
    setShowForm(true);
  };
  const handleExpenseCategoryChange=category=>{
    category=normalizeExpenseCategory(category);
    if(editId){
      const fixedObservation=getFixedExpenseObservation(category,form.data);
      const leavingProLabore=isProLaboreCategory(form.categoria)&&!isProLaboreCategory(category);
      const leavingManagedObservation=Boolean(
        (getFixedExpenseObservation(form.categoria,form.data)||isProLaboreCategory(form.categoria))
        && !fixedObservation && !isProLaboreCategory(category)
      );
      setForm(f=>({...f,categoria:category,nome:category,
        ...(fixedObservation?{descricao:fixedObservation}:(
          isProLaboreCategory(category)&&f.beneficiarioNome
            ? {descricao:proLaboreObservation(f.data,f.beneficiarioNome)}
            : (leavingManagedObservation?{descricao:""}:{})
        )),
        ...(leavingProLabore?{beneficiarioNome:"",beneficiarioCpf:""}:{})
      }));
      return;
    }
    const suggestion=getFormSuggestion("despesa",category,form.data);
    const fixedObservation=getFixedExpenseObservation(category,form.data);
    const leavingProLabore=isProLaboreCategory(form.categoria)&&!isProLaboreCategory(category);
    const leavingManagedObservation=Boolean(
      (getFixedExpenseObservation(form.categoria,form.data)||isProLaboreCategory(form.categoria))
      && !fixedObservation && !isProLaboreCategory(category)
    );
    setForm(f=>({...f,categoria:category,nome:category,
      ...(!formValueTouched&&suggestion?{valor:suggestionToInput(suggestion.amount)}:{}),
      ...(fixedObservation?{descricao:fixedObservation}:(
        isProLaboreCategory(category)&&f.beneficiarioNome
          ? {descricao:proLaboreObservation(f.data,f.beneficiarioNome)}
          : (leavingManagedObservation?{descricao:""}:(!formDescriptionTouched&&suggestion?{descricao:suggestion.description||""}:{}))
      )),
      ...(leavingProLabore?{beneficiarioNome:"",beneficiarioCpf:""}:{}),
    }));
    setFormSuggestion(suggestion);
  };
  const handleFormDateChange=date=>{
    if(editId){
      const fixedObservation=formTipo==="despesa"?getFixedExpenseObservation(form.categoria,date):null;
      setForm(f=>({...f,data:date,
        ...(fixedObservation?{descricao:fixedObservation}:(
          formTipo==="despesa"&&isProLaboreCategory(form.categoria)&&f.beneficiarioNome
            ? {descricao:proLaboreObservation(date,f.beneficiarioNome)}
            : {}
        ))
      }));
      return;
    }
    const suggestion=getFormSuggestion(formTipo,formTipo==="despesa"?form.categoria:"",date);
    const fixedObservation=formTipo==="despesa"?getFixedExpenseObservation(form.categoria,date):null;
    setForm(f=>({...f,data:date,
      ...(suggestion&&!formValueTouched?{valor:suggestionToInput(suggestion.amount)}:{}),
      ...(fixedObservation?{descricao:fixedObservation}:(
        isProLaboreCategory(form.categoria)&&f.beneficiarioNome
          ? {descricao:proLaboreObservation(date,f.beneficiarioNome)}
          : (suggestion&&!formDescriptionTouched?{descricao:suggestion.description||""}:{})
      )),
      ...(formTipo==="distribuicao"?{descricao:distributionObservation(date)}:{}),
    }));
    setFormSuggestion(suggestion);
  };
  const applyFormSuggestion=()=>{
    if(!formSuggestion) return;
    setForm(f=>({...f,valor:suggestionToInput(formSuggestion.amount),
      ...(!formDescriptionTouched?{descricao:formSuggestion.description||""}:{})}));
    setFormValueTouched(false);
  };
const handleSubmit=async()=>{
    // Wait for the initial asynchronous storage hydration. Without this
    // guard, a very fast first submission can race with the hydration effect
    // and have its newly saved favorite overwritten in React state.
    for (let attempt = 0; attempt < 300 && !hydratedRef.current; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!hydratedRef.current) {
      notify("Aguarde o carregamento dos dados terminar.","err");
      return;
    }
    if(!form.valor||!form.data){notify("Informe valor e data.","err");return;}
    if(formTipo==="receita"&&!form.nome){notify("Informe o nome da clínica.","err");return;}
    if(formTipo==="despesa"&&!form.categoria){notify("Selecione o tipo de despesa.","err");return;}
    if(formTipo==="despesa"&&isProLaboreCategory(form.categoria)){
      const originalTx=editId?txs.find(tx=>tx.id===editId):null;
      const requiresPartner=!originalTx||!isProLaboreCategory(originalTx.categoria);
      if(requiresPartner&&(!form.beneficiarioNome?.trim()||!isValidCpf(form.beneficiarioCpf))){notify("Selecione um sócio cadastrado para o Pró-Labore.","err");return;}
    }
    if(formTipo==="distribuicao"){
      if(!form.beneficiarioNome?.trim()){notify("Informe o beneficiário.","err");return;}
      if(!editId&&!isValidCpf(form.beneficiarioCpf)){notify("Selecione um beneficiário com CPF válido no cadastro de Sócios.","err");return;}
      if(editId&&String(form.beneficiarioCpf||"").replace(/\D/g,"").length!==11){notify("O CPF salvo para este beneficiário está incompleto.","err");return;}
      if(!isValidCnpj(empresa.cnpj)){notify("Cadastre um CNPJ válido em Configurações → Dados da Empresa.","err");return;}
      if(form.origemLucro==="anteriores_2025" && (!form.aprovacaoDistribuicao || form.aprovacaoDistribuicao > "2025-12-31" || !form.pagamentoPrevistoOriginal || form.pagamentoPrevistoOriginal < "2026-01-01" || form.pagamentoPrevistoOriginal > "2028-12-31")){notify("Para usar o tratamento de lucro anterior, informe aprovação até 31/12/2025 e pagamento original entre 2026 e 2028.","err");return;}
    }
    const valor=parseBRL(form.valor); if(valor<=0){notify("Valor inválido.","err");return;}
    const normalizedData = normalizeDateOnly(form.data); if(!normalizedData){notify("Data inválida.","err");return;}
    const fixedObservation=formTipo==="despesa"?getFixedExpenseObservation(form.categoria,normalizedData):null;
    const savedDescription=formTipo==="distribuicao"?distributionObservation(normalizedData):(fixedObservation||form.descricao);
    const isProLaboreLaunch=formTipo==="despesa"&&isProLaboreCategory(form.categoria);
    const tx={id:editId||cryptoId(),tipo:formTipo,valor,data:normalizedData,nome:form.nome||form.categoria||(formTipo==="distribuicao"?"Distribuição de Lucros":""),cnpj:form.cnpj,telefone:form.telefone,cep:form.cep,endereco:form.endereco,email:form.email,especialidade:form.especialidade,dente:form.dente,categoria:form.categoria,descricao:savedDescription,notaGerada:form.notaGerada,numeroNota:form.notaGerada?form.numeroNota:"",dataEmissao:form.notaGerada?(normalizeDateOnly(form.dataEmissao)||""):"",taxaISS:form.notaGerada?form.taxaISS:"",informadoContab:form.notaGerada?form.informadoContab:false,
      recebido:formTipo==="receita"?form.recebido!==false:true,
      cnae:formTipo==="receita"?(form.cnae||"8630-5/04"):"",
      codigoServico:formTipo==="receita"?(form.codigoServico||"04.12.01"):"",
      nbs:formTipo==="receita"?(form.nbs||"1.2301.23.00"):"",
      indOp:formTipo==="receita"?(form.indOp||"030102"):"",
      descontoAtivo:formTipo==="receita"?form.descontoAtivo===true:false,
      descontoTipo:formTipo==="receita"?(form.descontoTipo||"valor"):"",
      descontoValor:formTipo==="receita"?(form.descontoValor||""):"",
      issMunicipal:formTipo==="receita"?form.issMunicipal===true:false,
      descricaoServico:formTipo==="receita"?(form.descricaoServico||form.descricao||""):"",
      beneficiarioNome:(formTipo==="distribuicao"||isProLaboreLaunch)?(form.beneficiarioNome||""):"",
      beneficiarioCpf:(formTipo==="distribuicao"||isProLaboreLaunch)?String(form.beneficiarioCpf||"").replace(/\D/g,""):"",
      pjCnpj:formTipo==="distribuicao"?(empresa.cnpj||""):"",
      origemLucro:formTipo==="distribuicao"?(form.origemLucro||"apurados_2026"):"",
      aprovacaoDistribuicao:formTipo==="distribuicao"?(normalizeDateOnly(form.aprovacaoDistribuicao)||""):"",
      pagamentoPrevistoOriginal:formTipo==="distribuicao"?(normalizeDateOnly(form.pagamentoPrevistoOriginal)||""):"",
      irrfDistribuicao:0, valorLiquidoDistribuicao:formTipo==="distribuicao"?valor:0};
    const nextTxs = editId ? txs.map(t=>t.id===editId?tx:t) : [tx,...txs];
    await saveTxs(nextTxs);
    if(form.saveAsFav && formTipo!=="distribuicao"){
      const key=formTipo==="receita"?form.nome:form.categoria;
      const fd={id:cryptoId(),tipo:formTipo,nome:key,cnpj:form.cnpj,telefone:form.telefone,cep:form.cep,endereco:form.endereco,email:form.email,especialidade:form.especialidade,categoria:form.categoria};

      // Re-read the persisted favorites before composing the next state.
      // This prevents a just-loaded React state snapshot from overwriting a
      // favorite when the form is submitted immediately after app hydration.
      const currentFavs = await sGet("pj_favs2") || [];
      const ex=currentFavs.find(f=>f.tipo===formTipo&&f.nome===key);
      const nextFavs=ex
        ? currentFavs.map(f=>f.tipo===formTipo&&f.nome===key?{...fd,id:f.id}:f)
        : [...currentFavs,fd];

      await saveFavs(nextFavs);
    }
    setShowForm(false); notify(editId?"Atualizado!":"Salvo!");
  };
  const delTx=async id=>{await saveTxs(txs.filter(t=>t.id!==id));notify("Removido.");};
  const applyFav=fav=>{
    if(fav.tipo==="receita") setForm(f=>({...f,nome:fav.nome,cnpj:fav.cnpj||"",telefone:fav.telefone||"",cep:fav.cep||"",endereco:fav.endereco||"",email:fav.email||"",especialidade:fav.especialidade||"",categoria:fav.categoria||""}));
    else handleExpenseCategoryChange(fav.nome);
    setShowFavPick(false);
  };

  const openFavoriteEdit = fav => {
    setFavoriteEdit({ ...fav });
  };

  const saveFavoriteEdit = async () => {
    if (!favoriteEdit) return;
    const rawName = String(favoriteEdit.nome || "").trim();
    const name = favoriteEdit.tipo === "despesa" ? normalizeExpenseCategory(rawName) : rawName;
    if (!name) { notify("Informe o nome do Favorito.","err"); return; }
    const duplicate = favs.find(f => f.id !== favoriteEdit.id && f.tipo === favoriteEdit.tipo && String(f.nome || "").trim().localeCompare(name,"pt-BR",{sensitivity:"base"}) === 0);
    if (duplicate) { notify("Já existe um Favorito com esse nome.","err"); return; }
    const updated = favs.map(f => f.id === favoriteEdit.id ? {
      ...f,
      nome: name,
      cnpj: favoriteEdit.cnpj || "",
      telefone: favoriteEdit.telefone || "",
      cep: favoriteEdit.cep || "",
      endereco: favoriteEdit.endereco || "",
      email: favoriteEdit.email || "",
      especialidade: favoriteEdit.especialidade || "",
      categoria: favoriteEdit.tipo === "despesa" ? name : (favoriteEdit.categoria || ""),
    } : f);
    await saveFavs(updated);
    setFavoriteEdit(null);
    notify("Favorito atualizado!");
  };

  const deleteFavorite = async id => {
    if (!window.confirm("Excluir este Favorito?\n\nO lançamento salvo não será excluído.")) return;
    await saveFavs(favs.filter(f => f.id !== id));
    setFavoriteEdit(null);
    notify("Favorito excluído.");
  };

  /* ── Export/Import ── */
  const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

  const bytesToBase64 = bytes => {
    let binary="";
    const chunk=0x8000;
    for(let i=0;i<bytes.length;i+=chunk){
      binary+=String.fromCharCode(...bytes.subarray(i,i+chunk));
    }
    return btoa(binary);
  };

  const base64ToBytes = value => {
    if(typeof value!=="string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length%4!==0){
      throw new Error("Backup criptografado inválido.");
    }
    const binary=atob(value);
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
    return bytes;
  };

  const sha256Hex = async bytes => {
    if(!window.crypto?.subtle) throw new Error("Seu navegador não oferece suporte à validação de integridade do backup.");
    const digest=await window.crypto.subtle.digest("SHA-256",bytes);
    return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
  };

  const deriveBackupKey = async (password, salt) => {
    if(!window.crypto?.subtle) {
      throw new Error("Seu navegador não oferece suporte à criptografia segura necessária para o backup.");
    }
    const material=await window.crypto.subtle.importKey(
      "raw", textEncoder.encode(password), "PBKDF2", false, ["deriveKey"]
    );
    return window.crypto.subtle.deriveKey(
      {name:"PBKDF2",salt,iterations:250000,hash:"SHA-256"},
      material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]
    );
  };

  const encryptBackup = async (backup,password) => {
    const salt=window.crypto.getRandomValues(new Uint8Array(16));
    const iv=window.crypto.getRandomValues(new Uint8Array(12));
    const key=await deriveBackupKey(password,salt);
    const plaintext=textEncoder.encode(JSON.stringify(backup));
    if(plaintext.byteLength>MAX_BACKUP_BYTES) {
      throw new Error("O backup excede o limite de 5 MB.");
    }
    const checksum=await sha256Hex(plaintext);
    const ciphertext=new Uint8Array(await window.crypto.subtle.encrypt({name:"AES-GCM",iv},key,plaintext));

    return {
      format:"contabilidade-pj-encrypted-backup",
      version:2,
      algorithm:"AES-256-GCM",
      kdf:"PBKDF2-SHA-256",
      iterations:250000,
      salt:bytesToBase64(salt),
      iv:bytesToBase64(iv),
      data:bytesToBase64(ciphertext),
      integrity:{algorithm:"SHA-256",value:checksum},
      backupVersion:backup.version,
      encryptedAt:new Date().toISOString(),
    };
  };

  const decryptBackup = async (envelope,password) => {
    if(!envelope || typeof envelope!=="object" || Array.isArray(envelope) ||
       envelope.format!=="contabilidade-pj-encrypted-backup" ||
       ![1,2].includes(envelope.version) ||
       envelope.algorithm!=="AES-256-GCM" ||
       envelope.kdf!=="PBKDF2-SHA-256" || envelope.iterations!==250000){
      throw new Error("Este arquivo não é um backup criptografado compatível.");
    }

    if(envelope.version===2){
      if(!envelope.integrity || envelope.integrity.algorithm!=="SHA-256" ||
         typeof envelope.integrity.value!=="string" || !/^[a-f0-9]{64}$/.test(envelope.integrity.value)){
        throw new Error("Backup inválido: integridade ausente ou inválida.");
      }
      if(!Number.isInteger(envelope.backupVersion) || envelope.backupVersion<1 || envelope.backupVersion>BACKUP_VERSION){
        throw new Error("Versão do backup inválida.");
      }
    }

    try{
      const salt=base64ToBytes(envelope.salt);
      const iv=base64ToBytes(envelope.iv);
      if(salt.byteLength!==16 || iv.byteLength!==12) throw new Error("Parâmetros de segurança inválidos.");
      const ciphertext=base64ToBytes(envelope.data);
      if(ciphertext.byteLength<16 || ciphertext.byteLength>MAX_BACKUP_BYTES*2){
        throw new Error("Backup criptografado inválido ou acima do limite permitido.");
      }
      const key=await deriveBackupKey(password,salt);
      const plainBuffer=await window.crypto.subtle.decrypt({name:"AES-GCM",iv},key,ciphertext);
      if(plainBuffer.byteLength>MAX_BACKUP_BYTES) throw new Error("O backup excede o limite de 5 MB.");
      const plainBytes=new Uint8Array(plainBuffer);
      if(envelope.version===2){
        const checksum=await sha256Hex(plainBytes);
        if(checksum!==envelope.integrity.value) throw new Error("Backup corrompido: falha de integridade.");
      }
      return JSON.parse(textDecoder.decode(plainBytes));
    }catch(e){
      if(e?.message?.includes("integridade") || e?.message?.includes("limite") || e?.message?.includes("inválido") || e?.message?.includes("Parâmetros")) throw e;
      throw new Error("Senha incorreta ou backup criptografado inválido.");
    }
  };

  const askBackupPassword = (message,confirmation=false) => {
    const first=window.prompt(message);
    if(first===null) return null;
    if(first.length<8) throw new Error("A senha do backup precisa ter pelo menos 8 caracteres.");
    if(confirmation){
      const second=window.prompt("Confirme a senha do backup:");
      if(second===null) return null;
      if(second!==first) throw new Error("As senhas não coincidem.");
    }
    return first;
  };

  const buildBackup=()=>normalizeBackup({
    version:BACKUP_VERSION,
    schema:"contabilidade-pj-backup",
    txs,
    favs,
    socios,
    empresa,
    plMap,
    plManual,
    ctbMap,
    irrfMap,
    pfOtherIncomeMap,
    saldoMap:saldoDia01Map,
    dasPaidMap,
    exportedAt:new Date().toISOString(),
  });

  const doExport=async()=>{
    try{
      const password=askBackupPassword(
        "Crie uma senha para proteger seu backup.\n\nMínimo: 8 caracteres.\n\nEssa senha será necessária para importar o backup.",true
      );
      if(password===null) return;

      const backup=buildBackup();
      const plaintextSize=textEncoder.encode(JSON.stringify(backup)).byteLength;
      if(plaintextSize>MAX_BACKUP_BYTES) throw new Error("O backup excede o limite de 5 MB.");
      const encrypted=await encryptBackup(backup,password);
      const json=JSON.stringify(encrypted,null,2);
      const byteSize=textEncoder.encode(json).byteLength;
      if(byteSize>MAX_BACKUP_BYTES) throw new Error("O arquivo de backup criptografado excede o limite de 5 MB.");
      const stamp=new Date().toISOString().slice(0,10);
      const filename=`contabilidade-pj-backup-${stamp}.json`;
      const blob=new Blob([json],{type:"application/json;charset=utf-8"});
      const file=new File([blob],filename,{type:"application/json"});

      if(typeof navigator!=="undefined" && navigator.share && typeof navigator.canShare==="function" && navigator.canShare({files:[file]})){
        try{
          await navigator.share({title:"Backup Contabilidade PJ",text:"Backup criptografado dos dados do aplicativo Contabilidade PJ.",files:[file]});
          notify("✅ Backup criptografado gerado.","ok");
          return;
        }catch(shareError){ if(shareError?.name==="AbortError") return; }
      }

      const url=URL.createObjectURL(blob);
      const a=document.createElement("a"); a.href=url; a.download=filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      notify(`✅ Backup criptografado ${filename} gerado.` ,"ok");
    }catch(e){
      if(e?.name==="AbortError") return;
      notify(e?.message||"Não foi possível gerar o backup criptografado.","err");
    }
  };

  const inspectLegacyCopies = () => {
    try {
      const report = inspectUnscopedLegacyStorage(window.localStorage)
      setLegacyReview(report)
      if (report.unreadableCount > 0) {
        notify('Algumas cópias não puderam ser lidas. Nenhuma foi alterada; o arquivo completo ficará indisponível até a leitura ser possível.', 'warn')
      } else if (report.items.length === 0) {
        notify('Nenhuma das chaves antigas conhecidas foi encontrada neste endereço.', 'ok')
      }
    } catch (error) {
      notify(error?.message || 'Não foi possível revisar as cópias antigas deste endereço.', 'err')
    }
  }

  const exportLegacyCopiesEncrypted = async () => {
    if (legacyReviewBusy) return
    const password = askBackupPassword(
      'Crie uma senha para proteger o arquivo de resgate das cópias antigas.\\n\\nMínimo: 8 caracteres.\\n\\nEssa senha será necessária para abrir o arquivo.',
      true,
    )
    if (password === null) return

    setLegacyReviewBusy(true)
    try {
      const archive = createUnscopedLegacyArchivePayload(window.localStorage)
      const plaintextSize = textEncoder.encode(JSON.stringify(archive)).byteLength
      if (plaintextSize > MAX_BACKUP_BYTES) {
        throw new Error('As cópias antigas excedem o limite de 5 MB do arquivo criptografado.')
      }

      const encrypted = await encryptBackup(archive, password)
      const recovered = await decryptBackup(encrypted, password)
      if (JSON.stringify(recovered) !== JSON.stringify(archive)) {
        throw new Error('A conferência do arquivo criptografado falhou. As cópias originais foram preservadas.')
      }

      const json = JSON.stringify(encrypted, null, 2)
      const byteSize = textEncoder.encode(json).byteLength
      if (byteSize > MAX_BACKUP_BYTES) {
        throw new Error('O arquivo de resgate criptografado excede o limite de 5 MB.')
      }

      const stamp = new Date().toISOString().slice(0, 10)
      const filename = `contabilidade-pj-dados-legados-${stamp}.json`
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
      const file = new File([blob], filename, { type: 'application/json' })

      if (typeof navigator !== 'undefined'
        && navigator.share
        && typeof navigator.canShare === 'function'
        && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: 'Arquivo de resgate — Contabilidade PJ',
            text: 'Arquivo criptografado das cópias antigas deste dispositivo.',
            files: [file],
          })
          inspectLegacyCopies()
          notify('Arquivo criptografado conferido. As cópias antigas continuam intactas.', 'ok')
          return
        } catch (shareError) {
          if (shareError?.name === 'AbortError') return
        }
      }

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      inspectLegacyCopies()
      notify('Arquivo criptografado conferido e gerado. As cópias antigas continuam intactas.', 'ok')
    } catch (error) {
      if (error?.name !== 'AbortError') {
        notify(error?.message || 'Não foi possível criar o arquivo criptografado.', 'err')
      }
    } finally {
      setLegacyReviewBusy(false)
    }
  }

  const restoreBackup=async(text)=>{
    try{
      if(typeof text!=="string") throw new Error("Arquivo de backup inválido.");
      const byteLength=textEncoder.encode(text).byteLength;
      if(byteLength>MAX_BACKUP_BYTES) throw new Error("O arquivo de backup excede o limite de 5 MB.");
      if(!text.trim()) throw new Error("O arquivo está vazio.");

      let parsed;
      try{ parsed=JSON.parse(text); }
      catch{ throw new Error("O arquivo selecionado não é um JSON válido."); }

      let backupData;
      if(parsed?.format==="contabilidade-pj-encrypted-backup"){
        const password=askBackupPassword("Digite a senha usada para proteger este backup:");
        if(password===null) return;
        backupData=await decryptBackup(parsed,password);
      }else{
        const useLegacy=window.confirm("Este é um backup antigo sem criptografia.\n\nDeseja importá-lo mesmo assim?");
        if(!useLegacy) return;
        backupData=parsed;
      }

      // Strict validation happens before any write, including type checks,
      // version/schema checks, unknown-field checks and collection limits.
      const d=normalizeBackup(backupData);
      const {txs:txData,favs:favData,socios:socioData,empresa:empresaData,plMap:plData,plManual:manualData,ctbMap:ctbData,irrfMap:irrfData,pfOtherIncomeMap:pfOtherData,saldoMap:saldoData,dasPaidMap:dasPaidData}=d;
      const payrollInputs={...ACCOUNTING_PL_BY_MONTH,...manualData};
      const dasFromTransactions=deriveDASPaidMapFromTransactions(txData,dasPaidData,payrollInputs,{
        activityStartDate:COMPANY_ACTIVITY_START_DATE,
      });
      const up=await cascadePL(txData,payrollInputs,{persist:false,dasPaidMap:dasFromTransactions,activityStartDate:COMPANY_ACTIVITY_START_DATE});

      // One storage transaction replaces the complete application state.
      // No individual backup field is persisted before this point.
      await replaceState({
        pj_tx2:txData,
        pj_favs2:favData,
        pj_socios:socioData,
        pj_empresa:empresaData,
        pj_pl:up,
        pj_plm:manualData,
        pj_ctb:ctbData,
        pj_irrf:irrfData,
        pj_pf_outros:pfOtherData,
        pj_saldos:saldoData,
        pj_das_paid:dasPaidData,
      });

      setFavs(favData);
      setSocios(socioData);
      setEmpresa(empresaData);
      setEmpresaDraft(empresaData);
      setCtbMap(ctbData);
      setIrrfMap(irrfData);
      setPfOtherIncomeMap(pfOtherData);
      setSaldoDia01Map(saldoData);
      setDasPaidMap(dasPaidData);
      setPlManual(manualData);
      setTxs(txData);
      setPlMap(up);

      setShowSettings(false);
      notify("✅ Backup importado e validado com sucesso!","ok");
    }catch(e){
      notify(e?.message||"Arquivo de backup inválido, senha incorreta ou incompatível.","err");
    }
  };

  const handleImportFile=async(event)=>{
    const file=event.target.files?.[0];
    event.target.value="";
    if(!file) return;

    try{
      if(file.size>MAX_BACKUP_BYTES) throw new Error("O arquivo de backup excede o limite de 5 MB.");
      if(!/\.json$/i.test(file.name)) throw new Error("Selecione um arquivo de backup .json.");
      const text=await file.text();
      if(new TextEncoder().encode(text).byteLength>MAX_BACKUP_BYTES) throw new Error("O arquivo de backup excede o limite de 5 MB.");
      await restoreBackup(text);
    }catch(e){
      notify(e?.message||"Não foi possível ler o arquivo de backup.","err");
    }
  };

  const favsAtt=formTipo==="receita"
    ? sortFavorites(favs.filter(f=>f.tipo==="receita"))
    : TIPOS_DESP.map(category=>{
        const savedFavorite=favs.find(f=>
          f.tipo==="despesa"
          && (normalizeExpenseCategory(f.categoria||f.nome)===category
            || normalizeExpenseCategory(f.nome)===category)
        );
        return savedFavorite||{
          id:`expense-category-${category}`,
          tipo:"despesa",
          nome:category,
          categoria:category,
        };
      });
  const fmtMoney=v=>hideVal?"R$ ···":fmtBRL(v);
  const fmtV=fmtMoney;
  const openTaxation=()=>setShowTaxation(true);
  const goToTaxation=()=>{ setTab("dashboard"); setShowTaxation(true); };
  const nav=[{id:"dashboard",label:"Início",icon:"◎"},{id:"lancamentos",label:"Lançamentos",icon:"≡"},{id:"estatistica",label:"Dados Mensais",icon:"◑"},{id:"anual",label:"Dados Anuais",icon:"▦"},{id:"planejamentoPF",label:"Planejamento PF",icon:"R$"}];

  /* ══ RENDER ══════════════════════════════════════════════ */


  return (
    <div className="app-shell" style={{fontFamily:"Georgia,serif",background:C.bg,minHeight:"100vh",maxWidth:430,margin:"0 auto",position:"relative"}}>

      {/* Header */}
      <div className="app-header" style={{background:"linear-gradient(180deg,#0F1E35,#1A3055)",position:"sticky",top:0,zIndex:30,boxShadow:"0 2px 12px rgba(0,0,0,0.2)"}}>
        <div style={{height:2,background:"linear-gradient(90deg,transparent,#C8A96E,transparent)"}}/>
        <div style={{display:"flex",justifyContent:"center",padding:"14px 16px 10px"}}>
          <Image
            src={LOGO}
            alt="Marcus Vinícius"
            width={1774}
            height={473}
            priority
            style={{height:72,width:"auto",maxWidth:"85%",objectFit:"contain",filter:"drop-shadow(0 2px 8px rgba(0,0,0,0.4))"}}
          />
        </div>
        <div style={{height:1,background:"linear-gradient(90deg,transparent,rgba(200,169,110,0.4),transparent)",margin:"0 20px"}}/>
        <div style={{display:"flex",gap:8,padding:"10px 16px 14px",alignItems:"center"}}>
          <select value={month} onChange={e=>setMonth(+e.target.value)} style={{flex:1,background:"rgba(255,255,255,0.1)",border:"1px solid rgba(255,255,255,0.2)",borderRadius:10,color:"#F0EBE3",padding:"8px 10px",fontSize:13,fontFamily:"inherit",outline:"none"}}>
            {MONTHS.map((m,i)=><option key={i} value={i} style={{background:"#1A3055"}}>{m}</option>)}
          </select>
          <select value={year} onChange={e=>setYear(+e.target.value)} style={{background:"rgba(255,255,255,0.1)",border:"1px solid rgba(255,255,255,0.2)",borderRadius:10,color:"#F0EBE3",padding:"8px 10px",fontSize:13,fontFamily:"inherit",width:78,outline:"none"}}>
            {allYears.map(y=><option key={y} value={y} style={{background:"#1A3055"}}>{y}</option>)}
          </select>
          <button onClick={()=>setHideVal(v=>!v)} aria-label={hideVal?"Mostrar valores":"Ocultar valores"} title={hideVal?"Mostrar valores":"Ocultar valores"} style={{background:hideVal?"rgba(200,169,110,0.32)":"rgba(200,169,110,0.2)",border:"1px solid rgba(200,169,110,0.5)",borderRadius:10,padding:"8px 12px",color:"#C8A96E",fontSize:16,cursor:"pointer",flexShrink:0,zIndex:10}}>{hideVal?"👁":"🙈"}</button>
          <button onClick={()=>setShowSettings(true)} aria-label="Configurações" title="Configurações" style={{background:"rgba(200,169,110,0.2)",border:"1px solid rgba(200,169,110,0.5)",borderRadius:10,padding:"8px 12px",color:"#C8A96E",fontSize:16,cursor:"pointer",flexShrink:0,zIndex:10}}>⚙️</button>
        </div>
        <div style={{height:2,background:"linear-gradient(90deg,transparent,#C8A96E,transparent)"}}/>
      </div>

      {/* Content */}
      <div style={{padding:"16px 16px 90px"}}>

        {/* ── DASHBOARD ── */}
        {tab==="dashboard" && (
          <DashTab
            monthTxs={monthTxs} allTxs={txs} receitas={receitas} despesas={despesas} resultado={resultado}
            saldo={saldo} month={month} year={year} MONTHS={MONTHS}
            totalObrig={totalObrig} C={C} fmtBRL={fmtMoney} openTaxation={openTaxation}
            setNotaModal={setNotaModal} dividendSummary={dividendSummary}
            contasPagar={getPreviousMonthPayables({
              txs, effectivePlMap, plManualMap:plManual, accountingPlMap:ACCOUNTING_PL_BY_MONTH,
              ctbMap, year, month, calcTributacao, calcIRRF,
              dasPaidMap:effectiveDasPaidMap, activityStartDate:COMPANY_ACTIVITY_START_DATE
            })}
          />
        )}

        {/* ── LANÇAMENTOS ── */}
        {tab==="lancamentos" && (
          <LancTab
            monthTxs={monthTxs} allTxs={txs}
            month={month} year={year} MONTHS={MONTHS} C={C} fmtBRL={fmtMoney}
            saldoDia01In={saldoDia01In} setSaldoDia01In={setSaldoDia01In} commitSaldoDia01={commitSaldoDia01}
            openNew={openNew} openEdit={openEdit} delTx={delTx}
            dividendSummary={dividendSummary}
            onGeneratePdf={filteredTransactions => generateTransactionsReportPdf({ transactions: filteredTransactions, empresa, socios })}
          />
        )}

        {/* ── ESTATÍSTICA ── */}
        {tab==="anual" && (
          <AnualTab txs={txs} plMap={effectivePlMap} irrfMap={irrfMap} year={year} C={C} fmtBRL={fmtMoney} calcIRRF={calcIRRF} calcTributacao={calcTributacao} calcINSS={calcINSS} pfOtherIncomeMap={pfOtherIncomeMap} savePfOtherIncome={savePfOtherIncome} empresa={empresa} socios={socios}/>
        )}

        {tab==="planejamentoPF" && <PlanejamentoPF year={year} month={month} C={C} txs={txs} plMap={effectivePlMap} irrfMap={irrfMap} pfOtherIncomeMap={pfOtherIncomeMap} calcINSS={calcINSS} calcIRRF={calcIRRF} />}

        {tab==="estatistica" && (
          <StatTab
            monthTxs={monthTxs} receitas={receitas} despesas={despesas}
            month={month} year={year} MONTHS={MONTHS} C={C}
            fmtV={fmtV}
            setDrillModal={setDrillModal} fmtBRL={fmtMoney}
            DAS={DAS} INSS={INSS} IRRF={IRRFef} CTB={CTB} PLef={PLef}
            empresa={empresa} socios={socios}
          />
        )}
      </div>

      {/* Bottom Nav */}
      <div className="app-bottom-nav" style={{position:"fixed",bottom:0,left:"50%",transform:"translateX(-50%)",width:"100%",maxWidth:430,background:"rgba(248,245,241,0.97)",backdropFilter:"blur(14px)",borderTop:`1px solid ${C.border}`,display:"flex",paddingBottom:16,zIndex:40}}>
        {nav.map(n=>(
          <button key={n.id} onClick={()=>n.action?n.action():setTab(n.id)} style={{flex:1,background:"none",border:"none",padding:"12px 0 4px",cursor:"pointer",display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
            <span style={{fontSize:20,color:tab===n.id?C.navyMid:"#AAA"}}>{n.icon}</span>
            <span style={{fontSize:10,fontFamily:"inherit",color:tab===n.id?C.navyMid:"#AAA",fontWeight:tab===n.id?"bold":"normal"}}>{n.label}</span>
          </button>
        ))}
      </div>

      {/* Form Modal */}
      {showForm && (
        <Modal onClose={()=>setShowForm(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <Pill color={formTipo==="receita"?C.navyMid:formTipo==="despesa"?C.red:C.gold} bg={formTipo==="receita"?C.navyLight:formTipo==="despesa"?C.redLight:"#F8F1E5"}>{formTipo==="receita"?"💰 Receita":formTipo==="despesa"?"💸 Despesa":"💰 Distribuição de Lucro"}</Pill>
              <span style={{fontSize:13,color:"#999"}}>{editId?"Editar":"Novo"}</span>
            </div>
            <div style={{display:"flex",gap:8}}>
              {formTipo!=="distribuicao" && favsAtt.length>0 && <button onClick={()=>setShowFavPick(true)} style={{background:formTipo==="receita"?C.navyLight:C.redLight,border:"none",borderRadius:10,padding:"7px 12px",color:formTipo==="receita"?C.navyMid:C.red,fontSize:13,cursor:"pointer"}}>⭐ Favs</button>}
              <CloseBtn onClick={()=>setShowForm(false)}/>
            </div>
          </div>

          {formTipo==="receita" ? <>
            <Field label="Nome da Clínica *"><input value={form.nome} onChange={e=>setForm(f=>({...f,nome:e.target.value}))} placeholder="Ex: Clínica OralMax" style={iSt}/></Field>
            <Field label="Especialidade">
              <div style={{display:"flex",gap:8}}>
                {ESPS.map(esp=><button key={esp} onClick={()=>setForm(f=>({...f,especialidade:f.especialidade===esp?"":esp}))} style={{flex:1,padding:"11px",borderRadius:12,border:`2px solid ${form.especialidade===esp?C.navyMid:C.border}`,background:form.especialidade===esp?C.navyLight:"white",color:form.especialidade===esp?C.navyMid:"#AAA",fontFamily:"inherit",fontSize:13,fontWeight:"600",cursor:"pointer"}}>{esp}</button>)}
              </div>
            </Field>
            {form.especialidade==="Endodontia" && (
              <Field label="Unidade Dentária (Dente)"><input value={form.dente||""} onChange={e=>setForm(f=>({...f,dente:e.target.value}))} placeholder="Ex: 36, 46, 11..." style={iSt}/></Field>
            )}
            <Field label="CPF / CNPJ"><input value={form.cnpj} onChange={e=>setForm(f=>({...f,cnpj:fmtDoc(e.target.value)}))} placeholder="00.000.000/0000-00" inputMode="numeric" style={iSt}/></Field>
            <Field label="Telefone"><input value={form.telefone||""} onChange={e=>setForm(f=>({...f,telefone:formatPhone(e.target.value)}))} placeholder="(00) 00000-0000" inputMode="tel" style={iSt}/></Field>
            <Field label="CEP">
              <input value={form.cep||""} onChange={e=>setForm(f=>({...f,cep:formatCep(e.target.value)}))} placeholder="00000-000" inputMode="numeric" style={iSt}/>
            </Field>
            <Field label="Endereço"><input value={form.endereco||""} onChange={e=>setForm(f=>({...f,endereco:e.target.value}))} placeholder="Rua, número, bairro..." style={iSt}/></Field>
            <Field label="E-mail"><input value={form.email||""} onChange={e=>setForm(f=>({...f,email:e.target.value}))} placeholder="email@exemplo.com" inputMode="email" style={iSt}/></Field>
          </> : formTipo==="distribuicao" ? <>
            <Field label="Beneficiário *">
              <select value={socioSelectValue} onChange={e=>selectSocio(e.target.value)} style={iSt}>
                <option value="">Selecione o beneficiário</option>
                {socios.map(socio=><option key={socio.id} value={socio.cpf}>{socio.nome}</option>)}
                {legacySocioOption&&<option value={legacySocioOption}>{form.beneficiarioNome} · cadastro anterior</option>}
              </select>
              {socios.length===0&&<p style={{margin:"5px 0 0",fontSize:10,color:C.muted}}>Cadastre os sócios em Configurações → Sócios.</p>}
            </Field>
            <Field label="CPF do Beneficiário *">
              <input value={form.beneficiarioCpf?fmtDoc(form.beneficiarioCpf):""} readOnly aria-readonly="true" placeholder="Preenchido ao selecionar o beneficiário" style={{...iSt,background:"#F7F5F2",color:C.muted}}/>
            </Field>
            <Field label="CNPJ da PJ Pagadora *">
              <input value={empresa.cnpj?formatCnpj(empresa.cnpj):""} readOnly aria-readonly="true" placeholder="Cadastre em Configurações → Dados da Empresa" style={{...iSt,background:"#F7F5F2",color:C.muted}}/>
            </Field>
            <Field label="Origem do Lucro *">
              <div style={{display:"flex",gap:8}}>
                <TogBtn active={form.origemLucro==="apurados_2026"} color={C.navyMid} bg={C.navyLight} onClick={()=>setForm(f=>({...f,origemLucro:"apurados_2026"}))}>Apurados em 2026</TogBtn>
                <TogBtn active={form.origemLucro==="anteriores_2025"} color={C.gold} bg="#F8F1E5" onClick={()=>setForm(f=>({...f,origemLucro:"anteriores_2025"}))}>Anteriores</TogBtn>
              </div>
            </Field>
            {form.origemLucro==="anteriores_2025" && <>
              <Field label="Data da aprovação *">
                <input type="date" value={form.aprovacaoDistribuicao||""} onChange={e=>setForm(f=>({...f,aprovacaoDistribuicao:e.target.value}))} style={iSt}/>
              </Field>
              <Field label="Pagamento previsto originalmente">
                <input type="date" value={form.pagamentoPrevistoOriginal||""} onChange={e=>setForm(f=>({...f,pagamentoPrevistoOriginal:e.target.value}))} style={iSt}/>
              </Field>
              <div style={{background:"#F8F1E5",borderRadius:12,padding:"11px 13px",marginBottom:13,fontSize:11,color:"#795E2D",lineHeight:1.45}}>
                Lucros apurados até 31/12/2025 só ficam fora do IRRF de 2026 quando a distribuição foi aprovada até 31/12/2025 e o pagamento observa as condições do ato de aprovação.
              </div>
            </>}
            <Field label="Descrição">
              <input value={distributionObservation(form.data)} readOnly aria-readonly="true" placeholder="Distribuição de Lucros referente ao mês atual" style={{...iSt,background:"#F7F5F2",color:C.muted}}/>
            </Field>
          </> : <>
            <Field label="Tipo de Despesa *">
              <select value={form.categoria} onChange={e=>handleExpenseCategoryChange(e.target.value)} style={{...iSt,color:form.categoria?C.text:"#AAA"}}>
                <option value="">Selecione...</option>
                {TIPOS_DESP.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            {(form.categoria==="DAS" || String(form.categoria||"").toUpperCase().includes("DARF")) && <p style={{margin:"-3px 0 9px",fontSize:11,color:C.navyMid,lineHeight:1.5,background:C.navyLight,borderRadius:9,padding:"8px 10px"}}>O valor sugerido corresponde à competência do mês anterior à data de pagamento. Confira e edite antes de salvar; o lançamento será a baixa do pagamento.</p>}
            {isProLaboreCategory(form.categoria) ? (
              <Field label="Observação — Sócio *">
                <select value={socioSelectValue} onChange={e=>selectSocio(e.target.value,{proLabore:true})} style={iSt}>
                  <option value="">Selecione o sócio</option>
                  {socios.map(socio=><option key={socio.id} value={socio.cpf}>{socio.nome}</option>)}
                  {legacySocioOption&&<option value={legacySocioOption}>{form.beneficiarioNome} · cadastro anterior</option>}
                </select>
                {socios.length===0&&<p style={{margin:"5px 0 0",fontSize:10,color:C.muted}}>Cadastre os sócios em Configurações → Sócios.</p>}
              </Field>
            ) : (form.categoria==="DAS" || String(form.categoria||"").toUpperCase().includes("DARF") || String(form.categoria||"").toLowerCase().startsWith("contabilidade")) ? (
              <Field label="Observação">
                <input value={activeFixedObservation||form.descricao} readOnly aria-readonly="true" style={{...iSt,background:"#F7F5F2",color:C.muted}}/>
              </Field>
            ) : (
              <Field label="Observação"><input value={form.descricao} onChange={e=>{setForm(f=>({...f,descricao:e.target.value}));setFormDescriptionTouched(true);}} placeholder="Detalhes opcionais" style={iSt}/></Field>
            )}
          </>}

          <Field label="Valor *">
            <div style={{position:"relative"}}>
              <span style={{position:"absolute",left:13,top:"50%",transform:"translateY(-50%)",color:C.muted,fontSize:14}}>R$</span>
              <input value={form.valor} onChange={e=>{setForm(f=>({...f,valor:fmtIn(e.target.value)}));setFormValueTouched(true);}} placeholder="0,00" inputMode="numeric" style={{...iSt,paddingLeft:38}}/>
            </div>
          </Field>
          {!editId && formSuggestion && (
            <div style={{background:formTipo==="distribuicao"?"#F8F1E5":C.navyLight,borderRadius:10,padding:"10px 12px",marginTop:-5,marginBottom:12}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                <p style={{margin:0,fontSize:12,fontWeight:"700",color:formTipo==="distribuicao"?"#795E2D":C.navyMid}}>
                  Valor sugerido: {fmtMoney(formSuggestion.amount)}
                </p>
                <button type="button" onClick={applyFormSuggestion} style={{border:"none",borderRadius:8,padding:"6px 9px",background:"white",color:formTipo==="distribuicao"?"#795E2D":C.navyMid,fontSize:10,fontWeight:"700",cursor:"pointer",whiteSpace:"nowrap"}}>
                  Aplicar sugestão
                </button>
              </div>
              <p style={{margin:"5px 0 0",fontSize:10,lineHeight:1.5,color:formTipo==="distribuicao"?"#795E2D":C.navyMid}}>{formSuggestion.hint}</p>
            </div>
          )}
          <Field label="Data *"><input type="date" value={form.data} onChange={e=>handleFormDateChange(e.target.value)} style={iSt}/></Field>

          {formTipo==="receita" && <>
            <Field label="Descrição do Serviço">
              <textarea value={form.descricaoServico||form.descricao||""} onChange={e=>setForm(f=>({...f,descricao:e.target.value,descricaoServico:e.target.value}))} rows={3} placeholder="Descreva o serviço prestado e o período correspondente" style={{...iSt,resize:"none",lineHeight:1.5}}/>
            </Field>
            <Field label="Recebido">
              <div style={{display:"flex",gap:8}}>
                <TogBtn active={form.recebido===true} color="#27AE60" bg="#EAFAF1" onClick={()=>setForm(f=>({...f,recebido:true}))}>✅ Sim</TogBtn>
                <TogBtn active={form.recebido===false} color={C.red} bg={C.redLight} onClick={()=>setForm(f=>({...f,recebido:false}))}>⏳ Não</TogBtn>
              </div>
            </Field>
          </>}

          {formTipo==="receita" && form.recebido===true && <>
            <Field label="Atividade da empresa (CNAE)">
              <select value={form.cnae==="8630-5/04"?"8630-5/04":"outro"} onChange={e=>setForm(f=>({...f,cnae:e.target.value==="outro"?"":e.target.value}))} style={iSt}>
                <option value="8630-5/04">Atividade odontológica — 8630-5/04</option>
                <option value="outro">Outro CNAE</option>
              </select>
              {form.cnae!== "8630-5/04" && <input value={form.cnae||""} onChange={e=>setForm(f=>({...f,cnae:e.target.value}))} placeholder="Informe o CNAE" style={{...iSt,marginTop:8}}/>}
            </Field>
            <Field label="Serviço prestado (Código Nacional)">
              <select value={form.codigoServico==="04.12.01"?"04.12.01":"outro"} onChange={e=>setForm(f=>({...f,codigoServico:e.target.value==="outro"?"":e.target.value}))} style={iSt}>
                <option value="04.12.01">Odontologia — 04.12.01</option>
                <option value="outro">Outro código de serviço</option>
              </select>
              {form.codigoServico!=="04.12.01" && <input value={form.codigoServico||""} onChange={e=>setForm(f=>({...f,codigoServico:e.target.value}))} placeholder="Informe o Código Nacional" style={{...iSt,marginTop:8}}/>}
            </Field>
            <Field label="Detalhamento do serviço (NBS)">
              <select value={form.nbs==="1.2301.23.00"?"1.2301.23.00":"outro"} onChange={e=>setForm(f=>({...f,nbs:e.target.value==="outro"?"":e.target.value}))} style={iSt}>
                <option value="1.2301.23.00">Serviços odontológicos — 1.2301.23.00</option>
                <option value="outro">Outro código NBS</option>
              </select>
              {form.nbs!=="1.2301.23.00" && <input value={form.nbs||""} onChange={e=>setForm(f=>({...f,nbs:e.target.value}))} placeholder="Informe o código NBS" style={{...iSt,marginTop:8}}/>}
            </Field>
            <Field label="Onde o serviço foi prestado (IndOp)">
              <select value={form.indOp||"030102"} onChange={e=>setForm(f=>({...f,indOp:e.target.value}))} style={iSt}>
                <option value="030101">No meu estabelecimento — 030101</option>
                <option value="030102">Fora do meu estabelecimento — 030102</option>
              </select>
            </Field>
            <Field label="Desconto">
              <div style={{display:"flex",gap:8,marginBottom:form.descontoAtivo?8:0}}>
                <TogBtn active={form.descontoAtivo===false} color={C.navyMid} bg={C.navyLight} onClick={()=>setForm(f=>({...f,descontoAtivo:false,descontoValor:""}))}>Não informar</TogBtn>
                <TogBtn active={form.descontoAtivo===true} color={C.navyMid} bg={C.navyLight} onClick={()=>setForm(f=>({...f,descontoAtivo:true}))}>Informar desconto</TogBtn>
              </div>
              {form.descontoAtivo && <div style={{display:"flex",gap:8}}>
                <select value={form.descontoTipo||"valor"} onChange={e=>setForm(f=>({...f,descontoTipo:e.target.value}))} style={{...iSt,width:"42%"}}>
                  <option value="valor">R$</option>
                  <option value="percentual">%</option>
                </select>
                <input value={form.descontoValor||""} onChange={e=>setForm(f=>({...f,descontoValor:e.target.value.replace(/[^0-9,.]/g,"")}))} placeholder={form.descontoTipo==="percentual"?"0,00%":"0,00"} inputMode="decimal" style={iSt}/>
              </div>}
            </Field>
            <Field label="Imposto Municipal">
              <div style={{display:"flex",gap:8}}>
                <TogBtn active={form.issMunicipal===true} color="#27AE60" bg="#EAFAF1" onClick={()=>setForm(f=>({...f,issMunicipal:true}))}>✅ Sim</TogBtn>
                <TogBtn active={form.issMunicipal===false} color={C.red} bg={C.redLight} onClick={()=>setForm(f=>({...f,issMunicipal:false}))}>⏳ Não</TogBtn>
              </div>
            </Field>
          </>}

          {formTipo==="receita" && form.recebido===true && (
            <Field label="Nota Fiscal">
              <div style={{display:"flex",gap:8,marginBottom:form.notaGerada?10:0}}>
                <TogBtn active={form.notaGerada} color={C.navyMid} bg={C.navyLight} onClick={()=>setForm(f=>({...f,notaGerada:true}))}>✅ Emitida</TogBtn>
                <TogBtn active={!form.notaGerada} color={C.red} bg={C.redLight} onClick={()=>setForm(f=>({...f,notaGerada:false,numeroNota:""}))}>⏳ Pendente</TogBtn>
              </div>
              {form.notaGerada && <>
                <Field label="Número da NF">
                  <input value={form.numeroNota} onChange={e=>setForm(f=>({...f,numeroNota:e.target.value}))} placeholder="Número da NF" inputMode="numeric" style={iSt}/>
                </Field>
                <Field label="Data de Emissão">
                  <input type="date" value={form.dataEmissao||""} onChange={e=>setForm(f=>({...f,dataEmissao:e.target.value}))} style={iSt}/>
                </Field>
                <Field label="Taxa ISS (%)">
                  <div style={{position:"relative"}}>
                    <input value={form.taxaISS||""} onChange={e=>setForm(f=>({...f,taxaISS:e.target.value.replace(/[^0-9,.]/g,"")}))} placeholder="Ex: 2.5 ou 5" inputMode="decimal" style={{...iSt,paddingRight:36}}/>
                    <span style={{position:"absolute",right:13,top:"50%",transform:"translateY(-50%)",color:"#8B7F72",fontSize:15,fontWeight:"600"}}>%</span>
                  </div>
                </Field>
              </>}
            </Field>
          )}

          {form.recebido===true && form.notaGerada && (
            <Field label="Informado à Contabilidade">
              <div style={{display:"flex",gap:8}}>
                <TogBtn active={form.informadoContab===true} color="#27AE60" bg="#EAFAF1" onClick={()=>setForm(f=>({...f,informadoContab:true}))}>✅ Sim</TogBtn>
                <TogBtn active={form.informadoContab===false} color={C.red} bg={C.redLight} onClick={()=>setForm(f=>({...f,informadoContab:false}))}>⏳ Não</TogBtn>
              </div>
            </Field>
          )}

          <label style={{display:"flex",alignItems:"center",gap:10,marginBottom:18,cursor:"pointer"}}>
            <ChkBox checked={form.saveAsFav} onChange={v=>setForm(f=>({...f,saveAsFav:v}))}/>
            <span style={{fontSize:13,color:"#666"}}>Salvar nos favoritos</span>
          </label>
          <button onClick={handleSubmit} style={{width:"100%",background:formTipo==="receita"?`linear-gradient(135deg,${C.navy},${C.navyMid})`:formTipo==="despesa"?"linear-gradient(135deg,#962d22,#C0392B)":`linear-gradient(135deg,${C.gold},#B89454)`,color:"white",border:"none",borderRadius:16,padding:"16px",fontSize:16,fontFamily:"inherit",cursor:"pointer",fontWeight:"600"}}>
            {editId?"Salvar Alterações":formTipo==="receita"?"Registrar Receita":formTipo==="despesa"?"Registrar Despesa":"Registrar Distribuição de Lucro"}
          </button>
        </Modal>
      )}

      {/* Fav Picker */}
      {showFavPick && (
        <Modal onClose={()=>setShowFavPick(false)}>
          <p style={{margin:"0 0 14px",fontWeight:"600",color:C.navy,fontSize:15}}>{formTipo==="despesa"?"Selecionar Tipo de Despesa":"Selecionar Favorito"}</p>
          {favsAtt.map(fav=>(
            <button key={fav.id} onClick={()=>applyFav(fav)} style={{display:"block",width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"14px 16px",marginBottom:8,textAlign:"left",cursor:"pointer",fontFamily:"inherit"}}>
              <p style={{margin:0,fontSize:14,fontWeight:"600",color:C.text}}>{fav.nome}</p>
              {fav.cnpj&&<p style={{margin:"2px 0 0",fontSize:11,color:"#BBB",fontFamily:"monospace"}}>{fav.cnpj}</p>}
            </button>
          ))}
        </Modal>
      )}

      {/* Notas Modal */}
      {notaModal && (()=>{
        const recMes=monthTxs.filter(t=>t.tipo==="receita");
        const configs={
          aReceber:     {lista:recMes.filter(t=>t.recebido===false), label:"À Receber", color:"#8E6BBE", bg:"#F5F0FA"},
          emitEnviadas: {lista:recMes.filter(t=>t.recebido!==false&&t.notaGerada&&t.informadoContab),  label:"Emitidas Enviadas",  color:"#27AE60", bg:"#EAFAF1"},
          emitPendentes:{lista:recMes.filter(t=>t.recebido!==false&&t.notaGerada&&!t.informadoContab), label:"Emitidas Pendentes", color:C.navyMid,  bg:C.navyLight},
          pendentes:    {lista:recMes.filter(t=>t.recebido!==false&&!t.notaGerada), label:"À Emitir", color:"#E67E22", bg:"#FFF8F0"},
        };
        const cfg=configs[notaModal];
        if(!cfg) return null;
        return (
          <Modal onClose={()=>setNotaModal(null)}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
              <div>
                <Pill color={cfg.color} bg={cfg.bg}>{cfg.label}</Pill>
                <p style={{margin:"8px 0 0",fontSize:11,color:C.muted}}>{MONTHS[month]} {year} · {cfg.lista.length} {cfg.lista.length===1?"nota":"notas"}</p>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                <CloseBtn onClick={()=>setNotaModal(null)}/>
              </div>
            </div>
            {cfg.lista.length===0
              ?<div style={{textAlign:"center",padding:"32px 0",color:"#CCC"}}>
                <p style={{fontSize:36,margin:0}}>📄</p>
                <p style={{margin:"8px 0 0",fontSize:14}}>Nenhuma nota nesta categoria</p>
              </div>
              :cfg.lista.map(tx=>{
                const d=new Date(tx.data+"T12:00:00");
                const isEmit=tx.notaGerada;
                return(
                  <div key={tx.id} onClick={()=>{setNotaModal(null);openEdit(tx);}}
                    style={{background:"white",borderRadius:14,padding:"14px 16px",marginBottom:10,
                    boxShadow:"0 1px 8px rgba(0,0,0,0.05)",borderLeft:`3px solid ${cfg.color}`,cursor:"pointer"}}>
                    <p style={{margin:"0 0 6px",fontSize:10,color:cfg.color,fontWeight:"700",letterSpacing:1}}>TOQUE PARA EDITAR</p>
                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                      <div style={{flex:1}}>
                        <p style={{margin:0,fontSize:14,fontWeight:"600",color:C.text}}>{tx.nome}</p>
                        <p style={{margin:"3px 0 0",fontSize:11,color:C.muted}}>{d.getDate().toString().padStart(2,"0")}/{(d.getMonth()+1).toString().padStart(2,"0")}/{d.getFullYear()}</p>
                        <div style={{display:"flex",flexWrap:"wrap",gap:4,marginTop:5}}>
                          {isEmit&&tx.numeroNota&&<span style={{fontSize:11,background:"#EBF5EE",color:C.navyMid,borderRadius:6,padding:"2px 8px",fontWeight:"600"}}>NF #{tx.numeroNota}</span>}
                          {isEmit&&tx.dataEmissao&&<span style={{fontSize:11,background:"#F0F4FF",color:"#2980B9",borderRadius:6,padding:"2px 8px"}}>📅 {tx.dataEmissao.split("-").reverse().join("/")}</span>}
                          {isEmit&&tx.taxaISS&&<span style={{fontSize:11,background:"#FFF8F0",color:"#E67E22",borderRadius:6,padding:"2px 8px"}}>ISS {tx.taxaISS}%</span>}
                          {isEmit&&<span style={{fontSize:11,background:tx.informadoContab?"#EAFAF1":"#FFF0EE",color:tx.informadoContab?"#27AE60":C.red,borderRadius:6,padding:"2px 8px",fontWeight:"600"}}>{tx.informadoContab?"✅ Enviada":"⏳ Não enviada"}</span>}
                        </div>
                      </div>
                      <p style={{margin:0,fontSize:15,fontWeight:"bold",color:cfg.color,flexShrink:0,marginLeft:12}}>{fmtMoney(tx.valor)}</p>
                    </div>
                  </div>
                );
              })
            }
          </Modal>
        );
      })()}

            {drillModal && (
        <Modal onClose={()=>setDrillModal(null)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
            <div>
              <p style={{margin:0,fontSize:16,fontWeight:"600",color:C.navy}}>{drillModal.title}</p>
              <p style={{margin:"3px 0 0",fontSize:11,color:C.muted}}>{drillModal.items.length} lançamentos · {fmtMoney(drillModal.items.reduce((s,t)=>s+t.valor,0))}</p>
            </div>
            <CloseBtn onClick={()=>setDrillModal(null)}/>
          </div>
          {drillModal.items.map(tx=>{
            const d=new Date(tx.data+"T12:00:00"); const isR=tx.tipo==="receita"; const txColor=isR?C.navyMid:tx.tipo==="distribuicao"?C.gold:C.red;
            return (
              <div key={tx.id} style={{background:"white",borderRadius:14,padding:"13px 15px",marginBottom:10,boxShadow:"0 1px 8px rgba(0,0,0,0.05)",borderLeft:`3px solid ${txColor}`}}>
                <div style={{display:"flex",justifyContent:"space-between"}}>
                  <div>
                    <p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>{tx.nome||"—"}</p>
                    {tx.especialidade&&<p style={{margin:"1px 0 0",fontSize:11,color:C.gold,fontWeight:"600"}}>{tx.especialidade}{tx.dente?" · Dente "+tx.dente:""}</p>}
                    <p style={{margin:"3px 0 0",fontSize:11,color:C.muted}}>{d.getDate().toString().padStart(2,"0")}/{(d.getMonth()+1).toString().padStart(2,"0")}/{d.getFullYear()}</p>
                  </div>
                  <p style={{margin:0,fontSize:15,fontWeight:"bold",color:isR?C.navyMid:C.red}}>{isR?"+":"-"}{fmtMoney(tx.valor)}</p>
                </div>
              </div>
            );
          })}
        </Modal>
      )}

      {/* Taxation Modal */}
      {showTaxation && (
        <Modal onClose={()=>setShowTaxation(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>Tributação</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>{MONTHS[month]} {year}</p>
            </div>
            <CloseBtn onClick={()=>setShowTaxation(false)}/>
          </div>
          <Card style={{boxShadow:"none",border:`1px solid ${C.border}`}}>
            <SmLabel style={{marginBottom:16}}>Impostos &amp; Obrigações</SmLabel>
            <div style={{paddingBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:6}}>
                <div><p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>DAS — Simples Nacional</p><p style={{margin:"2px 0 0",fontSize:11,color:C.muted}}>Alíquota efetiva: {(aliq*100).toFixed(2)}% (Anexo {anexo})</p></div>
                <p style={{margin:0,fontSize:16,fontWeight:"bold",color:"#E67E22"}}>{fmtMoney(DAS)}</p>
              </div>
              <div style={{background:"#FFFBF0",borderRadius:10,padding:"8px 12px",border:"1px solid #F0E0A0"}}>
                <p style={{margin:0,fontSize:11,color:"#7A5800",lineHeight:1.5}}>📊 RBT12 considerado: <b>{fmtMoney(rbt12)}</b>{mesesR<13&&<span><br/>📈 Regra de início de atividade · {mesesR} {mesesR===1?"mês":"meses"}</span>}</p>
              </div>
            </div>
            <Div/>
            <div style={{paddingBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                <div><p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>Pró-labore</p><p style={{margin:"2px 0 0",fontSize:11,color:C.muted}}>Fator R: {(fatorR*100).toFixed(2)}% · conforme contabilidade</p></div>
                <p style={{margin:0,fontSize:15,fontWeight:"bold",color:C.navyMid}}>{fmtMoney(PLef)}</p>
              </div>
              <MoneyIn value={plIn} onChange={value=>{setPlIn(value);setPlInputDirty(true);}} onBlur={commitPL} placeholder={fmtIn(String(Math.round(PLauto*100)))}/>
              {hasManualPL&&<button type="button" onClick={resetPLToAutomatic} style={{marginTop:6,padding:"6px 9px",borderRadius:7,border:"1px solid "+C.border,background:"#fff",color:C.navyMid,fontSize:11,fontWeight:600}}>Usar valor automático ({fmtMoney(PLauto)})</button>}
              <div style={{background:C.navyLight,borderRadius:10,padding:"8px 12px",marginTop:8}}>
                <p style={{margin:0,fontSize:11,color:C.navyMid,lineHeight:1.4}}>🔒 Cálculo automático. Edite apenas se precisar ajustar manualmente.</p>
              </div>
            </div>
            <Div/>
            <div style={{paddingBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                <div><p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>INSS do Sócio 🔒</p><p style={{margin:"2px 0 0",fontSize:11,color:C.muted}}>11% sobre {fmtMoney(PLef)} · automático</p></div>
                <p style={{margin:0,fontSize:16,fontWeight:"bold",color:"#8E44AD"}}>{fmtMoney(INSS)}</p>
              </div>
            </div>
            <Div/>
            <div style={{paddingBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:8}}>
                <div><p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>Contabilidade</p><p style={{margin:"2px 0 0",fontSize:11,color:C.muted}}>Custo mensal do contador</p></div>
                {CTB>0&&<p style={{margin:0,fontSize:14,fontWeight:"bold",color:"#2980B9"}}>{fmtMoney(CTB)}</p>}
              </div>
              <MoneyIn value={ctbIn} onChange={setCtbIn} onBlur={commitCtb} placeholder="0,00"/>
            </div>
            <Div/>
            <div style={{paddingBottom:14}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
                <div>
                  <p style={{margin:0,fontSize:13,fontWeight:"600",color:C.text}}>IR (IRRF PF) 🔒</p>
                  <p style={{margin:"2px 0 0",fontSize:11,color:C.muted}}>Cálculo automático sobre pró-labore menos INSS</p>
                </div>
                <p style={{margin:0,fontSize:16,fontWeight:"bold",color:"#C0392B"}}>{fmtMoney(IRRFef)}</p>
              </div>
            </div>
            <Div/>
            <div style={{paddingTop:14,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <p style={{margin:0,fontSize:14,fontWeight:"700",color:C.text}}>Total de Obrigações</p>
              <p style={{margin:0,fontSize:18,fontWeight:"bold",color:C.red}}>{fmtMoney(totalObrig)}</p>
            </div>
          </Card>
        </Modal>
      )}

      {/* Change Password Modal */}
      {showChangePassword && (
        <Modal onClose={()=>setShowChangePassword(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>🔑 Alterar Senha</h2>
            <CloseBtn onClick={()=>setShowChangePassword(false)}/>
          </div>
          <div style={{display:"grid",gap:12}}>
            <div>
              <label style={{display:"block",fontSize:12,color:C.muted,marginBottom:6}}>Nova senha</label>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={e=>setNewPassword(e.target.value)}
                placeholder="Mínimo de 8 caracteres"
                style={iSt}
              />
            </div>
            <div>
              <label style={{display:"block",fontSize:12,color:C.muted,marginBottom:6}}>Confirmar nova senha</label>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={e=>setConfirmPassword(e.target.value)}
                placeholder="Digite novamente a nova senha"
                style={iSt}
              />
            </div>
            <button
              onClick={async()=>{
                if(accountActionBusy) return;
                if(newPassword.length<8){
                  notify("A nova senha precisa ter pelo menos 8 caracteres.","err");
                  return;
                }
                if(newPassword!==confirmPassword){
                  notify("As senhas não conferem.","err");
                  return;
                }
                setAccountActionBusy(true);
                try{
                  await updatePassword(newPassword);
                  setNewPassword("");
                  setConfirmPassword("");
                  setShowChangePassword(false);
                  setShowSettings(false);
                  notify("Senha alterada com sucesso.","ok");
                }catch(e){
                  notify(e?.message||"Não foi possível alterar a senha.","err");
                }finally{
                  setAccountActionBusy(false);
                }
              }}
              disabled={accountActionBusy}
              style={{width:"100%",background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:14,padding:"14px 16px",color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:accountActionBusy?"wait":"pointer",opacity:accountActionBusy?0.65:1}}
            >
              {accountActionBusy?"Alterando…":"Alterar senha"}
            </button>
          </div>
        </Modal>
      )}

      {/* Favorites Modal */}
      {showFavorites && (
        <Modal onClose={()=>setShowFavorites(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>⭐ Favoritos</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>{favs.length} {favs.length===1?"favorito":"favoritos"} · ordem alfabética</p>
            </div>
            <CloseBtn onClick={()=>setShowFavorites(false)}/>
          </div>
          {favs.length===0 ? (
            <div style={{textAlign:"center",padding:"30px 0",color:"#CCC"}}>
              <p style={{fontSize:34,margin:0}}>⭐</p>
              <p style={{margin:"8px 0 0",fontSize:13}}>Nenhum Favorito salvo.</p>
            </div>
          ) : sortFavorites(favs).map(fav=>(
            <div key={fav.id} style={{background:"white",borderRadius:14,padding:"13px 14px",marginBottom:9,border:`1px solid ${C.border}`,boxShadow:"0 1px 7px rgba(0,0,0,0.04)"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
                <div style={{minWidth:0}}>
                  <p style={{margin:0,fontSize:14,fontWeight:"700",color:C.text,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{fav.nome}</p>
                  <p style={{margin:"3px 0 0",fontSize:10,color:fav.tipo==="receita"?C.navyMid:C.red}}>{fav.tipo==="receita"?"Receita":"Despesa"}</p>
                </div>
                <div style={{display:"flex",gap:7,flexShrink:0}}>
                  <button onClick={()=>openFavoriteEdit(fav)} style={{background:C.navyLight,border:"none",borderRadius:9,padding:"8px 10px",color:C.navyMid,fontFamily:"inherit",fontSize:12,fontWeight:"700",cursor:"pointer"}}>✏️ Editar</button>
                  <button onClick={()=>deleteFavorite(fav.id)} style={{background:C.redLight,border:"none",borderRadius:9,padding:"8px 10px",color:C.red,fontFamily:"inherit",fontSize:12,fontWeight:"700",cursor:"pointer"}}>🗑</button>
                </div>
              </div>
            </div>
          ))}
        </Modal>
      )}

      {/* Favorite Editor Modal */}
      {favoriteEdit && (
        <Modal onClose={()=>setFavoriteEdit(null)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>✏️ Editar Favorito</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>{favoriteEdit.tipo==="receita"?"Receita":"Despesa"}</p>
            </div>
            <CloseBtn onClick={()=>setFavoriteEdit(null)}/>
          </div>
          <Field label={favoriteEdit.tipo==="receita"?"Nome da Clínica *":"Tipo de Despesa *"}>
            <input value={favoriteEdit.nome||""} onChange={e=>setFavoriteEdit(f=>({...f,nome:e.target.value}))} style={iSt}/>
          </Field>
          {favoriteEdit.tipo==="receita" && <>
            <Field label="Especialidade">
              <div style={{display:"flex",gap:8}}>
                {ESPS.map(esp=><button key={esp} onClick={()=>setFavoriteEdit(f=>({...f,especialidade:f.especialidade===esp?"":esp}))} style={{flex:1,padding:"11px",borderRadius:12,border:`2px solid ${favoriteEdit.especialidade===esp?C.navyMid:C.border}`,background:favoriteEdit.especialidade===esp?C.navyLight:"white",color:favoriteEdit.especialidade===esp?C.navyMid:"#AAA",fontFamily:"inherit",fontSize:13,fontWeight:"600",cursor:"pointer"}}>{esp}</button>)}
              </div>
            </Field>
            <Field label="CPF / CNPJ"><input value={favoriteEdit.cnpj||""} onChange={e=>setFavoriteEdit(f=>({...f,cnpj:fmtDoc(e.target.value)}))} inputMode="numeric" style={iSt}/></Field>
            <Field label="Telefone"><input value={favoriteEdit.telefone||""} onChange={e=>setFavoriteEdit(f=>({...f,telefone:formatPhone(e.target.value)}))} inputMode="tel" style={iSt}/></Field>
            <Field label="CEP"><input value={favoriteEdit.cep||""} onChange={e=>setFavoriteEdit(f=>({...f,cep:formatCep(e.target.value)}))} inputMode="numeric" style={iSt}/></Field>
            <Field label="Endereço"><input value={favoriteEdit.endereco||""} onChange={e=>setFavoriteEdit(f=>({...f,endereco:e.target.value}))} style={iSt}/></Field>
            <Field label="E-mail"><input value={favoriteEdit.email||""} onChange={e=>setFavoriteEdit(f=>({...f,email:e.target.value}))} inputMode="email" style={iSt}/></Field>
          </>}
          <div style={{display:"flex",gap:8,marginTop:4}}>
            <button onClick={saveFavoriteEdit} style={{flex:1,background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:14,padding:"14px",color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer"}}>Salvar alterações</button>
            <button onClick={()=>deleteFavorite(favoriteEdit.id)} style={{background:C.redLight,border:`1px solid ${C.red}`,borderRadius:14,padding:"14px",color:C.red,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer"}}>Excluir</button>
          </div>
        </Modal>
      )}

      {/* Dados da Empresa Modal */}
      {showEmpresa && (
        <Modal onClose={()=>setShowEmpresa(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>🏢 Dados da Empresa</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>Informações cadastrais da pessoa jurídica pagadora.</p>
            </div>
            <CloseBtn onClick={()=>setShowEmpresa(false)}/>
          </div>
          <div style={{background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:14,marginBottom:16}}>
            <Field label="CNPJ">
              <input value={empresaDraft.cnpj?formatCnpj(empresaDraft.cnpj):""} onChange={e=>setEmpresaDraft(v=>({...v,cnpj:normalizeCnpj(e.target.value).slice(0,14)}))} placeholder="00.000.000/0000-00" autoCapitalize="characters" maxLength={18} style={iSt}/>
            </Field>
            <Field label="Inscrição Municipal">
              <input value={empresaDraft.inscricaoMunicipal} onChange={e=>setEmpresaDraft(v=>({...v,inscricaoMunicipal:e.target.value}))} placeholder="Inscrição Municipal" style={iSt}/>
            </Field>
            <Field label="Razão Social">
              <input value={empresaDraft.razaoSocial} onChange={e=>setEmpresaDraft(v=>({...v,razaoSocial:e.target.value}))} placeholder="Razão Social" style={iSt}/>
            </Field>
            <Field label="Data de Abertura">
              <input type="date" value={empresaDraft.dataAbertura} onChange={e=>setEmpresaDraft(v=>({...v,dataAbertura:e.target.value}))} style={iSt}/>
            </Field>
            <Field label="Endereço">
              <input value={empresaDraft.endereco} onChange={e=>setEmpresaDraft(v=>({...v,endereco:e.target.value}))} placeholder="Endereço completo" style={iSt}/>
            </Field>
            <Field label="CEP">
              <input value={empresaDraft.cep} onChange={e=>setEmpresaDraft(v=>({...v,cep:formatCep(e.target.value)}))} placeholder="00000-000" inputMode="numeric" style={iSt}/>
            </Field>
            <Field label="E-mail">
              <input type="email" value={empresaDraft.email} onChange={e=>setEmpresaDraft(v=>({...v,email:e.target.value}))} placeholder="empresa@exemplo.com.br" autoCapitalize="none" style={iSt}/>
            </Field>
            <Field label="Telefone">
              <input value={empresaDraft.telefone} onChange={e=>setEmpresaDraft(v=>({...v,telefone:formatPhone(e.target.value)}))} placeholder="(00) 00000-0000" inputMode="tel" style={iSt}/>
            </Field>
          </div>
          <button onClick={saveEmpresaDraft} style={{width:"100%",background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:14,padding:14,color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer"}}>
            Salvar dados da empresa
          </button>
        </Modal>
      )}

      {/* Socios Modal */}
      {showSocios && (
        <Modal onClose={()=>setShowSocios(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>👥 Cadastro de Sócios</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>Nome completo e CPF para Pró-Labore e distribuição de lucros.</p>
            </div>
            <CloseBtn onClick={()=>setShowSocios(false)}/>
          </div>

          <div style={{background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:14,marginBottom:16}}>
            <Field label="Nome completo *">
              <input value={socioDraft.nome} onChange={e=>setSocioDraft(v=>({...v,nome:e.target.value}))} placeholder="Nome completo do sócio" style={iSt}/>
            </Field>
            <Field label="CPF *">
              <input value={socioDraft.cpf} onChange={e=>setSocioDraft(v=>({...v,cpf:fmtDoc(e.target.value.replace(/\D/g,"").slice(0,11))}))} placeholder="000.000.000-00" inputMode="numeric" style={iSt}/>
            </Field>
            <div style={{display:"flex",gap:8}}>
              <button onClick={saveSocioDraft} style={{flex:1,background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:12,padding:13,color:"white",fontFamily:"inherit",fontSize:13,fontWeight:"700",cursor:"pointer"}}>
                {socioDraft.id?"Salvar alterações":"Cadastrar sócio"}
              </button>
              {socioDraft.id&&<button onClick={()=>setSocioDraft({id:"",nome:"",cpf:""})} style={{background:C.navyLight,border:"none",borderRadius:12,padding:"13px 14px",color:C.navyMid,fontFamily:"inherit",fontSize:12,fontWeight:"700",cursor:"pointer"}}>Cancelar</button>}
            </div>
          </div>

          <SmLabel style={{marginBottom:10}}>Sócios cadastrados · {socios.length}</SmLabel>
          {socios.length===0 ? (
            <div style={{textAlign:"center",padding:"22px 10px",color:C.muted,background:"white",borderRadius:12}}>
              <p style={{margin:0,fontSize:13}}>Nenhum sócio cadastrado.</p>
            </div>
          ) : [...socios].sort((a,b)=>a.nome.localeCompare(b.nome,"pt-BR")).map(socio=>(
            <div key={socio.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,background:"white",border:`1px solid ${C.border}`,borderRadius:12,padding:"11px 12px",marginBottom:8}}>
              <div style={{minWidth:0}}>
                <p style={{margin:0,fontSize:13,fontWeight:"700",color:C.text}}>{socio.nome}</p>
                <p style={{margin:"3px 0 0",fontSize:11,color:C.muted,fontFamily:"monospace"}}>{fmtDoc(socio.cpf)}</p>
              </div>
              <div style={{display:"flex",gap:6,flexShrink:0}}>
                <button onClick={()=>setSocioDraft({...socio})} style={{background:C.navyLight,border:"none",borderRadius:8,padding:"7px 9px",color:C.navyMid,fontFamily:"inherit",fontSize:11,fontWeight:"700",cursor:"pointer"}}>Editar</button>
                <button onClick={()=>deleteSocio(socio.id)} style={{background:C.redLight,border:"none",borderRadius:8,padding:"7px 9px",color:C.red,fontFamily:"inherit",fontSize:11,fontWeight:"700",cursor:"pointer"}}>Excluir</button>
              </div>
            </div>
          ))}
        </Modal>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <Modal onClose={()=>setShowSettings(false)}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:18}}>
            <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>⚙️ Configurações</h2>
            <CloseBtn onClick={()=>setShowSettings(false)}/>
          </div>

          <div style={{display:"grid",gap:10}}>
            <button
              onClick={()=>{setEmpresaDraft({...empresa});setShowSettings(false);setShowEmpresa(true);}}
              style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>🏢 Dados da Empresa</div>
              <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Cadastrar CNPJ, inscrição municipal e dados cadastrais da pessoa jurídica.</div>
            </button>
            <button
              onClick={()=>{setSocioDraft({id:"",nome:"",cpf:""});setShowSettings(false);setShowSocios(true);}}
              style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>👥 Sócios</div>
              <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Cadastrar e editar nome completo e CPF dos beneficiários.</div>
            </button>

            <button
              onClick={()=>{setShowSettings(false);setShowFavorites(true);}}
              style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>⭐ Favoritos</div>
              <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Editar ou excluir os favoritos salvos, em ordem alfabética.</div>
            </button>

            <button
              onClick={doExport}
              style={{width:"100%",background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:14,padding:"16px",color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>📤 Exportar dados</div>
              <div style={{fontSize:11,fontWeight:"normal",opacity:0.82,lineHeight:1.45}}>Gerar um único arquivo JSON criptografado para guardar ou transferir seus dados.</div>
            </button>

            <button
              onClick={()=>importFileRef.current?.click()}
              style={{width:"100%",background:"linear-gradient(135deg,#2980B9,#3A91C9)",border:"none",borderRadius:14,padding:"16px",color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>📥 Importar dados</div>
              <div style={{fontSize:11,fontWeight:"normal",opacity:0.88,lineHeight:1.45}}>Selecionar um único arquivo JSON criptografado e restaurar os dados salvos.</div>
            </button>
            <button
              onClick={()=>{setLegacyReview(null);setShowSettings(false);setShowLegacyReview(true);}}
              style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
            >
              <div style={{fontSize:15,marginBottom:4}}>🗂️ Revisar cópias antigas deste dispositivo</div>
              <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Conferir nomes, formatos e quantidades sem exibir os dados ou associá-los à conta.</div>
            </button>
          </div>

          <div style={{borderTop:`1px solid ${C.border}`,marginTop:16,paddingTop:16}}>
            <SmLabel style={{marginBottom:10}}>Sincronização</SmLabel>
            <button
              onClick={syncNow}
              disabled={syncActionBusy}
              style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"14px 16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:syncActionBusy?"wait":"pointer",textAlign:"left",opacity:syncActionBusy?0.65:1}}
            >
              <div style={{fontSize:15,marginBottom:3}}>↻ {syncActionBusy?"Sincronizando…":"Sincronizar agora"}</div>
              <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>A sincronização já é automática; use esta opção para solicitar uma verificação imediata dos dados pendentes.</div>
            </button>
          </div>

          <div style={{borderTop:`1px solid ${C.border}`,marginTop:16,paddingTop:16}}>
            <SmLabel style={{marginBottom:10}}>Segurança</SmLabel>
            <div style={{display:"grid",gap:10}}>
              <button
                onClick={()=>{setShowSettings(false);localVaultControls?.openPassphraseChange?.();}}
                style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"14px 16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
              >
                <div style={{fontSize:15,marginBottom:3}}>🔐 Alterar frase-senha do cofre local</div>
                <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Trocar a frase-senha deste dispositivo sem alterar a senha da conta ou a chave de recuperação.</div>
              </button>
              <button
                onClick={()=>{setNewPassword("");setConfirmPassword("");setShowChangePassword(true);}}
                style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"14px 16px",color:C.navyMid,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",textAlign:"left"}}
              >
                <div style={{fontSize:15,marginBottom:3}}>🔑 Alterar senha da conta</div>
                <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Defina uma nova senha para entrar na sua conta.</div>
              </button>
            </div>
          </div>

          <input
            ref={importFileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            style={{display:"none"}}
          />

          <div style={{borderTop:`1px solid ${C.border}`,marginTop:16,paddingTop:16}}>
            <SmLabel style={{marginBottom:10}}>Dados da conta</SmLabel>
            <div style={{display:"grid",gap:10}}>
              <button
                disabled={accountActionBusy}
                onClick={async()=>{
                  if(accountActionBusy) return;
                  const confirmed=window.confirm("Excluir todos os dados do aplicativo?\n\nIsso removerá os lançamentos, favoritos, pró-labore, contabilidade e IRRF da nuvem e deste dispositivo. Sua conta continuará ativa.");
                  if(!confirmed) return;
                  setAccountActionBusy(true);
                  try{
                    await deleteAllAppData();
                    setTxs([]); setFavs([]); setSocios([]); setEmpresa(createBlankEmpresa()); setEmpresaDraft(createBlankEmpresa()); setPlMap({}); setPlManual({}); setCtbMap({}); setIrrfMap({});
                    setShowSettings(false);
                    notify("Todos os dados foram excluídos.","ok");
                  }catch(e){
                    notify(e?.message||"Não foi possível excluir os dados.","err");
                  }finally{
                    setAccountActionBusy(false);
                  }
                }}
                style={{width:"100%",background:"white",border:`1px solid ${C.border}`,borderRadius:14,padding:"14px 16px",color:C.red,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:accountActionBusy?"wait":"pointer",textAlign:"left",opacity:accountActionBusy?0.6:1}}
              >
                <div style={{fontSize:15,marginBottom:3}}>🗑️ Excluir Todos os Dados</div>
                <div style={{fontSize:11,fontWeight:"normal",color:C.muted,lineHeight:1.45}}>Remove os dados do aplicativo, mas mantém sua conta.</div>
              </button>

              <button
                disabled={accountActionBusy}
                onClick={async()=>{
                  if(accountActionBusy) return;
                  const confirmed=window.confirm("Excluir sua conta permanentemente?\n\nA conta de autenticação e os dados associados serão apagados. Esta ação não pode ser desfeita.");
                  if(!confirmed) return;
                  const second=window.confirm("Confirma novamente a exclusão PERMANENTE da conta?");
                  if(!second) return;
                  setAccountActionBusy(true);
                  try{
                    await deleteAccount();
                    window.location.replace("/");

                  }catch(e){
                    notify(e?.message||"Não foi possível excluir a conta.","err");
                  }finally{
                    setAccountActionBusy(false);
                  }
                }}
                style={{width:"100%",background:C.redLight,border:`1px solid ${C.red}`,borderRadius:14,padding:"14px 16px",color:C.red,fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:accountActionBusy?"wait":"pointer",textAlign:"left",opacity:accountActionBusy?0.6:1}}
              >
                <div style={{fontSize:15,marginBottom:3}}>⚠️ Excluir Conta</div>
                <div style={{fontSize:11,fontWeight:"normal",color:C.red,lineHeight:1.45}}>Exclui permanentemente a conta e os dados associados.</div>
              </button>
            </div>
          </div>

          <div style={{background:"#FFF8F0",borderRadius:12,padding:"11px 13px",marginTop:14}}>
            <p style={{margin:0,fontSize:11,color:"#8A5A20",lineHeight:1.55}}>
              Os dados importados passam pela validação do aplicativo antes de substituir os dados atuais.
            </p>
          </div>
        </Modal>
      )}

      {showLegacyReview && (
        <Modal onClose={()=>{if(!legacyReviewBusy)setShowLegacyReview(false);}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
            <div>
              <h2 style={{margin:0,fontSize:18,color:C.navy,fontWeight:"normal"}}>🗂️ Revisar cópias antigas</h2>
              <p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>Inventário local · sem importação automática</p>
            </div>
            <CloseBtn onClick={()=>{if(!legacyReviewBusy)setShowLegacyReview(false);}}/>
          </div>

          <div style={{background:"#FFF8F0",border:"1px solid #F0E0C7",borderRadius:12,padding:"12px 13px",marginBottom:14}}>
            <p style={{margin:0,fontSize:12,color:"#80551F",lineHeight:1.55}}>
              Esta análise consulta somente as chaves antigas conhecidas no armazenamento local deste endereço. Exibe nomes, formatos, tamanhos e quantidades — nunca os valores financeiros. Não importa, não modifica e não apaga nenhuma cópia.
            </p>
          </div>

          <button
            type="button"
            onClick={inspectLegacyCopies}
            disabled={legacyReviewBusy}
            style={{width:"100%",background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:12,padding:14,color:"white",fontFamily:"inherit",fontSize:14,fontWeight:"700",cursor:"pointer",opacity:legacyReviewBusy?0.6:1}}
          >
            {legacyReviewBusy?"Preparando arquivo…":"Verificar cópias antigas agora"}
          </button>

          {legacyReview && (
            <div style={{marginTop:16}}>
              <p style={{margin:"0 0 4px",fontSize:11,color:C.muted}}>Endereço inspecionado</p>
              <p style={{margin:"0 0 12px",fontSize:12,color:C.text,fontFamily:"monospace",overflowWrap:"anywhere"}}>{legacyReview.origin || "Origem indisponível"}</p>

              {legacyReview.items.length===0 && legacyReview.unreadableCount===0 ? (
                <div style={{background:"#EDF7F0",border:"1px solid #B7D2BE",borderRadius:12,padding:13}}>
                  <p style={{margin:0,fontSize:13,fontWeight:"700",color:"#225B39"}}>Nenhuma chave antiga conhecida encontrada.</p>
                  <p style={{margin:"5px 0 0",fontSize:11,color:"#356A48",lineHeight:1.5}}>Isso vale apenas para o endereço exibido acima. Outros domínios do aplicativo possuem armazenamento separado.</p>
                </div>
              ) : (
                <>
                  <p style={{margin:"0 0 9px",fontSize:12,color:C.text,fontWeight:"700"}}>
                    {legacyReview.items.filter(item=>item.status==="found").length} cópia(s) encontrada(s)
                    {legacyReview.unreadableCount>0? ` · ${legacyReview.unreadableCount} não puderam ser lidas`:""}
                  </p>
                  <div style={{display:"grid",gap:8}}>
                    {legacyReview.items.map(item=>(
                      <div key={item.key} style={{background:"white",border:`1px solid ${C.border}`,borderRadius:11,padding:"10px 11px"}}>
                        <p style={{margin:0,fontSize:12,fontWeight:"700",color:C.text}}>{item.label}</p>
                        <p style={{margin:"3px 0 0",fontSize:10,color:C.muted,fontFamily:"monospace",overflowWrap:"anywhere"}}>{item.key}</p>
                        <p style={{margin:"5px 0 0",fontSize:11,color:item.status==="unreadable"?C.red:C.navyMid}}>
                          {item.status==="unreadable"
                            ?"Não foi possível ler esta chave."
                            :`${item.format} · ${item.itemCount===null?"quantidade indisponível":`${item.itemCount} item(ns)`} · ${item.bytes.toLocaleString("pt-BR")} bytes`}
                        </p>
                      </div>
                    ))}
                  </div>

                  {legacyReview.unreadableCount>0 ? (
                    <div style={{marginTop:12,padding:12,borderRadius:10,background:C.redLight,color:C.red,fontSize:11,lineHeight:1.5}}>
                      O arquivo completo foi desabilitado porque nem todas as chaves puderam ser lidas. Nenhuma cópia foi alterada.
                    </div>
                  ) : legacyReview.items.some(item=>item.status==="found") ? (
                    <div style={{marginTop:14}}>
                      <button
                        type="button"
                        onClick={exportLegacyCopiesEncrypted}
                        disabled={legacyReviewBusy}
                        style={{width:"100%",background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:12,padding:14,color:"white",fontFamily:"inherit",fontSize:13,fontWeight:"700",cursor:legacyReviewBusy?"wait":"pointer",opacity:legacyReviewBusy?0.6:1}}
                      >
                        {legacyReviewBusy?"Criptografando…":"🔐 Criar arquivo de resgate criptografado"}
                      </button>
                      <p style={{margin:"8px 0 0",fontSize:10,color:C.muted,lineHeight:1.5}}>
                        Inclui uma cópia exata dos valores encontrados, protegida com AES-256-GCM. Crie uma senha exclusiva e guarde o arquivo fora do aparelho. O arquivo de resgate não é um backup comum e não deve ser importado pelo botão “Importar dados”.
                      </p>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}

          <div style={{display:"flex",justifyContent:"flex-end",marginTop:16}}>
            <button type="button" onClick={()=>{if(!legacyReviewBusy)setShowLegacyReview(false);}} disabled={legacyReviewBusy} style={{border:`1px solid ${C.border}`,background:"white",borderRadius:10,padding:"10px 14px",color:C.navyMid,fontFamily:"inherit",fontSize:12,fontWeight:"700"}}>Fechar</button>
          </div>
        </Modal>
      )}

      {/* Toast */}
      {toast && <div style={{position:"fixed",top:72,left:"50%",transform:"translateX(-50%)",background:toast.type==="err"?C.red:toast.type==="warn"?"#E67E22":C.navy,color:"white",borderRadius:12,padding:"12px 20px",fontSize:13,zIndex:100,boxShadow:"0 4px 20px rgba(0,0,0,0.2)",maxWidth:"88vw",textAlign:"center"}}>{toast.msg}</div>}
    </div>
  );
}


/* ─── Contas a Pagar ─────────────────────────────── */


export default App;
