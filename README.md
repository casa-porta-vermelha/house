# Casa da porta vermelha

Cofre de senhas, chaves, arquivos e anotações que roda no navegador. Usa o formato aberto do KeePass (`.kdbx` 4), então os dados abrem também no KeePassDX e no KeePassXC, sem este site.

Versão 1.0.0. **Não passou por auditoria independente.** Baixe uma cópia trancada de tempos em tempos e guarde em outro lugar.

<img src="docs/porta.png" width="260" alt="Tela de entrada: porta vermelha de casa colonial, com os botões Criar cofre, Ligar este aparelho, Já tenho um arquivo e Perguntar a uma IA"> <img src="docs/dentro.png" width="260" alt="Cofre aberto, com itens inventados e os botões de guardar, baixar cópia e ligar outro aparelho">

No computador e no tablet deitado:

![Entrada no computador e no tablet: a porta de um lado e os botões do outro](docs/porta-telas.webp)
![Cofre aberto no computador e no tablet, com os itens em três colunas](docs/dentro-telas.webp)

**Perguntar a uma IA:** na entrada e no fim do cofre. Mostra e copia um texto fixo, de até 1.500 letras, que só explica o cofre. Nada do que está guardado entra nele.

![Texto para copiar e colar em qualquer IA, no computador, no tablet e no celular](docs/ia-telas.webp)

<sub>Telas com dados inventados.</sub>

## Onde fica cada coisa

| Peça | Onde fica | Quem consegue ler |
|---|---|---|
| Página | GitHub Pages | Todo mundo. Não há dado pessoal nela |
| Cofre | No aparelho, trancado (IndexedDB) | Só quem tem as palavras |
| Cópia para os outros aparelhos | Quatro servidores Nostr, em blocos de até 30 KB | Só quem tem as palavras |
| As 12 palavras | No papel. Se a digital estiver ligada, também no aparelho, trancadas por ela | Você |

- **12 palavras:** sorteadas pelo navegador, da lista BIP39 em português (128 bits). São a senha do arquivo `.kdbx`, com Argon2id (64 MB, 4 voltas) e AES-256. Em outro programa, digite as palavras inteiras, em minúsculas, com um espaço entre elas.
- **Na rede:** das palavras sai, por HKDF, o endereço nos servidores e uma segunda tranca (AES-256-GCM). Desse código não dá para voltar às palavras.
- **Digital:** uma passkey do aparelho (WebAuthn PRF) tranca as palavras ali. Em outro aparelho, só o papel serve. O gerenciador de senhas do sistema pode copiar a passkey para a conta dele, mas ela não abre nada sem os dados que estão neste aparelho.
- **Trocar as palavras:** o cofre muda de lugar na rede, e os outros aparelhos pedem as novas. As palavras antigas ainda abrem cópias antigas.
- **Dois aparelhos:** cada um publica no seu próprio lugar e junta o que o outro publicou. Nenhum apaga o do outro.

## Gerador de senhas e PINs

PIN de 4 a 12 números ou senha de 4 a 64 caracteres. Dá para escolher maiúsculas, minúsculas, números e exatamente quais símbolos entram. PINs óbvios (repetidos, em sequência ou com cara de ano) são descartados.

## De onde vem a sorte

As palavras, as senhas e os PINs misturam três fontes:

1. **O sorteio seguro do aparelho.** Obrigatório. Se faltar, vier parado ou repetido, a página não gera nada.
2. **O movimento do dedo, do mouse ou das teclas.** Das teclas, só a hora do toque, nunca qual foi.
3. **Dados de jogar**, digitados por você. Opcional: 50 dados comuns já valem, sozinhos, uns 129 bits.

O resultado é o sorteio do aparelho combinado (XOR) com um resumo SHA-256 das outras duas. Elas só podem somar: uma sequência ruim de dados não deixa o resultado mais fraco que o do aparelho.

O motivo é o caso da carteira Coldcard: por [uma falha no firmware](https://blog.coinkite.com/coldcard-mk3-seed-generation-warning/), as sementes saíram com muito menos sorte do que deviam. Por isso o `test/acaso.mjs` sabota uma fonte por vez **nos arquivos publicados** e confere que as outras continuam valendo.

Limite: a página detecta um sorteio parado ou repetido, mas não um gerador previsível que pareça normal. Contra esse, contam o dedo e os dados.

## O que o cofre não resolve

- **Aparelho com vírus:** quem controla o aparelho vê as palavras sendo digitadas e o cofre aberto.
- **Conta do GitHub invadida:** quem puder trocar o código da página pode pegar as palavras na próxima vez que o cofre abrir. Mantenha a verificação em duas etapas.
- **O que foi publicado pode ficar guardado para sempre**, mesmo trancado e mesmo depois de trocar as palavras.
- **Servidores gratuitos não prometem guardar.** O aparelho é a cópia principal. Baixe cópias também.
- **Perder as palavras é definitivo.** Não há recuperação.
- **Frases de recuperação de carteiras ficam fora.** Nunca use as palavras do cofre em uma carteira, nem o contrário. A página recusa 12 ou mais palavras seguidas das listas em português e inglês.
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
| Sorteia por conta própria as sementes do arquivo | Passou a usar as três fontes, por mudança no `build.mjs` |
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
