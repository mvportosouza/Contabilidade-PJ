# Compatibilidade do ESLint 10 com eslint-config-next

**Revisado em:** 2026-12-29  
**Repositório:** `mvportosouza/Contabilidade-PJ`

## Decisão

Manter ESLint 10.17.0 com `eslint-config-next@16.5.3`. Não fazer downgrade para ESLint 9 nem usar `--force`, `--legacy-peer-deps` ou overrides artificiais de peer dependencies apenas para ocultar os avisos do npm.

A documentação oficial do Next.js informa que `eslint-config-next` suporta ESLint 9 e 10. Desde `eslint-config-next@16.4.0`, o config também lida com a detecção padrão da versão do React no ESLint 10. A mesma documentação alerta que alguns plugins transitivos ainda não declaram ESLint 10 em seus metadados peer, podendo gerar warnings do gerenciador de pacotes.

Referências oficiais:
- [Next.js — ESLint](https://nextjs.org/docs/app/api-reference/config/eslint)
- [Next.js — atualização para a versão 16](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [ESLint — política de suporte de versões](https://eslint.org/version-support/)
- [ESLint 10 — alterações de compatibilidade](https://eslint.org/blog/2026/02/eslint-v10.0.0-released/)

## Árvore efetivamente instalada

| Pacote | Versão no lockfile | Peer ESLint declarado | Situação |
|---|---:|---|---|
| `eslint` | 10.17.0 | — | Linha atual do ESLint |
| `eslint-config-next` | 16.5.3 | `>=9.0.0` | Suporta ESLint 10 |
| `eslint-plugin-import` | 2.32.0 | Até ESLint 9 | Metadado upstream desatualizado |
| `eslint-plugin-jsx-a11y` | 6.10.2 | Até ESLint 9 | Metadado upstream desatualizado |
| `eslint-plugin-react` | 7.37.5 | Até ESLint 9.7 | Metadado upstream desatualizado |
| `eslint-plugin-react-hooks` | 7.1.1 | Inclui ESLint 10 | Compatível no peer range |
| `@typescript-eslint/*` | 8.74.0 | Inclui ESLint 10 | Compatível no peer range |

Os três warnings observados no build Vercel são `npm warn ERESOLVE overriding peer dependency`, associados a `eslint-plugin-import`, `eslint-plugin-jsx-a11y` e `eslint-plugin-react`. Eles representam a faixa declarada nos metadados desses plugins, não uma falha do lint ou do build.

## Evidência operacional

No commit Production `de6101d346680f9b27cb138362b840f2b65bd9e5`:
- `npm ci` concluiu;
- ESLint concluiu sem erros;
- testes unitários concluíram;
- build Next.js com Webpack concluiu e manteve a rota `/` estática;
- verificação de lockfile concluiu;
- type-check da Edge Function concluiu;
- auditoria de dependências concluiu sem vulnerabilidades;
- E2E read-only de Production concluiu com sucesso, incluindo navegação, autenticação, cofre, PDF, PWA/offline e CSP.

O aviso `npm warn Unknown env config "cache-dir"` é separado deste assunto e não deve ser confundido com os peer dependencies do ESLint.

## Por que não fazer downgrade

A linha ESLint 9 está em End of Life desde 2026-08-06; ela não recebe novos patches de segurança ou compatibilidade do projeto ESLint. Remover warnings do npm por downgrade reduziria o nível de suporte do linter e não é uma correção aceitável.

## Critério para encerrar o aviso

Reavaliar quando os mantenedores publicarem versões de `eslint-plugin-import`, `eslint-plugin-jsx-a11y` e `eslint-plugin-react` que declarem ESLint 10 em `peerDependencies`. Nessa ocasião:
1. atualizar apenas os plugins transitivos necessários, mantendo ESLint 10;
2. regenerar o `package-lock.json` com `npm install` normal;
3. confirmar que os warnings desapareceram sem `--force` ou `--legacy-peer-deps`;
4. executar lint, unitários, build, auditoria npm e E2E Preview antes de merge.

Até essa publicação upstream, a combinação atual permanece aprovada pela política de versões do Next.js e validada pelos workflows de CI/Production. O warning deve permanecer visível e documentado, sem ser mascarado.
