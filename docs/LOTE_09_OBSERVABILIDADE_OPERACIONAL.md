# Lote 09 — Observabilidade operacional

**Data da revisão:** 2026-12-10  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Vercel:** `contabilidade-pj` — plano Hobby  
**Supabase produção:** `qthvrxnldlttvyspnesc`  
**Supabase QA:** `iuthzochhxqhqawvymvu`  
**Escopo:** somente leitura e documentação operacional. Nenhuma alteração de aplicação, dados, schema, migrations, políticas RLS, Edge Functions, variáveis, secrets, workflows ou configuração de retenção foi realizada.

## 1. Resumo executivo

A infraestrutura está operacional nos checks consultados. Production e QA possuem projetos Supabase distintos e devem continuar sendo analisados separadamente. O projeto Vercel é compartilhado entre Production e Preview; a separação das duas fontes de backend é feita pelas variáveis por ambiente e foi documentada anteriormente.

A auditoria encontrou:
- Deployment de produção mais recente em estado `READY`, branch `main`, associado ao commit `f49fb8730254b568469cda164f74ed65111fda37`.
- Consulta Vercel de erros agrupados em 7 dias retornou um grupo: `auth.operation_failed`, operação `sign_in`, uma ocorrência reportada, última em 2026-12-07 09:45:55Z, rota `/api/observability`.
- Logs de runtime Vercel nos últimos 30 minutos (2026-12-10) retornaram eventos de autenticação em Production e Preview, sem registro de nível `error` ou `fatal` nesse recorte. Os eventos eram `SIGNED_IN` e `INITIAL_SESSION`.
- O primeiro pedido de logs Vercel com janela de 1 hora falhou por limite de retenção do plano Hobby; a resposta do serviço informa retenção de runtime logs de 1 hora e recomendou janela menor. As consultas de 30 minutos retornaram dados.
- Supabase Production e QA estão `ACTIVE_HEALTHY`. Os checks de security, performance e health retornaram `complete` nos dois projetos.
- O único finding Supabase warning retornado em ambos os ambientes foi `Leaked Password Protection Disabled`, previamente aceito/documentado como indisponível no plano Free. Não é tratado como incidente neste lote.
- Os logs Supabase confirmam atividade nas fontes Auth, Auth Audit, Edge/REST, PostgreSQL, Supavisor/PgBouncer, PostgREST e serviços auxiliares.
- Foi observado no PostgreSQL de produção um erro isolado `column "data" does not exist` em 2026-12-10 10:46:01Z, além de uma conexão encerrada pelo cliente (`Connection reset by peer`) e checkpoints normais. A mensagem isolada de coluna ausente deve ser monitorada; a amostra não comprova falha funcional nem permite atribuir a origem sem correlação adicional.
- A leitura de 7 dias não identificou outro grupo de erro runtime além do evento de autenticação acima. A consulta de logs não substitui alertas em tempo real.

## 2. Inventário e separação de ambientes

| Camada | Production | QA / Preview |
|---|---|---|
| Vercel | Projeto `contabilidade-pj`, domínio de produção | Mesmo projeto Vercel, deployments Preview |
| Branch principal | `main` | `qa` ou branches de PR |
| Supabase | `qthvrxnldlttvyspnesc` | `iuthzochhxqhqawvymvu` |
| Uso permitido dos testes | E2E somente leitura | Testes sintéticos isolados, conforme workflows autorizados |
| Tratamento de logs | Incidentes e impacto real de usuário | Separado; falhas esperadas de isolamento/teste não são incidentes de produção |

Nunca somar métricas de QA com Production. Não executar E2E com escrita em Production. Antes de investigar logs de Preview, identificar o deployment/branch de origem e confirmar que usa o projeto Supabase QA.

## 3. Baseline operacional de 2026-12-10

### Vercel

| Indicador | Estado observado | Interpretação |
|---|---|---|
| Último deployment de Production | `READY` | Saudável no nível de deployment |
| Runtime errors agrupados — 7 dias | 1 grupo / 1 ocorrência reportada | Falha isolada de autenticação em 07/12 |
| Runtime logs Production — 30 min | Eventos `SIGNED_IN` e `INITIAL_SESSION` | Sem erro/fatal retornado nesse recorte |
| Runtime logs Preview — 30 min | Eventos `SIGNED_IN` e `INITIAL_SESSION` | Sem erro/fatal retornado nesse recorte |
| Retenção runtime logs | Hobby: aproximadamente 1 hora | Consultar imediatamente após deploy/incidente |
| Trace retention | Não verificada neste lote | Não presumir retenção maior do que a indicada no plano |

Observação: o evento `auth.operation_failed` deve permanecer no histórico de acompanhamento. Uma única ocorrência não caracteriza indisponibilidade. Reabrir investigação se houver recorrência, crescimento ou confirmação de impacto a usuários legítimos.

### Supabase

| Indicador | Production | QA |
|---|---:|---:|
| Estado do projeto | `ACTIVE_HEALTHY` | `ACTIVE_HEALTHY` |
| Auth logs | 536 | 194 |
| Auth audit logs | 251 | 75 |
| Edge logs | 470 | 352 |
| PostgreSQL logs | 77 | 119 |
| Supavisor logs | 28 | — |
| PgBouncer logs | 10 | 103 |
| PostgREST logs | 7 | 45 |
| Realtime logs | 1 | 10 |
| Storage logs | 1 | 5 |
| Function logs | — | 2 |
| Function edge logs | — | 1 |
| Findings warning | Leaked Password Protection Disabled | Leaked Password Protection Disabled |

Os totais acima são contagens retornadas pela consulta ao stream unificado, não contadores de disponibilidade ou erro. Não devem ser comparados como taxas sem normalização por volume e janela idêntica. Os checks de Advisors foram concluídos; não foram retornados outros warnings na consulta com severidade mínima `warning`.

### Incidentes / achados registrados

| ID | Data/hora UTC | Ambiente | Severidade operacional | Estado |
|---|---|---|---|---|
| OBS-2026-001 | 2026-12-07 09:45:55Z | Vercel / Auth | Baixa — isolado | Monitorar recorrência de `auth.operation_failed` em `sign_in` |
| OBS-2026-002 | 2026-12-10 10:46:01Z | Supabase Production / PostgreSQL | Baixa — origem não correlacionada | Monitorar repetição de `column "data" does not exist`; não há evidência suficiente para declarar impacto |
| OBS-2026-003 | Recorrente conforme plano | Vercel Hobby | Limitação operacional | Retenção de runtime logs limitada a aproximadamente 1 hora; aceitar e consultar tempestivamente |
| OBS-2026-004 | Atual | Supabase Production e QA | Aviso aceito | Leaked Password Protection Disabled — limitação Free já documentada; não alterar |

Não foram criados incidentes por:
- eventos normais `SIGNED_IN` / `INITIAL_SESSION`;
- `401` de chamadas sem autenticação ou tentativas diretas a RPC/tabela que deve permanecer bloqueada;
- `403` esperado de testes de menor privilégio;
- `404` após exclusão esperada de usuário sintético;
- `Connection reset by peer` isolado sem impacto correlacionado;
- checkpoints normais do PostgreSQL.

## 4. Indicadores e limiares operacionais

Os limiares abaixo são critérios operacionais iniciais, não SLO medidos nem alertas automáticos já instalados. Como não há série histórica suficiente para percentis, iniciar com limites absolutos e revisar após quatro semanas de registros consistentes.

| Indicador | Atenção | Crítico / ação imediata |
|---|---|---|
| HTTP 5xx em rotas de aplicação | 1 ocorrência: verificar contexto e deployment | 3+ em 5 min, ou qualquer falha contínua de rota essencial: incidente |
| Falha de login/renovação em usuário legítimo | 2 falhas correlacionadas em 10 min | 5 falhas em 10 min ou confirmação de bloqueio de acesso |
| Falha de sincronização `app_state` / `save_app_state` | 1 falha: correlacionar operação e status | 2+ falhas consecutivas no mesmo usuário/fluxo ou perda confirmada de sincronização |
| PostgreSQL `ERROR` | Evento novo ligado a tabela/função da aplicação: investigar | Repetição ≥3 em 15 min ou qualquer `FATAL`/`PANIC` com indisponibilidade |
| HTTP 429 | Crescimento acima do padrão ou usuário legítimo afetado | Bloqueio amplo de usuários legítimos ou persistência após janela de rate limit |
| HTTP 401/403 | Só investigar se inesperado em fluxo legítimo | Falha sistêmica de autorização ou acesso indevido confirmado |
| Edge Function `delete-account` | Falha isolada: revisar sanitização/status | Falha repetida ou exclusão inconsistente; pausar operações de exclusão até triagem |
| Deployment Vercel | Build/deploy não concluído em 10 min após execução | Estado `ERROR`, rollback inesperado ou Production indisponível |
| Projeto Supabase | Estado fora de `ACTIVE_HEALTHY` | Estado inativo/indisponível ou falha persistente de conexão |
| Retenção dos logs | Consulta indisponível ou janela menor que o esperado | Perda da janela necessária para investigar um incidente ativo; registrar limitação e preservar evidência disponível |

### Regras de classificação

- **P0 — Crítico:** indisponibilidade ampla, perda/corrupção de dados financeiros, exposição de dados ou bypass de autorização. Acionar imediatamente e preservar evidências.
- **P1 — Alto:** fluxo essencial indisponível para usuários legítimos, falha persistente de autenticação/sincronização ou Edge Function crítica sem alternativa segura.
- **P2 — Moderado:** erros intermitentes com contorno, sem perda confirmada de dados.
- **P3 — Baixo:** ocorrência isolada, ruído operacional ou aviso conhecido sem impacto.

## 5. Rotina de revisão

### Após cada deploy de Production — obrigatório

1. Confirmar Vercel deployment `READY` e commit/branch corretos.
2. Consultar imediatamente os runtime errors agrupados e os logs Production dos últimos 30 minutos, filtrando `error` e `fatal`.
3. Confirmar que não há regressão de autenticação, carregamento, gravação ou sincronização.
4. Confirmar resultado do E2E Production somente leitura.
5. Consultar logs Supabase Production: `edge_logs`, `auth_logs` e `postgres_logs`; verificar `5xx`, falhas de Auth e operações de persistência.
6. Confirmar que o deployment Preview/QA continua apontando ao Supabase QA, sem mistura de ambientes.
7. Registrar o resultado no histórico de release ou incidente.

### Revisão semanal — 15 a 20 minutos

1. Revisar Vercel Production e Preview separadamente dentro da janela ainda retida.
2. Revisar contagem e amostras Supabase de Auth, Edge/REST e PostgreSQL em Production e QA separadamente.
3. Comparar os achados novos com a semana anterior; não comparar contagens de janelas diferentes.
4. Examinar recorrência de `auth.operation_failed`, `database.*_failed`, respostas 5xx/429 e erros PostgreSQL.
5. Revisar resultados de GitHub Actions e deployments Vercel.
6. Atualizar a tabela de incidentes e marcar cada achado como resolvido, monitorado ou aceito.

### Revisão mensal

1. Confirmar `ACTIVE_HEALTHY` nos dois projetos Supabase.
2. Executar leitura dos checks de segurança, performance e health nos dois ambientes.
3. Confirmar deployments, domínios e variáveis de Production/Preview.
4. Verificar migrations apenas por leitura; reconciliar com o ledger, sem reescrever histórico.
5. Confirmar Edge Functions e configuração de JWT conforme baseline de segurança.
6. Reavaliar retenção de logs, limites de plano e se a janela atual é suficiente para o risco operacional.
7. Revisar limiares após quatro semanas e atualizar este documento por PR.

## 6. Retenção, preservação e privacidade

### Retenção efetivamente confirmada

- **Vercel Hobby runtime logs:** aproximadamente 1 hora segundo resposta da API durante esta auditoria. Revisões semanais não recuperam eventos Vercel expirados; a verificação deve acontecer após deploy e quando houver relato de falha.
- **Supabase unified logs:** consulta utilizada aceita janela máxima de 24 horas por execução. Isso é limite da consulta; a retenção histórica contratual do plano não foi confirmada neste lote.
- **GitHub Actions:** os resultados de workflow são consultáveis no histórico do repositório. A duração exata da retenção dos artifacts não foi auditada neste lote.
- **Retenção externa:** não foi configurado drain de logs, bucket, endpoint de terceiros ou cópia histórica. Não afirmar que exista backup/arquivo centralizado de logs.

### Procedimento de preservação de evidência

Ao detectar P0/P1 ou um P2 recorrente:
1. Anotar data/hora em UTC, ambiente, deployment ID, rota, categoria, operação, código/status e request ID quando disponível.
2. Exportar/registrar a amostra de logs antes do fim da janela de retenção.
3. Não copiar tokens, senhas, e-mails, nomes, dados financeiros, user IDs, request bodies ou payloads de aplicação para o relatório.
4. Preservar apenas mensagens sanitizadas e metadados mínimos.
5. Relacionar cada incidente ao commit e ao deployment afetado.
6. Registrar causa provável, impacto confirmado, mitigação, resolução e evidência de validação.

O logger da aplicação e o endpoint `/api/observability` foram revisados: o payload aceita lista restrita de campos e o transporte é fire-and-forget; os logs não devem conter dados pessoais, credenciais ou estado financeiro. Novos eventos devem continuar passando pelo logger centralizado.

## 7. Checklist operacional verificável

### Pós-deploy

- [ ] Deployment de Production está `READY`.
- [ ] Commit, branch e deployment ID registrados.
- [ ] Runtime errors agrupados consultados.
- [ ] Runtime logs Production consultados em janela de até 30 minutos.
- [ ] E2E Production somente leitura aprovado.
- [ ] Supabase Production `ACTIVE_HEALTHY`.
- [ ] Logs Supabase Production revisados.
- [ ] Nenhum erro novo de persistência/sincronização sem triagem.
- [ ] Preview/QA permanece isolado do banco Production.

### Semanal

- [ ] Production e QA revisados separadamente.
- [ ] Janelas e horários das consultas registrados em UTC.
- [ ] Eventos Auth, Edge/REST e PostgreSQL comparados com baseline.
- [ ] Erros repetidos classificados segundo os limiares.
- [ ] Incidentes atualizados com evidências sanitizadas.
- [ ] Limitação de retenção Vercel considerada na interpretação.

### Mensal

- [ ] Estado dos projetos Supabase conferido.
- [ ] Checks de security/performance/health concluídos.
- [ ] Migrations e Edge Functions verificadas somente por leitura.
- [ ] Variáveis e destinos de backend Production/Preview revisados.
- [ ] Retenção e necessidades de preservação reavaliadas.
- [ ] Documento revisado e atualizado por PR.

## 8. Limitações e ações não executadas

1. Não foram configurados alertas automáticos nem notificações externas; os limiares deste documento são critérios de triagem humana.
2. Não foi criado Vercel Drain porque isso exigiria um destino externo e poderia introduzir custo/infraestrutura desnecessária.
3. Não foi alterada retenção, plano ou configuração dos serviços.
4. A API Vercel não permitiu a janela inicial de 1 hora e foi usada janela de 30 minutos. Eventos fora da retenção Hobby podem não estar mais disponíveis.
5. A leitura Supabase de contagens por fonte não representa taxa de erro. A consulta tentou usar campos inexistentes em duas tentativas, descartadas; somente resultados válidos foram considerados.
6. A amostra do erro PostgreSQL `column "data" does not exist` não identifica por si só a chamada que o originou. Se voltar a ocorrer, correlacionar com logs Edge/REST e horário.
7. O alerta Leaked Password Protection Disabled permanece como limitação conhecida do plano Free, não corrigida.

## 9. Critério de saída do Lote 09

| Critério | Resultado |
|---|---|
| Logs Production e QA analisados separadamente | Atendido |
| Baseline atual documentado | Atendido |
| Incidentes e achados classificados | Atendido |
| Indicadores e limiares definidos | Atendido como procedimento manual |
| Rotina diária pós-deploy, semanal e mensal definida | Atendido |
| Retenção e limitações registradas | Atendido |
| Checklist operacional verificável | Atendido |
| Alertas automáticos / retenção externa | Fora do escopo, não configurados |

**Conclusão:** o procedimento operacional está documentado e verificável. O Lote 09 não exige alteração de código, layout, dados, banco, secrets, variáveis ou workflows. A lacuna remanescente é operacional: retenção curta no Vercel Hobby e ausência de alertas/armazenamento externo, aceitas neste lote e claramente registradas.
