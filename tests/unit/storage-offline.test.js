import { describe, expect, it } from 'vitest'
import { calcDAS, calcIRRF, calcINSS, calcRBT12, calcRecommendedPL, calcTributacao, FATOR_R_MINIMO, SALARIO_MINIMO_2026, SALARIO_MINIMO_2027, INSS_TETO_2026 } from '../../lib/taxes'

const tx = (data, valor=10000, id=data) => ({ id, tipo:'receita', valor, data })
const months = (y,m,count) => Array.from({length:count},(_,i)=>{ const d=new Date(y,m+i,15); return d.toISOString().slice(0,10) })

describe('RBT12',()=>{
 it('anualiza o primeiro mês',()=>{ const r=calcRBT12([tx('2026-01-15')],2026,0); expect(r.rbt12).toBe(120000); expect(r.periodo).toBe('primeiro_mes') })
 it('anualiza pela média nos primeiros 12 meses',()=>{ const r=calcRBT12(months(2026,0,3).map(d=>tx(d)),2026,2); expect(r.rbt12).toBe(120000); expect(r.periodo).toBe('inicio_atividade') })
 it('usa os 12 meses anteriores a partir do 13º mês',()=>{ const r=calcRBT12(months(2025,0,13).map(d=>tx(d)),2026,0); expect(r.rbt12).toBe(120000); expect(r.periodo).toBe('normal') })
})

describe('Anexo III/V e Fator R',()=>{
 const txs=months(2025,0,13).map(d=>tx(d))
 it('usa V abaixo de 28%',()=>{ const r=calcTributacao(txs,{},2026,0,10000); expect(r.fatorR).toBeLessThan(FATOR_R_MINIMO); expect(r.anexo).toBe('V') })
 it('usa III quando o Fator R atinge 28%',()=>{ const pl={}; months(2025,0,12).forEach(d=>pl[d.slice(0,7)]=3000); const r=calcTributacao(txs,pl,2026,0,10000); expect(r.fatorR).toBeGreaterThanOrEqual(FATOR_R_MINIMO); expect(r.anexo).toBe('III') })
 it('calcula primeira faixa do III',()=>{ const r=calcDAS(120000,10000,{anexo:'III'}); expect(r.aliquota).toBeCloseTo(.06,10); expect(r.valor).toBe(600) })
 it('calcula primeira faixa do V',()=>{ const r=calcDAS(120000,10000,{anexo:'V'}); expect(r.aliquota).toBeCloseTo(.155,10); expect(r.valor).toBe(1550) })
})

describe('pró-labore, INSS e IRRF',()=>{
 it('não recomenda abaixo do salário mínimo 2026',()=>{ expect(calcRecommendedPL([tx('2026-01-15',1000)],{},2026,0)).toBeGreaterThanOrEqual(SALARIO_MINIMO_2026) })
 it('usa o salário mínimo correspondente ao ano selecionado',()=>{ expect(calcRecommendedPL([],{},2026,0)).toBe(SALARIO_MINIMO_2026); expect(calcRecommendedPL([],{},2027,0)).toBe(SALARIO_MINIMO_2027) })
 it('limita INSS ao teto',()=>{ expect(calcINSS(INSS_TETO_2026*2)).toBeCloseTo(INSS_TETO_2026*.11,2) })
 it('não gera IRRF até R$ 5.000',()=>{ expect(calcIRRF(5000).valor).toBe(0) })
 it('aplica a redução de 2026 ao pró-labore acima de R$ 5.000',()=>{
   const r=calcIRRF(5220.07, { inss: 574.21 });
   expect(r.valor).toBe(78.81);
   expect(r.reducao).toBe(283.59);
 })
 it('não aplica a redução de 2026 a partir de R$ 7.350',()=>{
   const r=calcIRRF(7350, { inss: 808.50 });
   expect(r.reducao).toBe(0);
 })
 it('nunca retorna base ou imposto negativos',()=>{ const r=calcIRRF(2000); expect(r.base).toBeGreaterThanOrEqual(0); expect(r.valor).toBeGreaterThanOrEqual(0) })
})


describe('Fator R — compatibilidade temporal', () => {
 it('não altera o valor automático legado de maio/2026', () => {
   const txs = [tx('2026-04-15',3500), tx('2026-05-15',17408)]
   expect(calcRecommendedPL(txs, {'2026-04':1621}, 2026, 4)).toBe(4233.24)
 })
})



describe('retry após interrupção da sincronização', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setupBrowserEnvironment()
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    })
  })

  it('preserva a fila após falha de rede e sincroniza uma única cópia no retry', async () => {
    const storage = await import('../../lib/storage')
    const transactions = [
      { id: 'retry-once-01', tipo: 'receita', valor: 875.50, data: '2026-08-21' },
    ]

    await storage.sSet('pj_tx2', transactions)
    const queueKey = `pj_app_state_sync_queue_v2_${USER_ID}`
    const cacheKey = `pj_app_state_cache_v3_${USER_ID}`
    expect(JSON.parse(localStorage.getItem(queueKey)).state.pj_tx2).toEqual(transactions)

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })
    mockSupabase.rpc.mockRejectedValueOnce(new Error('connection reset during upload'))

    const firstAttempt = await storage.syncPendingChanges()
    expect(firstAttempt).toBe(false)
    expect(storage.getStorageStatus().state).toBe('offline')
    expect(storage.getStorageStatus().dirty).toBe(true)
    expect(JSON.parse(localStorage.getItem(queueKey)).state.pj_tx2).toEqual(transactions)
    expect(JSON.parse(localStorage.getItem(cacheKey)).dirty).toBe(true)

    mockSupabase.rpc.mockResolvedValueOnce({
      data: { status: 'saved', updated_at: RPC_UPDATED_AT },
      error: null,
    })
    const retry = await storage.syncPendingChanges()

    expect(retry).toBe(true)
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(2)
    expect(mockSupabase.rpc).toHaveBeenNthCalledWith(2, 'save_app_state', expect.objectContaining({
      p_state: expect.objectContaining({ pj_tx2: transactions }),
      p_force: false,
    }))
    expect(localStorage.getItem(queueKey)).toBeNull()
    expect(JSON.parse(localStorage.getItem(cacheKey)).state.pj_tx2).toEqual(transactions)
    expect(JSON.parse(localStorage.getItem(cacheKey)).dirty).toBe(false)
    expect(storage.getStorageStatus().state).toBe('synced')

    // A third synchronization with an empty queue is a no-op, not a duplicate write.
    expect(await storage.syncPendingChanges()).toBe(true)
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(2)
  })
});
