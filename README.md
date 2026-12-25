# Casa da porta vermelha

Cofre de senhas, chaves, arquivos e anotações que roda no navegador. Usa o formato aberto do KeePass (`.kdbx` 4), então os dados abrem também no KeePassDX e no KeePassXC, sem este site.

**Versão de teste. Use só dados de mentira.**

<img src="docs/porta.png" width="260" alt="Tela de entrada: porta vermelha de casa colonial, com os botões Criar cofre, Ligar este aparelho e Já tenho um arquivo"> <img src="docs/dentro.png" width="260" alt="Cofre aberto, com itens inventados e os botões de guardar, baixar cópia e ligar outro aparelho">

<sub>Telas com dados inventados.</sub>

## Onde fica cada coisa

| Peça | Onde fica | Quem consegue ler |
|---|---|---|
| Página | GitHub Pages | Todo mundo. Não há dado pessoal nela |
| Cofre | No aparelho, trancado (IndexedDB) | Só quem tem a senha |
| Cópia para os outros aparelhos | Quatro servidores Nostr, em blocos de até 30 KB | Só quem tem a senha **e** o código do cofre |
| Senha | Em lugar nenhum. Só no papel | |
| Código do cofre | No papel e no armazenamento do navegador | Quem usar o aparelho. Sozinho, não abre o cofre |

- **Senha:** Argon2id com 64 MB e 4 voltas; conteúdo em AES-256.
- **Código:** 128 bits sorteados. Dele saem o endereço nos servidores e uma segunda tranca (AES-256-GCM). Quem copiar os blocos públicos não consegue nem testar senhas.
- **Dois aparelhos:** cada um publica no seu próprio lugar e junta o que o outro publicou. Nenhum apaga o do outro.

## O que o cofre não resolve

- **Aparelho com vírus:** quem controla o aparelho vê a senha sendo digitada.
- **Conta do GitHub invadida:** quem puder trocar o código da página pode pegar a senha na próxima vez que ela for digitada. Mantenha a verificação em duas etapas.
- **O que foi publicado pode ficar guardado para sempre**, mesmo trancado e mesmo depois de trocar a senha.
- **Servidores gratuitos não prometem guardar.** O aparelho é a cópia principal. Baixe cópias também.
- **Perder a senha é definitivo.** Não há recuperação.
- **Frases de recuperação de carteiras ficam fora.** A página recusa 12 ou mais palavras seguidas das listas em português e inglês.
- O JavaScript não garante apagar segredos da memória depois de trancar.

Não ponha outra página nesta organização: ela dividiria com o cofre o armazenamento do navegador.

## Limites

Arquivo de até 10 MB e cofre de até 14 MB. A cópia para outros aparelhos vai até 300 KB; acima disso, o cofre fica só no aparelho e a página avisa. Não abre cofre com arquivo-chave, YubiKey ou Twofish.

## Revisão da kdbxweb 2.1.1

Leitura do código e testes nossos. **Não é uma auditoria independente.**

| Achado | O que foi feito |
|---|---|
| Trava padrão fraca: Argon2d com 1 MB e 2 voltas | Argon2id com 64 MB e 4 voltas. Arquivos mais fracos são reforçados ao entrar |
| Depende da `@xmldom/xmldom` 0.7, com falhas conhecidas | Fora do pacote: a página usa o leitor de XML do navegador |
| Não confere a assinatura do bloco final do arquivo | Corrigido no `build.mjs`, com teste |
| Aceita pedido de memória sem limite no Argon2 | Limite de 1 GB e 100 voltas |
| Última versão de junho de 2022 | Versões fixas no `package-lock.json` |

## Mexer no código

```bash
npm ci --ignore-scripts
npm run publicar   # gera na raiz os arquivos que o GitHub Pages serve
npm run build      # gera em dist/ as outras versões, inclusive a de um arquivo só, sem internet
npm test           # precisa do Google Chrome e do keepassxc-cli
```

Os arquivos `.js`, `.html` e `.webmanifest` da raiz são gerados, menos o `build.mjs`: mude `src/`. Os servidores ficam em `src/config.js`.

Código de terceiros em `biblioteca.js`: kdbxweb, hash-wasm, fflate, @scure/bip39, @noble/curves e @noble/hashes, todos MIT. Letras Figtree e Gabarito, SIL OFL 1.1.
