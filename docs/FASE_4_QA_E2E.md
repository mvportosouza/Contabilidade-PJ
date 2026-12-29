# FASE 4 — E2E de produção (somente leitura)

## Objetivo

Validar automaticamente a aplicação publicada em produção sem criar, editar ou excluir lançamentos, alterar configurações, enviar solicitações de redefinição de senha ou modificar dados financeiros.

## Cenários automatizados

- autenticação e persistência da sessão após recarregamento;
- bloqueio de acesso sem autenticação;
- navegação pelas abas principais;
- visualização das opções de configurações;
- visualização dos indicadores tributários;
- geração e abertura do PDF mensal;
- manifest, Service Worker e assets da PWA;
- shell autenticado após perda de rede;
- pré-cache e execução offline do Worker Argon2id e do bundle WASM;
- baseline CSP Report-Only sem alterar a política efetiva;
- erros de console na navegação inicial.

A suíte monitora requisições de escrita para `/rest/v1/` e falha se detectar método diferente de GET, HEAD ou OPTIONS. Nenhum cenário automatizado deve criar, editar ou excluir registros.

## Execução

O workflow `.github/workflows/e2e-real.yml` executa diariamente às 08:37 (horário de Brasília) e também pode ser iniciado manualmente pelo GitHub Actions.

Secrets necessários:

- `E2E_EMAIL`
- `E2E_PASSWORD`

Use uma conta autorizada a visualizar os dados de produção. A senha deve ser armazenada exclusivamente nos GitHub Actions Secrets.

## Limitações

O teste de login cria uma sessão de autenticação e a aplicação pode renovar tokens automaticamente. Essas operações de autenticação não alteram os lançamentos. A suíte não testa gravação/sincronização de dados, exclusão de conta, redefinição de senha ou qualquer operação de escrita.
