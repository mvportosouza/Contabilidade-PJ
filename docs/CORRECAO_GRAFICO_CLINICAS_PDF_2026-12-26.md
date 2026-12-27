# Correção do gráfico mensal de clínicas no PDF

Data: 26/12/2026

## Problema identificado

O relatório mensal limitava o gráfico `Receita por Clínica` às nove maiores combinações de clínica e especialidade. A tela do aplicativo, por sua vez, agrupa os lançamentos em Endodontia, Ortodontia e Outros e apresenta as clínicas de cada grupo. O limite do PDF podia ocultar parte das clínicas.

## Correção

- O PDF passa a reproduzir os grupos de especialidade usados na tela mensal.
- Cada clínica é exibida com valor e participação sobre a receita total do mês.
- O gráfico é dividido em páginas de continuação quando há mais de doze clínicas, sem descartar registros.
- O detalhamento dos lançamentos continua depois do gráfico; quando a paginação do gráfico é necessária, o detalhamento começa em página própria.

## Preservações

- Nenhum cálculo financeiro, tributário ou dado armazenado foi alterado.
- Nenhum componente, estilo ou layout da interface do aplicativo foi modificado.
- Os gráficos anual, Receita por Especialidade e Receitas vs Despesas permanecem com a mesma lógica.
- Nenhuma dependência foi adicionada e nenhuma configuração Supabase/Vercel foi alterada.

## Validação

Foi acrescentado teste unitário com treze clínicas distribuídas entre os três grupos, verificando a presença de todas as clínicas e a paginação do PDF. O resultado de CI será acompanhado na Pull Request.