import { describe, expect, it } from 'vitest'
import {
  createUnscopedLegacyArchivePayload,
  inspectUnscopedLegacyStorage,
  UNSCOPED_LEGACY_KEYS,
} from '../../lib/localLegacyArchive'

class MemoryStorage {
  constructor(values = {}) { this.values = new Map(Object.entries(values)) }
  getItem(key) { return this.values.has(key) ? this.values.get(key) : null }
  setItem(key, value) { this.values.set(String(key), String(value)) }
  removeItem(key) { this.values.delete(String(key)) }
}

describe('revisão e arquivo das cópias legadas sem userId', () => {
  it('inspeciona somente metadados e nunca retorna valores financeiros', () => {
    const sensitiveRaw = JSON.stringify([{ id: 'legacy-1', nome: 'Cliente confidencial', valor: 1234.56 }])
    const storage = new MemoryStorage({ pj_tx2: sensitiveRaw, pj_empresa: '{invalid' })

    const report = inspectUnscopedLegacyStorage(storage)

    expect(report.items).toHaveLength(2)
    expect(report.items[0]).toMatchObject({
      key: 'pj_tx2',
      label: 'Lançamentos',
      status: 'found',
      format: 'Lista',
      itemCount: 1,
      validJson: true,
    })
    expect(report.items[1]).toMatchObject({
      key: 'pj_empresa',
      format: 'JSON inválido',
      validJson: false,
    })
    expect(JSON.stringify(report)).not.toContain('Cliente confidencial')
    expect(JSON.stringify(report)).not.toContain('1234.56')
    expect(report.items.every(item => !Object.prototype.hasOwnProperty.call(item, 'value'))).toBe(true)
  })

  it('reconhece quando nenhuma chave conhecida existe', () => {
    expect(inspectUnscopedLegacyStorage(new MemoryStorage()).items).toEqual([])
  })

  it('preserva literalmente as cópias conhecidas no arquivo e não altera a origem', () => {
    const values = {
      pj_tx2: '[{"id":"a","valor":10}]',
      pj_empresa: '{"razaoSocial":"Empresa antiga"}',
      pj_irrf: '{invalid',
    }
    const storage = new MemoryStorage(values)
    const archive = createUnscopedLegacyArchivePayload(storage, '2026-12-30T12:00:00.000Z')

    expect(archive).toMatchObject({
      version: 1,
      schema: 'contabilidade-pj-legacy-storage-archive',
      exportedAt: '2026-12-30T12:00:00.000Z',
    })
    expect(archive.items).toEqual([
      { key: 'pj_tx2', value: values.pj_tx2 },
      { key: 'pj_irrf', value: values.pj_irrf },
      { key: 'pj_empresa', value: values.pj_empresa },
    ].sort((a, b) => UNSCOPED_LEGACY_KEYS.indexOf(a.key) - UNSCOPED_LEGACY_KEYS.indexOf(b.key)))
    for (const [key, value] of Object.entries(values)) expect(storage.getItem(key)).toBe(value)
  })

  it('não gera arquivo vazio e não altera nada quando uma leitura falha', () => {
    expect(() => createUnscopedLegacyArchivePayload(new MemoryStorage())).toThrow(/nenhuma cópia antiga/i)
    const storage = {
      getItem(key) {
        if (key === 'pj_tx2') throw new Error('blocked')
        return null
      },
    }
    expect(() => createUnscopedLegacyArchivePayload(storage)).toThrow(/pj_tx2/i)
  })
})
