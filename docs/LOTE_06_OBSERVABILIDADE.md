# Lote 06 — Observabilidade e estabilidade

**Data da auditoria:** 2026-12-09  
**Repositório:** `mvportosouza/Contabilidade-PJ`  
**Vercel:** projeto `contabilidade-pj` — plano Hobby  
**Supabase produção:** `qthvrxnldlttvyspnesc`  
**Supabase QA:** `iuthzochhxqhqawvymvu`

## 1. Objetivo e limite da auditoria

Consolidar um baseline operacional, registrar a leitura dos logs de aplicação, autenticação e banco, e estabelecer uma rotina de acompanhamento.

A auditoria foi somente de leitura. Não houve alteração de código, layout, dados financeiros, usuários, tabelas, políticas RLS, migrations, Edge Functions, segredos, variáveis Vercel ou workflows. Nenhum teste com escrita foi iniciado neste lote.

## 2. Estado da infraestrutura

| Componente | Resultado observado |
|---|---|
| Vercel Production | Os 10 deployments de produção mais recentes retornados estavam `READY`. |
| Deployment mais recente | `READY`, branch `main`, commit do Lote 05 `01405d7f5b9a30867a51fd4b42520ce30e2a5096`. |
| Supabase produção | `ACTIVE_HEALTHY`, PostgreSQL 17.6. |
| Supabase QA | `ACTIVE_HEALTHY`, PostgreSQL 17.12. |
| Migrations produção | 19 entradas no ledger remoto. |
| Migrations QA | 3 entradas no ledger remoto, separadas da produção. |
| Edge Function produção | `delete-account` ACTIVE, versão 11, `verify_jwt=true`. |
| Edge Function QA | `delete-account` ACTIVE, versão 3, `verify_jwt=true`. |

Os projetos Supabase permanecem separados. Production utiliza o projeto de produção; Preview e QA utilizam o projeto QA, conforme a matriz documentada no Lote 05. O ledger de migrations continua sendo a referência para reconciliação histórica: não reescrever versões antigas nem executar `db push`, `migration up` ou reparos de ledger como parte de uma rotina de observabilidade.

## 3. Evidências consultadas

### Vercel e GitHub

- Consulta de erros de runtime da Vercel na janela de 1 hora: nenhum erro agrupado encontrado.
- Consulta de logs de runtime Production, filtrada por `error` e `fatal`, nos 30 minutos de 2026-12-09 23:18:27Z a 23:48:27Z: nenhum registro encontrado.
- Os 10 deployments de produção mais recentes retornaram estado `READY`.
- Commit `01405d7` na `main`: workflow `CI` concluído com sucesso, incluindo auditoria de dependências, ESLint, testes unitários, build e verificação do lockfile.
- No mesmo commit: `E2E produção — somente leitura` concluído com sucesso. O job de produção terminou com conclusão `success`.

Referências:
- [Commit do Lote 05](https://github.com/mvportosouza/Contabilidade-PJ/commit/01405d7f5b9a30867a51fd4b42520ce30e2a5096)
- [GitHub Actions — CI, run 48425950675](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/48425950675)
- [GitHub Actions — E2E produção, run 48425950258](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/48425950258)
- [Deployment Vercel mais recente](https://vercel.com/mvportosouza/contabilidade-pj/DZhtyXuQJYa52nu6NbNvpKBoNYpb)

A suíte E2E QA com escrita é disparada manualmente e restrita à branch `qa`; não foi executada nesta auditoria. O E2E de produção permanece somente leitura e o E2E Preview usa o backend QA.

### Supabase — janela consultada

As consultas de logs abaixo cobriram a janela padrão de até 24 horas disponível na consulta, em 2026-12-09. Os totais são fotografia dessa janela, não métricas históricas permanentes.

| Fonte de log | Produção | QA |
|---|---:|---:|
| Auth | 483 | 114 |
| Auth audit | 228 | 35 |
| Edge / REST | 430 | 226 |
| PostgreSQL | 72 | 96 |
| Supavisor | 20 | — |
| PgBouncer | 10 | 70 |
| PostgREST | 7 | 45 |
| Realtime | 1 | 10 |
| Storage | 1 | 5 |
| Function logs | — | 2 |
| Function edge logs | — | 1 |

#### Produção

- REST/Edge: 429 respostas `200` e uma `400` em `POST /auth/v1/token`. Não foram observados códigos `5xx` ou `429` na amostra.
- Autenticação: os eventos de login com status registrado retornaram `200`. Houve um aviso `refresh_token_not_found` com status `400`; também apareceram avisos sem status HTTP associado. Um evento isolado não caracteriza indisponibilidade, mas deve ser acompanhado caso se repita.
- Sincronização: foram observadas 197 leituras `GET` de `app_state` com status `200`. Essa amostra confirma leituras bem-sucedidas, mas não é suficiente para afirmar que houve gravações/sincronizações de dados no mesmo período.
- PostgreSQL: três registros `ERROR`, relacionados a consultas de metadados/objetos auxiliares ausentes (`information_schema.schema_privileges`, schema `private` e `pg_get_event_triggerdef(oid)`). Não apareceram registros `FATAL` ou `PANIC` nessa janela. Não há, com as evidências consultadas, indicação de falha de gravação nas tabelas financeiras.

#### QA

- REST/Edge: 189 respostas `200`, duas `201`, 30 `401`, três `403` e duas `404`; não foram observados `5xx` ou `429` na amostra.
- Os `401` ocorreram em chamadas diretas a `POST /rest/v1/rpc/consume_edge_rate_limit`. Os `403` bloquearam operações diretas sobre `profiles` e `app_state`. Esses bloqueios são coerentes com o desenho de menor privilégio: a RPC de rate limit não deve ser exposta às roles de cliente e as tabelas não devem aceitar mutações indevidas. Não ampliar permissões para remover esses registros.
- Os `404` no endpoint administrativo de usuário e os avisos Auth `user_not_found` coincidem com eventos de exclusão de usuários de teste; o audit log registrou cadastros e exclusões no projeto QA.
- PostgreSQL: dez registros `ERROR`, relacionados a metadados de migrations/Realtime não encontrados ou tentativas sem privilégio sobre `profiles`, `app_state` e privilégios padrão. Houve quatro `FATAL` concentrados em aproximadamente um segundo, logo após a criação do projeto QA, com mensagens de encerramento administrativo e inicialização do banco. O agrupamento temporal é compatível com o provisionamento/reinício inicial do ambiente; não foi observado `FATAL` recorrente na janela posterior.

Os eventos de QA são separados dos de produção e não devem ser somados às métricas de produção. Reavaliar se os mesmos erros surgirem em produção ou fora de execuções de teste.

### Supabase Advisors

Os checks de segurança, performance e health terminaram como `complete` nos dois projetos.

| Finding | Produção | QA | Tratamento |
|---|---|---|---|
| Leaked Password Protection Disabled | Warning | Warning | Limitação já aceita e documentada do plano Free; não é pendência deste lote. |
| RLS enabled, no policy — `private.edge_rate_limits` | Informativo | Informativo | Intencional: RLS ligado e sem política, mantendo a tabela privada sem acesso direto de clientes. |
| Unused index — `app_state_updated_at_idx` | — | Informativo | Esperado em QA recém-criado; manter e reavaliar após volume real de consultas. |

Não foram retornados findings de performance ou health. Não criar políticas RLS nem remover o índice apenas para eliminar avisos informativos.

## 4. Limitações de observabilidade aceitas

1. O projeto Vercel está no plano Hobby. A retenção de runtime logs disponível nesse plano é de aproximadamente 1 hora; portanto, uma consulta de 7 dias não comprova ausência de erros. A verificação deve ser feita logo após o deploy ou a ocorrência relatada.
2. A consulta unificada de logs Supabase aceita no máximo 24 horas por execução. Para uma janela maior, consultar períodos consecutivos de até 24 horas e registrar cada resultado.
3. Não foi configurado destino externo de logs nem sistema novo de alertas neste lote. Não há evidência de retenção histórica contínua fora das janelas disponibilizadas pelos serviços.

## 5. Rotina operacional recomendada

### Após cada deploy de produção

- [ ] Confirmar deployment Vercel em `READY`.
- [ ] Conferir erros e logs `error/fatal` da Vercel imediatamente, respeitando a retenção de 1 hora.
- [ ] Confirmar que o E2E de produção somente leitura concluiu com sucesso.
- [ ] Consultar no Supabase produção eventos `edge_logs`, `postgres_logs` e `auth_logs`.
- [ ] Conferir se a CSP e as variáveis mantêm Production apontando para Supabase produção e Preview para Supabase QA.

### Revisão semanal

- [ ] Consultar separadamente produção e QA; nunca misturar suas contagens.
- [ ] Agrupar eventos PostgreSQL por severidade e mensagem, observando principalmente `ERROR`, `FATAL` e `PANIC`.
- [ ] Agrupar REST por método, rota e status, com atenção a `app_state` e à RPC `save_app_state`.
- [ ] Revisar falhas de autenticação por código/ação e comparar sua frequência com a semana anterior.
- [ ] Verificar logs de funções e eventos da Edge Function `delete-account`.
- [ ] Registrar data, janela, totais e achados novos neste documento ou em uma atualização de auditoria.

### Revisão mensal

- [ ] Consultar `get_project` nos dois ambientes e confirmar `ACTIVE_HEALTHY`.
- [ ] Consultar Supabase Advisors de segurança, performance e health.
- [ ] Conferir migrations remotas e a correspondência com o ledger, sempre em modo somente leitura.
- [ ] Confirmar Edge Functions ativas e `verify_jwt=true` para `delete-account`.
- [ ] Revisar a matriz de variáveis da Vercel e os destinos Production/Preview.
- [ ] Revalidar se as limitações de plano e retenção continuam aceitáveis.

## 6. Critérios de investigação

Investigar no mesmo dia quando ocorrer qualquer uma destas condições em produção:

- Qualquer resposta `5xx` em rotas da aplicação ou falha repetida na sincronização de `app_state`/`save_app_state`.
- Qualquer evento PostgreSQL `FATAL` ou `PANIC`, ou aumento recorrente de `ERROR` relacionado às tabelas da aplicação.
- Repetição concentrada de erros Auth, refresh token ou falhas de sessão que impeçam login/renovação para usuários legítimos.
- `403` inesperado em operações legítimas do usuário ou crescimento atípico de `429` com impacto na aplicação.
- Divergência entre a configuração de backend da Vercel e o ambiente esperado.

Não abrir incidente apenas por:
- `401` em chamadas sem autenticação ou tentativas de acesso direto a RPC protegida;
- `403` de testes de isolamento que tentam mutações bloqueadas;
- `404` após exclusão esperada de um usuário de teste;
- avisos informativos já aceitos e registrados neste baseline.

## 7. Conclusão do Lote 06

**Baseline documentado; infraestrutura operacional saudável nas verificações realizadas; nenhuma correção funcional necessária identificada.**

A validação é uma fotografia de 2026-12-09, não uma garantia de ausência de falhas futuras. O único aviso de segurança persistente é a proteção contra senhas vazadas indisponível no plano atual, já documentada e aceita. As demais ocorrências da amostra foram classificadas como metadados/ambiente QA ou bloqueios esperados de privilégio, mantendo acompanhamento pela rotina acima.

Nenhum dado financeiro, usuário, schema, migration, segredo, variável Vercel, workflow ou código de aplicação foi modificado.
