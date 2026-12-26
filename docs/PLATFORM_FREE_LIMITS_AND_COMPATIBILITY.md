# Plataforma, compatibilidade e limites de plano

## Princípio de manutenção

Este projeto deve permanecer nos planos gratuitos de GitHub, Vercel e Supabase. Não introduzir serviços pagos, planos superiores, add-ons faturáveis, caches Redis hospedados ou ferramentas que exijam assinatura. Mudanças de dependências devem preservar o comportamento atual e passar pelo CI, auditoria npm, testes unitários, build e E2E.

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

No inventário de 26/12/2026, Production estava em PostgreSQL 17.6 e QA em 17.12. Ambos permanecem na major 17; a diferença é de patch e é administrada pelo Supabase.

O código não deve tentar atualizar PostgreSQL por SQL, migrations ou extensões. Não alterar configuração de compute/plano para forçar alinhamento e não contratar upgrade. Reavaliar no painel Supabase quando houver uma opção de manutenção disponível no plano Free, preservando backup e janela segura.

## CSP e nonce

A aplicação usa Pages Router, hidratação client-side e estilos inline de componentes. O Service Worker v13 também mantém a resposta da rota raiz como shell offline. Uma CSP com nonce por resposta precisa considerar o cache desse HTML, a renderização dinâmica, `pages/_document.js` e a revalidação do shell; aplicar apenas um nonce no header pode causar mismatch de nonce em respostas armazenadas, bloqueio da hidratação ou falha offline.

A política atual em `next.config.js` mantém `script-src 'self' 'unsafe-inline'` e `style-src 'self' 'unsafe-inline'`. Não remover essas diretivas até existir uma estratégia de shell offline compatível, testada em Preview com navegação, login, atualização do Service Worker, recarga e abertura offline. O hardening deve ser feito em PR separado, sem introduzir cache/serviço pago.

## Observabilidade e rate limit

A API de observabilidade usa um rate limit em memória por instância, baseado no IP informado pela Vercel e armazenado somente como hash SHA-256. É uma proteção best-effort contra rajadas e não é um limite global distribuído porque uma solução compartilhada persistente exigiria infraestrutura adicional. A implementação não depende de Redis, Upstash, Vercel Pro, Supabase Pro ou outro serviço pago.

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

## Storage legado DARF — remoção física pendente

A funcionalidade documental de conciliação DARF foi removida da aplicação. O identificador `darf-documents` não é usado por código ativo; as referências restantes são históricas, nas migrations que criaram/aposentaram o recurso e na documentação de auditoria.

### Verificação atual (2026-12-26)

Os projetos Production (`qthvrxnldlttvyspnesc`) e QA (`iuthzochhxqhqawvymvu`) ainda contêm o registro do bucket, mas ambos apresentam o mesmo estado:

| Propriedade | Production | QA |
|---|---:|---:|
| Bucket existe | Sim | Sim |
| Público | Não | Não |
| Objetos | 0 | 0 |
| Versões arquivadas | 0 | 0 |
| Delete markers | 0 | 0 |
| Policies específicas em `storage.objects` | 0 | 0 |
| Versionamento | DISABLED | DISABLED |
| Lifecycle configurado | Não | Não |

A aplicação não possui referências ativas ao bucket. As migrations de aposentadoria removeram as quatro policies antigas e os metadados de conciliação.

### Procedimento obrigatório para concluir a remoção

- Fazer a exclusão pelo **Supabase Storage API** (`supabase.storage.deleteBucket('darf-documents')`) em contexto administrativo seguro, ou pela ação **Delete bucket** do Dashboard.
- Repetir separadamente em Production e QA, conferindo o project ref antes de confirmar.
- A API de Storage exige que o bucket esteja vazio. Os dois ambientes foram verificados com zero linhas, zero versões e versionamento desativado; portanto, não é necessário esvaziar ou apagar objetos.
- Nunca executar `DELETE FROM storage.buckets`, alterar o trigger `storage.protect_delete()` ou definir manualmente `storage.allow_delete_query`. O bloqueio é uma proteção intencional do Supabase para impedir inconsistências entre metadados e armazenamento.
- Após a exclusão, confirmar que `storage.buckets` não contém mais `darf-documents` em cada projeto e atualizar a Seção 19 do migration ledger.

A integração de gerenciamento disponível para esta manutenção não expõe a operação de exclusão física do Storage bucket. Até a ação administrativa via Dashboard/API, o estado permanece privado, sem objetos e sem policies; a exclusão física fica explicitamente pendente, não presumida como concluída.

Dashboards diretos:
- [Production — Storage Buckets](https://supabase.com/dashboard/project/qthvrxnldlttvyspnesc/storage/buckets)
- [QA — Storage Buckets](https://supabase.com/dashboard/project/iuthzochhxqhqawvymvu/storage/buckets)

Referência oficial: [Supabase JavaScript — deleteBucket()](https://supabase.com/docs/reference/javascript/file-buckets-deletebucket).

## Aprovação obrigatória de PR

As rulesets exigem PR, checks e resolução de conversas, mas não exigem aprovação adicional (0 revisores obrigatórios). Manter assim enquanto o repositório tiver somente um mantenedor ativo, evitando bloquear correções urgentes ou obrigar contratação/conta adicional. Rever se houver segundo mantenedor disponível.

## Limites Free preservados

- Supabase Auth Leaked Password Protection permanece desativada por limitação do plano Free.
- private.edge_rate_limits mantém RLS habilitado e nenhuma policy específica; o acesso segue restrito à RPC backend-only.
- Vercel continua no plano Hobby.
- Nenhuma funcionalidade que dependa de cobrança ou upgrade de plano deve ser habilitada.
