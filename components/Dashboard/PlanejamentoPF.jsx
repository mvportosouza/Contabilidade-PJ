import { useEffect, useState } from "react";
import { Card, Field, MoneyIn, CloseBtn } from "../AppUI";
import { fmtBRL, parseBRL } from "../appShared";
import { sortByPaymentDate } from "../../lib/dateSorting";
import { calculateAnnualPFIRPF, calculatePFExpenseDeductions, getPFTaxableOtherIncome, getPFWithheldOtherIncome } from "../../lib/pfPlanning";

const CATEGORIES = ["Despesas médicas", "Plano de saúde", "Previdência PGBL", "Educação", "Previdência oficial / INSS", "Dependentes", "Pensão alimentícia", "Outras despesas / verificar elegibilidade"];
const blank = () => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, data: new Date().toISOString().slice(0,10), categoria: CATEGORIES[0], descricao: "", valor: "", beneficiario: "Titular", beneficiarioNome: "", fundamentoLegal: "", comprovante: "Sim", reembolso: "", prestador: "", documento: "" });
const inputStyle = { width:"100%",boxSizing:"border-box",background:"white",border:"1px solid #E0D8CE",borderRadius:12,padding:"11px 12px",fontSize:13,fontFamily:"inherit",color:"#1A1A1A" };

export function PlanejamentoPF({ year, month, C, txs = [], plMap = {}, irrfMap = {}, pfOtherIncomeMap = {}, savePfOtherIncome, calcINSS, calcIRRF }) {
  const [items,setItems] = useState([]);
  const [loaded,setLoaded] = useState(false);
  const [form,setForm] = useState(blank);
  const [editing,setEditing] = useState(false);
  const [view,setView] = useState("mensal");
  const [search,setSearch] = useState("");
  const [showForm,setShowForm] = useState(false);
  const [dependentsDraft,setDependentsDraft] = useState({year:null,value:null});
  const storedDependentsCount = Math.min(30, Math.max(0, Math.floor(Number(pfOtherIncomeMap?.[String(year)]?.dependentesQuantidade) || 0)));
  const dependentsCount = dependentsDraft.year === Number(year) && dependentsDraft.value !== null
    ? dependentsDraft.value
    : storedDependentsCount;
  useEffect(() => { let active = true; if (!loaded && typeof window !== "undefined") { import("../../lib/storage").then(async ({sGet}) => { const data = await sGet("pj_pf_despesas") || []; if (!active) return; setItems(Array.isArray(data)?data:[]); setLoaded(true); }); } return () => { active = false; }; }, [loaded]);
  const persistItems = async next => { setItems(next); const {sSet}=await import("../../lib/storage"); await sSet("pj_pf_despesas",next); };
  useEffect(() => {
    const handleRestored = event => setItems(Array.isArray(event.detail) ? event.detail : []);
    window.addEventListener("pj-pf-deductions-restored", handleRestored);
    return () => window.removeEventListener("pj-pf-deductions-restored", handleRestored);
  }, []);

  const yearItems = items.filter(x => Number(String(x.data||"").slice(0,4)) === Number(year));
  const monthItems = yearItems.filter(x => Number(String(x.data||"").slice(5,7)) === Number(month)+1);
  const displayed = sortByPaymentDate(
    (view === "mensal" ? monthItems : yearItems)
      .filter(x => `${x.descricao} ${x.categoria} ${x.prestador} ${x.documento}`.toLowerCase().includes(search.toLowerCase())),
  );
  const total = list => list.reduce((sum,x)=>sum+Math.max(0,Number(x.valor)||0),0);
  const medical = list => calculatePFExpenseDeductions(list, 0, 0).medical;
  const periodItems = view === "mensal" ? monthItems : yearItems;
  const periodLabel = view === "mensal" ? `${String(month+1).padStart(2,"0")}/${year}` : String(year);
  const monthKeys = view === "mensal" ? [`${year}-${String(month+1).padStart(2,"0")}`] : Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,"0")}`);
  const sumMap = map => monthKeys.reduce((sum,key)=>sum+Math.max(0,Number(map?.[key])||0),0);
  const plTotal = sumMap(plMap);
  const inssTotal = monthKeys.reduce((sum,key)=>{const pl=Math.max(0,Number(plMap?.[key])||0);return sum+(typeof calcINSS === "function" ? calcINSS(pl,{year}) : pl*0.11);},0);
  const otherIncomeRecord = pfOtherIncomeMap?.[String(year)] || {};
  const annualOtherIncome = getPFTaxableOtherIncome(otherIncomeRecord);
  const otherIncome = view === "mensal" ? annualOtherIncome / 12 : annualOtherIncome;
  const otherIncomeWithheld = view === "mensal" ? getPFWithheldOtherIncome(otherIncomeRecord) / 12 : getPFWithheldOtherIncome(otherIncomeRecord);
  const taxableIncome = plTotal + otherIncome;
  const irrfTotal = monthKeys.reduce((sum,key)=>{const pl=Math.max(0,Number(plMap?.[key])||0);const inss=typeof calcINSS === "function" ? calcINSS(pl,{year}) : pl*0.11;const manual=Number(irrfMap?.[key]);const value=Number.isFinite(manual)&&manual>0?manual:(typeof calcIRRF === "function" ? Number(calcIRRF(pl,{inss,year,dependentes:dependentsCount})?.valor||0) : 0);return sum+Math.max(0,value);},0) + otherIncomeWithheld;
  const annualMonthKeys = Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,"0")}`);
  const annualPLTotal = annualMonthKeys.reduce((sum,key)=>sum+Math.max(0,Number(plMap?.[key])||0),0);
  const annualINSSTotal = annualMonthKeys.reduce((sum,key)=>{const pl=Math.max(0,Number(plMap?.[key])||0);return sum+(typeof calcINSS === "function" ? calcINSS(pl,{year}) : pl*0.11);},0);
  const annualIRRFWithheld = annualMonthKeys.reduce((sum,key)=>{const pl=Math.max(0,Number(plMap?.[key])||0);const inss=typeof calcINSS === "function" ? calcINSS(pl,{year}) : pl*0.11;const manual=Number(irrfMap?.[key]);const value=Number.isFinite(manual)&&manual>0?manual:(typeof calcIRRF === "function" ? Number(calcIRRF(pl,{inss,year,dependentes:dependentsCount})?.valor||0) : 0);return sum+Math.max(0,value);},0) + getPFWithheldOtherIncome(otherIncomeRecord);
  const annualTaxableIncome = annualPLTotal + annualOtherIncome;
  const pgblTotal = total((view === "mensal" ? monthItems : yearItems).filter(x=>x.categoria === "Previdência PGBL"));
  const pgblLimit = plTotal * .12;
  const periodExpenseDeductions = calculatePFExpenseDeductions(periodItems, plTotal, inssTotal, view === "anual" ? dependentsCount : 0);
  const eligiblePgbl = periodExpenseDeductions.pgblDeductible;
  const medicalNet = periodExpenseDeductions.medical;
  const annualExpenseDeductions = calculatePFExpenseDeductions(yearItems, annualPLTotal, annualINSSTotal, dependentsCount);
  const annualLegalDeductions = annualExpenseDeductions.legalDeductions;
  const annualIRPF = calculateAnnualPFIRPF({ year, taxableIncome: annualTaxableIncome, legalDeductions: annualLegalDeductions, withheld: annualIRRFWithheld });
  const annualSimplifiedDeduction = annualIRPF.available ? annualIRPF.simplifiedDeduction : null;
  const annualDeductionUsed = annualIRPF.available ? annualIRPF.deductionUsed : null;
  const annualTaxDue = annualIRPF.taxDue;
  const estimateMonthTax = key => {
    const pl = Math.max(0, Number(plMap?.[key]) || 0);
    const inss = typeof calcINSS === "function" ? Math.max(0, Number(calcINSS(pl,{year})) || 0) : pl * .11;
    const hasManual = Object.prototype.hasOwnProperty.call(irrfMap || {}, key) && Number.isFinite(Number(irrfMap[key]));
    const withheld = hasManual ? Math.max(0, Number(irrfMap[key]) || 0) : (typeof calcIRRF === "function" ? Math.max(0, Number(calcIRRF(pl, {inss,year,dependentes:dependentsCount})?.valor || 0)) : 0);
    const monthOtherIncome = annualOtherIncome / 12;
    const monthlyTaxableIncome = Math.max(0, pl + monthOtherIncome);
    // Despesas médicas e pagamentos PGBL do ano não reduzem automaticamente o IRRF mensal.
    const estimatedTax = typeof calcIRRF === "function" ? Math.max(0, Number(calcIRRF(monthlyTaxableIncome, {inss,year,dependentes:dependentsCount})?.valor || 0)) : 0;
    const otherWithheld = getPFWithheldOtherIncome(otherIncomeRecord) / 12;
    return {withheld: withheld + otherWithheld, estimatedTax, balance: withheld + otherWithheld - estimatedTax};
  };
  const refundProjection = view === "anual"
    ? (annualIRPF.available ? annualIRPF.balance : null)
    : monthKeys.reduce((sum,key)=>sum+estimateMonthTax(key).balance,0);
  const currencyInput = (label,value) => <Field label={label}><input value={fmtBRL(value)} readOnly aria-readonly="true" style={{...inputStyle,background:"#F7F4EF",color:C.navyMid}}/></Field>;
  return <div data-testid="pf-expenses-panel" data-loaded={loaded?"true":"false"} style={{display:"grid",gap:14}}>
    <div style={{background:"linear-gradient(135deg,#0F1E35,#1A3055)",borderRadius:18,padding:18,color:"white"}}><p style={{margin:0,fontSize:10,letterSpacing:2,color:"#C8A96E"}}>PLANEJAMENTO TRIBUTÁRIO</p><h2 style={{fontSize:21,fontWeight:"normal",margin:"7px 0"}}>Pessoa Física · IRPF</h2><p style={{margin:0,fontSize:12,color:"#E0D8CE"}}>Controle separado do CNPJ · {year}</p></div>
    <div style={{display:"flex",gap:8}}><button onClick={()=>setView("mensal")} style={{flex:1,padding:11,borderRadius:12,border:`1px solid ${view==="mensal"?C.navyMid:C.border}`,background:view==="mensal"?C.navyLight:"white",color:C.navyMid,fontFamily:"inherit"}}>Visão mensal</button><button onClick={()=>setView("anual")} style={{flex:1,padding:11,borderRadius:12,border:`1px solid ${view==="anual"?C.navyMid:C.border}`,background:view==="anual"?C.navyLight:"white",color:C.navyMid,fontFamily:"inherit"}}>Visão anual</button></div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}><Card><p style={{margin:0,fontSize:10,color:C.muted}}>DESPESAS MÉDICAS LÍQUIDAS · {view==="mensal"?"MÊS":"ANO"}</p><p style={{margin:"7px 0 0",fontSize:17,fontWeight:"bold",color:C.navyMid}}>{fmtBRL(medicalNet)}</p></Card><Card><p style={{margin:0,fontSize:10,color:C.muted}}>PGBL CADASTRADO · {view==="mensal"?"MÊS":"ANO"}</p><p style={{margin:"7px 0 0",fontSize:17,fontWeight:"bold",color:C.gold}}>{fmtBRL(pgblTotal)}</p></Card></div>
    <Card><h3 style={{margin:"0 0 12px",fontSize:16,color:C.navy}}>Planejamento {view==="mensal"?"mensal":"anual"} do IRPF · {periodLabel}</h3><Field label="Dependentes legais para dedução (quantidade)"><input type="number" min="0" max="30" step="1" value={dependentsCount} onChange={e=>setDependentsDraft({year:Number(year),value:Math.min(30,Math.max(0,Math.floor(Number(e.target.value)||0)))})} onBlur={async()=>{if(typeof savePfOtherIncome!=="function")return;const current=pfOtherIncomeMap?.[String(year)]||{};await savePfOtherIncome({...pfOtherIncomeMap,[String(year)]:{...current,dependentesQuantidade:dependentsCount}});setDependentsDraft({year:null,value:null});}} style={inputStyle}/></Field>{currencyInput(`Pró-labore / rendimentos PJ (${view==="mensal"?"mês":"ano"})`,plTotal)}{currencyInput(`Previdência oficial / INSS (${view==="mensal"?"mês":"ano"})`,inssTotal)}{currencyInput(`IRRF / imposto já recolhido (${view==="mensal"?"mês":"ano"})`,irrfTotal)}{currencyInput(`Outros rendimentos PF (${view==="mensal"?"mês":"ano"})`,otherIncome)}<div style={{background:"#F8F1E5",borderRadius:12,padding:12,marginBottom:12}}><p style={{margin:0,fontSize:12,color:C.navy}}>Limite indicativo de dedução PGBL (12%): <b>{fmtBRL(pgblLimit)}</b></p><p style={{margin:"5px 0 0",fontSize:12,color:C.navy}}>Dedução potencial estimada: <b>{fmtBRL(eligiblePgbl)}</b></p>{view === "anual" && annualIRPF.available && <><p style={{margin:"5px 0 0",fontSize:12,color:C.navy}}>Deduções legais estimadas: <b>{fmtBRL(annualLegalDeductions)}</b></p><p style={{margin:"5px 0 0",fontSize:12,color:C.navy}}>Desconto utilizado na simulação: <b>{annualDeductionUsed === annualSimplifiedDeduction ? "Simplificado" : "Deduções legais"} · {fmtBRL(annualDeductionUsed)}</b></p><p style={{margin:"5px 0 0",fontSize:12,color:C.navy}}>Imposto anual estimado (tabela do ano-calendário 2026): <b>{fmtBRL(annualTaxDue)}</b></p></>}
      {view === "anual" && !annualIRPF.available && <p style={{margin:"5px 0 0",fontSize:12,color:C.navy}}>A tabela anual do IRPF para o ano-calendário {year} ainda não está validada no aplicativo. A simulação anual foi suspensa para evitar aplicar a tabela de 2026 a outro exercício.</p>}<div style={{borderTop:`1px solid ${C.border}`,marginTop:10,paddingTop:10}}><p style={{margin:0,fontSize:12,color:C.navy}}>Restituição potencial estimada / saldo de IRRF</p><p style={{margin:"5px 0 0",fontSize:21,fontWeight:"bold",color:refundProjection>=0?C.navyMid:C.red}}>{refundProjection===null?"Tabela anual pendente para este ano-calendário":refundProjection>=0?fmtBRL(refundProjection):`Imposto potencial a pagar: ${fmtBRL(Math.abs(refundProjection))}`}</p></div><p style={{margin:"7px 0 0",fontSize:10,color:C.muted,lineHeight:1.5}}>Estimativa para acompanhamento, não é cálculo oficial da restituição. A visão mensal não antecipa deduções médicas ou PGBL ao IRRF; a tabela mensal de IRRF 2027 permanece provisória até publicação dos parâmetros oficiais. A visão anual só calcula anos com tabela anual validada no aplicativo. Despesas sem comprovante ou atribuídas a terceiros não entram automaticamente nas deduções. Confirme rendimentos, retenções, elegibilidade e comprovantes antes de tomar decisões.</p></div></Card>
    <Card><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:12}}><div><h3 style={{margin:0,fontSize:16,color:C.navy}}>Cadastro de Despesas Dedutíveis</h3><p style={{margin:"4px 0 0",fontSize:11,color:C.muted}}>{view==="mensal"?`Registros de ${String(month+1).padStart(2,"0")}/${year}`:`Registros de ${year}`}</p></div><button onClick={()=>{setForm(blank());setEditing(false);setShowForm(true)}} style={{border:0,borderRadius:11,padding:"10px 12px",background:C.navyMid,color:"white",fontFamily:"inherit",fontWeight:"bold",whiteSpace:"nowrap"}}>+ Cadastrar</button></div>
      <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar despesa..." style={{...inputStyle,marginBottom:12}}/>
      <p style={{fontSize:11,color:C.muted,margin:"0 0 10px"}}>{displayed.length} registro(s) · Total: <b>{fmtBRL(total(periodItems))}</b></p>
      {displayed.length===0?<p style={{fontSize:12,color:C.muted,textAlign:"center",padding:18}}>Nenhuma despesa cadastrada neste período.</p>:displayed.map(x=><div key={x.id} data-testid="pf-expense-row" data-payment-date={x.data||""} style={{borderTop:`1px solid ${C.border}`,padding:"12px 0",display:"flex",gap:8,alignItems:"flex-start"}}><div style={{flex:1,minWidth:0}}><p style={{margin:0,fontSize:13,fontWeight:"bold",color:C.text}}>{x.descricao||x.categoria}</p><p style={{margin:"3px 0",fontSize:11,color:C.gold}}>{x.categoria} · {x.data}</p><p style={{margin:0,fontSize:10,color:C.muted}}>{x.beneficiario}{x.beneficiarioNome?` · ${x.beneficiarioNome}`:""}{x.prestador?` · ${x.prestador}`:""} · Comprovante: {x.comprovante}</p></div><div style={{textAlign:"right"}}><b style={{fontSize:13,color:C.navyMid}}>{fmtBRL(Number(x.valor)||0)}</b><div style={{display:"flex",gap:5,marginTop:6}}><button onClick={()=>{setForm({...x,valor:String(x.valor??"")});setEditing(true);setShowForm(true)}} style={{border:0,borderRadius:7,padding:5,background:C.navyLight,color:C.navyMid}}>Editar</button><button onClick={()=>persistItems(items.filter(i=>i.id!==x.id))} style={{border:0,borderRadius:7,padding:5,background:C.redLight,color:C.red}}>Excluir</button></div></div></div>)}
    </Card>
    {showForm&&<div role="dialog" aria-modal="true" style={{position:"fixed",inset:0,zIndex:60,background:"rgba(0,0,0,.5)",display:"flex",alignItems:"flex-end"}} onClick={e=>e.target===e.currentTarget&&setShowForm(false)}><div style={{background:"#FAF7F3",borderRadius:"24px 24px 0 0",width:"100%",maxWidth:430,margin:"0 auto",padding:"22px 20px 38px",maxHeight:"88vh",overflowY:"auto"}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}><h3 style={{margin:0,color:C.navy,fontSize:17}}>{editing?"Editar despesa":"Cadastro de Despesas Dedutíveis"}</h3><CloseBtn onClick={()=>setShowForm(false)}/></div>
      <Field label="Categoria"><select value={form.categoria} onChange={e=>setForm({...form,categoria:e.target.value})} style={inputStyle}>{CATEGORIES.map(x=><option key={x}>{x}</option>)}</select></Field><Field label="Descrição"><input value={form.descricao} onChange={e=>setForm({...form,descricao:e.target.value})} placeholder="Ex.: consulta odontológica" style={inputStyle}/></Field><Field label="Valor pago (R$)"><MoneyIn value={form.valor} onChange={v=>setForm({...form,valor:v})} placeholder="0,00"/></Field><Field label="Data do pagamento"><input type="date" value={form.data} onChange={e=>setForm({...form,data:e.target.value})} style={inputStyle}/></Field><Field label="Beneficiário ou responsável"><select value={form.beneficiario} onChange={e=>setForm({...form,beneficiario:e.target.value})} style={inputStyle}><option>Titular</option><option>Dependente</option><option>Outra pessoa</option></select></Field>
      {(form.beneficiario==="Dependente" || (form.categoria==="Pensão alimentícia" && form.beneficiario==="Outra pessoa")) && <Field label={form.categoria==="Pensão alimentícia"?"Nome do alimentando":"Nome do dependente"}><input value={form.beneficiarioNome||""} onChange={e=>setForm({...form,beneficiarioNome:e.target.value})} placeholder="Nome completo para identificar a dedução" style={inputStyle}/></Field>}
      {form.categoria==="Pensão alimentícia" && <Field label="Fundamento legal da pensão"><select value={form.fundamentoLegal||""} onChange={e=>setForm({...form,fundamentoLegal:e.target.value})} style={inputStyle}><option value="">Selecione o documento legal</option><option>Decisão judicial</option><option>Acordo homologado judicialmente</option><option>Escritura pública</option></select></Field>}
      {form.categoria==="Educação" && form.beneficiario==="Dependente" && <p style={{fontSize:10,color:C.muted,margin:"-3px 0 10px"}}>Identifique cada dependente separadamente para aplicar o limite individual anual de instrução.</p>}
      {form.categoria==="Pensão alimentícia" && <p style={{fontSize:10,color:C.muted,margin:"-3px 0 10px"}}>A dedução automática só considera comprovante e pagamento respaldado por decisão judicial, acordo homologado judicialmente ou escritura pública.</p>}<Field label="Prestador / estabelecimento"><input value={form.prestador} onChange={e=>setForm({...form,prestador:e.target.value})} placeholder="Nome do profissional ou clínica" style={inputStyle}/></Field><Field label="CPF/CNPJ do prestador"><input value={form.documento} onChange={e=>setForm({...form,documento:e.target.value})} placeholder="Documento do prestador" style={inputStyle}/></Field><Field label="Valor reembolsado (R$)"><MoneyIn value={form.reembolso} onChange={v=>setForm({...form,reembolso:v})} placeholder="0,00"/></Field><Field label="Possui comprovante?"><select value={form.comprovante} onChange={e=>setForm({...form,comprovante:e.target.value})} style={inputStyle}><option>Sim</option><option>Não</option></select></Field><button onClick={async()=>{if(!form.data||!form.categoria||!(parseBRL(form.valor)>0)){alert("Informe a data, categoria e um valor maior que zero.");return;}const item={...form,valor:parseBRL(form.valor),reembolso:parseBRL(form.reembolso||"0")};const next=editing?items.map(x=>x.id===item.id?item:x):[item,...items];await persistItems(next);setShowForm(false);}} style={{width:"100%",padding:13,border:0,borderRadius:12,background:C.navyMid,color:"white",fontFamily:"inherit",fontWeight:"bold",marginTop:6}}>Salvar despesa</button>
    </div></div>}
  </div>;
}
