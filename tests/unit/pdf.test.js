import { describe, expect, it } from 'vitest'
import {
  generateAnnualReportPdf,
  generateMonthlyReportPdf,
} from '../../lib/pdf'

const empresa = {
  razaoSocial: 'Clinica Exemplo Odontologia Ltda',
  cnpj: '12.345.678/0001-90',
  inscricaoMunicipal: '123456',
  dataAbertura: '2020-05-14',
  endereco: 'Avenida Exemplo, 100, Centro, Aracaju/SE',
  cep: '49000-000',
  email: 'contato@exemplo.test',
  telefone: '(79) 3000-0000',
}

const socios = [
  { id: 'socio-1', nome: 'Pessoa Teste da Silva', cpf: '52998224725' },
]

async function getPdfText(blob) {
  expect(blob).toBeInstanceOf(Blob)
  expect(blob.type).toBe('application/pdf')
  return blob.text()
}

function expectCompanyIdentity(pdfText) {
  expect(pdfText).toContain('DADOS CADASTRAIS DA EMPRESA')
  expect(pdfText).toContain('Clinica Exemplo Odontologia Ltda')
  expect(pdfText).toContain('12.345.678/0001-90')
  expect(pdfText).toContain('123456')
  expect(pdfText).toContain('14/05/2020')
  expect(pdfText).toContain('Avenida Exemplo, 100, Centro, Aracaju/SE')
  expect(pdfText).toContain('49000-000')
  expect(pdfText).toContain('contato@exemplo.test')
  expect(pdfText).toContain('\\(79\\) 3000-0000')
  expect(pdfText).toContain('QUADRO SOCIETARIO')
  expect(pdfText).toContain('Pessoa Teste da Silva')
  expect(pdfText).toContain('529.982.247-25')
}

describe('relatorios PDF com identificacao institucional', () => {
  it('inclui os dados cadastrados da empresa e dos socios no relatorio mensal', async () => {
    const blob = await generateMonthlyReportPdf({
      year: 2026,
      month: 0,
      monthLabel: 'Janeiro',
      stats: {
        receitaTotal: 1000,
        despesaTotal: 250,
        resultado: 750,
        distribuicaoTotal: 100,
        ticketMedio: 1000,
        quantidadeReceitas: 1,
        quantidadeDespesas: 1,
        quantidadeDistribuicoes: 1,
      },
      taxes: { das: 60, inss: 55, irrf: 10, contabilidade: 130, proLabore: 500 },
      transactions: [],
      empresa,
      socios,
    })

    const pdfText = await getPdfText(blob)
    expect(pdfText).toContain('%PDF-1.4')
    expectCompanyIdentity(pdfText)
    expect(pdfText).toContain('RELATORIO MENSAL')
    expect(pdfText).toContain('Pagina 1 de 3')
    expect(pdfText).toContain('Pagina 3 de 3')
  })

  it('inclui os dados cadastrados da empresa e dos socios no relatorio anual', async () => {
    const blob = await generateAnnualReportPdf({
      year: 2026,
      rows: [],
      empresa,
      socios,
    })

    const pdfText = await getPdfText(blob)
    expect(pdfText).toContain('%PDF-1.4')
    expectCompanyIdentity(pdfText)
    expect(pdfText).toContain('RELATORIO ANUAL')
    expect(pdfText).toContain('Pagina 1 de 9')
    expect(pdfText).toContain('Pagina 9 de 9')
  })
})
