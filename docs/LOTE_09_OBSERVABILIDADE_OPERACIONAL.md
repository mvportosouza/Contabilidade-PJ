# Lote 09 — Observabilidade operacional

**Data da auditoria:** 2026-12-10  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Vercel:** `contabilidade-pj` — plano Hobby  
**Supabase produção:** `qthvrxnldlttvyspnesc`  
**Supabase QA:** `iuthzochhxqhqawvymvu`  
**Escopo:** somente leitura e documentação. Nenhum código de aplicação, layout, dado, schema, migration, Edge Function, secret, variável, workflow ou configuração operacional foi alterado.

## 1. Resultado executivo

**Situação operacional observada: estável nas janelas consultadas.** Production e QA estavam `ACTIVE_HEALTHY` no Supabase. O deployment de produção mais recente estava `READY`; os workflows atuais de CI, E2E de produção e QA foram concluídos com sucesso.

Não foi identificada falha recente que justifique correção funcional. O objetivo deste lote é tornar o procedimento de revisão repetível, com baseline, limites de alerta e regras de retenção explícitos.

## 2. Baseline coletado em 2026-12-10

### GitHub Actions

Branch `main`, commit `f49fb8730254` (Lote 08):

| Workflow | Run | Resultado |
|---|---:|---|
| CI | 788 | `success` |
| E2E produção — somente leitura | 131 | `success` |
| Push on main / CodeQL | 49 | `success` |

Branch `qa`:

| Workflow | Run | Resultado |
|---|---:|---|
| E2E QA — conta isolada | 15 | `success` |
| CI | 782 | `success` |

Esses resultados comprovam os workflows listados e não substituem a análise de runtime nem a verificação de saúde dos serviços.

### Vercel

A Vercel confirmou que o projeto usa o plano **Hobby**. A retenção de runtime logs disponível nesse plano é de **1 hora**. Consultas de 24 horas para runtime logs foram recusadas pela plataforma; logo, o baseline de runtime abaixo usa uma janela de 50 minutos.

| Ambiente consultado | Janela | Registros agrupados por nível | Níveis de alerta |
|---|---|---:|---|
| Production | 50 min até 2026-12-10 11:12 UTC | 27 `info` | Nenhum `warning`, `error` ou `fatal` |
| Preview (QA) | 50 min até 2026-12-10 11:12 UTC | 42 `info` | Nenhum `warning`, `error` ou `fatal` |

Os registros individuais consultados estavam concentrados em `POST /api/observability`, evento `auth.event`, operações de sessão inicial e login. Não foram reproduzidos valores pessoais, payloads, tokens ou dados financeiros.

A consulta agregada de runtime errors para os últimos 7 dias retornou um cluster com **1 ocorrência** de `auth.operation_failed` / `sign_in`, último registro em **2026-12-07 09:45:55 UTC**. Não há registro de recorrência nas consultas recentes; manter como incidente histórico isolado, sem evidência de impacto atual.

A consulta de logs com janela de 24 horas foi recusada pelo limite do plano Hobby; não interpretar essa falha de consulta como ausência de eventos.

### Supabase

Os dois projetos retornaram `ACTIVE_HEALTHY` e as verificações de segurança, performance e health ficaram com status `complete`.

Contagem das fontes disponíveis na janela móvel de 24 horas da consulta (10/12/2026):

| Fonte | Produção | QA |
|---|---:|---:|
| auth_logs | 536 | 194 |
| edge_logs | 470 | 352 |
| auth_audit_logs | 251 | 75 |
| postgres_logs | 77 | 119 |
| supavisor_logs | 28 | — |
| pgbouncer_logs | 10 | 103 |
| postgrest_logs | 7 | 45 |
| realtime_logs | 1 | 10 |
| storage_logs | 1 | 5 |
| function_logs | — | 2 |
| function_edge_logs | — | 1 |

As contagens de fontes são volume de eventos, **não contagem de erros**. Esta execução não conseguiu extrair métricas de erro por severidade: o esquema retornado pela consulta unificada não expõe colunas genéricas `level` ou tabelas separadas `edge_logs`/`postgres_logs` no formato SQL convencional. Não usar esses erros de consulta como incidente do aplicativo. Para classificar severidade, utilizar o Logs Explorer do Supabase com o esquema específico de cada serviço.

Findings dos Advisors nos dois ambientes:
- `Leaked Password Protection Disabled`: warning aceito e excluído do escopo porque a conta Free não permite habilitá-lo.
- `RLS Enabled No Policy` em `private.edge_rate_limits`: informativo e intencional; não criar política para remover o aviso.
- Checks de performance e health: `complete`, sem finding retornado.

Os eventos do projeto QA devem permanecer separados dos de produção. Não somar contagens dos dois ambientes.

## 3. Indicadores e limiares operacionais

Os limites a seguir são **limiares operacionais propostos para triagem**, não alertas automáticos configurados. Não foi criado serviço de alertas nem integração paga neste lote.

| Indicador | Verde | Atenção | Incidente / ação |
|---|---|---|---|
| Deployment Production | `READY` | `BUILDING` / `QUEUED` dentro do tempo normal de build | `ERROR`, `CANCELED` inesperado ou produção sem deployment válido: investigar imediatamente |
| Vercel runtime | Sem `warning/error/fatal` na janela | 1 `warning` isolado sem impacto | Qualquer `fatal`; qualquer `error` em produção; ou 3+ ocorrências equivalentes em 15 min: investigar no mesmo momento |
| HTTP 5xx | 0 | 1 ocorrência isolada sem repetição | 2+ ocorrências em 5 min ou qualquer rota essencial indisponível: incidente |
| HTTP 429 | 0 ou bloqueios esperados | Aumento isolado | Repetição que impeça uso legítimo: investigar rate limit e origem |
| Auth / sessão | Login e restauração normais | 1 falha isolada | 3+ falhas equivalentes em 15 min ou usuário legítimo sem conseguir autenticar: incidente |
| PostgreSQL | Sem `FATAL`/`PANIC`; sem `ERROR` recorrente | 1 `ERROR` de metadados/objeto auxiliar, sem impacto | Qualquer `PANIC`; `FATAL` fora de reinicialização conhecida; ou 3+ `ERROR` equivalentes em 15 min: investigar |
| Sincronização `app_state` | Leituras/gravações esperadas concluídas | Uma falha transitória recuperada | 2+ falhas consecutivas ou divergência persistente entre estado local e remoto: incidente |
| Supabase project status | `ACTIVE_HEALTHY` | Estado transitório em manutenção anunciada | `INACTIVE`, indisponibilidade ou estado não saudável persistente: investigar |
| Workflows essenciais | `success` | Execução ainda em andamento | `failure` em CI/E2E requerido: bloquear release/merge correspondente |

**Regras para interpretação:**
- `401` de chamada sem sessão, `403` de tentativa de mutação não autorizada ou acesso direto à RPC protegida e `404` posterior à exclusão intencional de usuário de teste não são incidentes automaticamente.
- QA é ambiente de teste. O tráfego de E2E e os bloqueios esperados não devem contaminar a linha de base de produção.
- Uma ocorrência isolada deve ser correlacionada com deploy, rota, serviço e comportamento observável antes de classificar como defeito.
- Não registrar tokens, credenciais, endereço de e-mail, nome, identificador de usuário, request body, conteúdo financeiro ou mensagens brutas de exceção.

## 4. Retenção e custo

### Vercel Hobby
- Runtime logs: retenção disponível de **1 hora**.
- Procedimento: consultar imediatamente após cada deploy e após qualquer relato de erro. Para incidente, exportar/registrar apenas resumo sanitizado (timestamp, deployment, rota, nível, evento e contagem) enquanto a janela ainda está disponível.
- Não prometer histórico de 24 horas/7 dias no plano Hobby.
- A análise de runtime errors agregados é recurso distinto dos runtime logs; registrar explicitamente a janela efetiva retornada.

### Supabase Free
- Consultas unificadas pela ferramenta utilizada aceitam até **24 horas por execução**. Para períodos maiores, executar fatias sucessivas de no máximo 24 horas.
- A retenção efetiva dos logs depende do plano e da política vigente do Supabase. Confirmar no Dashboard do projeto antes de assumir período fixo; esta auditoria não obteve um valor verificável de retenção histórica efetiva para os dois projetos.
- Não configurar Log Drains externos: são cobrados separadamente por hora de ativação, volume de eventos e possível egress; não fazem parte desta rotina sem aprovação expressa de custo.
- Não criar retenção paralela em tabela da aplicação nem armazenar dados de usuários/contabilidade como solução de logging.

## 5. Rotina de revisão

### Após cada deploy em Production
1. Confirmar deployment Vercel em `READY` e branch/commit esperado.
2. Consultar runtime logs de Production dentro da janela de 1 hora; filtrar `warning`, `error` e `fatal`.
3. Consultar runtime error clusters para verificar recorrência; registrar o intervalo exato solicitado.
4. Confirmar o workflow CI e E2E Production read-only como `success`.
5. Confirmar Supabase produção como `ACTIVE_HEALTHY`.
6. Validar que a configuração de backend de Production continua apontando para o projeto Supabase de produção.
7. Registrar resultado no histórico de manutenção.

### Após execução de E2E QA
1. Confirmar execução na branch `qa` e projeto Supabase QA.
2. Consultar logs de Preview dentro da janela de 1 hora.
3. Classificar respostas 401/403/404 esperadas conforme o cenário de teste.
4. Não executar E2E com escrita em Production.
5. Confirmar que a configuração de Preview continua apontando exclusivamente para o projeto Supabase QA.

### Revisão semanal (15–20 minutos)
- Revisar separadamente Production e QA.
- Comparar contagem de `warning/error/fatal`, 5xx e falhas de autenticação com a semana anterior, quando houver evidência disponível.
- Consultar Supabase Logs Explorer para Edge/API, Auth e PostgreSQL, respeitando fatias de até 24 h.
- Anotar eventos novos, repetidos e descartados como esperados, com justificativa.
- Conferir falhas recentes de workflows e deployments.
- Atualizar a tabela de incidentes abaixo.

### Revisão mensal
- Confirmar `ACTIVE_HEALTHY` nos dois projetos Supabase.
- Consultar Advisors de segurança, performance e health.
- Rever deploys, branches e separação Production/Preview.
- Conferir se retenção, plano e limites de consulta permanecem os mesmos.
- Confirmar que não há Log Drain, monitor externo ou recurso pago ativado sem aprovação.

## 6. Registro de incidentes e achados

| Data UTC | Ambiente | Evento | Evidência | Classificação | Estado |
|---|---|---|---|---|---|
| 2026-12-07 09:45:55 | Production | `auth.operation_failed` / `sign_in` | 1 ocorrência em cluster agregado de runtime errors; sem recorrência na janela recente | Incidente histórico isolado | Monitorar |
| 2026-12-10 | Production | `Leaked Password Protection Disabled` | Advisor Supabase em Production | Restrição Free conhecida e aceita | Aceito / fora do escopo |
| 2026-12-10 | QA | `Leaked Password Protection Disabled` | Advisor Supabase em QA | Restrição Free conhecida e aceita | Aceito / fora do escopo |
| 2026-12-10 | Production e QA | RLS sem policy em `private.edge_rate_limits` | Advisor informativo em ambos | Configuração intencional de isolamento | Aceito |

Nenhum outro incidente de produção foi confirmado pelas evidências consultadas em 10/12/2026. O resultado significa “não observado na janela consultada”, não garantia de ausência de falhas.

## 7. Checklist operacional verificável

### Depois de cada deploy
- [ ] Deployment Production `READY`, no commit esperado.
- [ ] CI e E2E Production read-only `success`.
- [ ] Runtime logs consultados em até 1 hora.
- [ ] Nenhum `fatal`, `error` ou falha crítica sem triagem.
- [ ] Supabase Production `ACTIVE_HEALTHY`.
- [ ] Backend Production apontando para o Supabase Production.

### Depois de QA/E2E
- [ ] Workflow executado na branch `qa`.
- [ ] Preview apontando para o Supabase QA.
- [ ] Logs de Preview consultados em até 1 hora.
- [ ] Bloqueios 401/403/404 classificados conforme cenário.
- [ ] Nenhum teste de escrita executado em Production.

### Semanal
- [ ] Logs de Production e QA revisados separadamente.
- [ ] Erros PostgreSQL/Auth/Edge/API classificados.
- [ ] 5xx, 429 e falhas de sincronização revisados.
- [ ] Incidentes/achados atualizados com data, evidência e estado.

### Mensal
- [ ] Health e Advisors de ambos os projetos consultados.
- [ ] Retenção e plano confirmados no Dashboard.
- [ ] Variáveis e separação Production/Preview verificadas.
- [ ] Nenhum recurso pago de logs ativado inadvertidamente.

## 8. Conclusão do Lote 09

**Procedimento operacional documentado e verificável.** A infraestrutura estava saudável nas verificações; Production e Preview não apresentaram eventos Vercel de warning/error/fatal na janela de 50 minutos; workflows essenciais consultados estavam verdes. Há um incidente histórico isolado de autenticação em 07/12, sem recorrência recente.

A retenção é a principal limitação operacional: Vercel Hobby fornece 1 hora de runtime logs; a consulta Supabase utilizada limita cada consulta a 24 horas, mas a retenção histórica exata do Free deve ser confirmada no Dashboard. Não foi ativado Log Drain nem qualquer serviço pago.

**Nenhuma alteração de aplicação ou infraestrutura foi necessária.** Este lote é documental e de leitura; não altera layout, dados, schema, migrations, funções, segredos ou workflows.
