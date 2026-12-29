# Lote 12 — Observabilidade operacional verificável

**Data da auditoria:** 2026-12-11  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Vercel:** `contabilidade-pj` — plano Hobby  
**Supabase Production:** `qthvrxnldlttvyspnesc`  
**Supabase QA:** `iuthzochhxqhqawvymvu`  
**Escopo:** documentação operacional e consultas somente leitura. Nenhuma alteração de aplicação, layout, dados, banco, schema, migrations, policies, Edge Functions, secrets, variáveis, workflows, alertas de plataforma ou retenção foi executada.

## 1. Resultado executivo

O Lote 12 transforma o runbook anterior em procedimento reproduzível, baseado nos campos e fontes efetivamente retornados pelas APIs em 2026-12-11.

- Os projetos Supabase Production e QA estão `ACTIVE_HEALTHY`, ambos em `us-east-2`; versões PostgreSQL 17.6.1.155 e 17.12.0.002, respectivamente.
- Os checks Supabase security, performance e health concluíram com status `complete` nos dois projetos. O único finding warning retornado continua sendo `auth_leaked_password_protection`, limitação conhecida do plano Free, expressamente fora das ações deste lote.
- Production e Preview utilizam o mesmo projeto Vercel. A separação do backend é feita por ambiente; Production usa Supabase Production e Preview/QA deve usar Supabase QA. Não misturar métricas entre ambientes.
- Os deployments mais recentes consultados em 2026-12-11 estão `READY`: deployment `dpl_GV2MZZaJeNUppgo9uFiXwfnjs1VM` (branch Dependabot, Preview) e deployment de Production `dpl_9wprNmwoc8SuAnadjsonwrc3Dn2W` (branch `main`, commit `65d8e19cf4df3ffa2ce3491916edd52ab3917521`). Há também Preview `dpl_EckZAAxWtR7cJTc6MrLRH6FVsUwA` do branch `qa`, `READY`.
- Os workflows `Supabase Migration Governance`, `CI` e `E2E produção — somente leitura` associados ao SHA de Production concluíram com `success`.
- As consultas Vercel de runtime logs com janela de 30 minutos e filtros error/fatal/warning não retornaram registros em Production nem Preview na hora da auditoria.
- A consulta Vercel de runtime errors agrupados em 7 dias retornou um grupo: evento `auth.operation_failed`, operação `sign_in`, uma ocorrência, última em 2026-12-07 09:45:55Z, rota `/api/observability`. Permanecer monitorado, sem evidência de indisponibilidade.
- O Vercel Hobby limita runtime logs a aproximadamente 1 hora, segundo resposta da API. Consultas de 24 horas foram rejeitadas; a consulta de 30 minutos é válida. A retenção efetiva impede análise retroativa ilimitada.
- Nos logs Supabase, as fontes reais diferem entre Production e QA e são listadas adiante. Edge/REST retornou somente HTTP 200 na amostra da janela padrão da consulta; PostgreSQL retornou um erro isolado `42703` em cada ambiente, associado a consulta administrativa/MCP que tenta acessar a coluna inexistente `data` em `public.app_state`, não sendo evidência de falha do app.
- Auth Production registrou warnings de depreciação das configurações `GOTRUE_JWT_ADMIN_GROUP_NAME` e `GOTRUE_JWT_DEFAULT_GROUP_NAME`. São avisos operacionais para revisão de configuração futura, não falhas de login observadas. QA não retornou esses warnings na amostra.
- Builds recentes continuam `READY`, mas o build de Production registrou warnings de peer dependency: ESLint 10.16.0 conflita com a faixa declarada pelos plugins usados por `eslint-config-next@16.5.1`. Também registrou `npm warn Unknown env config "cache-dir"`. Não foram alteradas dependências no Lote 12.

## 2. Inventário dos serviços e ambientes

| Serviço | Production | QA / Preview |
|---|---|---|
| Vercel project | `contabilidade-pj` | Mesmo projeto Vercel, deployments Preview |
| Vercel project ID | `prj_Ad8U70MGWom8WeAgAoeusT4Ls0QS` | Idêntico |
| Vercel team ID | `team_vmdjDVhTsylK48M23DpbJ8pi` | Idêntico |
| Branch típica | `main` | `qa` / branches de PR |
| Supabase project ref | `qthvrxnldlttvyspnesc` | `iuthzochhxqhqawvymvu` |
| Região Supabase | `us-east-2` | `us-east-2` |
| Uso dos testes | E2E somente leitura | Testes sintéticos isolados autorizados |

Antes de investigar Preview, verificar branch/deployment e confirmar o backend QA. Não executar testes com escrita em Production. Não agregar logs de Production e QA em um único número.

## 3. Consultas Supabase corretas e schema real de logs

A API expõe uma tabela unificada chamada `logs`. O campo `source` identifica o serviço e os campos específicos ficam em `log_attributes['<key>']`. Os campos são sensíveis ao tipo de fonte; não presumir que uma coluna top-level `log_level` exista.

### Descoberta das fontes

Executar separadamente em cada projeto:

```sql
select distinct source
from logs
order by source;
```

**Fontes observadas em Production (2026-12-11):**
- `auth_audit_logs`
- `auth_logs`
- `edge_logs`
- `postgres_logs`
- `supavisor_logs`

**Fontes observadas em QA (2026-12-11):**
- `auth_audit_logs`
- `auth_logs`
- `edge_logs`
- `pgbouncer_logs`
- `postgres_logs`

As fontes podem variar por serviço/plano/ambiente. Reexecutar a descoberta antes de adicionar filtros para fontes não listadas.

### Contagem por fonte e janela

```sql
select
  source,
  count() as events,
  min(timestamp) as first_event,
  max(timestamp) as last_event
from logs
group by source
order by events desc;
```

Importante: o resultado é volume de eventos no intervalo disponibilizado pela plataforma; não equivale a disponibilidade, taxa de falha ou total histórico. As APIs de consulta de logs limitam uma execução a 24 horas; para intervalos maiores, dividir em fatias de até 24 horas e registrar os limites exatos.

### Edge / REST — respostas HTTP

```sql
select
  log_attributes['response.status_code'] as status,
  count() as total
from logs
where source = 'edge_logs'
group by status
order by total desc;
```

Para filtrar falhas HTTP:

```sql
select
  timestamp,
  log_attributes['response.status_code'] as status,
  log_attributes['request.method'] as method,
  log_attributes['request.path'] as path,
  log_attributes['request_id'] as request_id
from logs
where source = 'edge_logs'
  and toInt32OrZero(log_attributes['response.status_code']) >= 400
order by timestamp desc
limit 100;
```

Campos observados na fonte Edge: `response.status_code`, `request.method`, `request.path`, `request.url`, `request_id`, `trace_id`, `response.origin_time`, `response.headers.x_envoy_upstream_service_time`, `request.headers.user_agent`, `request.cf.country`, `request.cf.region`, `request.cf.city`, além de metadados de gateway e autenticação. Não selecionar nem exportar headers de autenticação, JWT, apikey, IP, user IDs ou payloads para relatórios.

### PostgreSQL — severity e SQLSTATE

```sql
select
  log_attributes['parsed.error_severity'] as severity,
  log_attributes['parsed.sql_state_code'] as sqlstate,
  count() as total
from logs
where source = 'postgres_logs'
group by severity, sqlstate
order by total desc;
```

Para erro e severidade crítica:

```sql
select
  timestamp,
  log_attributes['parsed.error_severity'] as severity,
  log_attributes['parsed.sql_state_code'] as sqlstate,
  log_attributes['parsed.error_message'] as message
from logs
where source = 'postgres_logs'
  and log_attributes['parsed.error_severity'] in ('ERROR', 'FATAL', 'PANIC')
order by timestamp desc
limit 100;
```

Campos observados: `parsed.error_severity`, `parsed.sql_state_code`, `parsed.process_id`, `parsed.session_id`, `parsed.query_id`, `parsed.transaction_id`, `parsed.timestamp`, `parsed.backend_type`. A mensagem pode estar vazia em registros estruturados; a chave `parsed.query` pode incluir SQL enviado por ferramentas/administração e comentários com metadados identificáveis. Não copiar o texto de query para evidência externa sem sanitização. Para investigação, correlacionar temporalmente com Edge/REST e restringir o resultado a campos mínimos.

### Auth — nível e mensagem

```sql
select
  log_attributes['level'] as level,
  log_attributes['msg'] as msg,
  count() as total
from logs
where source = 'auth_logs'
group by level, msg
order by total desc
limit 50;
```

Campos observados: `level`, `msg`, `status`, `error`, `path`, `component`, `method`, `duration` (variam conforme evento). Para filtrar nível:

```sql
select timestamp,
       log_attributes['level'] as level,
       log_attributes['msg'] as msg,
       log_attributes['status'] as status
from logs
where source = 'auth_logs'
  and log_attributes['level'] in ('warning', 'error', 'fatal')
order by timestamp desc
limit 100;
```

### Auth Audit

```sql
select timestamp, log_attributes
from logs
where source = 'auth_audit_logs'
order by timestamp desc
limit 50;
```

Usar a fonte para eventos de auditoria de Auth; revisar os atributos disponíveis antes de projetar filtros por ação/evento. Evitar listar payloads completos em relatórios.

### Pooler

Production:

```sql
select timestamp, log_attributes
from logs
where source = 'supavisor_logs'
order by timestamp desc
limit 50;
```

QA:

```sql
select timestamp, log_attributes
from logs
where source = 'pgbouncer_logs'
order by timestamp desc
limit 50;
```

Não consultar `function_edge_logs` como fonte garantida neste momento: não apareceu na descoberta atual dos dois ambientes. Não usar `log_level` como coluna top-level: a consulta de validação demonstrou que esse campo não existe.

## 4. Baseline Supabase real — 2026-12-11

Os dados abaixo correspondem às consultas executadas na auditoria. A API de logs retornou a janela padrão disponível (até 24 horas); não representam necessariamente o mesmo volume de horas úteis para Production e QA.

| Indicador | Production | QA |
|---|---:|---:|
| Projeto | `ACTIVE_HEALTHY` | `ACTIVE_HEALTHY` |
| PostgreSQL | 17.6.1.155 | 17.12.0.002 |
| Auth logs | 148 | 104 |
| Auth audit logs | 67 | 52 |
| Edge logs | 128 | 117 |
| PostgreSQL logs | 42 | 34 |
| Supavisor logs | 9 | — |
| PgBouncer logs | — | 72 |
| Edge HTTP statuses amostrados | 128 × HTTP 200 | 117 × HTTP 200 |
| PostgreSQL `ERROR` amostrados | 1 | 1 |
| Auth warning | 12 avisos de depreciação (6 por cada setting) | Nenhum nos grupos retornados |
| Security/performance/health checks | `complete` / `complete` / `complete` | `complete` / `complete` / `complete` |

### Interpretação e incidentes

| Ref. | Evidência | Classificação | Tratamento |
|---|---|---|---|
| OBS-2026-001 | Vercel Runtime Errors: `auth.operation_failed`, `sign_in`, count=1, última ocorrência 2026-12-07 09:45:55Z, rota `/api/observability` | P3 — isolado | Monitorar recorrência e correlação com usuário legítimo; não caracteriza indisponibilidade |
| OBS-2026-002 | PostgreSQL ERROR SQLSTATE `42703` em Production 2026-12-10 10:46:01.632Z e QA 10:45:59.898Z. Query administrativa/MCP consultou `data->'transactions'` em `public.app_state`, coluna que não existe no schema atual | P3 — ferramenta de auditoria incompatível | Corrigir futuras consultas de auditoria para o schema atual; não há evidência de falha de gravação do app |
| OBS-2026-003 | Auth Production: warnings GoTrue para `GOTRUE_JWT_ADMIN_GROUP_NAME` e `GOTRUE_JWT_DEFAULT_GROUP_NAME`, seis eventos por configuração | P3 — depreciação | Programar revisão da origem/configuração quando conveniente; não alterar configuração sem validar suporte e impacto |
| OBS-2026-004 | Leaked Password Protection Disabled nos dois projetos | Aceito — plano Free | Excluir das ações, conforme decisão operacional já registrada |
| OBS-2026-005 | Edge/REST só HTTP 200 na amostra consultada | Informativo | Sem falhas HTTP 4xx/5xx nesta amostra; manter consulta pós-deploy |

A query SQLSTATE 42703 contém comentário `source: POST /mcp`, indicando origem de ferramenta de inspeção. Não tratar como incidente da aplicação sem evidência correlacionada.

## 5. Vercel — revisão de deployments, runtime e build warnings

### Deployments observados

| Deployment | Ambiente / branch | Estado | Evidência |
|---|---|---|---|
| `dpl_GV2MZZaJeNUppgo9uFiXwfnjs1VM` | Preview / dependabot `vite-8.4.2` | `READY` | Build terminou e deployment publicado |
| `dpl_EckZAAxWtR7cJTc6MrLRH6FVsUwA` | Preview / `qa` | `READY` | Build terminou e deployment publicado |
| `dpl_9wprNmwoc8SuAnadjsonwrc3Dn2W` | Production / `main`, SHA `65d8e19cf4df3ffa2ce3491916edd52ab3917521` | `READY` | Build e deploy concluídos |
| `dpl_8i3tc3T23JGWJPD5ygus8UJ5kvV1` | Production / `main`, 2026-11-26 | `ERROR` | Falha histórica isolada, commit `Delete lib/nfseServer.js`; não é deployment atual |

Os eventos detalhados dos builds recentes mostraram compilação e publicação concluídas. No build associado ao SHA Production documentado, foram registrados:
- `npm warn ERESOLVE overriding peer dependency`;
- `eslint@10.16.0` em conflito com a faixa aceita pelos plugins `eslint-plugin-react@7.37.5`, `eslint-plugin-jsx-a11y@6.10.2` e `eslint-plugin-import@2.32.0` usados por `eslint-config-next@16.5.1`;
- `npm warn Unknown env config "cache-dir"`.

Esses warnings não impediram a conclusão do build. O deployment mais recente do dia também terminou com `READY`. Não fazer alterações de pacote ou configuração dentro deste lote: abrir correção isolada posteriormente, mantendo o escopo e os testes.

### Runtime

Consultas com `get_runtime_logs`:
- Production, últimos 30 minutos, níveis `error`, `fatal`, `warning`: nenhum registro retornado.
- Preview, últimos 30 minutos, mesmos níveis: nenhum registro retornado.

Consulta de erros agrupados:
- Janela de sete dias: um único grupo de erro `auth.operation_failed`, `sign_in`, uma ocorrência, última em 2026-12-07 09:45:55Z.
- Esta consulta agregada pode reter dados por mais tempo que runtime logs individuais; não presumir que são a mesma janela/retention.

### Retenção Vercel

A API informa que o plano Hobby mantém runtime logs por aproximadamente **1 hora**. A consulta inicial de 24h foi rejeitada pela API e não pode ser interpretada como “zero erros”. A consulta válida de 30 minutos retornou nenhum log de nível warning/error/fatal. Logo:
- consultar logs imediatamente após deploy ou relato de problema;
- usar janelas curtas, por exemplo `since: "30m"`;
- para retrospectiva superior à retenção, não afirmar que logs estão disponíveis;
- não existe drain, destino externo ou arquivo centralizado confirmado nesta auditoria.

## 6. Alertas, limiares e responsáveis

Os limites abaixo são regras de triagem humana. **Não são alertas automáticos configurados.** Responsável primário: proprietário/operador do projeto Contabilidade-PJ. Não foi verificado escalonamento para equipe externa, portanto não atribuir responsabilidade a terceiros.

| Sinal | Atenção | Crítico / ação | Responsável |
|---|---|---|---|
| Vercel deployment Production | Deployment não conclui em até 10 min | `ERROR`, rollback inesperado ou app indisponível | Proprietário do projeto |
| Runtime HTTP 5xx | 1 evento: correlacionar rota e deployment | ≥3 em 5 min ou rota essencial indisponível | Proprietário do projeto |
| Login de usuário legítimo | 2 falhas correlacionadas em 10 min | ≥5 em 10 min ou bloqueio confirmado | Proprietário do projeto |
| Persistência/sync `app_state` / `save_app_state` | 1 falha: correlacionar request e status | 2 falhas consecutivas no fluxo ou perda confirmada de dados | Proprietário do projeto |
| PostgreSQL `ERROR` | Novo erro de query da aplicação: investigar | ≥3 em 15 min, ou qualquer `FATAL`/`PANIC` com indisponibilidade | Proprietário do projeto |
| HTTP 429 | Crescimento acima do padrão | Bloqueio de usuários legítimos ou rate limit persistente | Proprietário do projeto |
| HTTP 401/403 | Apenas quando inesperado em fluxo legítimo | Falha sistêmica de autorização ou acesso indevido | Proprietário do projeto |
| Projeto Supabase | Estado diferente de `ACTIVE_HEALTHY` | Projeto inativo/indisponível ou conexão persistentemente falhando | Proprietário do projeto |
| Logs/retention | Janela menor que o esperado ou consulta indisponível | Perda da janela necessária durante incidente ativo | Proprietário do projeto |
| Build warnings | Warning novo ou repetido em build | Build/deployment falha, ou conflito incompatível com runtime | Proprietário do projeto |

### Prioridade

- **P0:** indisponibilidade ampla, corrupção/perda de registros financeiros, exposição de dados ou bypass de autorização. Atuação imediata e preservação de evidências.
- **P1:** fluxo essencial indisponível, falha persistente de login/sincronização ou exclusão de conta inconsistente. Atuação prioritária.
- **P2:** erro intermitente com contorno, sem perda confirmada. Investigar e registrar.
- **P3:** ocorrência isolada, warning de depreciação, ruído administrativo ou limitação conhecida sem impacto. Monitorar.

### Cadência

- **Após cada deploy de Production:** conferir estado e SHA/deployment; consultar runtime errors agrupados; consultar logs individuais dentro dos 30 minutos; conferir Supabase Production Edge/Auth/PostgreSQL; validar E2E read-only.
- **Após deploy de Preview/QA:** conferir que a branch e o deployment apontam para o Supabase QA; consultar logs QA e validar suíte isolada correspondente.
- **Semanal:** revisão de 15–20 minutos de novos eventos, incidentes abertos, status dos projetos, deployments e workflows. Vercel só dentro de retenção efetiva.
- **Mensal:** revalidar checks de segurança/performance/health, limiares, retenção e warnings pendentes; atualizar este documento por PR.

## 7. Retenção por ambiente e serviço

| Serviço/fonte | Production | QA | Evidência / limite |
|---|---|---|---|
| Vercel runtime logs | Hobby: aproximadamente 1h | Mesmo projeto/plano e limite | Limite reportado pela API; janela 24h rejeitada |
| Vercel runtime error groups | Consulta de 7 dias retornou 1 grupo | API agregada focada em erros do projeto; separação de ambiente pode não ser possível nesta consulta | Interpretar como agrupamento do projeto, não como retenção garantida de cada linha |
| Vercel build events | Logs disponíveis por deployment consultado | Idem | Eventos anexados ao deployment; retenção histórica não confirmada |
| Supabase unified logs | Stream acessível; fontes Production encontradas | Stream acessível; fontes QA encontradas | Query tool permite intervalos de até 24h por execução; retenção contratual/histórica do plano não foi confirmada |
| GitHub Actions | Runs e checks de workflows acessíveis | Idem | Retenção configurada de logs/artifacts não foi auditada nesta rodada |

Não inventar uma duração Supabase a partir da janela máxima da ferramenta de consulta. O limite de 24 horas é da chamada de consulta, não prova da retenção total. A duração contratual/efetiva deve ser verificada no painel de plano/uso de cada projeto numa revisão própria.

## 8. Preservação e privacidade de logs

Em incidente P0/P1 ou P2 recorrente:
1. Registrar UTC, ambiente, deployment ID/SHA, rota, serviço, status, SQLSTATE/categoria e request/trace ID somente quando necessário.
2. Capturar amostras sanitizadas antes da expiração da janela Vercel Hobby.
3. Remover tokens, authorization headers, apikey, IP, e-mail, user ID, corpo de request/response e dados financeiros.
4. Não exportar queries com comentários identificadores ou payload de usuário.
5. Relacionar evidência ao deployment/commit e registrar impacto confirmado, mitigação, validação e resolução.
6. Manter Production e QA separados.

O endpoint/logger `/api/observability` deve continuar recebendo apenas payloads restritos e sem estado financeiro, credenciais ou dados pessoais.

## 9. Checklist de execução verificável

### Pós-deploy Production
- [ ] Deployment `READY`, branch/SHA verificados.
- [ ] Workflow CI e E2E read-only concluídos.
- [ ] Vercel runtime errors agrupados consultados.
- [ ] Vercel runtime logs dos últimos 30 minutos consultados.
- [ ] Supabase Production `ACTIVE_HEALTHY`.
- [ ] `edge_logs`, `auth_logs` e `postgres_logs` revisados.
- [ ] Falhas novas correlacionadas e classificadas.

### Pós-deploy QA / Preview
- [ ] Deployment/branch QA identificados.
- [ ] Backend Supabase QA confirmado.
- [ ] Supabase QA `ACTIVE_HEALTHY`.
- [ ] Logs QA consultados sem misturar com Production.
- [ ] E2E isolado apropriado concluído.

### Semanal
- [ ] Novos eventos e recorrências revisados.
- [ ] Incidentes atualizados.
- [ ] Build warnings novos avaliados.
- [ ] Restrições de retenção respeitadas.

### Mensal
- [ ] Checks Supabase security/performance/health concluídos.
- [ ] Retenção efetiva por serviço revisada no plano/painel.
- [ ] Limiares e responsabilidades revisados.
- [ ] Documento atualizado por PR.

## 10. Limitações e fora de escopo

1. Nenhum alerta automático, webhook, e-mail, drain ou serviço externo foi criado.
2. Nenhuma retenção, plano, variável, secret ou configuração de projeto foi alterada.
3. Vercel Hobby tem retenção curta de runtime logs (~1h); consultas fora da janela foram rejeitadas.
4. Retenção contratual Supabase e GitHub não foi confirmada nesta rodada; apenas acessibilidade e limites das ferramentas.
5. `auth_leaked_password_protection` permanece como limitação já aceita do Free e não é ação pendente.
6. Warnings ESLint/plugin e `cache-dir` são itens de manutenção de build, não foram corrigidos neste lote.
7. Warnings de depreciação GoTrue em Production foram registrados, sem alterar configurações.
8. O SQLSTATE 42703 veio de consulta administrativa/MCP incompatível com o schema atual, não há base para classificar como falha do produto.

## 11. Critério de saída do Lote 12

| Entrega | Resultado |
|---|---|
| Consultas Supabase por fonte/campos disponíveis | Atendido — SQL validado contra logs reais |
| Revisão dos erros/warnings Vercel | Atendido — runtime sem error/fatal/warning na janela de 30 min, 1 grupo histórico de Auth, build warnings documentados, 1 deployment histórico ERROR |
| Alertas, limiares e responsáveis | Atendido como política manual; alertas automáticos não configurados |
| Retenção por ambiente/serviço | Parcial — Vercel Hobby confirmado (~1h); Supabase/GitHub limitação histórica explicitada e painel do plano pendente |
| Baseline real Production e QA | Atendido — consultas datadas de 2026-12-11 |

**Conclusão:** o runbook agora usa fontes e campos observados, registra baseline real e define limiares e responsáveis humanos. A operação não tem alertas automáticos nem arquivo central de logs; isso está explícito e não foi criado sem destino/custo aprovado. Nenhuma alteração funcional ou de infraestrutura foi realizada.


## Aditivo de manutenção — 2026-12-29

A revisão isolada do aviso ESLint foi concluída na PR #230. O stack foi atualizado desde a linha de base deste relatório: ESLint 10.17.0 e eslint-config-next 16.5.3. A documentação oficial do Next.js confirma suporte ao ESLint 10 a partir de eslint-config-next 16.4.0 e reconhece que plugins transitivos ainda podem manter peer ranges até ESLint 9, gerando warnings de metadados. O CI e o E2E de Production passaram sem falhas de lint, build ou runtime. A linha ESLint 9 está EOL desde 2026-08-06; portanto, não foi feito downgrade, nem usados `--force`, `--legacy-peer-deps` ou overrides artificiais. Os três pacotes e o critério de retirada dos avisos estão registrados em [docs/ESLint-10-PEER-COMPATIBILITY.md](ESLint-10-PEER-COMPATIBILITY.md). O aviso independente `cache-dir` permanece fora deste escopo.
