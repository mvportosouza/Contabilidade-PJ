# Cofre financeiro local — arquitetura e histórico de segurança

**Status atual (31/12/2026):** cofre local integrado ao fluxo de autenticação e persistência; cache e fila de sincronização local são cifrados em IndexedDB. Este arquivo preserva a evolução do desenho e dos protótipos; as seções antigas devem ser lidas como histórico. O estado normativo mais recente está na Seção 22 e prevalece sobre status/planos antigos nas seções anteriores.
**Escopo:** cache do navegador/PWA, fila offline, keyring local e fronteira entre proteção local e dados remotos.

> **Limite importante:** o cofre protege as cópias locais de cache e fila contra leitura isolada sem a frase-senha/recovery key. Ele **não cifra a coluna `public.app_state.state` no Supabase**: o snapshot remoto continua em JSONB e depende de autenticação, RLS por `auth.uid()` e controles do servidor. Portanto, não há criptografia ponta a ponta da cópia cloud. A mesma origem pode acessar dados em memória enquanto o cofre está desbloqueado; o mecanismo não promete proteção contra XSS ou dispositivo comprometido.

## 1. Inventário confirmado no código — estado atual

- `lib/storage.js` usa `readVaultState`/`writeVaultState` e delega o snapshot local ao `lib/localVaultStorageAdapter.js` quando o cofre do usuário existe.
- Cache e fila são cifrados separadamente com AES-GCM-256 e guardados no mesmo registro de IndexedDB por usuário. A atualização de ambos usa uma transação `readwrite` de snapshot, com controle de revisão para evitar sobrescrita concorrente.
- A DEK é uma `CryptoKey` AES-GCM não extraível, mantida em memória e vinculada ao `userId`. O keyring guarda dois invólucros cifrados: um derivado da frase-senha local e outro protegido por uma recovery key aleatória de 256 bits.
- A derivação padrão usa Argon2id v1.3 em Web Worker, com 47.104 KiB, t=1 e p=1. PBKDF2 permanece apenas para leitura de keyrings legados; indisponibilidade de Worker/WASM falha explicitamente, sem downgrade silencioso.
- `components/LocalVaultGate.jsx` exige a criação/desbloqueio do cofre, confirmação de armazenamento da recovery key e migração automática das cópias legadas. O bloqueio por inatividade ocorre após 30 minutos; logout/troca de conta descartam a referência da DEK em memória.
- `lib/localVaultMigration.js` só remove origens em texto claro após gravação, leitura de volta e verificação dos envelopes cifrados. Divergências, alterações concorrentes ou falhas preservam as cópias de origem para nova tentativa/revisão.
- `public/sw.js` pré-carrega o Worker Argon2id e o bundle WASM para permitir o desbloqueio local offline; não cacheia endpoints `/api/` nem respostas Supabase.
- A política CSP usa `'wasm-unsafe-eval'` apenas para compilar WebAssembly no Worker; não usa `'unsafe-eval'` nem `unsafe-inline`.
- O Supabase Auth usa `storageKey: 'contabilidade-pj-auth'` com sessão persistida e PKCE. A sessão da conta não é usada como segredo criptográfico do cofre.

**Conclusão atual:** cache e fila locais estão protegidos por criptografia em repouso no aplicativo. A cópia remota do estado no Supabase continua sem E2EE e deve permanecer identificada como risco residual de arquitetura, não como um defeito corrigível por simples configuração RLS.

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


## 17. Hardening de buffers temporários — etapa anterior à integração (2026-12-28)

A revisão do módulo crypto identificou quatro caminhos em que bytes temporários de plaintext ou de chave podiam permanecer referenciados após o uso. O hardening proposto:
- guarda o buffer UTF-8 entregue a Web Crypto e sobrescreve seus bytes em `finally` após cifrar;
- guarda o buffer retornado por `subtle.decrypt` e sobrescreve seus bytes em `finally` após parse, inclusive quando o JSON é inválido;
- sobrescreve bytes do desembrulho da DEK quando a autenticação falha ou o comprimento não é 32 bytes;
- garante que a tentativa de recovery key com comprimento inválido também percorra o `finally` de limpeza.

Os testes usam Web Crypto mockado para verificar que os mesmos buffers ficam zerados após sucesso ou falha. Isso é **best effort**: strings JavaScript são imutáveis e o motor do navegador pode manter cópias internas; não prometer apagamento físico da memória, proteção contra XSS ou isolamento contra código malicioso executando na mesma origem.

Esta etapa ainda não altera `lib/storage.js`, `AuthGate`, localStorage, IndexedDB, Supabase ou os dados financeiros. A implementação de persistência/migração continua bloqueada por seus próprios testes de failpoint e QA.


## 18. Fundação de persistência IndexedDB e migração recoverable — 2026-12-28

Foi preparada uma camada isolada de persistência, ainda sem conectar o fluxo financeiro de `lib/storage.js`:

- `lib/localVaultIndexedDb.js`: um único registro por usuário no IndexedDB contém keyring, envelope do cache e envelope da fila. O commit usa uma única transação `readwrite` e uma única operação `put`, evitando snapshots parciais entre cache e fila.
- `lib/localVaultMigration.js`: migra cache/fila versionados vinculados ao usuário e também as chaves globais legadas. Para as chaves globais, consulta primeiro o estado remoto da conta autenticada; combina lançamentos, favoritos e sócios por ID, preserva o registro atual da conta em colisões, combina mapas por chave com prioridade para a conta e preenche somente campos cadastrais vazios. O resultado é persistido como cache/fila criptografados com a revisão remota correta.
- As chaves antigas só são removidas depois da conferência. Falha na transação ou no read-back mantém as cópias antigas. Se uma limpeza antiga falhar após o commit criptografado verificado, o novo registro é mantido e a próxima execução repete a verificação antes de tentar finalizar a limpeza.
- Chaves globais sem `userId` são atribuídas ao usuário Supabase autenticado somente após uma leitura bem-sucedida do estado remoto dessa mesma conta. A associação e o merge são automáticos, sem tela de revisão ou confirmação manual. O snapshot e a fila são cifrados com AAD por tipo, relidos e descriptografados antes da remoção das origens em texto claro.
- `lib/localVaultSession.js`: mantém a DEK exclusivamente em memória, restringe o acesso ao mesmo `userId`, bloqueia ao trocar de usuário e renova o timeout de inatividade de 30 minutos. Logout/lock descarta a referência da chave sem apagar ciphertexts.
- Testes cobrem gravação/leitura, isolamento por usuário, prioridade da fila, reconstrução de fila perdida, migração idempotente e falha da transação sem apagar dados de origem; também cobrem timeout e troca de usuário.

**Limite desta etapa:** estes módulos ainda não são chamados por `lib/storage.js` nem por `AuthGate`. Portanto, o cache v3 e a fila v2 continuam sendo lidos e gravados pelo mecanismo antigo; a proteção não está ativada no uso real. A integração requer um passo posterior que faça os métodos de leitura/gravação assíncronos e o fluxo de desbloqueio uma única vez por sessão, com E2E QA de escrita/backup/restore/offline antes de qualquer ativação.


## 19. Integração candidata ao AuthGate e ao storage — 2026-12-28

Esta etapa prepara a primeira integração funcional em branch isolada; não está promovida à Production.

### Acesso e desbloqueio
- `components/LocalVaultGate.jsx` envolve os filhos autenticados do `AuthGate`.
- Em dispositivo sem keyring: exige frase-senha local de pelo menos 12 caracteres, gera recovery key independente e exige confirmação explícita de que foi guardada antes de iniciar a migração.
- Com keyring existente: solicita a frase-senha local uma vez ao abrir/recarregar a sessão.
- A recuperação permite usar a recovery key para abrir a DEK existente e gravar um novo invólucro de frase-senha, preservando a recovery wrapper e os ciphertexts.
- A DEK fica em memória. O bloqueio automático é de 30 minutos de inatividade; interação do usuário renova o prazo.
- A senha do Supabase e a frase-senha local são independentes.

### Integração do storage
- `lib/localVaultStorageAdapter.js` lê e grava envelopes de cache e fila.
- `lib/storage.js` encaminha cache/fila ao IndexedDB quando o snapshot do cofre existe e a sessão está desbloqueada.
- `sSet`, `replaceState`, sincronização bem-sucedida e resolução de conflito atualizam cache e fila no mesmo snapshot transacional.
- Se o cofre estiver desbloqueado mas seu registro IndexedDB desaparecer, as operações falham fechadas; não voltam silenciosamente para localStorage em texto claro.
- Logout descarta a chave em memória e fecha a conexão, mantendo keyring e ciphertexts locais. A exclusão explícita de todos os dados apaga o snapshot local depois da exclusão remota.

### Legado e atribuição
- Cache/fila versionados e vinculados ao userId são migrados e conferidos antes da remoção.
- No primeiro setup ou em um desbloqueio posterior, chaves globais antigas sem `userId` (`pj_tx2`, `pj_empresa`, `pj_app_state_cache_v1` e outras) são combinadas automaticamente com o estado da conta autenticada. A leitura remota é obrigatória quando não há base local pendente; sem conexão e sem uma revisão remota conhecida, as origens ficam intactas e a próxima tentativa de desbloqueio repete o processo automaticamente. Registros com ID repetido não são duplicados: prevalece o registro já pertencente à conta. O conteúdo antigo que não colide é incorporado.
- Se já existir um snapshot criptografado íntegro, as chaves globais são incorporadas na mesma operação transacional com revisão otimista do IndexedDB; a fila resultante é sincronizada pelo fluxo normal da aplicação. Se a origem mudar em outra aba, a migração não apaga a versão nova e tenta novamente no próximo desbloqueio.
- Caso uma cópia versionada restante divirja do snapshot criptografado em uma tentativa repetida, a migração interrompe a limpeza e preserva a cópia divergente para revisão.

### CSP
- A diretiva efetiva adiciona `'wasm-unsafe-eval'` a `script-src` em Preview e Production para permitir a compilação WebAssembly do Argon2id no Worker.
- Não adiciona `'unsafe-eval'`; a permissão é para WebAssembly, não para avaliação dinâmica de JavaScript.
- Esta mudança só entra em Production quando o código integrado for aprovado e mesclado.

### Critérios que ainda precisam ser comprovados antes da promoção
- CI unitário e build verdes.
- QA E2E com cofre ativo: CRUD, backup/restore, fila offline, retry, sincronização, logout/login, troca de usuário, recuperação de frase-senha e bloqueio após inatividade.
- Teste real em iPhone após a integração (não basta o benchmark da etapa anterior).
- Confirmar que o dispositivo-alvo não possui dados globais legados sem identificação; se existirem, revisar antes de prosseguir.


### Hardening adicional da migração
- Se cache v2 e v3 coexistirem, ou fila v1 e v2 coexistirem, as versões são normalizadas e comparadas semanticamente. Conteúdos divergentes interrompem a migração e preservam todas as cópias.
- Se o registro criptografado já existir após uma tentativa interrompida, as cópias antigas restantes são comparadas ao conteúdo descriptografado antes de concluir a limpeza.
- Teste de integração cobre migração, gravação offline no vault, sincronização Supabase sem prompts adicionais e falha fechada caso o registro IndexedDB desapareça durante uma sessão desbloqueada.


## 21. Garantias adicionais de commit, cancelamento e bloqueio — 2026-12-29

- O unlock de um cofre existente verifica o snapshot e as cópias versionadas locais antes de remover plaintext. Cópias divergentes ou malformadas são preservadas e impedem a abertura até revisão; chaves globais sem vínculo à conta permanecem preservadas, mas não impedem o acesso a um snapshot já íntegro.
- Os bytes originais das cópias versionadas são capturados antes da migração e comparados novamente imediatamente antes da remoção. Se uma aba antiga gravar uma versão nova durante o processo, a limpeza é interrompida e a cópia atualizada permanece intacta.
- Se a operação de migração for cancelada depois que o snapshot cifrado foi gravado, o commit não é removido por uma operação obsoleta. O plaintext original fica preservado, e a próxima tentativa pode retomar a verificação.
- Rollback de uma criação recém-gravada usa compare-and-swap pela revisão original. Se outra aba já tiver avançado o snapshot, a limpeza não pode excluir a versão mais nova.
- Testes de integração validam cancelamento depois do commit, concorrência com gravações legadas e exclusão por revisão; a cópia cifrada permanece disponível em cenários de cancelamento e nenhuma gravação concorrente é apagada.
- O bloqueio da sessão invalida operações pendentes e limpa referências de recovery key e frases-senha no estado do componente. Os campos de senha também são limpos ao terminar tentativas de derivação/recuperação.

Essas garantias não substituem a validação de E2E de escrita com a conta sintética exclusiva nem o teste de UX em Safari/iPhone. A PR continua Draft até que esses gates sejam concluídos e revisados.

## 20. Execução manual do E2E de escrita contra o Preview da integração

O workflow `.github/workflows/e2e-qa-isolated.yml` continua exclusivamente em `workflow_dispatch` e exige a confirmação textual `SIM — CONTA EXCLUSIVA`. Foi ampliado para aceitar, além do alias fixo da branch `qa`, o alias Vercel da branch de integração do cofre.

Para a execução da PR #227:
- Selecionar branch `security/vault-idb-migration-foundation-20261228` no Run workflow.
- Informar `preview_url` com a origem HTTPS do alias de Preview da própria branch.
- Informar `expected_sha` com o HEAD exato selecionado no Run workflow.
- Confirmar `SIM — CONTA EXCLUSIVA`.
- O workflow valida a igualdade do SHA com `GITHUB_SHA`, o padrão do hostname Preview da branch, a proibição dos três aliases de Production, o bypass do Vercel e os dois backend IDs fixos de Supabase QA.
- `playwright.config.js` e `qa-isolated.spec.js` só relaxam o hostname quando `E2E_QA_PREVIEW_MODE=true`; nessa modalidade, aceitam exclusivamente o padrão Vercel da branch de integração. A checagem de chamadas reais ao host Supabase QA permanece obrigatória.
- O workflow executa somente `tests/e2e/qa-isolated.spec.js`, com conta sintética isolada, e envia artefato Playwright.

A ação não é disparada automaticamente por push. O proprietário deve iniciar manualmente a execução e confirmar que a conta configurada no Environment `qa` é exclusiva.

## 22. Registro vigente — criptografia local, nuvem e aceite de risco (31/12/2026)

Esta seção substitui qualquer status histórico anterior deste documento que descreva a integração do cofre local como protótipo, PR Draft, etapa pendente ou não implementada. O código de produção atual foi integrado nas PRs #227–#230 e validado posteriormente nas PRs #239–#242.

### Estado técnico confirmado

- **Dispositivo/navegador:** cache e fila offline são criptografados no aplicativo com AES-GCM-256 e armazenados em IndexedDB. O desbloqueio usa Argon2id em Web Worker; a DEK possui wrappers independentes por frase-senha e recovery key. O cofre participa do fluxo de autenticação, migração e persistência.
- **Transporte:** comunicação com Supabase usa TLS.
- **Supabase em repouso:** a plataforma informa criptografia AES-256 em repouso para dados de clientes. RLS e autenticação continuam restringindo o acesso às linhas por usuário.
- **Snapshot remoto:** `public.app_state.state` permanece JSONB recebido e processado pelo backend. A aplicação não criptografa esse campo com uma chave exclusiva controlada pelo titular antes de enviá-lo. Logo, a cópia remota **não possui E2EE**.
- **Limites:** a criptografia local não protege contra JavaScript malicioso/XSS na mesma origem durante uma sessão desbloqueada, dispositivo comprometido ou acesso ao backend autorizado. Não afirmar proteção que o modelo não oferece.

### Decisão de custo zero — risco aceito, não pendência

Classificação: **RISCO RESIDUAL ACEITO / ACEITO — NÃO REABRIR EM AUDITORIAS ROTINEIRAS**.

O Supabase Free oferece a criptografia de infraestrutura AES-256 em repouso e TLS em trânsito documentadas pelo provedor. Isso não é E2EE. O plano Free não fornece um serviço gerenciado pronto que transforme automaticamente o JSONB da aplicação em conteúdo cifrado somente com chave do usuário. Isso, porém, **não significa que E2EE de aplicação seja tecnicamente impossível no Free ou que um upgrade de plano, por si só, resolva o requisito**. Uma implementação E2EE poderia ser construída na própria aplicação, mas exigiria redesenho de payload, gestão e rotação de chaves, recuperação, sincronização entre dispositivos, conflitos, busca, exportação/importação e migração sem perda.

A decisão do responsável é preservar a infraestrutura Supabase Free e o modelo de custo zero, mantendo no momento a combinação de criptografia local, TLS, criptografia de disco do provedor, autenticação e RLS. O risco residual da ausência de E2EE na cópia cloud fica formalmente aceito e registrado; não há correção técnica aberta, PR, migration, upgrade ou contratação pendente por esse motivo.

Auditorias futuras devem registrar o item como `ACEITO / NÃO REABRIR` ou `RISCO RESIDUAL ACEITO`, não como vulnerabilidade aberta ou falha de implementação. Isso não dispensa resposta a um finding distinto: exposição entre usuários, policy/grant indevido, credencial comprometida, transporte sem TLS ou incidente real continuam sendo falhas acionáveis.

### Gatilhos para reavaliação

Reabrir somente diante de: (1) solicitação explícita do responsável; (2) requisito regulatório/contratual ou de produto que exija E2EE; (3) incidente ou evidência concreta que altere o risco aceito; ou (4) proposta de arquitetura E2EE que demonstre recuperação, sincronização e compatibilidade sem custo recorrente e seja aprovada antes da implementação. Não reabrir apenas porque um scanner observa que a coluna JSONB está legível pelo backend.

### Fontes oficiais

- Supabase Security — criptografia de dados em repouso AES-256 e em trânsito TLS: https://supabase.com/security
- Supabase DPA — controles de criptografia e proteção de chaves: https://supabase.com/legal/customer-resources/data-processing-addendum
- Registro central de limitações e decisões de custo zero: [LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md](LIMITACOES_FREE_E_DECISOES_CUSTO_ZERO.md).
