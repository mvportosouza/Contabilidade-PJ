import { describe, expect, it } from 'vitest';
import {
  CBS_FALLBACK_RATE_2027,
  CBS_IBS_COLLECTION_START_2027,
  IBS_TOTAL_RATE_2027,
  INSS_TETO_2026,
  calcDAS,
  calcTributacao,
  calcINSS,
  calcIRRF,
  getINSSCeilingReference,
  getSimplesAnnexTables,
  fatorRPolicy,
} from '../../lib/taxes';

describe('Motor tributário 2027 — tabelas do Simples Nacional', () => {
  it('mantém as tabelas históricas e seleciona Anexos III/V 2027-2028', () => {
    const old = getSimplesAnnexTables(2026);
    const current = getSimplesAnnexTables(2027);
    const january = getSimplesAnnexTables(2027, 0);
    const february = getSimplesAnnexTables(2027, 1);
    const march = getSimplesAnnexTables(2027, 2);
    expect(january.referenceYear).toBe(2026);
    expect(february.referenceYear).toBe(2026);
    expect(january.III[5].aliquotaNominal).toBe(0.33);
    expect(march.referenceYear).toBe(2027);
    expect(fatorRPolicy(2027, 0).shiftedWindow).toBe(false);
    expect(fatorRPolicy(2027, 1).shiftedWindow).toBe(false);
    expect(fatorRPolicy(2027, 2).shiftedWindow).toBe(true);
    expect(fatorRPolicy(2027, 0).fixedStartupFactor).toBe(true);
    expect(fatorRPolicy(2027, 1).fixedStartupFactor).toBe(true);
    expect(fatorRPolicy(2027, 2).fixedStartupFactor).toBe(true);
    expect(fatorRPolicy(2026, 11).fixedStartupFactor).toBe(false);
    expect(old.official).toBe(true);
    expect(old.III[0].aliquotaNominal).toBe(0.06);
    expect(current).toMatchObject({ referenceYear: 2027, official: true });
    expect(current.III[5]).toMatchObject({ aliquotaNominal: 0.329, deducao: 648000, cppPartilha: 0.3058 });
    expect(current.V[5]).toMatchObject({ aliquotaNominal: 0.304, deducao: 540000, cppPartilha: 0.2958 });
    expect(getSimplesAnnexTables(2028).referenceYear).toBe(2027);
  });

  it('preserva DAS de 2026 e aplica as alíquotas nominais atualizadas em 2027', () => {
    const old = calcDAS(120000, 10000, { year: 2026, month: 0, anexo: 'III' });
    const current = calcDAS(120000, 10000, { year: 2027, month: 0, anexo: 'III' });
    expect(old.valor).toBe(600);
    expect(current.valor).toBe(600);
    expect(current.taxTableOfficial).toBe(true);
    expect(current.taxTableReferenceYear).toBe(2026);
    const march = calcDAS(120000, 10000, { year: 2027, month: 2, anexo: 'III' });
    expect(march.taxTableReferenceYear).toBe(2027);
    expect(march.valor).toBe(600);
    expect(march.taxPartilha).not.toBeNull();
    expect(current.taxPartilha).toBeNull();
  });

  it('calcula a partilha CBS/IBS de 2027 para o Anexo III e o Anexo V', () => {
    const annexIII = calcDAS(120000, 10000, { year: 2027, month: 2, anexo: 'III' });
    expect(annexIII.taxPartilha.cbs).toBeCloseTo(92.58, 2);
    expect(annexIII.taxPartilha.ibs).toBeCloseTo(1.02, 2);
    const sumIII = Object.values(annexIII.taxPartilha).reduce((sum, value) => sum + value, 0);
    expect(sumIII).toBeCloseTo(annexIII.dasBrutoSimples, 2);

    const annexV = calcDAS(120000, 10000, { year: 2027, month: 2, anexo: 'V' });
    expect(annexV.taxPartilha.cbs).toBeCloseTo(262.88, 2);
    expect(annexV.taxPartilha.ibs).toBeCloseTo(2.95, 2);
    expect(Object.values(annexV.taxPartilha).reduce((sum, value) => sum + value, 0))
      .toBeCloseTo(annexV.dasBrutoSimples, 2);
  });

  it('aplica o teto de ISS de 5% apenas à 5ª faixa do Anexo III', () => {
    const annexIII = calcDAS(3000000, 10000, { year: 2027, month: 2, anexo: 'III' });
    expect(annexIII.faixa).toBe(5);
    expect(annexIII.taxPartilha.iss).toBe(500);
    expect(Object.values(annexIII.taxPartilha).reduce((sum, value) => sum + value, 0))
      .toBeCloseTo(annexIII.dasBrutoSimples, 2);

    const annexV = calcDAS(3000000, 10000, { year: 2027, month: 2, anexo: 'V' });
    expect(annexV.faixa).toBe(5);
    expect(annexV.taxPartilha.iss).toBeCloseTo(annexV.dasBrutoSimples * 0.235, 2);
  });
});

describe('Motor tributário 2027 — transição CBS/IBS e regime regular', () => {
  it('mantém CBS/IBS sem cobrança até fevereiro e ativa a partir de 1º de março de 2027', () => {
    const february = calcDAS(120000, 10000, { year: 2027, month: 1, anexo: 'III' });
    const march = calcDAS(120000, 10000, { year: 2027, month: 2, anexo: 'III' });
    expect(CBS_IBS_COLLECTION_START_2027).toBe('2027-03-01');
    expect(february.cbsIbsCollectionActive).toBe(false);
    expect(february.cbsIbsIncludedInDas).toEqual({ cbs: 0, ibs: 0 });
    expect(march.cbsIbsCollectionActive).toBe(true);
    expect(march.cbsIbsIncludedInDas.cbs).toBeGreaterThan(0);
    expect(IBS_TOTAL_RATE_2027).toBe(0.001);
    expect(CBS_FALLBACK_RATE_2027).toBe(0.104);
  });

  it('mantém o Simples puro como padrão e não subtrai CBS/IBS do DAS', () => {
    const result = calcDAS(120000, 10000, { year: 2027, month: 2, anexo: 'III' });
    expect(result.cbsIbsRegime).toBe('simples');
    expect(result.valor).toBe(result.dasBrutoSimples);
    expect(result.cbsIbsRemovedFromDas).toEqual({ cbs: 0, ibs: 0 });
  });

  it('não inventa DAS final no modo híbrido após o início da cobrança', () => {
    const result = calcTributacao([], {}, 2027, 2, 10000, {
      regimeTributario: 'simples_hibrido',
    });
    expect(result.cbsIbsRegime).toBe('regular');
    expect(result.cbsIbsCollectionActive).toBe(true);
    expect(result.cbsIbsCalculationAvailable).toBe(false);
    expect(result.dasBrutoSimples).toBeGreaterThan(0);
    expect(result.das).toBeNull();
    expect(result.totalTributos).toBeNull();
  });

  it('mantém o DAS comum no modo híbrido antes de 1º de março de 2027', () => {
    const result = calcTributacao([], {}, 2027, 1, 10000, {
      regimeTributario: 'simples_hibrido',
    });
    expect(result.cbsIbsRegime).toBe('regular');
    expect(result.cbsIbsCollectionActive).toBe(false);
    expect(result.cbsIbsCalculationAvailable).toBe(true);
    expect(result.das).toBe(result.dasBrutoSimples);
  });

  it('só calcula o complemento regular com bases, alíquotas e créditos informados', () => {
    const incomplete = calcDAS(120000, 10000, {
      year: 2027, month: 2, anexo: 'III', cbsIbsRegime: 'regular',
    });
    expect(incomplete.cbsIbsRegime).toBe('regular');
    expect(incomplete.totalTributos).toBeNull();
    expect(incomplete.cbsIbsRegular.available).toBe(false);

    const complete = calcDAS(120000, 10000, {
      year: 2027, month: 2, anexo: 'III', cbsIbsRegime: 'regular',
      cbsRate: 0.104, ibsRate: 0.001,
      cbsTaxableBase: 10000, ibsTaxableBase: 10000,
      cbsCredits: 40, ibsCredits: 2,
    });
    expect(complete.cbsIbsRegular).toMatchObject({ available: true, cbs: 1000, ibs: 8, total: 1008 });
    expect(complete.valor).toBeLessThan(complete.dasBrutoSimples);
    expect(complete.totalTributos).toBeCloseTo(complete.valor + 1008, 2);
  });
});

describe('Motor tributário 2027 — IRRF e INSS com referência explícita', () => {
  it('identifica o teto INSS 2027 como provisório até publicação oficial', () => {
    const reference = getINSSCeilingReference(2027);
    expect(reference).toMatchObject({ value: INSS_TETO_2026, referenceYear: 2026, provisional: true });
    expect(calcINSS(20000, { year: 2027 })).toBeCloseTo(INSS_TETO_2026 * 0.11, 2);
    expect(calcINSS(20000, { year: 2026 })).toBeCloseTo(INSS_TETO_2026 * 0.11, 2);
  });

  it('marca a tabela IRRF de 2026 como referência provisória para 2027', () => {
    expect(calcIRRF(5000, { year: 2026 })).toMatchObject({ referenceYear: 2026, provisional: false });
    expect(calcIRRF(5000, { year: 2027 })).toMatchObject({
      referenceYear: 2026, provisional: true, inssCeilingReferenceYear: 2026,
    });
  });
});
