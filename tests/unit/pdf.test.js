import { describe, expect, it } from 'vitest'
import {
  generateAnnualReportPdf,
  generateMonthlyReportPdf,
  generateTransactionsReportPdf,
} from '../../lib/pdf'
import { filterLaunchTransactions } from '../../lib/transactionFilters'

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

  it('inclui todas as clinicas no grafico mensal e pagina quando ultrapassa doze', async () => {
    const transactions = Array.from({ length: 13 }, (_, index) => ({
      id: `clinic-${index + 1}`,
      tipo: 'receita',
      valor: (index + 1) * 100,
      nome: `Clinica ${index + 1}`,
      especialidade: index % 3 === 0 ? 'Endodontia' : index % 3 === 1 ? 'Ortodontia' : '',
      data: `2026-01-${String(index + 1).padStart(2, '0')}`,
    }));
    const receitaTotal = transactions.reduce((sum, transaction) => sum + transaction.valor, 0);
    const blob = await generateMonthlyReportPdf({
      year: 2026,
      month: 0,
      monthLabel: 'Janeiro',
      stats: { receitaTotal, despesaTotal: 0, resultado: receitaTotal },
      transactions,
      empresa,
      socios,
    });

    const pdfText = await getPdfText(blob);
    const searchablePdfText = pdfText.replace(/\\([()])/g, '$1');
    const chartStart = searchablePdfText.indexOf('(Receita por Clinica) Tj');
    const transactionDetailStart = searchablePdfText.indexOf('(DETALHAMENTO DOS LANCAMENTOS) Tj');
    expect(chartStart).toBeGreaterThan(-1);
    expect(transactionDetailStart).toBeGreaterThan(chartStart);
    const clinicChartText = searchablePdfText.slice(chartStart, transactionDetailStart);
    for (let index = 1; index <= 13; index += 1) {
      expect(clinicChartText).toContain(`(Clinica ${index}) Tj`);
    }
    expect(clinicChartText).toContain('(Endodontia) Tj');
    expect(clinicChartText).toContain('(Ortodontia) Tj');
    expect(clinicChartText).toContain('(Outros) Tj');
    expect(pdfText).toContain('Pagina 4 de 5');
    expect(pdfText).toContain('Pagina 5 de 5');
  });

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

    // Os gráficos anuais têm 12 meses; os rótulos compactos precisam preservar
    // valores individuais que não coincidem com os marcadores do eixo Y.
    const revenueChartText = searchablePdfText.slice(chartTitleIndexes[0], chartTitleIndexes[1]);
    expect(revenueChartText).toContain('(R$2.0k) Tj');
    expect(revenueChartText).toContain('(R$10.0k) Tj');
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


  it('gera relatorio completo com dados da clinica, especialidade, dente, pagamento e nota fiscal', async () => {
    const blob = await generateTransactionsReportPdf({
      transactions: [
        {
          id: 'older',
          tipo: 'receita',
          valor: 180,
          nome: 'Clinica Antiga',
          especialidade: 'Endodontia',
          dente: '36',
          data: '2026-01-05',
          notaGerada: true,
          numeroNota: 'NF-2026-001',
          dataEmissao: '2026-01-06',
        },
        {
          id: 'newest',
          tipo: 'receita',
          valor: 1488,
          nome: 'Odonto House',
          especialidade: 'Ortodontia',
          dente: '16',
          data: '2026-12-24',
          notaGerada: true,
          numeroNota: 'NF-2026-063',
          dataEmissao: '2026-12-25',
        },
        {
          id: 'expense',
          tipo: 'despesa',
          valor: 168.50,
          nome: 'Conta Bancária',
          categoria: 'Conta Bancária',
          descricao: 'Cesta conta Bradesco',
          data: '2026-12-25',
        },
        {
          id: 'pending',
          tipo: 'receita',
          valor: 350,
          nome: 'Clinica NF Pendente',
          especialidade: 'Endodontia',
          data: '2026-12-23',
          notaGerada: false,
        },
      ],
      empresa,
      socios,
    });

    const pdfText = await getPdfText(blob);
    expect(pdfText).toContain('RELATORIO COMPLETO DE LANCAMENTOS');
    expect(pdfText).toContain('Nome da clinica:');
    expect(pdfText).not.toContain('/ lancamento');
    expect(pdfText).toContain('Especialidade: Ortodontia');
    expect(pdfText).toContain('Unidade dentaria: Dente 16');
    expect(pdfText).toContain('Data pagamento: 24/12/2026');
    expect(pdfText).toContain('Numero NF: NF-2026-063');
    expect(pdfText).toContain('Emissao: 25/12/2026');
    expect(pdfText).toContain('Conta Bancaria');
    expect(pdfText).toContain('Descricao: Cesta conta Bradesco');
    expect(pdfText).toContain('Numero NF: Pendente');
    expect(pdfText).toContain('Clinica Antiga');
    expect(pdfText.indexOf('Conta Bancaria')).toBeLessThan(pdfText.indexOf('Odonto House'));
    expect(pdfText.indexOf('Odonto House')).toBeLessThan(pdfText.indexOf('Clinica NF Pendente'));
    expect(pdfText.indexOf('Clinica NF Pendente')).toBeLessThan(pdfText.indexOf('Clinica Antiga'));
    expectCompanyIdentity(pdfText);
  });

  it('mantem todos os lancamentos no PDF quando o relatorio precisa de varias paginas', async () => {
    const transactions = Array.from({ length: 32 }, (_, index) => ({
      id: `transaction-${index + 1}`,
      tipo: 'receita',
      valor: 100 + index,
      nome: `Clinica Registro ${String(index + 1).padStart(2, '0')}`,
      especialidade: index % 2 === 0 ? 'Endodontia' : 'Ortodontia',
      dente: String(11 + index),
      data: `2026-12-${String(26 - (index % 26)).padStart(2, '0')}`,
      notaGerada: true,
      numeroNota: `NF-2026-${String(index + 1).padStart(3, '0')}`,
      dataEmissao: '2026-12-27',
    }));

    const blob = await generateTransactionsReportPdf({ transactions, empresa, socios });
    const pdfText = await getPdfText(blob);
    expect(pdfText).toContain('TOTAL DE LANCAMENTOS: 32');
    expect(pdfText).toContain('Clinica Registro 01');
    expect(pdfText).toContain('Clinica Registro 32');
    expect(pdfText).toContain('Pagina 1 de ');
    expect(pdfText).toMatch(/Pagina 2 de \d+/);
  });



  it('gera somente os lancamentos recebidos apos a aplicacao dos filtros da tela', async () => {
    const allTransactions = [
      {
        id: 'filtered-only',
        tipo: 'receita',
        valor: 300,
        nome: 'Clinica Selecionada',
        especialidade: 'Endodontia',
        data: '2026-12-26',
        numeroNota: 'NF-FILTRO-01',
        notaGerada: true,
        dataEmissao: '2026-12-27',
      },
      {
        id: 'outside-filter',
        tipo: 'receita',
        valor: 470,
        nome: 'Clinica Fora do Filtro',
        especialidade: 'Ortodontia',
        data: '2026-11-15',
        numeroNota: 'NF-FILTRO-02',
        notaGerada: true,
        dataEmissao: '2026-11-16',
      },
    ];
    const search = 'Clinica Selecionada';
    const selectedTransactions = filterLaunchTransactions(allTransactions, {
      period: 'todos',
      kind: 'todos',
      search,
      month: 11,
      year: 2026,
    });

    const blob = await generateTransactionsReportPdf({ transactions: selectedTransactions, empresa, socios });
    const pdfText = await getPdfText(blob);

    expect(pdfText).toContain('TOTAL DE LANCAMENTOS: 1');
    expect(pdfText).toContain('Clinica Selecionada');
    expect(pdfText).toContain('NF-FILTRO-01');
    expect(pdfText).not.toContain('Clinica Fora do Filtro');
  });




  it('integra filtros de período, tipo e pesquisa ao conteúdo efetivo do PDF', async () => {
    const allTransactions = [
      {
        id: 'alpha-dec',
        tipo: 'receita',
        valor: 300,
        nome: 'Clínica Alpha',
        especialidade: 'Endodontia',
        data: '2026-12-26',
        notaGerada: true,
        numeroNota: 'NF-ALPHA-DEC',
        dataEmissao: '2026-12-27',
      },
      {
        id: 'beta-dec',
        tipo: 'receita',
        valor: 470,
        nome: 'Clínica Beta',
        especialidade: 'Ortodontia',
        data: '2026-12-20',
        notaGerada: true,
        numeroNota: 'NF-BETA-DEC',
        dataEmissao: '2026-12-21',
      },
      {
        id: 'bank-dec',
        tipo: 'despesa',
        valor: 168.50,
        nome: 'Conta Bancária',
        categoria: 'Conta Bancária',
        descricao: 'Cesta conta Bradesco',
        data: '2026-12-19',
      },
      {
        id: 'alpha-nov',
        tipo: 'receita',
        valor: 180,
        nome: 'Clínica Alpha Unidade 2',
        especialidade: 'Endodontia',
        data: '2026-11-25',
        notaGerada: true,
        numeroNota: 'NF-ALPHA-NOV',
        dataEmissao: '2026-11-26',
      },
      {
        id: 'alpha-2025',
        tipo: 'receita',
        valor: 220,
        nome: 'Clínica Alpha 2025',
        especialidade: 'Ortodontia',
        data: '2025-12-10',
        notaGerada: true,
        numeroNota: 'NF-ALPHA-2025',
        dataEmissao: '2025-12-11',
      },
    ];

    const decemberReceipts = filterLaunchTransactions(allTransactions, {
      period: 'mes',
      kind: 'receita',
      search: 'Clínica Alpha',
      month: 11,
      year: 2026,
    });
    expect(decemberReceipts.map(item => item.id)).toEqual(['alpha-dec']);

    const decemberPdf = await generateTransactionsReportPdf({
      transactions: decemberReceipts,
      empresa,
      socios,
    });
    const decemberText = await getPdfText(decemberPdf);
    expect(decemberText).toContain('TOTAL DE LANCAMENTOS: 1');
    expect(decemberText).toContain('Clinica Alpha');
    expect(decemberText).toContain('NF-ALPHA-DEC');
    expect(decemberText).not.toContain('NF-BETA-DEC');
    expect(decemberText).not.toContain('NF-ALPHA-NOV');
    expect(decemberText).not.toContain('Cesta conta Bradesco');

    const allAlphaHistory = filterLaunchTransactions(allTransactions, {
      period: 'todos',
      kind: 'todos',
      search: 'Alpha',
      month: 11,
      year: 2026,
    });
    const historyPdf = await generateTransactionsReportPdf({
      transactions: allAlphaHistory,
      empresa,
      socios,
    });
    const historyText = await getPdfText(historyPdf);
    expect(historyText).toContain('TOTAL DE LANCAMENTOS: 3');
    expect(historyText).toContain('NF-ALPHA-DEC');
    expect(historyText).toContain('NF-ALPHA-NOV');
    expect(historyText).toContain('NF-ALPHA-2025');
    expect(historyText).not.toContain('NF-BETA-DEC');

    const annualExpenses = filterLaunchTransactions(allTransactions, {
      period: 'ano',
      kind: 'despesa',
      search: 'Conta Bancária',
      month: 11,
      year: 2026,
    });
    const expensePdf = await generateTransactionsReportPdf({
      transactions: annualExpenses,
      empresa,
      socios,
    });
    const expenseText = await getPdfText(expensePdf);
    expect(expenseText).toContain('TOTAL DE LANCAMENTOS: 1');
    expect(expenseText).toContain('Conta Bancaria');
    expect(expenseText).toContain('Cesta conta Bradesco');
    expect(expenseText).not.toContain('NF-ALPHA-DEC');
  });

})
