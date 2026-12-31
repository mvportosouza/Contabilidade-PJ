import { describe, expect, it } from 'vitest'
import { BACKUP_VERSION, MAX_BACKUP_BYTES, normalizeBackup, resolveBackupPFDeductions } from '../../lib/validators'

const tx = {
  id: 'tx-1',
  tipo: 'receita',
  valor: 1000,
  data: '2026-08-30',
  nome: 'Cliente',
  cnpj: '', telefone: '', cep: '', endereco: '', email: '', especialidade: '', dente: '',
  categoria: 'Receita', descricao: '', notaGerada: false, numeroNota: '', dataEmissao: '',
  taxaISS: '', informadoContab: false,
  createdAt: '2026-08-30T10:00:00.000Z',
  updatedAt: '2026-08-30T10:00:00.000Z',
}

function backup(overrides = {}) {
  return {
    version: BACKUP_VERSION,
    schema: 'contabilidade-pj-backup',
    txs: [tx],
    favs: [],
    plMap: {}, plManual: {}, ctbMap: {}, irrfMap: {},
    exportedAt: '2026-08-30T10:00:00.000Z',
    ...overrides,
  }
}

describe('Lote 02 — validação de backup', () => {
  it('aceita backup vazio e backup completo válido', () => {
    expect(() => normalizeBackup(backup({ txs: [] }))).not.toThrow()
    expect(() => normalizeBackup(backup())).not.toThrow()
  })

  it('rejeita versão incompatível', () => {
    expect(() => normalizeBackup(backup({ version: BACKUP_VERSION + 1 }))).toThrow(/versão|mais nova/i)
  })

  it('rejeita campo desconhecido sem descartá-lo silenciosamente', () => {
    expect(() => normalizeBackup(backup({ unknownField: true }))).toThrow(/campo desconhecido/i)
    expect(() => normalizeBackup(backup({ txs: [{ ...tx, unknownField: true }] }))).toThrow(/campo desconhecido/i)
  })

  it('rejeita tipo inválido em vez de convertê-lo para receita', () => {
    expect(() => normalizeBackup(backup({ txs: [{ ...tx, tipo: 'abc' }] }))).toThrow(/tipo inválido/i)
  })

  it('rejeita tipos inválidos nos campos tipados', () => {
    expect(() => normalizeBackup(backup({ txs: [{ ...tx, valor: '1000' }] }))).toThrow(/valor inválido/i)
    expect(() => normalizeBackup(backup({ txs: [{ ...tx, notaGerada: 'false' }] }))).toThrow(/tipo inválido/i)
  })

  it('rejeita campo obrigatório ausente', () => {
    const { id, ...withoutId } = tx
    expect(() => normalizeBackup(backup({ txs: [withoutId] }))).toThrow(/id ausente/i)
  })

  it('rejeita JSON estruturalmente inválido antes de qualquer normalização', () => {
    expect(() => normalizeBackup(null)).toThrow(/backup inválido/i)
    expect(() => normalizeBackup({ ...backup(), txs: {} })).toThrow(/lista válida/i)
  })

  it('rejeita backup grande acima do limite de lançamentos', () => {
    expect(() => normalizeBackup(backup({ txs: Array.from({ length: 100001 }, () => tx) }))).toThrow(/100.000/i)
  })

  it('rejeita mapa com tipo inválido em vez de convertê-lo para objeto vazio', () => {
    expect(() => normalizeBackup(backup({ plMap: [] }))).toThrow(/tipo inválido/i)
    expect(() => normalizeBackup(backup({ plMap: { '2026-08': '5000' } }))).toThrow(/valor inválido/i)
  })

  it('mantém limite explícito de arquivo de 5 MB', () => {
    expect(MAX_BACKUP_BYTES).toBe(5 * 1024 * 1024)
  })
})



describe('migração entre versões de backup', () => {
  it('importa backup v11 para o esquema atual e mantém dados fiscais após nova normalização', () => {
    const legacyV11 = {
      version: 11,
      schema: 'contabilidade-pj-backup',
      exportedAt: '2026-12-20T12:00:00.000Z',
      transactions: [{
        ...tx,
        id: 'legacy-v11-fiscal',
        nome: 'Clínica Backup Legado',
        recebido: false,
        cnae: '8630-5/04',
        codigoServico: '04.12.01',
        nbs: '1.2301.23.00',
        indOp: '030102',
        municipioPrestacao: 'Aracaju/SE',
        notaGerada: true,
        numeroNota: 'NF-V11-001',
        dataEmissao: '2026-08-31',
      }],
      favorites: [],
      proLaboreMap: { '2026-08': 5000 },
      contabMap: { '2026-08': 195 },
      irrfMap: { '2026-08': 120.50 },
    };

    const migrated = normalizeBackup(legacyV11);
    expect(migrated.version).toBe(BACKUP_VERSION);
    expect(migrated.schema).toBe('contabilidade-pj-backup');
    expect(migrated.txs).toHaveLength(1);
    expect(migrated.txs[0]).toMatchObject({
      id: 'legacy-v11-fiscal',
      nome: 'Clínica Backup Legado',
      recebido: false,
      cnae: '8630-5/04',
      codigoServico: '04.12.01',
      nbs: '1.2301.23.00',
      indOp: '030102',
      municipioPrestacao: 'Aracaju/SE',
      numeroNota: 'NF-V11-001',
      dataEmissao: '2026-08-31',
    });
    expect(migrated.plMap).toEqual({ '2026-08': 5000 });
    expect(migrated.ctbMap).toEqual({ '2026-08': 195 });
    expect(migrated.irrfMap).toEqual({ '2026-08': 120.50 });

    const restoredAgain = normalizeBackup(migrated);
    expect(restoredAgain.version).toBe(BACKUP_VERSION);
    expect(restoredAgain.txs).toEqual(migrated.txs);
    expect(restoredAgain.plMap).toEqual(migrated.plMap);
    expect(restoredAgain.ctbMap).toEqual(migrated.ctbMap);
    expect(restoredAgain.irrfMap).toEqual(migrated.irrfMap);
  });

  it('preserves explicit DAS guide competence in v12 backup imports', () => {
    const dasTx = {
      ...tx,
      id: 'das-explicit-competence',
      tipo: 'despesa',
      nome: 'DAS',
      categoria: 'DAS',
      competencia: '2026-10',
    };
    const normalized = normalizeBackup(backup({ txs: [dasTx] }));
    expect(normalized.txs[0].competencia).toBe('2026-10');
    expect(() => normalizeBackup(backup({
      txs: [{ ...dasTx, competencia: '2026-13' }],
    }))).toThrow(/competência inválida/i);
  });

  it('round-trips PF deductions in backup v12 without dropping fiscal fields', () => {
    const pfDeductions = [{
      id: 'pf-12-1',
      data: '2026-08-30',
      categoria: 'Despesas médicas',
      descricao: 'Consulta odontológica',
      valor: 300,
      beneficiario: 'Titular',
      comprovante: 'Sim',
      reembolso: 50,
      prestador: 'Clínica',
      documento: '12345678000199',
    }];
    const first = normalizeBackup(backup({ pfDeductions }));
    const restored = normalizeBackup(first);
    expect(first.version).toBe(12);
    expect(first.pfDeductions).toEqual(pfDeductions.map(item => ({ ...item, beneficiarioNome: '', fundamentoLegal: '' })));
    expect(restored.pfDeductions).toEqual(first.pfDeductions);
  });

  it('preserves PF beneficiary identity and legal basis in v12 backup round-trip', () => {
    const pfDeductions = [{
      id: 'pf-education-beneficiary',
      data: '2026-03-10',
      categoria: 'Educação',
      descricao: 'Mensalidade escolar',
      valor: 5000,
      beneficiario: 'Dependente',
      beneficiarioNome: 'Maria Souza',
      fundamentoLegal: '',
      comprovante: 'Sim',
      reembolso: 0,
      prestador: 'Escola Exemplo',
      documento: '12345678000199',
    }];
    const imported = normalizeBackup(backup({ pfDeductions }));
    expect(imported.pfDeductions[0]).toMatchObject({
      beneficiarioNome: 'Maria Souza',
      fundamentoLegal: '',
    });
  });

  it('round-trips the legal dependent count inside the existing PF income map', () => {
    const current = backup({
      pfOtherIncomeMap: {
        '2026': {
          descricao: 'Aluguel',
          valor: 12000,
          irrf: 0,
          irrfExclusive: 0,
          incluirBase: true,
          tributavel: true,
          dependentesQuantidade: 2,
        },
      },
    });
    const imported = normalizeBackup(current);
    expect(imported.pfOtherIncomeMap['2026'].dependentesQuantidade).toBe(2);
    expect(() => normalizeBackup(backup({
      pfOtherIncomeMap: { '2026': { dependentesQuantidade: 31 } },
    }))).toThrow(/quantidade de dependentes inválida/i);
  });

  it('imports v11 backups without PF expenses as an empty PF list', () => {
    const legacy = backup({ version: 11 });
    delete legacy.pfDeductions;
    expect(normalizeBackup(legacy).pfDeductions).toEqual([]);
  });

  it('preserves current PF deductions when restoring a legacy v11 backup', () => {
    const current = [{
      id: 'local-pf-1',
      data: '2026-08-30',
      categoria: 'Despesas médicas',
      descricao: 'Despesa local posterior ao backup',
      valor: 240,
      beneficiario: 'Titular',
      comprovante: 'Sim',
      reembolso: 0,
      prestador: '',
      documento: '',
    }];
    const legacyPayload = backup({ version: 11 });
    delete legacyPayload.pfDeductions;
    const normalized = normalizeBackup(legacyPayload);
    expect(resolveBackupPFDeductions(legacyPayload, normalized, current)).toEqual(current);
  });

  it('honors an explicit empty PF list in a v12 backup', () => {
    const current = [{ id: 'local-pf-1', valor: 240 }];
    const currentBackup = backup({ pfDeductions: [] });
    const normalized = normalizeBackup(currentBackup);
    expect(resolveBackupPFDeductions(currentBackup, normalized, current)).toEqual([]);
  });

  it('rejects duplicate PF expense identifiers and invalid expense categories', () => {
    const row = {
      id: 'pf-duplicate',
      data: '2026-08-30',
      categoria: 'Despesas médicas',
      descricao: 'Consulta',
      valor: 100,
      beneficiario: 'Titular',
      comprovante: 'Sim',
      reembolso: 0,
      prestador: '',
      documento: '',
    };
    expect(() => normalizeBackup(backup({ pfDeductions: [row, row] }))).toThrow(/id duplicado/i);
    expect(() => normalizeBackup(backup({ pfDeductions: [{ ...row, categoria: 'Despesa inválida' }] })))
      .toThrow(/categoria inválida/i);
  });
});
