import { describe, expect, it } from 'vitest'
import { calcDAS, calcIRRF, calcINSS, calcRBT12, calcRecommendedPL, calcTributacao, FATOR_R_MINIMO, SALARIO_MINIMO_2026, SALARIO_MINIMO_2027, INSS_TETO_2026 } from '../../lib/taxes'
import { deriveDASPaidMapFromTransactions } from '../../lib/dasPayments'
import { calculateCompetenceDarf } from '../../lib/payables'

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



describe('fronteiras tributárias e arredondamento', () => {
  it('muda do Anexo V para o III exatamente em 28% de Fator R', () => {
    const transactions = [tx('2026-01-15', 10000)];
    const belowThreshold = calcTributacao(
      transactions,
      { '2026-01': 2799 },
      2026,
      0,
      10000,
    );
    const atThreshold = calcTributacao(
      transactions,
      { '2026-01': 2800 },
      2026,
      0,
      10000,
    );

    expect(belowThreshold.fatorR).toBeCloseTo(0.2799, 10);
    expect(belowThreshold.atingiu).toBe(false);
    expect(belowThreshold.anexo).toBe('V');

    expect(atThreshold.fatorR).toBeCloseTo(0.28, 10);
    expect(atThreshold.atingiu).toBe(true);
    expect(atThreshold.anexo).toBe('III');
  });

  it('mantém a faixa do DAS no limite e avança somente acima de R$ 180.000,00', () => {
    const atFirstBandLimit = calcDAS(180000, 10000, { anexo: 'III' });
    const aboveFirstBandLimit = calcDAS(180000.01, 10000, { anexo: 'III' });

    expect(atFirstBandLimit.faixa).toBe(1);
    expect(atFirstBandLimit.nominal).toBe(0.06);
    expect(aboveFirstBandLimit.faixa).toBe(2);
    expect(aboveFirstBandLimit.nominal).toBe(0.112);
    expect(aboveFirstBandLimit.aliquota).toBeCloseTo(0.06, 8);
  });

  it('arredonda INSS e DAS para centavos sem acumular frações de centavo', () => {
    expect(calcINSS(123.40)).toBe(13.57);
    expect(calcINSS(123.41)).toBe(13.58);
    expect(calcDAS(120000, 10.85, { anexo: 'III' }).valor).toBe(0.65);
    expect(calcDAS(120000, 10.95, { anexo: 'III' }).valor).toBe(0.66);
  });
});


describe('Reconciliación Contabilizei — diciembre 2026', () => {
  const transactions = [
    tx('2026-04-15',3500),
    tx('2026-05-15',17408),
    tx('2026-06-15',21100.90),
    tx('2026-07-15',22380),
    tx('2026-08-15',22658),
    tx('2026-09-15',22323),
    tx('2026-10-15',29074),
    tx('2026-11-15',22387.35),
    tx('2026-12-15',23795),
    { tipo:'despesa', data:'2026-10-20', categoria:'DAS', nome:'DAS', valor:1500.02 },
    { tipo:'despesa', data:'2026-11-19', categoria:'DAS', nome:'DAS', valor:2012.19 },
    { tipo:'despesa', data:'2026-12-21', categoria:'DAS', nome:'DAS', valor:1624.48 },
  ];

  const effectivePlMap = {
    '2026-04':1621,
    '2026-05':4233.24,
    '2026-06':5883.61,
    '2026-07':6266.40,
    '2026-08':6368.88,
    '2026-09':6250.44,
    '2026-10':8140.72,
    '2026-11':5708.07,
  };

  const accountingPl = {
    '2026-04':1621,
    '2026-05':4233.24,
    '2026-06':5883.61,
    '2026-07':6266.40,
  };

  it('reproduces the December gross remuneration and combined DARF from Contabilizei', () => {
    const dasPaidMap = deriveDASPaidMapFromTransactions(
      transactions,
      {
        '2026-09': { principalPaidAmount:1500.02, paid:true, status:'paid', paymentMonth:'2026-10', cppPartilha:0.434 },
        '2026-10': { principalPaidAmount:2012.19, paid:true, status:'paid', paymentMonth:'2026-11', cppPartilha:0.434 },
      },
      effectivePlMap,
      { activityStartDate:'2026-04-01' },
    );
    expect(dasPaidMap['2026-10']?.cppPartilha).toBe(0.434);
    expect(dasPaidMap['2026-10']?.anexo).toBe('III');
    const taxOptions = { activityStartDate:'2026-04-01', dasPaidMap };
    const recalculatedPL = { ...accountingPl };
    for (let month = 7; month <= 11; month += 1) {
      const key = `2026-${String(month + 1).padStart(2, '0')}`;
      recalculatedPL[key] = calcRecommendedPL(
        transactions,
        recalculatedPL,
        2026,
        month,
        taxOptions,
      );
    }

    const novemberPL = recalculatedPL['2026-11'];
    const proLabore = recalculatedPL['2026-12'];
    const inss = calcINSS(proLabore, { year:2026 });
    const irrf = calcIRRF(proLabore, { inss, year:2026 });
    const darf = calculateCompetenceDarf({
      transactions,
      year:2026,
      month:11,
      effectivePlMap,
      plManualMap:{},
      accountingPlMap:accountingPl,
      calcRecommendedPL,
      calcINSS,
      calcIRRF,
      taxOptions,
    });

    expect(novemberPL).toBe(5395.17);
    expect(proLabore).toBe(5957.58);
    expect(inss).toBe(655.33);
    expect(irrf.valor).toBe(363.99);
    expect(darf).toMatchObject({
      competenceKey:'2026-12',
      proLabore:5957.58,
      inss:655.33,
      irrf:363.99,
      total:1019.32,
    });
  });
});