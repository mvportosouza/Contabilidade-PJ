import { describe, expect, it } from 'vitest';
import {
  calculateAnnualPFIRPF,
  calculatePFExpenseDeductions,
  getPFTaxableOtherIncome,
  getPFWithheldOtherIncome,
} from '../../lib/pfPlanning';

describe('Planejamento PF — elegibilidade das despesas', () => {
  it('exclui despesas sem comprovante ou pagas para terceiros', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Despesas médicas', valor: 900, reembolso: 100, comprovante: 'Sim', beneficiario: 'Titular' },
      { categoria: 'Despesas médicas', valor: 500, comprovante: 'Não', beneficiario: 'Titular' },
      { categoria: 'Plano de saúde', valor: 700, comprovante: 'Sim', beneficiario: 'Outra pessoa' },
    ], 10000, 1100);
    expect(result.medical).toBe(800);
  });

  it('deduz reembolsos e limita educação e PGBL às regras aplicadas', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Despesas médicas', valor: 1200, reembolso: 300, comprovante: 'Sim', beneficiario: 'Titular' },
      { categoria: 'Educação', valor: 5000, comprovante: 'Sim', beneficiario: 'Dependente' },
      { categoria: 'Previdência PGBL', valor: 2000, comprovante: 'Sim', beneficiario: 'Titular' },
    ], 10000, 1100);
    expect(result.medical).toBe(900);
    expect(result.education).toBe(3561.50);
    expect(result.pgblLimit).toBe(1200);
    expect(result.pgblDeductible).toBe(1200);
  });

  it('aplica o limite de instrução separadamente ao titular e a cada dependente identificado', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Educação', valor: 5000, comprovante: 'Sim', beneficiario: 'Titular' },
      { categoria: 'Educação', valor: 5000, comprovante: 'Sim', beneficiario: 'Dependente', beneficiarioNome: 'João da Silva' },
      { categoria: 'Educação', valor: 4000, comprovante: 'Sim', beneficiario: 'Dependente', beneficiarioNome: 'Maria Souza' },
      { categoria: 'Educação', valor: 2000, comprovante: 'Sim', beneficiario: 'Dependente', beneficiarioNome: 'João da Silva' },
    ], 10000, 0);
    expect(result.education).toBe(10684.50);
  });

  it('só deduz pensão alimentícia comprovada e amparada por instrumento legal', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Pensão alimentícia', valor: 1000, comprovante: 'Sim', beneficiario: 'Outra pessoa', beneficiarioNome: 'Alimentanda A', fundamentoLegal: 'Decisão judicial' },
      { categoria: 'Pensão alimentícia', valor: 2000, comprovante: 'Sim', beneficiario: 'Outra pessoa', beneficiarioNome: 'Alimentanda B' },
      { categoria: 'Pensão alimentícia', valor: 500, comprovante: 'Não', beneficiario: 'Outra pessoa', beneficiarioNome: 'Alimentanda C', fundamentoLegal: 'Escritura pública' },
    ], 10000, 0);
    expect(result.alimony).toBe(1000);
    expect(result.legalDeductions).toBe(1000);
  });

  it('não permite dedução PGBL quando não existe contribuição oficial informada', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Previdência PGBL', valor: 1000, comprovante: 'Sim', beneficiario: 'Titular' },
    ], 10000, 0);
    expect(result.pgblPaid).toBe(1000);
    expect(result.pgblDeductible).toBe(0);
  });

  it('aplica a dedução anual fixa para cada dependente legal informado', () => {
    const result = calculatePFExpenseDeductions([], 50000, 1100, 2);
    expect(result.dependents).toBe(2);
    expect(result.dependentsDeduction).toBe(4550.16);
    expect(result.legalDeductions).toBeCloseTo(5650.16, 2);
  });

  it('não trata despesas genéricas nem a categoria Dependentes como dedução automática', () => {
    const result = calculatePFExpenseDeductions([
      { categoria: 'Outras despesas / verificar elegibilidade', valor: 500, comprovante: 'Sim', beneficiario: 'Titular' },
      { categoria: 'Dependentes', valor: 300, comprovante: 'Sim', beneficiario: 'Titular' },
    ], 10000, 0);
    expect(result.legalDeductions).toBe(0);
  });
});

describe('Planejamento PF — rendimentos e IRRF', () => {
  it('respeita os flags de base tributável de outros rendimentos', () => {
    expect(getPFTaxableOtherIncome({ valor: 1200 })).toBe(1200);
    expect(getPFTaxableOtherIncome({ valor: 1200, incluirBase: false })).toBe(1200);
    expect(getPFTaxableOtherIncome({ valor: 1200, tributavel: false })).toBe(0);
    expect(getPFWithheldOtherIncome({ valor: 1200, irrf: 80, incluirBase: false })).toBe(80);
  });

  it('não compensa IRRF exclusivo no ajuste anual', () => {
    expect(getPFWithheldOtherIncome({ valor: 1000, irrf: 80, irrfExclusive: 50 })).toBe(80);
  });

  it('calcula a tabela anual 2026 e deixa 2027 indisponível até publicação da tabela anual', () => {
    const tax2026 = calculateAnnualPFIRPF({
      year: 2026, taxableIncome: 50000, legalDeductions: 10000, withheld: 3000,
    });
    expect(tax2026.available).toBe(true);
    expect(tax2026.referenceYear).toBe(2026);
    expect(tax2026.taxDue).toBeGreaterThanOrEqual(0);
    expect(tax2026.balance).toBeCloseTo(3000 - tax2026.taxDue, 2);

    const tax2027 = calculateAnnualPFIRPF({
      year: 2027, taxableIncome: 50000, legalDeductions: 10000, withheld: 3000,
    });
    expect(tax2027.available).toBe(false);
    expect(tax2027.taxDue).toBeNull();
  });
});
