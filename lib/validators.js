import { normalizeExpenseCategory } from './expenseCategories';

export const BACKUP_VERSION = 12;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;

export function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

export function safeMap(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * Normaliza datas de competência para YYYY-MM-DD.
 * Não usa new Date("YYYY-MM-DD") para evitar deslocamentos de fuso.
 */
export function normalizeDateOnly(value, { fallback = null } = {}) {
  if (value == null || value === '') return fallback;

  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return fallback;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return fallback;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return fallback;
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function isValidDateOnly(value) {
  return Boolean(normalizeDateOnly(value));
}

export function normalizeMonthKey(value) {
  const text = String(value ?? '');
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? text : null;
}

export function isValidCpf(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;

  const calculateDigit = (length, weightStart) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * (weightStart - index);
    }
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  return calculateDigit(9, 10) === Number(digits[9])
    && calculateDigit(10, 11) === Number(digits[10]);
}


export function normalizeCnpj(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
export function formatCnpj(value) {
  const digits = normalizeCnpj(value);
  if (digits.length !== 14) return digits;
  return digits.slice(0, 2) + "." + digits.slice(2, 5) + "." + digits.slice(5, 8) + "/" + digits.slice(8, 12) + "-" + digits.slice(12);
}
export function isValidCnpj(value) {
  const cnpj = normalizeCnpj(value);
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(cnpj) || /(.)\1{13}$/.test(cnpj)) return false;
  const calculateDigit = (base, weights) => {
    const sum = [...base].reduce((total, character, index) => total + (character.charCodeAt(0) - 48) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = calculateDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = calculateDigit(cnpj.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cnpj.endsWith(String(first) + String(second));
}

const EMPRESA_KEYS = new Set([
  'cnpj', 'inscricaoMunicipal', 'razaoSocial', 'dataAbertura',
  'endereco', 'cep', 'email', 'telefone', 'regimeTributario',
]);
export function normalizeEmpresa(value = {}) {
  assertPlainObject(value, 'Dados da empresa inválidos.');
  assertNoUnknownKeys(value, EMPRESA_KEYS, 'Dados da empresa');
  const empresa = {
    cnpj: normalizeCnpj(optionalString(value.cnpj, 'CNPJ')),
    inscricaoMunicipal: optionalString(value.inscricaoMunicipal, 'Inscrição Municipal').trim().slice(0, 40),
    razaoSocial: optionalString(value.razaoSocial, 'Razão Social').trim().replace(/\s+/g, ' ').slice(0, 200),
    dataAbertura: optionalString(value.dataAbertura, 'Data de Abertura').trim(),
    endereco: optionalString(value.endereco, 'Endereço').trim().slice(0, 240),
    cep: optionalString(value.cep, 'CEP').trim().slice(0, 12),
    email: optionalString(value.email, 'E-mail').trim().slice(0, 160),
    telefone: optionalString(value.telefone, 'Telefone').trim().slice(0, 30),
    regimeTributario: optionalString(value.regimeTributario, 'Modalidade de Tributação').trim() || 'simples_puro',
  };
  if (!['simples_puro', 'simples_hibrido'].includes(empresa.regimeTributario)) throw new Error('Modalidade de tributação inválida.');
  if (empresa.cnpj && !isValidCnpj(empresa.cnpj)) throw new Error('CNPJ da empresa inválido.');
  if (empresa.dataAbertura && !normalizeDateOnly(empresa.dataAbertura)) throw new Error('Data de Abertura inválida.');
  if (empresa.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(empresa.email)) throw new Error('E-mail da empresa inválido.');
  return empresa;
}

const SOCIO_KEYS = new Set(['id', 'nome', 'cpf']);

export function normalizeSocio(item, { index = 0, usedIds = new Set(), usedCpfs = new Set() } = {}) {
  assertPlainObject(item, `Sócio ${index + 1} inválido.`);
  assertNoUnknownKeys(item, SOCIO_KEYS, `Sócio ${index + 1}`);

  const id = optionalString(item.id, `Sócio ${index + 1}: id`).trim();
  const nome = optionalString(item.nome, `Sócio ${index + 1}: nome`).trim().replace(/\s+/g, ' ');
  const cpf = optionalString(item.cpf, `Sócio ${index + 1}: CPF`).replace(/\D/g, '');

  if (!id) throw new Error(`Sócio ${index + 1}: id ausente.`);
  if (usedIds.has(id)) throw new Error(`Sócio ${index + 1}: id duplicado.`);
  if (nome.split(' ').filter(Boolean).length < 2) {
    throw new Error(`Sócio ${index + 1}: informe o nome completo.`);
  }
  if (!isValidCpf(cpf)) throw new Error(`Sócio ${index + 1}: CPF inválido.`);
  if (usedCpfs.has(cpf)) throw new Error(`Sócio ${index + 1}: CPF já cadastrado.`);

  usedIds.add(id);
  usedCpfs.add(cpf);
  return { id, nome, cpf };
}

function finiteNonNegative(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}


export function cryptoId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }

    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch (_) {
    // Fallback abaixo.
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

const TRANSACTION_KEYS = new Set([
   'id', 'tipo', 'valor', 'data', 'competencia', 'nome', 'cnpj', 'telefone', 'cep', 'endereco',
  'email', 'especialidade', 'dente', 'categoria', 'descricao', 'notaGerada',
  'numeroNota', 'dataEmissao', 'taxaISS', 'informadoContab',
  'recebido', 'municipioPrestacao', 'cnae', 'codigoServico', 'nbs', 'indOp',
  'descontoAtivo', 'descontoTipo', 'descontoValor', 'issMunicipal', 'descricaoServico',
  'createdAt', 'updatedAt',
  'beneficiarioNome', 'beneficiarioCpf', 'pjCnpj', 'origemLucro',
  'aprovacaoDistribuicao', 'pagamentoPrevistoOriginal', 'irrfDistribuicao', 'valorLiquidoDistribuicao',
]);
const FAVORITE_KEYS = new Set([
  'id', 'tipo', 'nome', 'cnpj', 'telefone', 'cep', 'endereco', 'email',
  'especialidade', 'categoria',
]);
const BACKUP_KEYS = new Set([
  'version', 'schema', 'txs', 'transactions', 'favs', 'favorites',
  'plMap', 'proLaboreMap', 'plManual', 'ctbMap', 'contabMap', 'irrfMap', 'pfOtherIncomeMap', 'saldoMap', 'cppMap', 'dasPaidMap',
  'socios', 'empresa', 'darfReconciliationMap', 'pfDeductions', 'exportedAt', 'at',
]);

const PF_DEDUCTION_KEYS = new Set([
  'id', 'data', 'categoria', 'descricao', 'valor', 'beneficiario',
  'comprovante', 'reembolso', 'prestador', 'documento', 'beneficiarioNome', 'fundamentoLegal',
]);
const PF_DEDUCTION_CATEGORIES = new Set([
  'Despesas médicas', 'Plano de saúde', 'Previdência PGBL', 'Educação',
  'Previdência oficial / INSS', 'Dependentes', 'Pensão alimentícia',
  'Outras despesas / verificar elegibilidade',
]);

export function normalizePFDeduction(item, { index = 0 } = {}) {
  assertPlainObject(item, `Despesa PF ${index + 1} inválida.`);
  assertNoUnknownKeys(item, PF_DEDUCTION_KEYS, `Despesa PF ${index + 1}`);

  const id = optionalString(item.id, `Despesa PF ${index + 1}: id`).trim();
  const date = normalizeDateOnly(item.data);
  const category = optionalString(item.categoria, `Despesa PF ${index + 1}: categoria`);
  const amount = requiredFiniteNumber(item.valor, `Despesa PF ${index + 1}`);
  const beneficiary = optionalString(item.beneficiario, `Despesa PF ${index + 1}: beneficiário`) || 'Titular';
  const receipt = optionalString(item.comprovante, `Despesa PF ${index + 1}: comprovante`) || 'Sim';

  if (!id) throw new Error(`Despesa PF ${index + 1}: id ausente.`);
  if (!date) throw new Error(`Despesa PF ${index + 1}: data inválida.`);
  if (!PF_DEDUCTION_CATEGORIES.has(category)) throw new Error(`Despesa PF ${index + 1}: categoria inválida.`);
  if (!['Titular', 'Dependente', 'Outra pessoa'].includes(beneficiary)) {
    throw new Error(`Despesa PF ${index + 1}: beneficiário inválido.`);
  }
  if (!['Sim', 'Não'].includes(receipt)) throw new Error(`Despesa PF ${index + 1}: comprovante inválido.`);
  const legalBasis = optionalString(item.fundamentoLegal, `Despesa PF ${index + 1}: fundamento legal`);
  if (legalBasis && !['Decisão judicial', 'Acordo homologado judicialmente', 'Escritura pública'].includes(legalBasis)) {
    throw new Error(`Despesa PF ${index + 1}: fundamento legal inválido.`);
  }

  return {
    id,
    data: date,
    categoria: category,
    descricao: optionalString(item.descricao, `Despesa PF ${index + 1}: descrição`).trim().slice(0, 240),
    valor: amount,
    beneficiario: beneficiary,
    beneficiarioNome: optionalString(item.beneficiarioNome, `Despesa PF ${index + 1}: nome do beneficiário`).trim().slice(0, 120),
    fundamentoLegal: legalBasis,
    comprovante: receipt,
    reembolso: finiteNonNegative(item.reembolso),
    prestador: optionalString(item.prestador, `Despesa PF ${index + 1}: prestador`).trim().slice(0, 200),
    documento: optionalString(item.documento, `Despesa PF ${index + 1}: documento`).trim().slice(0, 40),
  };
}

function assertPlainObject(value, message) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(message);
}

function assertNoUnknownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label}: campo desconhecido (${key}).`);
  }
}

function optionalString(value, label) {
  if (value == null) return '';
  if (typeof value !== 'string') throw new Error(`${label}: tipo inválido.`);
  return value;
}

function optionalBoolean(value, label) {
  if (value == null) return false;
  if (typeof value !== 'boolean') throw new Error(`${label}: tipo inválido.`);
  return value;
}

function requiredFiniteNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${label}: valor inválido.`);
  }
  return value;
}

function validateIsoTimestamp(value, label) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error(`${label}: timestamp inválido.`);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label}: timestamp inválido.`);
  return value;
}

export function normalizeTransaction(tx, { index = 0, imported = false, usedIds = new Set() } = {}) {
  assertPlainObject(tx, `Lançamento ${index + 1} inválido.`);
  assertNoUnknownKeys(tx, TRANSACTION_KEYS, `Lançamento ${index + 1}`);

  if (typeof tx.tipo !== 'string' || !['receita', 'despesa', 'distribuicao'].includes(tx.tipo)) {
    throw new Error(`Lançamento ${index + 1}: tipo inválido.`);
  }
  const value = requiredFiniteNumber(tx.valor, `Lançamento ${index + 1}`);
  if (typeof tx.data !== 'string' || !normalizeDateOnly(tx.data)) {
    throw new Error(`Lançamento ${index + 1}: data inválida. Use YYYY-MM-DD.`);
  }

  let id = optionalString(tx.id, `Lançamento ${index + 1}: id`).trim();
  if (!id) throw new Error(`Lançamento ${index + 1}: id ausente.`);
  if (usedIds.has(id)) {
    // Legacy imports historically tolerated repeated IDs. Preserve that
    // compatibility deterministically instead of silently overwriting a row.
    const baseId = id;
    let suffix = 2;
    while (usedIds.has(`${baseId}-${suffix}`)) suffix += 1;
    id = `${baseId}-${suffix}`;
  }
  usedIds.add(id);

  const now = new Date().toISOString();
  const createdAt = tx.createdAt == null ? now : validateIsoTimestamp(tx.createdAt, `Lançamento ${index + 1}: createdAt`);
  const updatedAt = tx.updatedAt == null ? now : validateIsoTimestamp(tx.updatedAt, `Lançamento ${index + 1}: updatedAt`);

  if (tx.taxaISS != null && tx.taxaISS !== '' && typeof tx.taxaISS !== 'string') {
    throw new Error(`Lançamento ${index + 1}: taxaISS com tipo inválido.`);
  }
  if (tx.dataEmissao != null && tx.dataEmissao !== '' && (typeof tx.dataEmissao !== 'string' || !normalizeDateOnly(tx.dataEmissao))) {
    throw new Error(`Lançamento ${index + 1}: dataEmissao inválida.`);
  }
  const competence = tx.competencia == null || tx.competencia === '' ? '' : normalizeMonthKey(tx.competencia);
  if (tx.competencia != null && tx.competencia !== '' && !competence) {
    throw new Error(`Lançamento ${index + 1}: competência inválida. Use YYYY-MM.`);
  }

  return {
    id,
    tipo: tx.tipo,
    valor: value,
    data: normalizeDateOnly(tx.data),
    competencia: competence || '',
    nome: tx.tipo === 'despesa'
      ? normalizeExpenseCategory(optionalString(tx.nome, `Lançamento ${index + 1}: nome`))
      : optionalString(tx.nome, `Lançamento ${index + 1}: nome`),
    cnpj: optionalString(tx.cnpj, `Lançamento ${index + 1}: cnpj`),
    telefone: optionalString(tx.telefone, `Lançamento ${index + 1}: telefone`),
    cep: optionalString(tx.cep, `Lançamento ${index + 1}: cep`),
    endereco: optionalString(tx.endereco, `Lançamento ${index + 1}: endereco`),
    email: optionalString(tx.email, `Lançamento ${index + 1}: email`),
    especialidade: optionalString(tx.especialidade, `Lançamento ${index + 1}: especialidade`),
    dente: optionalString(tx.dente, `Lançamento ${index + 1}: dente`),
    categoria: tx.tipo === 'despesa'
      ? normalizeExpenseCategory(optionalString(tx.categoria, `Lançamento ${index + 1}: categoria`))
      : optionalString(tx.categoria, `Lançamento ${index + 1}: categoria`),
    descricao: optionalString(tx.descricao, `Lançamento ${index + 1}: descricao`),
    notaGerada: optionalBoolean(tx.notaGerada, `Lançamento ${index + 1}: notaGerada`),
    numeroNota: optionalString(tx.numeroNota, `Lançamento ${index + 1}: numeroNota`),
    dataEmissao: tx.dataEmissao == null || tx.dataEmissao === '' ? '' : normalizeDateOnly(tx.dataEmissao),
    taxaISS: tx.taxaISS ?? '',
    informadoContab: optionalBoolean(tx.informadoContab, `Lançamento ${index + 1}: informadoContab`),
    // Older records did not store "recebido". In the application, absence
    // historically means received, so preserve that behavior on restore.
    recebido: tx.recebido == null ? true : optionalBoolean(tx.recebido, `Lançamento ${index + 1}: recebido`),
    municipioPrestacao: optionalString(tx.municipioPrestacao, `Lançamento ${index + 1}: municipioPrestacao`) || "Aracaju/SE",
    cnae: optionalString(tx.cnae, `Lançamento ${index + 1}: cnae`),
    codigoServico: optionalString(tx.codigoServico, `Lançamento ${index + 1}: codigoServico`),
    nbs: optionalString(tx.nbs, `Lançamento ${index + 1}: nbs`),
    indOp: optionalString(tx.indOp, `Lançamento ${index + 1}: indOp`),
    descontoAtivo: optionalBoolean(tx.descontoAtivo, `Lançamento ${index + 1}: descontoAtivo`),
    descontoTipo: optionalString(tx.descontoTipo, `Lançamento ${index + 1}: descontoTipo`),
    descontoValor: optionalString(tx.descontoValor, `Lançamento ${index + 1}: descontoValor`),
    issMunicipal: optionalBoolean(tx.issMunicipal, `Lançamento ${index + 1}: issMunicipal`),
    descricaoServico: optionalString(tx.descricaoServico, `Lançamento ${index + 1}: descricaoServico`),
    beneficiarioNome: optionalString(tx.beneficiarioNome, `Lançamento ${index + 1}: beneficiarioNome`),
    beneficiarioCpf: optionalString(tx.beneficiarioCpf, `Lançamento ${index + 1}: beneficiarioCpf`),
    pjCnpj: optionalString(tx.pjCnpj, `Lançamento ${index + 1}: pjCnpj`),
    origemLucro: optionalString(tx.origemLucro, `Lançamento ${index + 1}: origemLucro`) || (tx.tipo === "distribuicao" ? "apurados_2026" : ""),
    aprovacaoDistribuicao: tx.aprovacaoDistribuicao == null || tx.aprovacaoDistribuicao === "" ? "" : normalizeDateOnly(tx.aprovacaoDistribuicao),
    pagamentoPrevistoOriginal: tx.pagamentoPrevistoOriginal == null || tx.pagamentoPrevistoOriginal === "" ? "" : normalizeDateOnly(tx.pagamentoPrevistoOriginal),
    irrfDistribuicao: tx.irrfDistribuicao == null ? 0 : finiteNonNegative(tx.irrfDistribuicao),
    valorLiquidoDistribuicao: tx.valorLiquidoDistribuicao == null ? value : finiteNonNegative(tx.valorLiquidoDistribuicao),
    createdAt,
    updatedAt,
  };
}

export function normalizeFavorite(item, { index = 0, usedIds = new Set() } = {}) {
  assertPlainObject(item, `Favorito ${index + 1} inválido.`);
  assertNoUnknownKeys(item, FAVORITE_KEYS, `Favorito ${index + 1}`);
  if (typeof item.tipo !== 'string' || !['receita', 'despesa'].includes(item.tipo)) {
    throw new Error(`Favorito ${index + 1}: tipo inválido.`);
  }
  const id = optionalString(item.id, `Favorito ${index + 1}: id`).trim();
  if (!id) throw new Error(`Favorito ${index + 1}: id ausente.`);
  if (usedIds.has(id)) throw new Error(`Favorito ${index + 1}: id duplicado.`);
  usedIds.add(id);

  return {
    id,
    tipo: item.tipo,
    nome: item.tipo === 'despesa'
      ? normalizeExpenseCategory(optionalString(item.nome, `Favorito ${index + 1}: nome`))
      : optionalString(item.nome, `Favorito ${index + 1}: nome`),
    cnpj: optionalString(item.cnpj, `Favorito ${index + 1}: cnpj`),
    telefone: optionalString(item.telefone, `Favorito ${index + 1}: telefone`),
    cep: optionalString(item.cep, `Favorito ${index + 1}: cep`),
    endereco: optionalString(item.endereco, `Favorito ${index + 1}: endereco`),
    email: optionalString(item.email, `Favorito ${index + 1}: email`),
    especialidade: optionalString(item.especialidade, `Favorito ${index + 1}: especialidade`),
    categoria: item.tipo === 'despesa'
      ? normalizeExpenseCategory(optionalString(item.categoria, `Favorito ${index + 1}: categoria`))
      : optionalString(item.categoria, `Favorito ${index + 1}: categoria`),
  };
}

export function normalizePayable(item, { index = 0 } = {}) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Conta a pagar ${index + 1} inválida.`);
  }
  return {
    id: String(item.id || cryptoId()),
    description: String(item.description || item.descricao || ''),
    category: String(item.category || item.categoria || 'Outros'),
    supplier: String(item.supplier || item.fornecedor || ''),
    amount: finiteNonNegative(item.amount ?? item.valor),
    dueDate: normalizeDateOnly(item.dueDate || item.vencimento) || '',
    paidAt: normalizeDateOnly(item.paidAt || item.dataPagamento) || '',
    recurring: Boolean(item.recurring || item.recorrente),
    notes: String(item.notes || item.observacoes || ''),
    status: item.status || (item.paidAt ? 'pago' : 'pendente'),
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeReceivable(item, { index = 0 } = {}) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Conta a receber ${index + 1} inválida.`);
  }
  return {
    id: String(item.id || cryptoId()),
    description: String(item.description || item.descricao || ''),
    client: String(item.client || item.cliente || ''),
    amount: finiteNonNegative(item.amount ?? item.valor),
    issueDate: normalizeDateOnly(item.issueDate || item.dataEmissao) || new Date().toISOString().slice(0, 10),
    dueDate: normalizeDateOnly(item.dueDate || item.vencimento) || '',
    receivedAt: normalizeDateOnly(item.receivedAt || item.dataRecebimento) || '',
    invoiceNumber: String(item.invoiceNumber || item.numeroNota || ''),
    notes: String(item.notes || item.observacoes || ''),
    status: item.status || (item.receivedAt ? 'recebido' : 'aberto'),
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeAsset(item, { index = 0 } = {}) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`Ativo ${index + 1} inválido.`);
  }
  return {
    id: String(item.id || cryptoId()),
    name: String(item.name || item.nome || ''),
    category: String(item.category || item.categoria || 'Equipamento'),
    acquisitionDate: normalizeDateOnly(item.acquisitionDate || item.dataAquisicao) || '',
    acquisitionValue: finiteNonNegative(item.acquisitionValue ?? item.valorAquisicao),
    usefulLifeYears: Math.max(0, Number(item.usefulLifeYears ?? item.vidaUtil ?? 0) || 0),
    residualValue: finiteNonNegative(item.residualValue ?? item.valorResidual),
    active: item.active !== false,
    notes: String(item.notes || item.observacoes || ''),
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function normalizeMapValues(value, label) {
  if (value == null) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}: tipo inválido.`);
  }
  const output = {};

  for (const [key, raw] of Object.entries(value)) {
    if (!normalizeMonthKey(key)) {
      throw new Error(`${label}: competência inválida (${key}).`);
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
      throw new Error(`${label}: valor inválido em ${key}.`);
    }
    output[key] = raw;
  }

  return output;
}

function normalizeDASPaidMap(value) {
  if (value == null) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('DAS pago: tipo inválido.');
  }

  const output = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!normalizeMonthKey(key)) {
      throw new Error(`DAS pago: competência da guia inválida (${key}).`);
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`DAS pago: registro inválido em ${key}.`);
    }

    const principalPaidAmount = finiteNonNegative(
      raw.principalPaidAmount ?? raw.amount ?? 0,
    );
    const paid = raw.paid === true || raw.status === 'paid';
    const paymentDate = raw.paymentDate == null || raw.paymentDate === ''
      ? ''
      : normalizeDateOnly(raw.paymentDate);
    const paymentMonth = normalizeMonthKey(
      raw.paymentMonth || (paymentDate ? paymentDate.slice(0, 7) : ''),
    ) || '';
    const cppPartilha = Number(raw.cppPartilha);

    if (raw.paymentDate && !paymentDate) {
      throw new Error(`DAS pago: data de pagamento inválida em ${key}.`);
    }
    if (raw.paymentMonth && !normalizeMonthKey(raw.paymentMonth)) {
      throw new Error(`DAS pago: mês de pagamento inválido em ${key}.`);
    }
    if (paid && principalPaidAmount <= 0) {
      throw new Error(`DAS pago: informe o principal efetivamente pago em ${key}.`);
    }
    if (paid && !paymentMonth) {
      throw new Error(`DAS pago: mês de pagamento obrigatório em ${key}.`);
    }
    if (!Number.isFinite(cppPartilha) || cppPartilha < 0 || cppPartilha > 1) {
      throw new Error(`DAS pago: fração da CPP inválida em ${key}.`);
    }
    if (raw.anexo != null && !['III', 'V'].includes(raw.anexo)) {
      throw new Error(`DAS pago: Anexo inválido em ${key}.`);
    }

    output[key] = {
      principalPaidAmount,
      paid,
      status: paid ? 'paid' : 'pending',
      paymentDate,
      paymentMonth,
      cppPartilha,
      anexo: raw.anexo === 'III' || raw.anexo === 'V' ? raw.anexo : '',
      faixa: Number.isInteger(raw.faixa) && raw.faixa > 0 ? raw.faixa : null,
      aliquotaEfetiva: finiteNonNegative(raw.aliquotaEfetiva),
      source: typeof raw.source === 'string' ? raw.source.slice(0, 40) : 'manual-confirmation',
    };
  }

  return output;
}

/**
 * Valida e normaliza um backup inteiro antes de qualquer gravação.
 * Isso evita importação parcial e rejeita payloads excessivos/corrompidos.
 */
export function normalizeBackup(payload) {
  assertPlainObject(payload, 'Backup inválido.');
  assertNoUnknownKeys(payload, BACKUP_KEYS, 'Backup');

  if (typeof payload.version !== 'number' || !Number.isInteger(payload.version) || payload.version < 1) {
    throw new Error('Versão do backup inválida.');
  }
  if (payload.version > BACKUP_VERSION) {
    throw new Error('Este backup foi criado por uma versão mais nova do aplicativo.');
  }

  // Backups anteriores à versão 4 did not have the current schema/timestamp
  // envelope. They remain importable for backward compatibility, but every
  // current (v4) backup must carry the explicit schema and export timestamp.
  const isLegacyBackup = payload.version < BACKUP_VERSION;
  if (payload.schema !== 'contabilidade-pj-backup' && !isLegacyBackup) {
    throw new Error('Backup inválido: esquema incompatível.');
  }
  if (payload.schema != null && payload.schema !== 'contabilidade-pj-backup') {
    throw new Error('Backup inválido: esquema incompatível.');
  }

  const txData = payload.txs ?? payload.transactions;
  const favData = payload.favs ?? payload.favorites;
  if (!Array.isArray(txData)) throw new Error('Backup sem lista válida de lançamentos.');
  if (txData.length > 100000) throw new Error('Backup excede o limite de 100.000 lançamentos.');
  if (favData != null && !Array.isArray(favData)) throw new Error('Lista de favoritos inválida.');
  if (favData && favData.length > 10000) throw new Error('Backup excede o limite de favoritos.');

  const usedTxIds = new Set();
  const txs = txData.map((tx, index) => normalizeTransaction(tx, { index, imported: true, usedIds: usedTxIds }));
  const usedFavIds = new Set();
  const favs = (favData || []).map((fav, index) => normalizeFavorite(fav, { index, usedIds: usedFavIds }));

  const socioData = payload.socios ?? [];
  if (!Array.isArray(socioData)) throw new Error('Lista de sócios inválida.');
  if (socioData.length > 1000) throw new Error('Backup excede o limite de 1.000 sócios.');
  const usedSocioIds = new Set();
  const usedSocioCpfs = new Set();
  const socios = socioData.map((socio, index) => normalizeSocio(socio, {
    index,
    usedIds: usedSocioIds,
    usedCpfs: usedSocioCpfs,
  }));
  const empresa = normalizeEmpresa(payload.empresa ?? {});

  const pfDeductionData = payload.pfDeductions ?? [];
  if (!Array.isArray(pfDeductionData)) throw new Error('Despesas PF: lista inválida.');
  if (pfDeductionData.length > 10000) throw new Error('Backup excede o limite de 10.000 despesas PF.');
  const pfDeductionIds = new Set();
  const pfDeductions = pfDeductionData.map((item, index) => {
    const normalized = normalizePFDeduction(item, { index });
    if (pfDeductionIds.has(normalized.id)) throw new Error(`Despesa PF ${index + 1}: id duplicado.`);
    pfDeductionIds.add(normalized.id);
    return normalized;
  });

  if (payload.exportedAt == null && payload.at == null && !isLegacyBackup) {
    throw new Error('Backup sem timestamp de exportação.');
  }
  if (payload.exportedAt != null) validateIsoTimestamp(payload.exportedAt, 'Backup: exportedAt');
  if (payload.at != null) validateIsoTimestamp(payload.at, 'Backup: at');

  const pfOtherIncomeMap = payload.pfOtherIncomeMap ?? {};
  if (!pfOtherIncomeMap || typeof pfOtherIncomeMap !== 'object' || Array.isArray(pfOtherIncomeMap)) {
    throw new Error('Outros rendimentos PF: tipo inválido.');
  }
  const normalizedOther = {};
  for (const [key, raw] of Object.entries(pfOtherIncomeMap)) {
    if (!/^\d{4}$/.test(String(key))) throw new Error(`Outros rendimentos PF: ano inválido (${key}).`);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Outros rendimentos PF: registro inválido (${key}).`);
    const dependentesQuantidade = raw.dependentesQuantidade == null ? 0 : raw.dependentesQuantidade;
    if (!Number.isInteger(dependentesQuantidade) || dependentesQuantidade < 0 || dependentesQuantidade > 30) {
      throw new Error(`Outros rendimentos PF: quantidade de dependentes inválida (${key}).`);
    }
    normalizedOther[key] = {
      descricao: typeof raw.descricao === 'string' ? raw.descricao.slice(0, 200) : '',
      valor: finiteNonNegative(raw.valor),
      irrf: finiteNonNegative(raw.irrf),
      incluirBase: raw.incluirBase !== false,
      tributavel: raw.tributavel !== false,
      irrfExclusive: finiteNonNegative(raw.irrfExclusive),
      dependentesQuantidade,
    };
  }

  return {
    version: BACKUP_VERSION,
    schema: 'contabilidade-pj-backup',
    txs,
    favs,
    socios,
    empresa,
    plMap: normalizeMapValues(payload.plMap ?? payload.proLaboreMap ?? {}, 'Pró-labore'),
    plManual: normalizeMapValues(payload.plManual ?? {}, 'Pró-labore manual'),
    ctbMap: normalizeMapValues(payload.ctbMap ?? payload.contabMap ?? {}, 'Contabilidade'),
    irrfMap: normalizeMapValues(payload.irrfMap ?? {}, 'IRRF'),
    pfOtherIncomeMap: normalizedOther,
    pfDeductions,
    saldoMap: normalizeMapValues(payload.saldoMap ?? {}, 'Saldo dia 01'),
    dasPaidMap: normalizeDASPaidMap(payload.dasPaidMap ?? {}),
    exportedAt: payload.exportedAt ?? payload.at ?? null,
  };
}

// Legacy backups (v1–v11) have no PF deductions field. Their absence must
// preserve the current collection during restore; v12 [] is an explicit clear.
export function resolveBackupPFDeductions(payload, normalizedBackup, existing = []) {
  if (Object.prototype.hasOwnProperty.call(payload || {}, 'pfDeductions')) {
    return normalizedBackup.pfDeductions;
  }
  return Array.isArray(existing) ? existing : [];
}

export function validateBackup(payload) {
  normalizeBackup(payload);
  return true;
}
