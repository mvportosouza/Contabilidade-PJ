# Plataforma, compatibilidade e limites de plano

## Princípio de manutenção

Este projeto deve permanecer nos planos gratuitos de GitHub, Vercel e Supabase. Não introduzir serviços pagos, planos superiores, add-ons faturáveis, caches Redis hospedados ou ferramentas que exijam assinatura. Mudanças de dependências devem preservar o comportamento atual e passar pelo CI, auditoria npm, testes unitários, build e E2E.

**Registro obrigatório para auditorias:** consulte primeiro [Limitações Free e decisões de custo zero](LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md). Os itens nele classificados como `ACEITO / NÃO REABRIR` não devem gerar nova investigação ou tentativa de correção em auditorias rotineiras. Reavaliar somente mediante os gatilhos registrados.

## ESLint 10 e plugins do Next.js

O projeto mantém ESLint 10.17.0 com eslint-config-next 16.5.3. O Next.js documenta suporte do seu pacote de configuração ao ESLint 10, mas também informa que alguns plugins incluídos ainda podem não declarar ESLint 10 nos respectivos peer dependencies. Isso pode gerar avisos npm de peer dependency mesmo quando lint/build funcionam.

Decisão:
- Não rebaixar ESLint 10 para ESLint 9 apenas para silenciar avisos.
- Não adicionar --force ou --legacy-peer-deps como solução permanente.
- Não substituir silenciosamente regras do Next.js/React por outro conjunto de plugins.
- Manter as versões existentes enquanto npm run lint, testes, build e auditoria permanecerem aprovados.
- Reavaliar quando versões compatíveis dos plugins incluídos no eslint-config-next estiverem oficialmente disponíveis e forem validadas em PR.

Os avisos atuais são de compatibilidade declarada dos plugins, não de vulnerabilidade conhecida. A auditoria npm mais recente encontrou zero vulnerabilidades.

## SDK Supabase nas Edge Functions

As Edge Functions usam dependências Deno separadas do lockfile npm da aplicação. O SDK deve ser fixado em versão exata via deno.json, utilizando JSR oficial. Isso permite revisar e atualizar o runtime de forma independente, sem adicionar dependência paga e sem depender de CDN externo.

## PostgreSQL Production e QA

No inventário live de 28/12/2026, Production estava em PostgreSQL 17.6.1.155 e QA em 17.12.0.002. Ambos permanecem na major 17; a diferença de patch é administrada pelo Supabase.

O código não deve tentar atualizar PostgreSQL por SQL, migrations ou extensões. Não alterar configuração de compute/plano para forçar alinhamento e não contratar upgrade. Reavaliar no painel Supabase quando houver uma opção de manutenção disponível no plano Free, preservando backup e janela segura.

## CSP e nonce — estado atualizado

A aplicação usa Pages Router, hidratação client-side e estilos inline de componentes. O Service Worker v13 também mantém a resposta da rota raiz como shell offline. Uma CSP com nonce por resposta precisa considerar o cache desse HTML, a renderização dinâmica, `pages/_document.js` e a revalidação do shell; aplicar apenas um nonce no header pode causar mismatch de nonce em respostas armazenadas, bloqueio da hidratação ou falha offline.

Esse parágrafo descreve o baseline anterior às PRs #228 e #229. Em 29/12/2026, ambas foram integradas e a política efetiva de Production foi conferida diretamente: `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, `style-src-elem 'self'` e `style-src-attr 'none'`. Não há `unsafe-inline` nem `unsafe-eval`. A exceção `wasm-unsafe-eval` permite apenas a compilação WebAssembly do Worker Argon2id. O deployment `dpl_DTqzoQ34svwdbnaYN24zPaAmrdGm` está READY, e os E2E read-only de Preview/QA e Production passaram após o merge. A discussão de nonce permanece como alternativa futura, não como uma pendência para remover inline allowances.

## Observabilidade e rate limit

A API de observabilidade usa um rate limit em memória por instância, baseado no IP informado pela Vercel e armazenado somente como hash SHA-256. É uma proteção best-effort contra rajadas e não é um limite global distribuído. Essa limitação não se aplica à exclusão de conta: a Edge Function `delete-account` usa o armazenamento PostgreSQL privado `private.edge_rate_limits` e a RPC atômica `public.consume_edge_rate_limit`, com chave SHA-256 da identidade autenticada, janela de 10 minutos e limite de 5 chamadas; a RPC falha fechada se o armazenamento não estiver disponível. Não reutilizar essa RPC para telemetria sem desenho próprio, porque ela é específica para exclusão de conta. O projeto Vercel tem apenas as variáveis públicas Supabase necessárias; não inserir `service_role` no Vercel para contornar isso. Manter o limitador de observabilidade como best-effort, sem Redis, Upstash, Vercel Pro, Supabase Pro ou outro serviço pago.

## Visibilidade pública do repositório — decisão arquitetural intencional

**Estado aprovado: manter `mvportosouza/Contabilidade-PJ` público. Esta configuração não é uma pendência de segurança nem um item de correção.**

A visibilidade pública foi escolhida deliberadamente para manter o fluxo atual do Contabilidade-PJ nos planos gratuitos, sem contratar GitHub Pro/Team, Vercel Pro ou outro plano.

### Motivos da decisão

1. **GitHub Rulesets:** no GitHub Free, rulesets de branch e tag estão disponíveis em repositórios públicos. Para aplicar rulesets em repositórios privados, a documentação do GitHub exige GitHub Pro, Team ou Enterprise. Os rulesets existentes de `main` e `qa` fazem parte da governança atual e devem continuar ativos sem upgrade.
2. **GitHub Actions:** o uso de runners GitHub-hosted padrão em repositórios públicos é gratuito. Em repositórios privados, o uso consome a franquia de compute incluída no plano e pode gerar cobrança quando ela é excedida. O projeto executa CI, testes unitários, build, auditoria, CodeQL e E2E; manter o repositório público evita que esses runners padrão consumam a franquia privada.
3. **Vercel Hobby:** a integração Git e os deployments automáticos fazem parte do fluxo Hobby. Há uma diferença importante: um repositório privado pessoal pode funcionar no Hobby quando o autor do commit é o proprietário da conta Hobby; repositórios privados pertencentes a uma organização GitHub não podem fazer deployment em um projeto Hobby. Manter o repositório público evita esse conjunto adicional de restrições e reduz o risco de bloquear Preview/Production quando o autor do commit mudar.

Fontes oficiais consultadas em 26/12/2026:
- GitHub — disponibilidade de Rulesets: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
- GitHub — cobrança e uso do Actions: https://docs.github.com/en/actions/concepts/billing-and-usage
- Vercel — integração Git e restrições de repositórios privados no Hobby: https://vercel.com/docs/git

### Limites de segurança associados ao repositório público

A visibilidade pública torna o código-fonte, os workflows e a documentação publicamente legíveis. Por isso:
- Nunca versionar `service_role`, senhas de banco, tokens pessoais, chaves privadas, segredos de CI ou credenciais de produção.
- Manter segredos exclusivamente nos ambientes criptografados do provedor correspondente (GitHub Secrets, variáveis protegidas da Vercel ou secrets do Supabase Edge Functions).
- Somente a publishable key do Supabase e configurações explicitamente destinadas ao cliente podem aparecer em variáveis `NEXT_PUBLIC_*`.
- Não tratar a visibilidade do repositório como mecanismo de autorização dos dados. A proteção dos dados financeiros continua dependendo de Supabase Auth, RLS, políticas por usuário e funções backend-only.
- Em auditorias, confirmar que não houve inclusão de segredos no código ou no histórico e verificar RLS; não inferir que o banco ficou público apenas porque o repositório é público.

### Regra para auditorias e mudanças futuras

- **Não listar o repositório público como achado, vulnerabilidade ou pendência.** É uma decisão aceita e documentada.
- Não recomendar mudança para privado como hardening genérico.
- Qualquer reconsideração precisa de solicitação explícita do responsável e de uma análise prévia de impacto que cubra Rulesets, franquia de Actions, autoria dos commits, integração Vercel Hobby, Preview/Production e custos. Nenhuma troca de visibilidade deve ser feita automaticamente ou sem autorização explícita.
- A restrição de permanecer em planos gratuitos prevalece: não contratar plano ou serviço pago para preservar a visibilidade privada.

## Storage legado DARF — exclusão física concluída (2026-12-26)

A funcionalidade documental de conciliação DARF foi removida da aplicação e os buckets físicos foram excluídos com sucesso nos dois projetos Supabase.

### Verificação pós-exclusão

| Verificação | Production (`qthvrxnldlttvyspnesc`) | QA (`iuthzochhxqhqawvymvu`) |
|---|---:|---:|
| Registro em `storage.buckets` para `darf-documents` | Ausente | Ausente |
| Objetos em `storage.objects` para o bucket | 0 | 0 |
| Policies de `storage.objects` que referenciam o bucket | 0 | 0 |
| Projeto Supabase | ACTIVE_HEALTHY | ACTIVE_HEALTHY |

As consultas foram executadas após a exclusão pelo Dashboard e confirmaram que não restaram registros do bucket, objetos ou policies órfãs.

### Integridade e restrições preservadas

- Nenhum outro bucket foi solicitado para exclusão.
- Não houve `DELETE` SQL em `storage.buckets`.
- O trigger `storage.protect_delete()` e as proteções padrão do Supabase foram preservados.
- Não foi criada migration nova nem alterado o histórico de migrations.
- As referências restantes a `darf-documents` no repositório são exclusivamente históricas (migrations de criação/aposentadoria e documentação de auditoria).
- A aplicação não possui referências funcionais ao bucket removido.

A remoção física está **concluída** nos dois ambientes. Não há ação administrativa pendente para este bucket.

## Aprovação obrigatória de PR

As rulesets exigem PR, checks e resolução de conversas, mas não exigem aprovação adicional (0 revisores obrigatórios). Manter assim enquanto o repositório tiver somente um mantenedor ativo, evitando bloquear correções urgentes ou obrigar contratação/conta adicional. Rever se houver segundo mantenedor disponível.

## Limites Free preservados

- Supabase Auth Leaked Password Protection permanece desativada por limitação do plano Free.
- private.edge_rate_limits mantém RLS habilitado e nenhuma policy específica; o acesso segue restrito à RPC backend-only.
- Vercel continua no plano Hobby.
- Nenhuma funcionalidade que dependa de cobrança ou upgrade de plano deve ser habilitada.


## Inventário de extensões gerenciadas — 2026-12-28

A leitura direta de `pg_extension` em Production e QA confirmou:

| Extensão | Production | QA |
|---|---:|---:|
| `pg_stat_statements` | 1.11 | 1.11 |
| `pgcrypto` | 1.3 | 1.3 |
| `supabase_vault` | 0.3.1 | 0.3.2 |
| `uuid-ossp` | 1.1 | 1.1 |

A diferença de patch em `supabase_vault` é monitorada e tratada como plataforma-gerenciada. Não executar `ALTER EXTENSION`, não usar migration para forçar versões, e não alterar compute/planos para obter alinhamento. Reavaliar somente quando o painel Supabase oferecer manutenção suportada e segura nos dois projetos.


## Estado verificado após os merges de 29/12/2026

- Os projetos Supabase Production e QA permanecem `ACTIVE_HEALTHY`. O PostgreSQL e a extensão `supabase_vault` estão em patches diferentes administrados pela plataforma; não forçar alinhamento por SQL, migration, compute ou upgrade.
- A governança de migrations de QA é implementada na própria branch `qa` por `.github/workflows/qa-migration-governance.yml`. O run [52315973332](https://github.com/mvportosouza/Contabilidade-PJ/actions/runs/52315973332) concluiu a verificação remota read-only com sucesso. O ledger e o workflow da branch QA não devem ser confundidos com o histórico de Production em `main`.
- Leaked Password Protection continua indisponível na configuração atual do plano Free; não tratar o warning como correção que exija contratação.
- A verificação específica do Vercel Security Review não foi concluída pela integração (resposta HTTP 404); não declarar “zero findings” com base nessa consulta. Nenhum upgrade ou recurso pago foi habilitado.
- Os workflows de escrita em QA permanecem manuais e exigem uma conta exclusivamente sintética. Os workflows read-only de Production/Preview continuam automatizados.

## Estado vigente — criptografia cloud e monitoramento IRPF (31/12/2026)

- A ausência de E2EE na coluna `public.app_state.state` é um **risco residual aceito / decisão de custo zero**, não uma pendência aberta. Supabase aplica AES-256 em repouso e TLS em trânsito, com autenticação e RLS; isso não é E2EE. E2EE da aplicação seria tecnicamente possível sem trocar de plano, mas exigiria um redesenho próprio. Não recomendar upgrade nem reabrir em auditorias rotineiras. Consultar `docs/LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md` e a seção 22 de `docs/LOCAL_FINANCIAL_CACHE_ENCRYPTION_DESIGN.md`.
- O monitoramento periódico das tabelas oficiais do IRPF está documentado em `docs/IRPF_TABLES_MONITORING.md`. A automação mensal consulta Receita Federal, normas e DOU; ausência de tabela anual futura é classificada como `MONITORADO / AGUARDANDO PUBLICAÇÃO OFICIAL`, não pendência.

Esses registros não dispensam a correção de um incidente novo, falha de RLS, exposição entre contas ou parâmetro fiscal oficialmente publicado e não implementado.