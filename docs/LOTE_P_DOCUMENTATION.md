# Lote P — Documentation Cleanup

## Objetivo

Atualizar a documentação do projeto para refletir o estado atual do código e da infraestrutura, remover referências de versões antigas e registrar os lotes recentes.

## Versões registradas no momento do Lote P

Esta seção é um snapshot histórico do `package.json` na data em que o Lote P foi escrito; não deve ser usada como inventário atual:

- Next.js `^16.3.3`
- React / React DOM `^19.3.1`
- ESLint `^9.39.4`
- `eslint-config-next` `^16.3.3`
- Vitest `^4.1.12`

## Estado atual da stack (26/12/2026)

Consulte sempre `README.md` e `package.json` + `package-lock.json`. No inventário atual, o projeto utiliza Next.js 16.5.3, React/React DOM 19.3.1, Recharts 3.11.3, Supabase JS 2.121.0, ESLint 10.17.0, `eslint-config-next` 16.5.3 e Vitest 5.1.2. A Edge Function `delete-account` fixa Supabase JS 2.121.0 em `supabase/functions/delete-account/deno.json` e é validada com Deno 2.9.10.

O CI utiliza Node.js 24 e Deno 2.9.10.

## Limpeza realizada

- README atualizado de Next.js 14 / React 18 para Next.js 16 / React 19.
- Referências antigas de versões foram removidas do README.
- A documentação dos lotes H, K e O foi alinhada ao estado atual.
- Documentação dos lotes M e N foi adicionada para registrar as alterações de infraestrutura/CI e segurança do Supabase.
- README passou a apontar para a documentação dos lotes relevantes.
- A documentação mantém a regra de não alterar o layout da aplicação.

## Escopo

Este lote é exclusivamente documental.

Não altera:

- componentes visuais;
- estilos;
- layout;
- regras de negócio;
- dados do usuário;
- schema do banco;
- fluxo de autenticação;
- Service Worker;
- pipeline de CI.

## Critério de conclusão

O Lote P está concluído quando:

- [x] README reflete Next.js 16 / React 19.
- [x] Referências antigas de Next.js 14 / React 18 foram removidas do README.
- [x] Lotes H, K, M, N e O estão documentados.
- [x] README contém a estrutura de documentação dos lotes.
- [x] Nenhuma alteração de layout foi introduzida.
