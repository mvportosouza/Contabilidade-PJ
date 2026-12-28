# Proposta de criptografia do cache financeiro local

**Status:** desenho técnico para revisão; nenhuma alteração de armazenamento foi aplicada.  
**Data da inspeção:** 2026-12-28  
**Escopo:** cache do navegador/PWA e fila de sincronização offline.

## 1. Inventário confirmado no código

A inspeção de `lib/storage.js` na linha principal confirmou:

- O snapshot financeiro é salvo em `localStorage` na chave `pj_app_state_cache_v3_<userId>`.
- A fila offline guarda outro snapshot completo em `pj_app_state_sync_queue_v2_<userId>`.
- Os dois envelopes são serializados com `JSON.stringify`; portanto, os valores do estado financeiro ficam legíveis para qualquer código com acesso à origem.
- Ainda existem caminhos de leitura/migração de chaves antigas: cache `v2`, fila `v1` e chaves legadas `pj_tx2`, `pj_favs2`, `pj_pl`, `pj_plm`, `pj_ctb`, `pj_irrf`, `pj_das_paid`, `pj_socios` e `pj_empresa`.
- O estado mantém `STORAGE_VERSION = 3`; cache e fila são separados e ambos precisam ser tratados numa migração.
- O Supabase Auth usa `storageKey: 'contabilidade-pj-auth'` com sessão persistida, auto-refresh e PKCE. Essa sessão não deve ser confundida com a chave criptográfica do cofre.
- O Service Worker `public/sw.js` não intercepta `/api/` e não cacheia respostas Supabase. Seu cache versionado contém shell, assets estáticos e arquivos `/_next/static/`, não snapshots financeiros.
- Logout chama `clearStorageCache()` com `clearLocal=true`; a exclusão explícita da conta também limpa o estado local após excluir o registro remoto.

**Conclusão do inventário:** criptografar somente o cache principal é insuficiente. A fila de sincronização também contém dados financeiros completos e precisa ser criptografada na mesma transação lógica.

## 2. Modelo de ameaça e limites

### O que a criptografia local deve proteger

1. Cópias dos valores financeiros extraídas isoladamente do `localStorage` sem o segredo de desbloqueio.
2. Inspeção casual dos envelopes e da fila em ferramentas do navegador.
3. Cópias de armazenamento que não incluam o segredo mantido fora do storage persistente do site.

### O que não deve ser prometido

- **Não protege contra XSS ou JavaScript malicioso na própria origem enquanto o cofre estiver desbloqueado.** Esse código pode chamar a rotina legítima de descriptografia ou ler os dados em memória.
- Não protege contra extensão de navegador com permissão ampla, malware ativo, keylogger, comprometimento da conta ou dispositivo desbloqueado.
- Não equivale a criptografia integral do disco ou do perfil do navegador.
- Não criptografa a cópia remota no Supabase; o RLS e os controles do servidor continuam sendo a fronteira de acesso da nuvem.
- Um `CryptoKey` não extraível guardado no IndexedDB, sem um segredo externo, não é considerado suficiente: o JavaScript da mesma origem ainda pode solicitar operações de descriptografia. Não deve ser anunciado como proteção contra XSS nem contra cópia integral do perfil do navegador.

## 3. Alternativas avaliadas

| Alternativa | Vantagem | Limitação | Decisão |
|---|---|---|---|
| `CryptoKey` não extraível no IndexedDB | Baixa fricção e integração simples com Web Crypto | A mesma origem pode usar a chave; não oferece uma fronteira suficiente contra XSS ou cópia de todo o perfil | Não usar isoladamente como solução de segurança |
| Chave derivada de access/refresh token Supabase | Não cria uma senha adicional | Tokens mudam, expiram/renovam, são parte da sessão persistida e não são um segredo independente do mesmo storage | Rejeitada |
| Chave derivada de senha local exclusiva do cofre | O segredo não precisa ficar armazenado no site; funciona offline após desbloqueio | Exige novo segredo por dispositivo, desbloqueio e recuperação explícita; perder a senha pode tornar alterações offline irrecuperáveis | Opção preferida para protótipo |
| Chave exclusivamente no servidor | Gestão central e recuperação de acesso | Não permite descriptografar cache quando o dispositivo está offline | Incompatível com o requisito offline |

## 4. Arquitetura proposta para protótipo

### Segredo e derivação

- Cada dispositivo recebe um salt aleatório, não secreto, gerado com `crypto.getRandomValues`.
- A pessoa define uma senha/frase própria para desbloquear o cofre local. Ela é distinta do token Supabase e não deve ser salva em `localStorage`, `sessionStorage`, cookies ou IndexedDB.
- Derivar uma chave AES-GCM de 256 bits com PBKDF2-HMAC-SHA-256 e parâmetros de custo calibrados em Safari/iOS e navegadores desktop. O número de iterações só será fechado após benchmark nos dispositivos-alvo; não usar número arbitrário que prejudique o iPhone.
- A chave derivada permanece apenas em memória durante o período desbloqueado e deve ser descartada nas transições de logout/lock. JavaScript não oferece garantia de zeroização física da memória.

### Formato do envelope

Proposta de envelope versionado, sem plaintext financeiro:

```json
{
  "version": 4,
  "crypto": "AES-GCM",
  "kdf": "PBKDF2-SHA-256",
  "salt": "<base64>",
  "iterations": "<calibrated integer>",
  "iv": "<unique 96-bit nonce, base64>",
  "ciphertext": "<authenticated ciphertext, base64>",
  "remoteUpdatedAt": "<timestamp or null>",
  "localUpdatedAt": "<timestamp>",
  "dirty": true
}
```

- Gerar IV novo e imprevisível a cada gravação; nunca reutilizar IV com a mesma chave.
- Autenticar como AAD o identificador do usuário, tipo do payload (`cache` ou `sync-queue`) e versão do envelope para impedir troca entre contas/tipos.
- Criptografar snapshot e fila separadamente, ambos com o mesmo contexto de dispositivo/usuário.
- Manter somente metadados mínimos fora do ciphertext; nenhum lançamento, valor, pró-labore, tributo, CNPJ ou conteúdo de empresa deve ficar em texto claro.
- A autenticação AES-GCM deve fazer qualquer senha incorreta, IV alterado ou ciphertext adulterado falhar fechado.

### Desbloqueio e ciclo de vida

- Após autenticar a conta Supabase, solicitar o segredo local se existir cache criptografado.
- Sem conexão, permitir desbloqueio com a senha local já configurada naquele dispositivo e carregar a fila pendente.
- Bloquear automaticamente após logout; avaliar timeout de inatividade e mudança de usuário em fase posterior.
- Em outro dispositivo, o cofre é criado de forma independente. A chave/senha local não é sincronizada pelo backend.
- Perder a senha local não pode ser disfarçado como cache vazio: mostrar estado explícito de cofre bloqueado. Com internet, permitir descartar somente o cache local e rehidratar a cópia remota após confirmação; sem internet, não apagar ou substituir a única cópia de alterações pendentes.

## 5. Migração sem perda de dados

A migração v3 → v4 precisa preservar a regra atual de prioridade da fila pendente.

1. Detectar cache e fila antigas antes de qualquer limpeza. Nunca consultar a nuvem e substituir estado local quando `dirty=true` ou a fila existe.
2. Solicitar/configurar o segredo do cofre.
3. Normalizar os envelopes antigos em memória, sem apagar nenhuma chave v1/v2/v3.
4. Criptografar cache e fila num novo par de chaves v4, cada um com IV independente.
5. Gravar ambos como temporários e ler novamente; descriptografar e comparar igualdade estrutural com os estados originais.
6. Somente após a validação de ambos, promover os envelopes v4 e confirmar leitura por `sGet`/rotina interna.
7. Somente depois da confirmação, remover os envelopes antigos em plaintext.
8. Se qualquer etapa falhar, manter os originais intactos e sinalizar erro recuperável. Nunca converter falha de descriptografia em `emptyState()` e nunca limpar uma fila pendente para “recuperar” a interface.

As migrações históricas atuais devem permanecer legíveis até a conclusão da verificação. Não fazer limpeza de dados por tentativa.

## 6. Requisitos de testes

### Unitários

- Round-trip com acentos, arrays, mapas, nulos e valores monetários decimais.
- Senha incorreta, ciphertext truncado, IV inválido e AAD de usuário/tipo diferente falham sem devolver estado parcial.
- IV diferente a cada gravação.
- Migração de cache v2/v3 e fila v1/v2.
- Migração com `dirty=true` preserva exatamente snapshot, `baseUpdatedAt`, fila e timestamps.
- Falha em cada ponto de gravação mantém a origem antiga íntegra.
- Logout limpa chave em memória sem apagar dados remotos.
- Troca de usuário nunca permite abrir o cache da conta anterior.

### Integração/E2E

- Login online e desbloqueio do cofre.
- Edição offline, fechamento/reabertura do PWA, novo desbloqueio e dados íntegros.
- Sincronização após voltar online, sem duplicar lançamentos.
- Conflito remoto conserva o snapshot criptografado pendente.
- Perda da senha online rehidrata a cópia remota apenas após confirmação explícita; perda da senha offline não destrói ciphertext ou fila.
- Safari/iOS PWA, Chrome desktop, duas abas, atualização do Service Worker, baixa quota e queda de rede.
- Verificar que `localStorage` e fila não contêm o texto de lançamento/empresa/valores em v4.

## 7. Critérios de aceite antes de implementar

1. Decisão de UX: senha local exclusiva ou reuso consciente da senha de conta, com efeitos de redefinição documentados. A recomendação é senha local exclusiva para que reset de credencial Supabase não destrua o cofre.
2. Definição de recuperação. Sem recuperação criptográfica do ciphertext, o fluxo precisa deixar explícito que uma senha esquecida não recupera alterações exclusivamente offline.
3. Protótipo validado em iOS Safari/PWA e Desktop com benchmark do KDF, persistência e retomada offline.
4. E2E de escrita QA aprovado 4/4 ou extensão específica da suíte com casos de cofre.
5. Backup/exportação: manter o mecanismo de backup criptografado existente independente do cache local, e testar importação após migração.

## 8. Estado

Este documento é somente uma proposta de projeto e threat model. **Nenhuma criptografia, chave, prompt de senha, migração ou alteração de armazenamento está implementada por ele.** O armazenamento v3 e a fila atual permanecem inalterados. Não promover uma mudança para Production até os critérios acima passarem.

## 9. Protótipo isolado de Web Crypto — 2026-12-28

Foi criado um módulo experimental `lib/localVaultCrypto.js` com testes unitários para validar a mecânica criptográfica sem conectar o recurso ao fluxo atual de persistência:

- PBKDF2-HMAC-SHA-256 com custo inicial de 600.000 iterações e salt de 128 bits aleatório por cofre.
- Chave AES-GCM de 256 bits, não extraível, derivada apenas em memória; IV novo de 96 bits por gravação e tag de autenticação de 128 bits.
- AAD vincula o ciphertext ao usuário e ao tipo de registro (`cache` ou `sync-queue`), impedindo troca entre contas/propósitos.
- Senha errada, ciphertext alterado, conta errada e tipo de registro errado falham fechados com erro de desbloqueio genérico.
- O descritor KDF (salt/custo) é metadado não secreto; a passphrase e CryptoKey nunca são persistidas pelo módulo.

**Limite do protótipo:** o módulo não é importado por `lib/storage.js`; nenhum valor atual de `localStorage` foi migrado, apagado ou cifrado. Ele valida a primitiva e o contexto autenticado em Node/Web Crypto, mas não prova desempenho de Safari/iOS, UX de desbloqueio, recuperação, migração transacional nem resistência a XSS. Não é uma feature pronta para produção.

O custo de 600.000 PBKDF2 foi adotado como piso conservador de protótipo, não como decisão final de KDF. A orientação OWASP prefere Argon2id (ou scrypt quando Argon2id não estiver disponível) e cita PBKDF2-HMAC-SHA-256 600.000 em cenários com requisito FIPS-140; o algoritmo definitivo deve ser reavaliado antes da integração e medido no iPhone/Safari. Fonte: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

Critério de avanço: benchmark no navegador alvo, decisão explícita de senha/recuperação, migração cache+queue em transação lógica e E2E QA com escrita/restore/offline antes de qualquer uso real.


## 11. Benchmark real no iPhone e seleção do KDF — 2026-12-28

O benchmark executado pelo usuário no iPhone (Safari/WebKit, Preview Vercel) retornou:

| PBKDF2-HMAC-SHA-256 | Mediana | Faixa observada |
|---:|---:|---:|
| 600.000 iterações | 90 ms | 89–91 ms |
| 800.000 iterações | 118 ms | 117–118 ms |
| 1.000.000 iterações | 149 ms | 148–149 ms |
| 1.200.000 iterações | 178 ms | 176–180 ms |

O teste AES-GCM utilizou payload sintético de 1.000 registros (119,3 KB): criptografia 2 ms, descriptografia 1 ms e integridade confirmada. O benchmark não leu dados de negócio, não acessou Supabase e não persistiu resultados.

### Decisão técnica após a medição

Os tempos comprovam que PBKDF2 em até 1,2 milhão de iterações é operacionalmente viável nesse dispositivo, mas **não determinam o KDF final**. A recomendação OWASP atual prioriza Argon2id por ser memory-hard; PBKDF2-HMAC-SHA-256 com 600.000 iterações é a opção indicada na Cheat Sheet quando existe exigência FIPS-140. Este projeto não tem uma exigência FIPS identificada, logo não devemos escolher PBKDF2 apenas por já estar implementado.

Próximo experimento obrigatório:
- Comparar Argon2id WASM com os parâmetros mínimos OWASP `m=19 MiB, t=2, p=1` e também `m=46 MiB, t=1, p=1`, medindo tempo, pico de memória, impacto na interface e falhas do Safari/iOS.
- A opção de biblioteca sob avaliação é `hash-wasm@4.13.0`: zero dependências, Argon2id v1.3, ~11 KB gzip para a primitiva, suporte a navegadores atuais e Web Workers. A execução deverá ocorrer em Web Worker para evitar bloquear a thread principal; a CSP precisa permitir WebAssembly de forma restrita e testada, sem abrir `unsafe-eval`.
- Somente se Argon2id não for compatível ou não tiver desempenho aceitável no Safari/iOS, reavaliar PBKDF2-HMAC-SHA-256 com 1,2 milhão de iterações como fallback documentado, junto com uma frase-senha de alta entropia e chave de recuperação independente.

### Recuperação e gerenciamento da chave

O fluxo de produção proposto continua usando uma chave de dados aleatória (DEK) para criptografar cache e fila, com dois invólucros independentes: um derivado da frase-senha do dispositivo e outro de uma chave de recuperação aleatória. A senha de desbloqueio nunca é armazenada; a chave de recuperação deve ser exportada para o usuário e confirmada antes de apagar qualquer plaintext antigo. Trocar a senha local reempacota a mesma DEK; a chave de recuperação permite recuperar a DEK e escolher nova senha.

O fluxo não pode:
- armazenar a frase-senha, DEK ou chave de recuperação no localStorage/IndexedDB;
- remover o cache/fila em plaintext até concluir gravação temporária, leitura de volta, descriptografia e comparação estrutural dos dois registros criptografados;
- usar o Supabase Auth token como segredo de criptografia;
- substituir uma fila offline pendente por dados remotos na falha de desbloqueio ou na perda de senha;
- apresentar criptografia local como proteção contra XSS enquanto o app está desbloqueado.

### Estado operacional

- PR #216 (página estática de benchmark) foi fechado sem merge depois que o usuário executou o teste no Preview. A rota de diagnóstico não será publicada em Production.
- A primitiva PBKDF2/AES-GCM em `lib/localVaultCrypto.js` permanece experimental e sem importação por `lib/storage.js`.
- Nenhum dado existente foi criptografado, removido ou migrado.
- Ainda não há uma política de KDF final nem uma decisão de UX de recuperação; estas serão fechadas após o teste Argon2id em iOS.

Fontes técnicas:
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) — recomenda Argon2id com pelo menos 19 MiB, duas passagens e paralelismo 1; PBKDF2-HMAC-SHA-256 600.000 é referenciado para ambientes com requisito FIPS-140.
- [hash-wasm — documentação oficial](https://github.com/Daninet/hash-wasm) — API Argon2id, distribuição WASM, execução em browsers e Web Workers.

## 12. Protótipo de keyring com recuperação independente — 2026-12-28

Um segundo avanço experimental adiciona ao módulo `lib/localVaultCrypto.js` o conceito de DEK aleatória por dispositivo/conta, não extraível, com dois invólucros independentes:

1. Uma chave de wrapping derivada da frase-senha local.
2. Uma recovery key aleatória de 256 bits, exibida somente uma vez ao fluxo chamador e nunca incluída no objeto keyring persistível.

O keyring persistível contém somente salt/parâmetros KDF e os dois ciphertexts de wrapping. O DEK em memória é importado como `CryptoKey` não extraível; os bytes brutos são zerados em melhor esforço após importação. A troca de senha reempacota o mesmo DEK e mantém a recovery wrapper, sem recifrar cache/fila.

O módulo segue sem integração com `storage.js`. A recuperação key exige um fluxo de exportação e confirmação que ainda não está implementado na interface. Não ativar nem persistir keyring até a UX de recovery ser aprovada e a migração cache+fila ter um protocolo de commit recuperável.

Testes adicionados:
- DEK não extraível e recovery key ausente do objeto persistível;
- abertura do mesmo payload pela frase-senha e recovery key;
- falha fechada para credenciais incorretas;
- troca de senha preservando payloads existentes e recovery wrapper;
- isolamento por `userId`.

O protótipo ainda herda PBKDF2 e não define o KDF final. A próxima etapa compara Argon2id em Web Worker, conforme a seção 11.


## 14. Resultado real Argon2id × PBKDF2 no iPhone — 2026-12-28

O usuário executou a comparação na página temporária pelo Safari/WebKit do iPhone. A ferramenta completou 12/12 Workers; todos os cenários Argon2id retornaram 32 bytes. Foram três amostras independentes por perfil, com um Worker novo a cada amostra.

| Perfil | Mediana KDF | Faixa KDF | Mediana total Worker |
|---|---:|---:|---:|
| PBKDF2-HMAC-SHA-256 · 600.000 | 98 ms | 96–113 ms | 181 ms |
| PBKDF2-HMAC-SHA-256 · 1.200.000 | 184 ms | 183–217 ms | 273 ms |
| Argon2id · 19 MiB · t=2 · p=1 | 143 ms | 133–319 ms | 266 ms |
| Argon2id · 46 MiB · t=1 · p=1 | 148 ms | 134–154 ms | 229 ms |

### Análise e decisão provisória

A medição de 46 MiB ficou 50 ms acima de PBKDF2 600k, mas 36 ms abaixo de PBKDF2 1,2 milhão; a mediana de KDF foi 148 ms e o tempo total do Worker foi 229 ms. A faixa de três amostras foi relativamente estreita (134–154 ms).

O perfil de 19 MiB apresentou mediana ligeiramente menor (143 ms), porém uma faixa muito mais larga (133–319 ms), apesar de o tempo total do Worker (266 ms) também ter sido semelhante. Com apenas três amostras por perfil, isso é um sinal de variabilidade, não uma prova estatística de instabilidade persistente.

A OWASP lista `m=47104 KiB, t=1, p=1` e `m=19456 KiB, t=2, p=1` como configurações mínimas equivalentes em defesa, representando a troca entre mais RAM e menos passagens versus menos RAM e mais CPU. Fonte: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

**Decisão para o próximo protótipo: Argon2id v1.3, m=47.104 KiB (46 MiB), t=1, p=1, saída de 32 bytes e salt aleatório de 16 bytes.** Motivos: o iPhone testado concluiu 12/12 Workers; o tempo mediano é compatível com a UX esperada; o tempo total de 229 ms inclui a criação/carregamento do Worker e ficou abaixo do PBKDF2 1,2M (273 ms); a variação observada foi menor que a do perfil de 19 MiB.

Essa escolha é **provisória para o protótipo**, não liberação de produção. Uma única família de iPhone e três amostras não medem pico de RAM, pressão de memória, comportamento térmico, dispositivos mais antigos ou retomada PWA offline. Não concluir que o perfil de 46 MiB é adequado para todos os dispositivos sem ensaios adicionais.

### Próximos gates obrigatórios

1. Implementar Argon2id por Web Worker com `CryptoKey` não extraível no chamador, sem enviar a chave em texto claro a storage. Tratar timeout, worker error, encerramento e ausência de WebAssembly como falha explícita; não fazer downgrade silencioso para PBKDF2.
2. Tornar o script do Worker e o bundle WASM disponíveis offline após instalação/atualização do Service Worker. O caminho de unlock offline não pode depender de CDN/rede.
3. Medir em mais um iPhone/iPad de classe inferior ou com memória limitada e em desktop. Incluir teste de pressão de memória, app em background e retorno ao foreground; medir mediana, p95 e falhas, não só três amostras.
4. Validar que a CSP de Production permite apenas a compilação WASM necessária, sem `unsafe-eval`, e manter testes E2E de CSP/enforcement.
5. Desenvolver migração recoverable de cache e fila, com temporary write, read-back, decrypt, comparação estrutural e commit atômico lógico. Nenhuma origem plaintext pode ser apagada antes de ambos os payloads cifrados e validados.
6. Passar E2E QA de escrita/backup/restore/offline e validar a recuperação por chave independente antes da integração ao armazenamento real.

O PR #222 é exclusivamente a ferramenta temporária de diagnóstico e será fechado sem merge. A página, o Worker de benchmark, o bundle de diagnóstico e a exceção CSP de Preview não serão promovidos à Production.

**Estado do repositório após esta medição:** `lib/localVaultCrypto.js` ainda usa PBKDF2; sua DEK/recovery key continua um protótipo não importado por `lib/storage.js`. Cache v3, fila v2, Supabase, PWA e dados financeiros permanecem inalterados.


## 15. Protótipo Argon2id em Worker e pré-cache offline — 2026-12-28

O protótipo isolado de `lib/localVaultCrypto.js` passa a criar descritores Argon2id v1.3 por padrão, usando o perfil medido no iPhone: 47.104 KiB, t=1, p=1, salt aleatório de 16 bytes e saída de 32 bytes.

- A derivação real acontece em `public/local-vault-kdf.worker.js`; o Worker carrega o bundle self-hosted `hash-wasm@4.13.0` (MIT) por `importScripts`.
- O Worker valida estritamente o perfil, retorna somente os 32 bytes derivados por transferable ArrayBuffer; o chamador importa os bytes como AES-GCM `CryptoKey` não extraível e tenta zerar o buffer em melhor esforço.
- Erro de Worker, timeout, indisponibilidade do Worker ou falha WASM resulta em erro explícito. Não existe fallback automático para PBKDF2.
- Descritores PBKDF2 v1 já existentes continuam aceitos para leitura; podem ser atualizados para Argon2id pelo fluxo de rewrap sem mudar DEK, ciphertexts ou recovery wrapper.
- O Service Worker v14 pré-carrega worker e bundle no app shell e usa cache-first/fallback offline para esses assets estáticos.
- A permissão `'wasm-unsafe-eval'` é adicionada apenas ao CSP efetivo de Preview neste PR. Production CSP permanece sem a diretiva.
- Não há integração com `lib/storage.js`, nem migração ou cifra do cache/fila atual. O protótipo não altera Supabase ou dados.

Testes:
- Unitários usam Worker controlado para verificar descriptor, validação, derivação AES-GCM não extraível, PBKDF2 legado, falha fechada e rewrap para Argon2id.
- E2E Preview verifica que Worker e bundle são pré-cacheados pelo SW e que a derivação real Argon2id (46 MiB) funciona após ficar offline, sem chamadas Supabase ou requisições de escrita.

Este protótipo não deve ser promovido à Production antes de teste em dispositivo com menos memória, retorno de app em background, validação de cache/restore offline em QA e fluxo de migração recoverable de cache + fila.

## 16. Plano de integração ao storage e migração recoverable — 2026-12-28

Esta seção converte o inventário atual em uma especificação de implementação. Ela **não altera o storage atual**. A primeira integração só poderá ocorrer em um PR separado, depois de UX de configuração/recuperação aprovada e do workflow manual E2E QA de escrita/backup/restore/offline aprovado.

### 16.1 Contrato do storage atual que deve ser preservado

A inspeção de lib/storage.js (859 linhas na revisão de 2026-12-28) confirmou o caminho crítico:

| Responsabilidade | Funções atuais | Invariante obrigatório |
|---|---|---|
| Ler cache | readLocalEnvelope(userId) | Cache local pertence ao userId; dirty não pode ser substituído pela nuvem |
| Gravar cache | writeLocalEnvelope(userId, envelope) | Persistência local precisa retornar sucesso verificável |
| Ler fila | readSyncQueue(userId) | A fila guarda snapshot completo e baseUpdatedAt |
| Gravar fila | writeSyncQueue(userId, state, baseUpdatedAt) | Mudança offline precisa ser durável antes de liberar o save |
| Sincronizar | syncQueue(userId) | Conflito ou falha de rede mantém a fila; sucesso atualiza cache e só depois remove fila |
| Inicializar | loadStateInternal() | Se queue existe, ela ganha prioridade sobre qualquer leitura remota |
| Snapshot/backup | replaceState(nextState) | Online é remote-first; offline substitui local + fila como operação lógica |
| Chaves individuais | sGet(key), sSet(key, value) | Toda leitura/gravação passa por um único snapshot normalizado |
| Limpeza | removeLocalState(userId), clearStorageCache(), deleteAllAppData() | Logout, lock e exclusão de conta não são a mesma operação |

Fontes de risco identificadas:
- readLocalEnvelope migra cache legado v2 e pode apagar a chave antiga.
- readSyncQueue migra fila v1 e pode apagar a fila antiga.
- loadStateInternal reconstrói fila ausente quando cache tem dirty=true.
- syncQueue grava cache limpo e remove fila após retorno remoto saved.
- sSet grava cache e fila antes de iniciar sincronização.
- replaceState é usado no caminho de restauração/importação e não pode tornar um backup parcialmente aplicado.
- AuthGate chama syncPendingChanges() imediatamente quando a sessão é restaurada; com cofre configurado, essa chamada deve aguardar unlock.
- AuthGate.signOut chama clearStorageCache() sem parâmetros; o significado atual não pode acidentalmente apagar ciphertext de uma conta que apenas está fazendo logout.

### 16.2 Estado explícito do cofre

O módulo de storage deve expor uma máquina de estados, separada do status de sincronização:

| Estado do cofre | Comportamento |
|---|---|
| unconfigured | Comportamento legado somente até o usuário optar por configurar o cofre; não misturar silenciosamente usuários |
| setup-required | Existem fontes plaintext e nenhuma migração foi iniciada |
| migration-pending | Há staging ou journal de migração; retomar/validar antes de abrir dados |
| locked | Existe keyring/ciphertext, mas não há DEK em memória; não carregar estado vazio nem sincronizar |
| unlocked | DEK não extraível está em memória para exatamente um userId |
| recovery-required | Passphrase não abre o wrapper; exigir recovery key, sem descartar ciphertexts |
| integrity-error | Wrapper, cache ou fila falhou na autenticação/validação; preservar todos os bytes para diagnóstico/recuperação |

O estado atual currentStatus.state (idle, offline, syncing, pending, conflict, error) continua sendo o status de sync. Não sobrepor os conceitos de “cofre bloqueado” e “fila pendente”.

### 16.3 Limites de persistência e transação

**Recomendação para v4: IndexedDB como store transacional de ciphertext**, mantendo os keys v1/v2/v3 em localStorage como fontes somente durante a migração. IndexedDB permite commit de metadata/keyring, cache e fila na mesma transação; criptografia/descriptografia deve ocorrer antes da transação, porque awaits de Web Crypto dentro de transações IndexedDB podem permitir que elas fechem automaticamente.

Estrutura lógica proposta (nomes sujeitos à implementação):
- database contabilidade-pj-vault, versão 1;
- object store vault_meta: keyring persistível, userId, vault schema/version e migration marker;
- object store encrypted_records: cache e sync-queue separados, com version, IV, ciphertext e metadados mínimos;
- índices/chaves isolados por userId e tipo de registro; AAD inclui os mesmos dois campos.

Nunca persistir no IndexedDB ou localStorage:
- passphrase;
- recovery key em claro;
- raw DEK ou bytes da chave AES;
- estado financeiro plaintext após a conclusão da migração.

Persistir somente:
- salt/KDF params (não secretos);
- wrappers AES-GCM da DEK;
- ciphertexts autenticados de cache e fila;
- timestamps/baseUpdatedAt e marker mínimo necessário para recuperação.

### 16.4 Migração v3/plaintext → vault v4 sem perda

O código legado de leitura/migração não pode ser invocado antes de capturar fontes originais: suas rotinas v2/v1 atuais podem mover dados e remover a origem. Implementar um migrator separado, idempotente e testável.

1. **Snapshot e inventário:** bloquear sync automático; capturar bytes originais de cache v3, cache legado v2/v1, fila v2/v1 e todas as chaves legadas de negócio. Não normalizar/apagar fontes em lugar algum ainda.
2. **Classificação:** determinar snapshot atual e fila pendente usando as mesmas regras de prioridade de loadStateInternal; se queue existir, queue é a fonte local prioritária. Se cache tem dirty=true sem queue, reconstruir em memória como ocorre hoje, sem limpar origem.
3. **Configuração:** criar keyring Argon2id e recovery key; exigir que o usuário exporte a recovery key e conclua confirmação antes de iniciar migração de plaintext.
4. **Derivação:** criar DEK aleatória e wrappers independentes da passphrase e recovery key. Guardar a DEK apenas em memória.
5. **Criptografia pré-commit:** cifrar cache e fila separadamente com AES-GCM e AAD distinto; preservar exatamente state, baseUpdatedAt, remoteUpdatedAt, localUpdatedAt, dirty e queuedAt conforme os formatos atuais.
6. **Verificação pré-transação:** validar estrutura de ambos ciphertexts, tamanhos, version, salt/IV, e descriptografar os dois com a DEK em memória; comparar estruturalmente com os snapshots em plaintext.
7. **Commit IndexedDB único:** em uma única transação, gravar keyring (wrappers somente), cache cipher, queue cipher (ou tombstone explícito quando não havia fila) e um migration marker committed. Não executar criptografia dentro da transação IndexedDB. A transação deve ser aguardada até complete; error/abort é falha.
8. **Read-back:** ler de volta registros committed de IDB, descriptografar ambos, comparar com snapshots em memória e confirmar que queue continua com o mesmo baseUpdatedAt.
9. **Limpeza pós-commit:** somente depois de read-back bem-sucedido, remover localStorage plaintext v1/v2/v3 e chaves legadas. O marker committed permite completar essa limpeza idempotentemente caso o app feche antes de terminar.
10. **Abertura:** somente após confirmar commit e leitura, liberar status unlocked ao App/AuthGate.

Se o processo parar:
- antes do commit IDB: nenhuma fonte plaintext é apagada; ao reiniciar, retomar staging ou oferecer retry;
- durante transação: IDB aborta atomicamente, e plaintext continua sendo a fonte íntegra;
- após commit, antes de limpar plaintext: marker committed indica que IDB é autoritativo; read-back valida e a limpeza pode ser repetida;
- se read-back falhar: marcar integrity-error, não limpar plaintext residual, não acessar a nuvem para substituir queue, não devolver emptyState().

### 16.5 Regras de runtime após migração

- readLocalEnvelope e readSyncQueue tornam-se adaptadores assíncronos que só decifram quando o cofre daquele userId está unlocked.
- sGet, sSet, replaceState, syncQueue e loadState continuam sendo as APIs públicas de App, mas não podem expor plaintext se o cofre estiver locked.
- sSet: serializar/normalizar snapshot, cifrar cache + fila; persistir ambos em uma transação antes de resolver a promessa. A sincronização remota pode ocorrer depois, mantendo queue criptografada até sucesso.
- syncQueue: abrir/decriptar queue em memória, fazer save remoto como hoje; após saved, cifrar cache com updatedAt e, na mesma transação IDB, gravar cache e remover queue. Em conflict/offline, manter ciphertext de queue inalterado.
- replaceState: online continua remote-first; somente após saved a transação IDB troca cache e apaga queue. Offline, transação IDB grava novo cache dirty + fila com baseUpdatedAt sem destruir snapshot anterior se falhar.
- loadStateInternal: avaliar vault state antes de ler cloud; se queue cipher existe, decifrar queue e usar como prioridade absoluta. Só consultar Supabase quando não existe fila pendente.
- clearStorageCache deve separar lockInMemory (zerar/descartar referência de CryptoKey e caches em memória) de deleteEncryptedLocalVault (exclusão explícita de ciphertext/keyring).
- Logout: limpar sessão Supabase e bloquear DEK em memória, mas preservar ciphertext local para login posterior/recovery; não apagar automaticamente fila pendente.
- Troca de conta: bloquear DEK da conta anterior antes de qualquer leitura do novo userId; jamais tentar abrir ciphertext de um usuário com keyring de outro.
- Exclusão explícita da conta: após confirmação remota da exclusão, remover keyring e todos ciphertexts daquela conta; falha remota não deve apagar a cópia local.
- AuthGate: não chamar syncPendingChanges() antes do vault estar unlocked. Exibir tela de desbloqueio/recovery enquanto o App não está montado; o shell de login e autenticação continuam separados.
- Backup criptografado atual permanece independente. Testar export/import antes e depois do upgrade de keyring PBKDF2→Argon2id.

### 16.6 API alvo e semântica de falha

API interna sugerida para implementação (não criada nesta seção):
- getLocalVaultStatus(userId)
- createLocalVaultForUser(userId, passphrase)
- unlockLocalVaultForUser(userId, passphrase)
- recoverLocalVaultForUser(userId, recoveryKey, newPassphrase)
- lockLocalVault(userId)
- migrateLegacyStorageToVault(userId)
- deleteLocalVaultForUser(userId)

Falhas não podem ser traduzidas em null, cache vazio ou estado default:
- senha errada → recovery-required, ciphertext permanece;
- KDF Worker/WASM ausente ou timeout → erro explícito, sem downgrade automático;
- ciphertext adulterado/truncado → integrity-error;
- IndexedDB quota/unavailable → abortar migração, fontes antigas intactas;
- rede offline → preservar queue; não chamar save remoto;
- conflito remoto → manter queue ciphertext e usar o fluxo de resolução atual somente após unlock;
- usuário diferente → lock imediatamente e exigir seu próprio keyring.

### 16.7 Gates obrigatórios antes de integrar o storage

1. UX de setup passphrase/recovery e confirmação do backup da recovery key aprovada.
2. Ensaio Argon2id 46 MiB em pelo menos um dispositivo iOS de memória mais limitada que o testado, além do iPhone atual e desktop; medir p50/p95/falhas, background/foreground e quota.
3. E2E QA de escrita com conta exclusiva: criar/editar/excluir lançamento, restaurar backup, offline write, fechar/reabrir PWA, sincronizar ao voltar online, e conflitos.
4. Migração failpoint tests para cada etapa (antes/depois de writes, abort IDB, encerramento de página, falta de quota, read-back falho).
5. Testes de isolamento por usuário/duas abas/troca de sessão/logout/recovery key/rekey.
6. Validação Production CSP: Argon2id precisa de WebAssembly; se for necessário adicionar wasm-unsafe-eval à CSP efetiva, criar PR de segurança separado com prova de que unsafe-eval continua ausente e E2E do app completo. O protótipo atual só habilita WASM em Preview.
7. Só então PR separado de integração ao lib/storage.js/AuthGate; E2E QA write/restore/offline deve passar antes de qualquer promoção.

**Estado após PR #224:** o módulo Argon2id/Worker, bundle self-hosted e pré-cache SW v14 estão na main; lib/storage.js e components/AuthGate.jsx permanecem intactos. Cache v3, fila v2, plaintext, Supabase, backup e dados financeiros não foram migrados ou alterados. A Production CSP não permite WASM adicional e o App ainda não chama as novas APIs do vault. O cofre continua inativo.
