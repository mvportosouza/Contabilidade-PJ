# Resgate de cópias legadas sem identificação de conta

## Objetivo
Permitir revisar e preservar cópias antigas que ainda existam no `localStorage`, sem atribuí-las automaticamente à conta autenticada e sem removê-las.

## Revisão local
- A tela consulta somente as chaves globais legadas conhecidas pelo aplicativo.
- Mostra a origem (origin), nomes das chaves, formato JSON, quantidade de itens e tamanho em bytes.
- Não renderiza valores, lançamentos, nomes de clientes, CNPJ, CPF ou outros conteúdos armazenados.
- A revisão é restrita à origem exibida. Cada domínio/subdomínio possui um armazenamento local independente.

## Arquivo de resgate
- O usuário pode criar um arquivo que contém os valores exatos das chaves encontradas.
- O conteúdo é protegido no navegador com AES-256-GCM e PBKDF2-SHA-256 (250.000 iterações), usando uma senha fornecida pelo usuário.
- O arquivo é conferido por descriptografia em memória antes do download.
- O tamanho máximo segue o limite existente de 5 MiB.
- O arquivo de resgate não segue o schema do backup normal e não pode ser importado pelo botão comum de restauração.
- Exportar nunca remove ou altera as chaves originais.

## Limites e segurança
- A ferramenta não associa os dados a um usuário, não executa merge, não envia conteúdo ao Supabase e não apaga dados.
- Chaves que não puderem ser lidas bloqueiam a exportação completa para evitar um arquivo parcial.
- Chaves com JSON inválido continuam preservadas e podem ser incluídas literalmente no arquivo criptografado.
- A etapa de interpretação e eventual importação/merge deverá ser separada, com prévia explícita de conflitos, deduplicação e validação antes de qualquer gravação.
