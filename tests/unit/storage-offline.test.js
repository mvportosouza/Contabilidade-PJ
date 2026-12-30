import { beforeEach, describe, expect, it, vi } from 'vitest'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const RPC_UPDATED_AT = '2026-08-21T12:00:00.000Z'

const { mockSupabase } = vi.hoisted(() => ({
  mockSupabase: {
    auth: {
      getSession: vi.fn(),
    },
    rpc: vi.fn(),
    from: vi.fn(),
  },
}))

vi.mock('../../lib/supabaseClient', () => ({
  supabase: mockSupabase,
}))

class MemoryStorage {
  constructor() {
    this.values = new Map()
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null
  }

  setItem(key, value) {
    this.values.set(String(key), String(value))
  }

  removeItem(key) {
    this.values.delete(String(key))
  }

  clear() {
    this.values.clear()
  }
}

function setupBrowserEnvironment() {
  const localStorage = new MemoryStorage()
  const listeners = new Map()

  globalThis.localStorage = localStorage

  globalThis.window = {
    localStorage,
    addEventListener(type, listener) {
      listeners.set(type, listener)
    },
    removeEventListener(type) {
      listeners.delete(type)
    },
    dispatchEvent() {
      return true
    },
  }

  globalThis.document = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
  }

  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type
      this.detail = init.detail
    }
  }

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false },
  })

  return localStorage
}

describe('persistência offline', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setupBrowserEnvironment()

    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } },
      error: null,
    })

    mockSupabase.rpc.mockResolvedValue({
      data: { status: 'saved', updated_at: RPC_UPDATED_AT },
      error: null,
    })
  })

  it('preserva alterações offline após simular fechamento e reabertura', async () => {
    const storage = await import('../../lib/storage')
    const txs = [
      {
        id: 'offline-1',
        tipo: 'receita',
        valor: 1250,
        data: '2026-08-21',
      },
    ]

    await storage.sSet('pj_tx2', txs)

    expect(mockSupabase.rpc).not.toHaveBeenCalled()
    expect(localStorage.getItem(`pj_app_state_sync_queue_v2_${USER_ID}`)).toBeTruthy()

    // Simula encerramento da página: o estado em memória desaparece,
    // mas localStorage permanece disponível na próxima abertura.
    await storage.clearStorageCache({ clearLocal: false })
    vi.resetModules()

    const reopenedStorage = await import('../../lib/storage')
    const restored = await reopenedStorage.sGet('pj_tx2')

    expect(restored).toEqual(txs)
    expect(reopenedStorage.getStorageStatus().state).toBe('offline')
  })

  it('sincroniza a fila quando a conexão volta', async () => {
    const storage = await import('../../lib/storage')
    const txs = [
      {
        id: 'offline-2',
        tipo: 'despesa',
        valor: 300,
        data: '2026-08-21',
        recebido: false,
        notaGerada: true,
        numeroNota: 'NF-QA-OFFLINE-02',
        dataEmissao: '2026-08-21',
        taxaISS: '2,00',
        informadoContab: true,
        municipioPrestacao: 'Aracaju/SE',
        cnae: '8630-5/04',
        codigoServico: '04.12.01',
        nbs: '1.2301.23.00',
        indOp: '030102',
        descontoAtivo: true,
        descontoTipo: 'percentual',
        descontoValor: '10,00',
        issMunicipal: true,
        descricaoServico: 'Registro fiscal sintético criado no teste offline',
      },
    ]

    await storage.sSet('pj_tx2', txs)
    expect(storage.getStorageStatus().state).toBe('offline')

    Object.defineProperty(globalThis.navigator, 'onLine', {
      configurable: true,
      value: true,
    })

    const synced = await storage.syncPendingChanges()

    expect(synced).toBe(true)
    expect(mockSupabase.rpc).toHaveBeenCalledTimes(1)
    expect(mockSupabase.rpc).toHaveBeenCalledWith('save_app_state', expect.objectContaining({
      p_state: expect.objectContaining({ pj_tx2: txs }),
      p_force: false,
    }))
    expect(localStorage.getItem(`pj_app_state_sync_queue_v2_${USER_ID}`)).toBeNull()
    expect(storage.getStorageStatus().state).toBe('synced')
    expect(JSON.parse(localStorage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).state.pj_tx2).toEqual(txs)
  })
})

describe('restore transacional', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setupBrowserEnvironment()
    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: true })
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } }, error: null,
    })
  })

  it('substitui o estado inteiro em uma única operação quando offline', async () => {
    // Seed the previous state with a successful cloud commit. The actual
    // restore below is performed offline and must therefore be local/queued.
    mockSupabase.rpc.mockResolvedValueOnce({
      data: { status: 'saved', updated_at: RPC_UPDATED_AT }, error: null,
    })
    const storage = await import('../../lib/storage')
    const original = {
      pj_tx2: [{ id: 'old', tipo: 'receita', valor: 10, data: '2026-08-30' }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {}, pj_pf_outros: {}, pj_das_paid: {}, pj_pf_despesas: [], pj_socios: [], pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
    }
    await storage.replaceState(original)

    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false })
    const next = {
      pj_tx2: [{ id: 'new', tipo: 'despesa', valor: 20, data: '2026-08-30' }],
      pj_favs2: [{ id: 'fav', tipo: 'despesa', nome: 'Fornecedor' }],
      pj_pf_despesas: [{ id: 'pf-restore', data: '2026-08-30', categoria: 'Despesas médicas', valor: 123 }],
      pj_pl: { '2026-08': 5000 }, pj_plm: {}, pj_ctb: {}, pj_irrf: {}, pj_pf_outros: {}, pj_das_paid: {}, pj_pf_despesas: [], pj_socios: [], pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
    }

    await storage.replaceState(next)
    expect(await storage.sGet('pj_tx2')).toEqual(next.pj_tx2)
    expect(await storage.sGet('pj_favs2')).toEqual(next.pj_favs2)
    expect(await storage.sGet('pj_pl')).toEqual(next.pj_pl)
    expect(await storage.sGet('pj_pf_despesas')).toEqual(next.pj_pf_despesas)
    expect(JSON.parse(localStorage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).state).toEqual(next)
  })

  it('preserva o estado anterior quando a gravação remota falha', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: { status: 'saved', updated_at: RPC_UPDATED_AT }, error: null,
    })
    const storage = await import('../../lib/storage')
    const original = {
      pj_tx2: [{ id: 'old', tipo: 'receita', valor: 10, data: '2026-08-30' }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {}, pj_pf_outros: {}, pj_das_paid: {}, pj_pf_despesas: [], pj_socios: [], pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
    }
    await storage.replaceState(original)

    mockSupabase.rpc.mockRejectedValueOnce(new Error('network'))
    const next = {
      pj_tx2: [{ id: 'new', tipo: 'despesa', valor: 20, data: '2026-08-30' }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {}, pj_pf_outros: {}, pj_das_paid: {}, pj_pf_despesas: [], pj_socios: [], pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
    }

    await expect(storage.replaceState(next)).rejects.toThrow(/restore|aplicar/i)
    expect(await storage.sGet('pj_tx2')).toEqual(original.pj_tx2)
    expect(JSON.parse(localStorage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).state).toEqual(original)
  })
})


describe('restore repetido', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    setupBrowserEnvironment()
    Object.defineProperty(globalThis.navigator, 'onLine', { configurable: true, value: false })
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: USER_ID } } }, error: null,
    })
  })

  it('é idempotente ao restaurar o mesmo estado novamente', async () => {
    const storage = await import('../../lib/storage')
    const state = {
      pj_tx2: [{ id: 'same', tipo: 'receita', valor: 100, data: '2026-08-30' }],
      pj_favs2: [], pj_pl: {}, pj_plm: {}, pj_ctb: {}, pj_irrf: {}, pj_pf_outros: {}, pj_das_paid: {}, pj_pf_despesas: [], pj_socios: [], pj_empresa: { cnpj: '', inscricaoMunicipal: '', razaoSocial: '', dataAbertura: '', endereco: '', cep: '', email: '', telefone: '' },
    }
    await storage.replaceState(state)
    await storage.replaceState(state)
    expect(await storage.sGet('pj_tx2')).toEqual(state.pj_tx2)
    expect(JSON.parse(localStorage.getItem(`pj_app_state_cache_v3_${USER_ID}`)).state).toEqual(state)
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

})
