# Monitoramento oficial das tabelas do IRPF

**Status:** rotina recorrente ativa por documentação; revisão inicial em 31/12/2026.
**Escopo:** tabelas mensais e anuais do IRPF, reduções, deduções e parâmetros legais usados pelo Planejamento PF do Contabilidade-PJ.
**Regra:** a ausência de publicação futura é `MONITORADO / AGUARDANDO PUBLICAÇÃO OFICIAL`, não falha de auditoria nem autorização para projetar usando tabela de outro ano como se fosse vigente.

## 1. Objetivo

Manter as regras de IRPF versionadas por ano-calendário e exercício, verificar periodicamente as publicações oficiais e atualizar o motor fiscal somente quando existir fundamento normativo/publicação oficial aplicável.

A conferência deve observar a data da publicação, a data de início da vigência, o ano-calendário a que os rendimentos pertencem e o exercício da declaração. Não confundir ano-calendário com exercício.

## 2. Fotografia oficial consultada em 31/12/2026

| Assunto | Situação confirmada | Tratamento no aplicativo |
|---|---|---|
| Tabelas mensais de incidência e redução exibidas pela Receita | Página oficial «Tributação de 2026», com vigência mensal a partir de janeiro de 2026 | Usar somente para períodos cobertos pela vigência legal; não presumir automaticamente que rege todo 2027 sem verificar nova norma |
| Tabela anual do exercício 2027 | Publicada para rendimentos do ano-calendário 2026 | Identificar explicitamente como `exercício 2027 / ano-calendário 2026` |
| Tabela anual para rendimentos do ano-calendário 2027 | Não consta como página de tributação de 2027 no índice oficial consultado em 31/12/2026 | Marcar como `AGUARDANDO PUBLICAÇÃO OFICIAL`; não apresentar a tabela anual de 2026 como se fosse a de 2027 |
| Redutor mensal até R$ 5.000 e decrescente até R$ 7.350 | Incluído na página de Tributação de 2026 conforme Lei nº 15.270/2025 | Versionar como regra vigente do período legal correspondente; conferir qualquer alteração posterior |
| Redutor anual até R$ 60.000 e decrescente até R$ 88.200 | Publicado para exercício 2027 / ano-calendário 2026 | Não transportar automaticamente para o exercício 2028 / ano-calendário 2027 |

### Valores anuais atualmente publicados para o exercício 2027 / ano-calendário 2026

- Limite de isenção da tabela anual: R$ 29.145,60.
- Faixas e deduções: 7,5% / R$ 2.185,92; 15% / R$ 4.729,91; 22,5% / R$ 8.105,85; 27,5% / R$ 10.904,66.
- Dedução anual por dependente: R$ 2.275,08.
- Limite anual individual de instrução: R$ 3.561,50.
- Limite anual do desconto simplificado: R$ 17.640,00.
- Redutor anual: até R$ 60.000; redução decrescente até R$ 88.200, conforme a fórmula publicada pela Receita.

Esses valores pertencem ao exercício 2027 / ano-calendário 2026. Eles não constituem tabela anual para os rendimentos recebidos em 2027.

## 3. Fontes oficiais obrigatórias

Consultar nesta ordem e registrar URL, título, data de publicação/atualização e trecho normativo aplicável:

1. Índice de tabelas IRPF da Receita Federal: https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas
2. Página «Tributação de 2026»: https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
3. Normas da Receita Federal (Instruções Normativas e anexos): https://normas.receita.fazenda.gov.br/
4. Diário Oficial da União / Imprensa Nacional: https://www.in.gov.br/
5. Lei nº 15.270/2025 e alterações posteriores publicadas no Portal da Legislação: https://www.planalto.gov.br/ccivil_03/

Notícias, blogs, simuladores de terceiros e manchetes podem servir como pista, mas não são fonte suficiente para alterar constantes fiscais.

## 4. Itens a verificar em cada rodada

- Tabela progressiva mensal: faixas, alíquotas, parcelas a deduzir e data inicial de vigência.
- Redução mensal/isenção adicional: limites, fórmula, teto do desconto e data de início.
- Dedução mensal por dependente e desconto simplificado mensal.
- Parcela isenta para maiores de 65 anos, quando aplicável.
- Tabela anual progressiva: faixas, alíquotas, deduções e ano-calendário/exercício coberto.
- Redução anual: faixas de renda, fórmula, limites e início de vigência.
- Dedução anual por dependente, limite individual de instrução e desconto simplificado anual.
- Regras de PLR, RRA, carnê-leão e outras tabelas específicas que o aplicativo efetivamente utilize.
- Regra de imposto mínimo para altas rendas (IRPFM): limites, base, alíquotas, deduções/exclusões e período de apuração.
- Eventual regulamentação, retificação, revogação, transição ou decisão judicial que altere a aplicação temporal.

## 5. Procedimento de atualização do aplicativo

1. Confirmar a publicação em fonte oficial e identificar o ato normativo que fundamenta cada valor.
2. Registrar ano-calendário, exercício, período de vigência, data de publicação e eventuais regras de transição.
3. Comparar os valores oficiais com as constantes/tabelas versionadas no motor fiscal.
4. Se houver mudança aplicável, preparar PR específica com parâmetros versionados por período, testes de fronteira das faixas e testes de regressão para exercícios anteriores.
5. Incluir nos testes casos imediatamente abaixo, no limite e imediatamente acima de cada faixa e redutor; testar dependente, desconto simplificado e múltiplas fontes de renda quando aplicável.
6. Executar CI, build, cobertura e E2E read-only de Preview. Não alterar Production automaticamente durante a conferência.
7. Integrar e publicar somente depois dos checks verdes e revisão do impacto sobre períodos anteriores.
8. Registrar a evidência normativa e a PR no histórico desta página.

Se não houver publicação nova, registrar `MONITORADO / SEM ALTERAÇÃO`, com data e fontes consultadas. Não abrir issue/PR apenas porque a tabela do ano-calendário futuro ainda não foi publicada.

## 6. Rotina recorrente

Existe uma automação mensal chamada **Monitorar tabelas IRPF**, programada para a primeira segunda-feira de cada mês às 08:00 (America/Maceio). Ela consulta as fontes oficiais, compara as tabelas vigentes e notifica somente quando encontrar publicação ou alteração oficial material.

A automação é somente de monitoramento: não edita arquivos, não altera constantes, não faz deploy e não modifica dados fiscais automaticamente. Uma mudança encontrada gera um relatório com fonte, vigência, parâmetros afetados e recomendação de PR.

## 7. Classificação para auditorias

| Estado | Significado | Classificação |
|---|---|---|
| Publicado e implementado | Fonte oficial vigente e motor/testes alinhados | `CONFORME` |
| Publicado, PR em andamento | Mudança oficial identificada e correção versionada em revisão | `EM IMPLEMENTAÇÃO`, com PR e prazo definidos |
| Ainda não publicado | Nenhum parâmetro oficial aplicável foi publicado para o ano futuro | `MONITORADO / AGUARDANDO PUBLICAÇÃO OFICIAL`, não pendência |
| Fonte ambígua ou vigência incerta | Há atos conflitantes, transição ou regulamentação incompleta | `ANÁLISE NORMATIVA`, não presumir regra |

Não classificar a ausência de uma tabela anual futura como defeito do software enquanto a Receita ainda não tiver publicado os parâmetros aplicáveis. Quando publicar, a atualização deixa de ser opcional e passa a ser uma correção fiscal com rastreabilidade.

## 8. Histórico de verificações

| Data | Fonte consultada | Resultado |
|---|---|---|
| 31/12/2026 | Índice de tabelas RFB; Tributação de 2026; IN RFB nº 2.299/2025; normas e legislação oficial | Tabela mensal de 2026 e tabela anual do exercício 2027 / ano-calendário 2026 identificadas. O índice consultado não apresenta página de Tributação de 2027; manter monitoramento mensal para rendimentos do ano-calendário 2027 / exercício 2028. |

## 9. Referências desta revisão inicial

- Receita Federal, Tabelas do Imposto de Renda: https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas
- Receita Federal, Tributação de 2026: https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
- Receita Federal, «O que é exercício e ano-calendário?»: https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/perguntas-frequentes/imposto-de-renda/dirpf/declaracao/exercicio
- IN RFB nº 2.299, de 17 de dezembro de 2025 (DOU): https://www.in.gov.br/web/dou/-/instrucao-normativa-rfb-n-2.299-de-17-de-dezembro-de-2025-676155274
- Supabase Security (referência apenas para o item de criptografia cloud): https://supabase.com/security

**Diretriz permanente:** usar somente parâmetros oficiais, preservar o histórico de vigência e não converter uma publicação futura ausente em pendência de auditoria.