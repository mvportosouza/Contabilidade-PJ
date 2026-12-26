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
    expect(pdfText).toContain('Pagina 1 de 11')
    expect(pdfText).toContain('Pagina 11 de 11')
  })

  it('apresenta os quatro trimestres em tabela antes dos graficos e nao inventa indicadores ausentes', async () => {
    const monthLabels = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const rows = monthLabels.map((mesLabel, mesIndex) => ({
      mesLabel,
      mesIndex,
      ativo: true,
      receita: (mesIndex + 1) * 1000,
      despesa: (mesIndex + 1) * 100,
      despesaExcetoDAS: (mesIndex + 1) * 80,
      despesaOperacional: (mesIndex + 1) * 80,
      despesasPorCategoria: {
        Aluguel: (mesIndex + 1) * 30,
        Materiais: (mesIndex + 1) * 50,
      },
      proLaboreDRE: 200,
      despesaDRE: (mesIndex + 1) * 80 + 200,
      resultadoDRE: (mesIndex + 1) * 1000 - 50 - (mesIndex + 1) * 80 - 200,
      pl: 200,
      das: 50,
      inss: 22,
      irrf: 10,
      distribuicao: 25,
      lucro: (mesIndex + 1) * 900,
      margem: 90,
      impostos: 82,
      mediaReceitaAcumulada: (mesIndex + 1) * 1000,
      isMelhor: false,
      isPior: false,
    }));

    const blob = await generateAnnualReportPdf({ year: 2026, rows, empresa, socios });
    const pdfText = await getPdfText(blob);

    const searchablePdfText = pdfText.replace(/\\([()])/g, '$1');
    const tableIndex = searchablePdfText.indexOf('DRE GERENCIAL TRIMESTRAL');
    const chartsIndex = searchablePdfText.indexOf('Graficos 1-2');
    expect(tableIndex).toBeGreaterThan(-1);
    expect(chartsIndex).toBeGreaterThan(tableIndex);

    const chartTitles = ["Receita total","Despesas totais","Custos operacionais","Composicao dos custos operacionais","Custos operacionais / Receita (%)","Margem gerencial (%)","Carga tributaria estimada / Receita (%)","Lucro liquido","Impostos pagos","Pro-labore","INSS","IRRF PF","Distribuicao de lucros","Margem liquida","Receita media mensal","Evolucao mes a mes"];
    const chartTitleIndexes = chartTitles.map(title => searchablePdfText.indexOf(title, chartsIndex));
    expect(chartTitleIndexes.every(index => index > chartsIndex)).toBe(true);
    expect(chartTitleIndexes).toEqual([...chartTitleIndexes].sort((a, b) => a - b));
    expect(pdfText).toContain('Custos operacionais');
    expect(pdfText).toContain('Composicao dos custos operacionais');
    expect(searchablePdfText).toContain('Custos operacionais / Receita (%)');
    expect(searchablePdfText).toContain('Margem gerencial (%)');
    expect(searchablePdfText).toContain('Carga tributaria estimada / Receita (%)');
    expect(pdfText).not.toContain('Melhor resultado mensal');
    expect(pdfText).not.toContain('Pior resultado mensal');
    expect(pdfText).toContain('1 TRI \\(JAN-MAR\\)');
    expect(pdfText).toContain('2 TRI \\(ABR-JUN\\)');
    expect(pdfText).toContain('3 TRI \\(JUL-SET\\)');
    expect(pdfText).toContain('4 TRI \\(OUT-DEZ\\)');
    expect(pdfText).toContain('TOTAL ANO');
    expect(pdfText).toContain('R$6.000,00');
    expect(pdfText).toContain('R$78.000,00');
    expect(pdfText).toContain('R$4.770,00');
    expect(pdfText).toContain('Resultado gerencial apos DAS e despesas');
    expect(pdfText).toContain('\\(-\\) Pro-labore \\(despesa\\)');
    expect(pdfText).toContain('\\(-\\) Aluguel');
    expect(pdfText).toContain('\\(-\\) Materiais');
    expect(pdfText).toContain('R$480,00');
    expect(pdfText).toContain('R$600,00');
    expect(pdfText).toContain('R$2.400,00');
    expect(pdfText).toContain('R$68.760,00');
    expect(pdfText).toContain('INSS e IRRF PF sao informativos');
    expect(pdfText).toContain('EBITDA');
    expect(pdfText).toContain('EBIT');
    expect(pdfText).toContain('Lucro liquido contabil');
    expect(pdfText).toContain('Emprestimos e financiamentos');
    expect(pdfText).toContain('N/D');
    expect(pdfText).toContain('Resultado dos lancamentos \\(receita - despesas\\)');
    expect(pdfText).toContain('Pagina 2 de 11');
    expect(pdfText).toContain('Pagina 11 de 11');
  });

})
