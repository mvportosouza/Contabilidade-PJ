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

## Repositório GitHub

O repositório estava público no último inventário da auditoria de 2026-12-26. A troca de visibilidade é uma configuração administrativa da conta/repositório, não uma mudança de código; confirmar e executar diretamente em GitHub > Settings > General > Danger Zone > Change repository visibility. Não tentar contornar essa configuração por commit ou automação de build.

## Storage legado DARF — exclusão física concluída (2026-12-26)

A funcionalidade documental de conciliação DARF foi removida da aplicação. O bucket físico `darf-documents` foi excluído pelo Supabase Dashboard em Production (`qthvrxnldlttvyspnesc`) e QA (`iuthzochhxqhqawvymvu`).

A verificação read-only posterior confirmou nos dois projetos:
- Nenhum registro `darf-documents` em `storage.buckets`.
- Zero objetos correspondentes em `storage.objects`.
- Nenhuma policy de Storage referenciando o bucket.
- Ambos os projetos permaneceram `ACTIVE_HEALTHY`.

As migrations históricas de criação e aposentadoria permanecem imutáveis para auditoria. A aplicação não possui uso funcional do bucket e não há ação administrativa pendente para essa remoção. Nenhum `DELETE` SQL foi executado nas tabelas internas do Storage e as proteções nativas do Supabase foram preservadas.

## Aprovação obrigatória de PR

As rulesets exigem PR, checks e resolução de conversas, mas não exigem aprovação adicional (0 revisores obrigatórios). Manter assim enquanto o repositório tiver somente um mantenedor ativo, evitando bloquear correções urgentes ou obrigar contratação/conta adicional. Rever se houver segundo mantenedor disponível.

## Limites Free preservados

- Supabase Auth Leaked Password Protection permanece desativada por limitação do plano Free.
- private.edge_rate_limits mantém RLS habilitado e nenhuma policy específica; o acesso segue restrito à RPC backend-only.
- Vercel continua no plano Hobby.
- Nenhuma funcionalidade que dependa de cobrança ou upgrade de plano deve ser habilitada.
