import { useState } from "react";
import { MoneyIn } from "../AppUI";
import { ReportButton } from "../Reports/ReportButton";
import { filterLaunchTransactions } from "../../lib/transactionFilters";
import { TxCard } from "../Transactions/TransactionCard";

export function LancTab({monthTxs,allTxs,month,year,MONTHS,C,fmtBRL,saldoDia01In,setSaldoDia01In,commitSaldoDia01,openNew,openEdit,delTx,dividendSummary,proLaboreProgress,onGeneratePdf}){
  const [search,setSearch]=useState("");
  const [showFilters,setShowFilters]=useState(false);
  const [period,setPeriod]=useState("mes");
  const [kind,setKind]=useState("todos");
  const filteredTxs=filterLaunchTransactions(allTxs||monthTxs,{period,kind,search,month,year});
  return(<>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
      <button onClick={()=>openNew("receita")} style={{background:`linear-gradient(135deg,${C.navy},${C.navyMid})`,border:"none",borderRadius:16,padding:"16px",color:"white",fontSize:15,fontFamily:"inherit",fontWeight:"700",cursor:"pointer",boxShadow:"0 4px 18px rgba(15,30,53,0.3)"}}>💰 + Receita</button>
      <button onClick={()=>openNew("despesa")} style={{background:"linear-gradient(135deg,#962d22,#C0392B)",border:"none",borderRadius:16,padding:"16px",color:"white",fontSize:15,fontFamily:"inherit",fontWeight:"700",cursor:"pointer",boxShadow:"0 4px 18px rgba(192,57,43,0.3)"}}>💸 + Despesa</button>
    </div>
    <button onClick={()=>openNew("distribuicao")} style={{width:"100%",background:`linear-gradient(135deg,${C.gold},#B89454)`,border:"none",borderRadius:16,padding:"14px 16px",marginBottom:14,color:"white",fontSize:14,fontFamily:"inherit",fontWeight:"700",cursor:"pointer",boxShadow:"0 4px 18px rgba(200,169,110,0.25)"}}>💰 + Distribuição de Lucro</button>
    <div style={{background:"white",borderRadius:14,padding:"12px 16px",marginBottom:14,boxShadow:"0 1px 8px rgba(0,0,0,0.05)",border:`1px solid ${C.border}`}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginBottom:9}}>
        <div>
          <p style={{margin:0,fontSize:10,color:C.muted,letterSpacing:1.7,textTransform:"uppercase"}}>Saldo dia 01</p>
          <p style={{margin:"4px 0 0",fontSize:10,color:C.muted}}>{MONTHS[month]} {year} · saldo bancário de abertura</p>
        </div>
      </div>
      <MoneyIn value={saldoDia01In} onChange={setSaldoDia01In} onBlur={commitSaldoDia01} placeholder="0,00"/>
    </div>
    <div style={{background:"white",borderRadius:16,padding:"14px 15px",marginBottom:14,boxShadow:"0 1px 8px rgba(0,0,0,0.05)",border:`1px solid ${C.border}`}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10}}>
        <div>
          <p style={{margin:0,fontSize:10,color:C.muted,letterSpacing:1.7,textTransform:"uppercase"}}>Lucros & Dividendos · {MONTHS[month]}</p>
          <p style={{margin:"5px 0 0",fontSize:20,fontWeight:"bold",color:C.gold}}>{fmtBRL(dividendSummary?.total||0)}</p>
        </div>
        <div style={{textAlign:"right"}}>
          <p style={{margin:0,fontSize:11,color:(dividendSummary?.irrf||0)>0?C.red:C.navyMid,fontWeight:"700"}}>{fmtBRL(dividendSummary?.irrf||0)} IRRF PJ</p>
          <p style={{margin:"3px 0 0",fontSize:10,color:C.muted}}>{fmtBRL(Math.max(0,50000-(dividendSummary?.taxableTotal||0)))} até o limite</p>
        </div>
      </div>
      {(dividendSummary?.groups||[]).length>0 && <div style={{marginTop:10,display:"grid",gap:6}}>
        {(dividendSummary.groups||[]).map(g=><div key={g.key} style={{display:"flex",justifyContent:"space-between",gap:8,background:g.status==="retencao"?C.redLight:g.status==="proximo"||g.status==="limite"?"#FFF8F0":"#FAFAF8",borderRadius:9,padding:"8px 10px"}}>
          <div style={{minWidth:0}}><p style={{margin:0,fontSize:11,fontWeight:"700",color:C.text,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{g.beneficiarioNome||"Beneficiário"}</p><p style={{margin:"2px 0 0",fontSize:9,color:C.muted}}>PJ {g.pjCnpj||"não informada"}</p></div>
          <div style={{textAlign:"right",flexShrink:0}}><p style={{margin:0,fontSize:11,fontWeight:"700",color:g.status==="retencao"?C.red:C.navyMid}}>{fmtBRL(g.total)}</p><p style={{margin:"2px 0 0",fontSize:9,color:g.status==="retencao"?C.red:C.muted}}>{g.status==="retencao"?"🔴 retenção":g.status==="limite"?"⚠️ limite atingido":g.status==="proximo"?"⚠️ próximo do limite":"sem retenção"}</p></div>
        </div>)}
      </div>}
    </div>
    <div
      data-testid="pro-labore-progress-card"
      aria-label={"Progresso do pró-labore de " + MONTHS[month] + " " + year}
      style={{background:"white",borderRadius:16,padding:"14px 15px",marginBottom:14,boxShadow:"0 1px 8px rgba(0,0,0,0.05)",border:`1px solid ${C.border}`}}
    >
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}>
        <div style={{minWidth:0}}>
          <p style={{margin:0,fontSize:10,color:C.muted,letterSpacing:1.7,textTransform:"uppercase"}}>Pró-Labore do mês · {MONTHS[month]} {year}</p>
          <p style={{margin:"5px 0 0",fontSize:11,color:C.muted}}>
            {Number(proLaboreProgress?.targetAmount)>0
              ? Number(proLaboreProgress?.remainingAmount)>0
                ? "Falta para atingir a meta mensal"
                : "Meta mensal atingida"
              : "Meta mensal ainda não calculada"}
          </p>
        </div>
        <div style={{textAlign:"right",flexShrink:0}}>
          <p style={{margin:0,fontSize:20,fontWeight:"bold",color:C.navyMid,fontVariantNumeric:"tabular-nums"}}>
            {Number(proLaboreProgress?.targetAmount)>0
              ? fmtBRL(proLaboreProgress.remainingAmount)
              : "—"}
          </p>
          <p style={{margin:"3px 0 0",fontSize:10,color:C.muted}}>
            {Number(proLaboreProgress?.targetAmount)>0 ? "valor restante" : "sem meta definida"}
          </p>
        </div>
      </div>
      {Number(proLaboreProgress?.targetAmount)>0 && <>
        <div
          role="progressbar"
          aria-label="Pró-labore já lançado em relação à meta mensal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(proLaboreProgress.progressPercent||0)}
          style={{height:6,background:"#F0ECE5",borderRadius:99,overflow:"hidden",marginTop:12}}
        >
          <div style={{height:"100%",width:String(Math.max(0,Math.min(100,Number(proLaboreProgress.progressPercent)||0)))+"%",background:`linear-gradient(90deg,${C.gold},#B89454)`,borderRadius:99,transition:"width 180ms ease"}}/>
        </div>
        <div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:7,fontSize:10,color:C.muted}}>
          <span>Já lançado: {fmtBRL(proLaboreProgress.alreadyLaunchedAmount)}</span>
          <span>Meta: {fmtBRL(proLaboreProgress.targetAmount)}</span>
        </div>
      </>}
    </div>
    <div style={{margin:"0 0 12px",display:"grid",gap:8}}>
      <label style={{fontSize:10,color:C.muted,letterSpacing:2,textTransform:"uppercase"}}>Pesquisar Lançamento</label>
      <input aria-label="Pesquisar Lançamento" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar por nome, categoria ou descrição..." style={{width:"100%",boxSizing:"border-box",background:"white",border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 14px",fontSize:13,fontFamily:"inherit",color:C.text}}/>
      <button aria-expanded={showFilters} onClick={()=>setShowFilters(v=>!v)} style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:"white",border:`1px solid ${C.border}`,borderRadius:11,padding:"10px 12px",fontFamily:"inherit",fontSize:12,color:C.navyMid,cursor:"pointer"}}>⚙ Filtros <span>{showFilters?"▲ Recolher":"▼ Expandir"}</span></button>
      {showFilters&&<div style={{background:"white",border:`1px solid ${C.border}`,borderRadius:12,padding:12,display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}><div><label style={{display:"block",fontSize:10,color:C.muted,marginBottom:5}}>Período</label><select aria-label="Período" value={period} onChange={e=>setPeriod(e.target.value)} style={{width:"100%",padding:9,borderRadius:9,border:`1px solid ${C.border}`,fontFamily:"inherit",background:"white"}}><option value="mes">Mês selecionado</option><option value="ano">Ano selecionado</option><option value="todos">Todos os períodos</option></select></div><div><label style={{display:"block",fontSize:10,color:C.muted,marginBottom:5}}>Tipo de Lançamento</label><select aria-label="Tipo de Lançamento" value={kind} onChange={e=>setKind(e.target.value)} style={{width:"100%",padding:9,borderRadius:9,border:`1px solid ${C.border}`,fontFamily:"inherit",background:"white"}}><option value="todos">Todos</option><option value="receita">Receitas</option><option value="despesa">Despesas</option><option value="distribuicao">Distribuição de lucro</option></select></div><button onClick={()=>{setPeriod("mes");setKind("todos");setSearch("")}} style={{gridColumn:"1 / -1",padding:8,border:0,borderRadius:9,background:C.navyLight,color:C.navyMid,fontFamily:"inherit"}}>Limpar filtros</button></div>}
    </div>
    <ReportButton
      label="Gerar PDF"
      filename="contabilidade-pj-lancamentos.pdf"
      onGenerate={() => onGeneratePdf(filteredTxs)}
    />
    <p data-testid="launches-filtered-count" data-count={filteredTxs.length} style={{margin:"0 0 10px",fontSize:10,color:C.muted,letterSpacing:2,textTransform:"uppercase"}}>{period==="mes"?`${MONTHS[month]} ${year}`:period==="ano"?`Ano ${year}`:"Todos os períodos"} · {filteredTxs.length} registros</p>
    {filteredTxs.length===0
      ?<div style={{background:"white",borderRadius:18,padding:"36px 20px",textAlign:"center",border:"1px dashed #E0D8CE"}}>
        <p style={{fontSize:36,margin:0}}>📋</p>
        <p style={{margin:"8px 0 16px",fontSize:14,color:"#CCC"}}>Nenhum lançamento encontrado com os filtros atuais</p>
        <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
          <button onClick={()=>openNew("receita")} style={{background:C.navyLight,border:"none",borderRadius:12,padding:"10px 18px",color:C.navyMid,fontSize:13,fontFamily:"inherit",cursor:"pointer",fontWeight:"600"}}>+ Receita</button>
          <button onClick={()=>openNew("despesa")} style={{background:C.redLight,border:"none",borderRadius:12,padding:"10px 18px",color:C.red,fontSize:13,fontFamily:"inherit",cursor:"pointer",fontWeight:"600"}}>+ Despesa</button>
          <button onClick={()=>openNew("distribuicao")} style={{background:"#F8F1E5",border:"none",borderRadius:12,padding:"10px 18px",color:C.gold,fontSize:13,fontFamily:"inherit",cursor:"pointer",fontWeight:"600"}}>+ Distribuição de Lucro</button>
        </div>
      </div>
      :filteredTxs.map(tx=><TxCard key={tx.id} tx={tx} onEdit={openEdit} onDelete={delTx} C={C} fmtBRL={fmtBRL} MONTHS={MONTHS}/>)
    }
  </>);
}
