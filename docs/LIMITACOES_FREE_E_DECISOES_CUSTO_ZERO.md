# Limitações dos planos Free e decisões para manter custo zero

**Status:** registro operacional permanente  
**Última consolidação:** 31/12/2026  
**Escopo:** GitHub Free, Vercel Hobby e Supabase Free do Contabilidade-PJ  
**Regra principal:** não reabrir estes itens em auditorias rotineiras enquanto o plano, o requisito e a arquitetura permanecerem iguais.

Este documento é a fonte central para limitações já conhecidas, decisões conscientes de não alteração e diferenças gerenciadas pelos provedores. Ele existe para evitar que uma auditoria futura tente corrigir repetidamente algo que o plano atual não oferece, ou proponha contratação de um serviço pago contra a diretriz de custo zero.

## 1. Regra obrigatória para auditorias futuras

Antes de abrir uma nova frente de correção, consultar este registro.

- Item listado como **ACEITO / NÃO REABRIR** não deve gerar nova investigação, tentativa de habilitação, PR, migration, alteração de configuração ou recomendação de upgrade em uma auditoria semanal comum.
- Se um Advisor ou scanner repetir exatamente um finding já registrado aqui, classificá-lo como **limitação conhecida/decisão aceita**, não como regressão ou nova vulnerabilidade.
- Não executar novamente uma sequência de verificações live apenas para reconfirmar um estado estável. Usar a evidência e a data registradas.
- Continuar procurando **novos** findings e regressões reais. Este registro não substitui CI, revisão de código, verificações de RLS, auditoria de dependências ou resposta a incidentes.
- Reabrir um item somente quando ocorrer um dos gatilhos específicos da tabela, houver mudança oficial do plano/provedor, mudança relevante de arquitetura/requisito ou solicitação explícita do responsável.
- Não contratar plano, add-on, compute ou serviço externo para “resolver” um item sem autorização explícita.

## 2. Limitações reais dos planos

| Provedor / item | Limitação conhecida | Decisão atual | Estado em auditorias comuns |
|---|---|---|---|
| **Supabase Free — Leaked Password Protection** | A proteção contra senhas vazadas é disponibilizada no Pro e acima. | Manter desativada enquanto os projetos estiverem no Free. O finding `auth_leaked_password_protection` é esperado. | **ACEITO / NÃO REABRIR.** Não tentar ativar nem abrir correção. |
| **Supabase Free — backups automáticos** | O Free não inclui backups automáticos diários nem Point-in-Time Recovery (PITR). Backups precisam ser exportados manualmente com Supabase CLI e guardados fora do projeto. | Não presumir que o provedor mantém backup diário. A estratégia de backup/exportação precisa ser tratada separadamente, com destino gratuito e retenção conhecida. | **LIMITAÇÃO CONHECIDA.** Não repetir a consulta ao painel em toda auditoria. Reabrir somente para executar/validar a rotina própria de backup, diante de falha ou mudança do plano. |
| **Supabase Free — quantidade de projetos** | Limite publicado de 2 projetos ativos por organização Free. | Os dois slots estão ocupados por Production (`qthvrxnldlttvyspnesc`) e QA (`iuthzochhxqhqawvymvu`). Não tentar criar um terceiro projeto cloud para desenvolvimento. | **ACEITO / NÃO REABRIR.** Usar os dois ambientes existentes; considerar testes locais ou outro arranjo gratuito antes de solicitar novo projeto. |
| **Supabase Free — capacidade** | Snapshot publicado: 500 MB de banco por projeto, 5 GB de egress, 5 GB de cached egress, 1 GB de Storage e 50.000 MAU. | Permanecer dentro das cotas. Esses números são limites de capacidade, não defeitos do app. | **MONITORAR POR LIMIAR.** Não fazer auditoria repetitiva sem sinal de consumo próximo do limite. Reabrir com alerta do provedor, crescimento sustentado ou uso acima de 75% da cota relevante. |
| **Supabase Free — pausa por inatividade** | Projetos Free com atividade insuficiente por uma semana podem ser pausados automaticamente. | Production e QA permanecem ativos; a aplicação e o QA já geram atividade normal. Não criar tráfego artificial ou pings pagos apenas para contornar isso. | **ACEITO / NÃO REABRIR.** Agir somente diante de aviso de pausa ou projeto efetivamente pausado. |
| **Supabase Free — branching gerenciado** | Database Branching não está incluído no plano Free. | Production e QA são dois projetos separados; não tentar criar Supabase branches gerenciadas. | **ACEITO / NÃO REABRIR.** Não incluir branching pago no fluxo. |
| **Supabase Free — conexão IPv4** | Na configuração Free atual, o endpoint direto do banco é IPv6-only; runners GitHub-hosted podem precisar de IPv4. | O workflow de governança usa o Session Pooler para compatibilidade IPv4, mantendo Production e QA isolados. | **ACEITO / NÃO REABRIR.** Não trocar para endpoint direto nem refazer diagnóstico de rede sem falha concreta do pooler. |
| **GitHub Free — rulesets em repositório privado** | Rulesets estão disponíveis no Free para repositórios públicos; rulesets em repositórios privados exigem Pro, Team ou Enterprise. | Manter `mvportosouza/Contabilidade-PJ` público para preservar os rulesets de `main` e `qa` sem upgrade. A visibilidade pública é uma decisão arquitetural aceita, não uma vulnerabilidade nova. | **ACEITO / NÃO REABRIR.** Não recomendar tornar privado como hardening genérico. |
| **GitHub Actions — runners padrão** | Runners GitHub-hosted padrão em repositórios públicos são gratuitos; uso em repositórios privados consome franquia incluída e pode gerar cobrança excedente. | Manter o repositório público e usar runners padrão; não ativar runners maiores pagos. | **ACEITO / NÃO REABRIR.** Reabrir apenas se visibilidade, tipo de runner ou política de cobrança mudar. |
| **Vercel Hobby — repositório privado de organização** | Hobby não faz deploy de repositório privado pertencente a organização GitHub. O vínculo público atual evita essa restrição. | Manter repositório público e projeto no Hobby. Não transferir o repositório para privado sem estudar antes impacto e custo. | **ACEITO / NÃO REABRIR.** Reavaliar somente se houver pedido explícito de privacidade ou mudança de plano/owner. |
| **Vercel Hobby — quotas de uso** | Snapshot publicado: 100 GB de Fast Data Transfer, 1.000.000 de CDN requests, 1.000.000 de Function Invocations, até 100 deployments por dia e build de até 45 minutos. Os limites podem ser atualizados pelo provedor. | Permanecer dentro das cotas e evitar builds/deploys desnecessários. Não contratar add-on ou Pro automaticamente ao encontrar um aviso. | **MONITORAR POR LIMIAR.** Reabrir somente com alerta da Vercel, consumo acima de 75% da quota relevante ou necessidade real de ampliar capacidade. |
| **Vercel Hobby — uso permitido** | A documentação/termos do Hobby descrevem o plano como destinado a uso pessoal e não comercial. | Registrar esta condição contratual. Não ampliar o app para oferta comercial a terceiros sob a premissa de que Hobby é adequado; uma mudança de escopo exige revisão dos termos e de alternativas gratuitas/compliance. | **PONTO DE ESCOPO.** Reabrir se o app passar a ser oferecido a terceiros, vendido ou incorporado a serviço comercial. Não trocar plano automaticamente. |

### Observações sobre a capacidade gratuita

- O limite de dois projetos Supabase é organizacional: Production e QA já ocupam as duas vagas. Um terceiro ambiente não é uma pendência a “corrigir”.
- A ausência de backup automático é uma limitação de proteção de dados importante. Não a confundir com backup lógico/exportação gerado pela aplicação ou com arquivos de backup mantidos fora do Supabase.
- Os limites numéricos acima são um snapshot consultado em 29/12/2026. Não repetir a leitura das páginas de preços toda semana; consultar novamente apenas se houver alerta de quota, aumento relevante de uso ou planejamento de expansão.

## 3. Decisões arquiteturais para preservar custo zero

Estes itens não são necessariamente bloqueios técnicos do plano. São decisões deliberadas para não acrescentar infraestrutura paga ou complexidade desnecessária.

**Regra específica para criptografia da cópia cloud:** a ausência de E2EE em `public.app_state.state` é um risco residual aceito por decisão de custo zero e desenho atual, não uma vulnerabilidade aberta nem uma pendência de remediação. A criptografia de disco AES-256 e o TLS da plataforma Supabase continuam ativos, assim como autenticação e RLS por usuário. E2EE de aplicação é tecnicamente possível em qualquer plano, mas não é uma opção gerenciada pronta no Supabase Free e exigiria redesenho próprio de payloads, chaves, recuperação, sincronização e compatibilidade. Não recomendar upgrade nem abrir PR para isso em auditorias rotineiras. Ver a seção 8 deste registro e a seção 22 de `LOCAL_FINANCIAL_CACHE_ENCRYPTION_DESIGN.md`.

| Item | Estado e impacto | Decisão que não deve ser reaberta rotineiramente | Gatilho para reavaliação |
|---|---|---|---|
| **Rate limit de `/api/observability`** | Limitador em memória por instância Vercel, usando hash SHA-256 do IP. É best-effort e limita rajadas por instância; não é global/distribuído e não deve ser tratado como fronteira de segurança. | Manter como proteção leve de observabilidade. Não adicionar Redis, Upstash, serviço compartilhado pago, Vercel Pro ou Supabase Pro apenas para obter contador global. **Não reabrir em auditoria semanal.** | Reavaliar se telemetria passar a proteger uma operação sensível, se houver abuso comprovado entre instâncias, requisito de limite global/SLAs ou surgir alternativa compartilhada gratuita e suportada. |
| **Rate limit da exclusão de conta** | Diferente da observabilidade: `delete-account` já utiliza `private.edge_rate_limits` e a RPC atômica `public.consume_edge_rate_limit(text, integer, integer)`, com identidade autenticada, janela de 10 minutos, limite de 5 chamadas e falha fechada. | Não confundir com o limitador por instância da observabilidade. Não reutilizar essa RPC específica de exclusão de conta para telemetria. Não colocar `service_role` no Vercel. | Reavaliar apenas se o contrato de segurança da exclusão de conta ou seu limite mudar. |
| **Sem infraestrutura compartilhada adicional** | Não há Redis/Upstash, cache externo ou banco adicional dedicado à telemetria. | Preservar o desenho atual enquanto a observabilidade for best-effort. | Apenas com requisito novo e comparação explícita de alternativas sem custo; qualquer opção paga depende de autorização. |
| **Cópia cloud JSONB sem E2EE** | `public.app_state.state` é sincronizado em JSONB legível pelo backend. O Supabase aplica AES-256 em repouso e TLS em trânsito, mas isso não é criptografia ponta a ponta controlada pelo usuário. | **RISCO RESIDUAL ACEITO / NÃO REABRIR.** Manter Supabase Free, autenticação, RLS por `auth.uid()` e transporte TLS. A ausência de E2EE é decisão de custo zero e arquitetura; não é falha de RLS nem finding acionável. Não contratar plano, add-on ou KMS externo. | Reavaliar somente com solicitação explícita, requisito regulatório/contratual novo, incidente de segurança, ou alternativa de E2EE da aplicação aprovada e compatível com sincronização, busca, backup e recuperação sem custo recorrente. |

## 4. Findings aceitos que não são limitação do plano Free

A classificação correta evita atribuir ao plano algo que é uma escolha de segurança ou uma condição administrada pelo provedor.

| Item recorrente | Classificação correta | Conduta padrão |
|---|---|---|
| `private.edge_rate_limits` com RLS habilitado e sem policy | **Desenho backend-only**, não limitação Free. A tabela não concede acesso direto às roles de navegador; o único caminho é a RPC restrita a `service_role`. | Não adicionar policy ampla nem grants apenas para silenciar `rls_enabled_no_policy`. Tratar o finding informativo como esperado. |
| PostgreSQL 17.6 em Production × 17.12 em QA | **Patch gerenciado pela Supabase**, não pendência de migration. | Não forçar upgrade por SQL, migration, alteração de compute ou plano. |
| `supabase_vault` 0.3.1 em Production × 0.3.2 em QA | **Extensão gerenciada pela Supabase**. | Não executar `ALTER EXTENSION` para alinhar artificialmente. |
| E2E de escrita em QA manual | **Barreira de segurança**, não limitação Free. A suíte cria/altera/remove dados sintéticos e exige confirmação `SIM — CONTA EXCLUSIVA`. | Manter manual; nunca automatizar escrita em Production. |
| Zero revisores obrigatórios nas rulesets | **Decisão operacional de mantenedor único**, para não bloquear PRs quando não existe segundo revisor. Os checks e a exigência de PR continuam ativos. | Não reabrir até existir segundo mantenedor ou nova política de governança. |
| Avisos peer dependency ESLint 10 | **Compatibilidade declarada pelos plugins upstream**, não limitação de plano nem vulnerabilidade por si só. | Não usar `--force`, `--legacy-peer-deps` ou downgrade só para silenciar aviso. Reavaliar quando os plugins publicarem faixas compatíveis e houver PR de atualização. |
| Vercel Security Review retornando HTTP 404 pela integração | **Limitação de visibilidade da integração**, não evidência de falha do app nem prova de zero findings. | Manter a ressalva; não repetir a chamada em cada auditoria. Reabrir quando a integração disponibilizar o endpoint ou houver acesso independente autorizado ao relatório. |
| Cofre local e risco de XSS | **Risco residual de segurança**, não limitação Free. Criptografia local protege dados em repouso, mas JavaScript malicioso na origem pode interagir com uma sessão desbloqueada. | Não afirmar proteção contra XSS nem apagamento físico garantido de memória. Manter CSP, sessão, bloqueio por inatividade e recovery key. |
| **`public.app_state.state` em JSONB sem E2EE** | **Risco residual aceito / decisão de custo zero, não pendência de remediação.** A criptografia de infraestrutura AES-256/TLS do Supabase não equivale a E2EE; o backend consegue processar o JSONB. A plataforma não entrega E2EE de aplicação gerenciada no Free. A aplicação poderia implementar E2EE sem trocar de plano, mas isso exige redesenho e responsabilidade própria por chaves, recuperação, sincronização e exportação. | Em auditorias rotineiras, classificar como `ACEITO / NÃO REABRIR`, sem criar finding aberto, issue, PR, migration ou recomendação de upgrade. O aceite não significa que a cópia cloud é E2EE; significa que o risco conhecido está documentado e conscientemente mantido no modelo atual de custo zero. | Reabrir somente por gatilho explícito da seção 6. Um finding novo de RLS, exposição entre usuários, credencial privilegiada ou incidente continua sendo uma falha real e não pode ser descartado por este aceite. |

## 5. Como registrar novas limitações no futuro

Adicionar uma linha a este documento antes de fechar a auditoria sempre que uma mudança não for feita por custo, plano, quota, política do provedor ou decisão de manter o desenho atual.

Cada novo registro deve conter:

1. **Item e provedor:** recurso afetado, plano atual e ambiente (Production/QA).
2. **Tipo:** bloqueio real do plano, quota/limiar, decisão para custo zero, escolha de segurança ou condição gerenciada pelo provedor.
3. **Evidência:** página oficial, Advisor, mensagem do provedor ou leitura concreta que demonstrou a limitação.
4. **Impacto:** o que não funciona ou qual risco permanece.
5. **Decisão:** por que não será alterado agora e qual alternativa está em uso.
6. **Gatilho:** evento específico que justifica reabrir o tema.

Não criar issue/PR de correção para um item apenas porque ele reapareceu em um relatório; primeiro comparar com este registro.

## 6. Gatilhos globais para sair do estado “não reabrir”

Uma limitação aceita volta à fila somente quando ocorrer pelo menos um destes eventos:

- O responsável autorizar mudança de plano, contratação ou nova despesa.
- O provedor disponibilizar oficialmente o recurso em um plano gratuito, ou alterar materialmente os limites.
- O projeto atingir um limiar de capacidade (recomendação operacional: acima de 75% da quota relevante) ou receber alerta de suspensão/cobrança.
- O requisito de produto mudar (por exemplo, terceiro ambiente, limite global obrigatório, backup/PITR obrigatório ou uso comercial/terceiros).
- Surgir incidente, evidência de exploração ou regressão real que ultrapasse o risco explicitamente aceito.
- O responsável solicitar expressamente nova avaliação.

## 8. Monitoramento das tabelas do IRPF — sem pendência até publicação oficial

O acompanhamento das tabelas do IRPF é uma rotina periódica, não um finding permanente. A regra de ano-calendário × exercício, o estado das tabelas conhecidas e os critérios para atualizar o motor fiscal estão em [`docs/IRPF_TABLES_MONITORING.md`](IRPF_TABLES_MONITORING.md).

- Conferir mensalmente a página oficial da Receita Federal e o Diário Oficial da União.
- Distinguir tabela mensal de retenção do ano-calendário e tabela anual do exercício seguinte.
- Não usar a tabela anual do exercício 2027 (rendimentos de 2026) como se fosse a tabela dos rendimentos recebidos em 2027.
- Quando não houver publicação oficial nova, registrar `MONITORADO / SEM ALTERAÇÃO`, não `PENDENTE`.
- Quando houver alteração efetiva, abrir atualização versionada do motor fiscal, com fonte normativa e testes em PR. Não alterar Production automaticamente.

A automação recorrente **Monitorar tabelas IRPF** executa a conferência no primeiro dia útil de cada mês e notifica somente quando identificar publicação ou alteração oficial material.
## 7. Referências oficiais

Consultadas em 29/12/2026; prevalece sempre a documentação oficial atual quando um gatilho de reavaliação ocorrer.

- Supabase — [Password security e Leaked Password Protection](https://supabase.com/docs/guides/auth/password-security)
- Supabase — [Preços e quotas Free](https://supabase.com/pricing)
- Supabase — [Backups de banco de dados](https://supabase.com/docs/guides/platform/backups)
- Supabase — [FAQ: backups no Free](https://supabase.com/kb/faqs/platform/free-plan-backups)
- Supabase — [Pausa automática de projetos Free](https://supabase.com/docs/guides/platform/free-project-pausing)
- GitHub — [Disponibilidade de rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
- GitHub — [Cobrança do GitHub Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- Vercel — [Deploy de repositórios Git](https://vercel.com/docs/git)
- Vercel — [Limites de plataforma](https://vercel.com/docs/limits)
- Vercel — [Plano Hobby](https://vercel.com/docs/plans/hobby)
- Vercel — [Termos de serviço](https://vercel.com/legal/terms)

---

**Diretriz permanente:** manter o Contabilidade-PJ no custo zero. Não transformar limitações conhecidas em tarefas recorrentes; não esconder novos riscos sob essa classificação; só reavaliar quando um gatilho objetivo deste documento ocorrer.
