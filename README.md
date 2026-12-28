# Resenha

Uma república em pixel art para você e seus amigos. Cada um tem o próprio quarto e anda com
um bonequinho pela casa: quem está no mesmo cômodo se ouve, e quem está em outro não.

## ⬇️ Baixar

**[Baixar o Resenha para Windows](https://github.com/saantanavitor/resenha/releases/latest/download/Resenha-Setup.exe)**

1. Abra o `Resenha-Setup.exe`. Se o Windows mostrar "O Windows protegeu o computador",
   clique em **Mais informações** → **Executar assim mesmo** (o app não tem assinatura paga).
2. Escolha um apelido e cole o **código de convite** que seu amigo mandou.
3. Clique em **Entrar em casa**. Ande com WASD, com as setas ou clicando no chão (Shift corre). Duas direções juntas andam na diagonal, e o teclado numérico também anda (7, 9, 1 e 3 são as diagonais). Ctrl + direção, ou Ctrl + clique, vira o boneco sem sair do lugar.

O app se atualiza sozinho quando sai uma versão nova.

## O que tem na casa

- **Quartos**: cada morador ganha um. Dá para decorar (móveis, tapetes, parede e piso), trancar a
  porta e pôr gente para fora. Quarto trancado fica no escuro para quem está fora; para entrar,
  bate-se na porta com **E**.
- **Áreas comuns**: sala, sala de jogos com bar, sala de reuniões, cinema e quintal. Em cômodo fechado
  todos se ouvem; no corredor e no quintal a voz diminui com a distância.
- **Cinema**: uma pessoa por vez escolhe o filme (no totem, pelo site do TMDB) e só ela transmite.
- **Arrumar**: quem administra a casa muda de lugar os móveis da sala, reuniões, jogos e cinema.
- **TV**: todo cômodo com uma TV (e a jukebox do bar) toca vídeos do YouTube com fila, sincronizados para quem
  está ali. O volume é de cada um. Sem ninguém no cômodo, o vídeo pausa sozinho.
- **Visual**: cabelo, roupas, acessório e cores do seu boneco. Clique no seu nome, na barra de baixo.
- **Teclas**: M microfone, E usar ou bater, 1 a 8 reações, Enter chat, Tab painel lateral,
  roda do mouse zoom.
- **Chat** com canais de texto; a mensagem também vira balão em cima do boneco.
- **Cargos e permissões**: cargos com cor e hierarquia; permissões para gerenciar a casa, canais
  e cargos, expulsar, apagar mensagens, enviar mensagens, falar e transmitir. **Canais privados**
  só para alguns cargos. Clique no nome da casa → *Configurações da casa*.
- **Voz** direto entre os PCs, com mudo, ensurdecer e o indicador de quem está falando.
  Se a rede de alguém bloquear a conexão direta (CGNAT), a voz passa automaticamente pelo
  servidor (Opus, sem enviar silêncio) — aparece "🔁 voz via servidor". A transmissão
  de tela chega por outra pessoa do cômodo que conecte com os dois.
  Clique com o botão direito em alguém para mudar o **volume só para você** (0–200%) ou silenciar.
- **Transmitir** tela ou janela escolhendo de onde vem o som: **só o som de um aplicativo**
  (ex.: só o Valorant, sem o Discord), todo o som do PC (sem o próprio Resenha) ou sem som.
  Quem estiver no mesmo cômodo clica em *Assistir*.
- **Supressão de ruído por IA** (RNNoise ou GTCRN, rodando no seu PC) e **noise gate** com
  sensibilidade ajustável no medidor do microfone. Dá para ouvir o próprio microfone processado
  nas Configurações. Troca de microfone sem sair de casa.
- **Servidor** grátis na Cloudflare (Workers + Durable Objects): guarda casas, cargos e
  mensagens e apresenta as conexões. Voz e vídeo não passam por ele.

## Estrutura

- `server/`: servidor (Cloudflare Worker). Código em [server/src/index.js](server/src/index.js);
  regras de permissão em [server/src/permissoes.js](server/src/permissoes.js).
- `app/`: app desktop (Electron).
  - [main.js](app/main.js): janela, seletor de tela, permissões do sistema, captura de som de app.
  - [renderer/app.js](app/renderer/app.js): conexão, chat, cargos e configurações.
  - [renderer/cinema.js](app/renderer/cinema.js): vez de escolher o filme, cartaz e janela do TMDB.
  - [renderer/casa-ui.js](app/renderer/casa-ui.js): casa na interface (TV, decoração, visual, moradores).
  - [renderer/mundo.js](app/renderer/mundo.js): desenho do mapa, bonecos, câmera e teclado.
  - [renderer/casa.js](app/renderer/casa.js): planta, móveis e regras de quem entra e quem ouve. O servidor
    usa uma cópia: depois de mexer, rode `npm run casa` em `app/`.
  - [renderer/rtc.js](app/renderer/rtc.js): voz, mixer de volume e transmissão (WebRTC).
  - [renderer/permissoes.js](app/renderer/permissoes.js): cópia das regras de permissão (manter igual à do servidor).
  - [native/audio-app.cpp](app/native/audio-app.cpp): ajudante que captura o som de um único app
    (Windows Process Loopback, Windows 10 2004+). Compile com `native\build.cmd` (precisa do
    Visual Studio Build Tools com C++) antes de gerar o instalador.
  - [renderer/vendor/ruido](app/renderer/vendor/ruido): modelos e worklets de supressão de ruído,
    copiados de `@sapphi-red/web-noise-suppressor` (MIT) com `npm run vendor`.
  - [config.json](app/config.json): endereço do servidor embutido no app.

- `arte/`: cenário e bonecos, modelados por script no Blender e convertidos em pixel art.
  `python arte/gerar.py` (precisa do Blender e do Pillow) recria `app/renderer/sprites.js`.

## Publicar o servidor

1. Crie uma conta grátis em https://dash.cloudflare.com/sign-up.
2. Em `server/`:
   ```
   npx wrangler login
   npx wrangler deploy
   ```
3. O deploy mostra um endereço `https://resenha.<seu-subdominio>.workers.dev`.
   Coloque-o em `app/config.json` e gere o instalador de novo.

Opcional, para amigos atrás de CGNAT que não conseguem conectar: crie uma chave TURN em
*Cloudflare → Realtime → TURN* e rode `npx wrangler secret put TURN_KEY_ID` e
`npx wrangler secret put TURN_KEY_TOKEN`.

## Gerar o instalador

Em `app/`: `native\build.cmd` e depois `npm run dist` → `dist/Resenha-Setup.exe` (+ `latest.yml` e `.blockmap`).

## Lançar uma versão nova (atualiza o app de todo mundo)

Se o servidor também mudou, publique-o antes (`npx wrangler deploy`); ele continua aceitando apps antigos.

1. Aumente `version` em [app/package.json](app/package.json) (ex.: `1.0.1`).
2. Gere o instalador (`npm run dist`).
3. Crie a release com os três arquivos de `dist/`:
   ```
   gh release create v1.0.1 dist/Resenha-Setup.exe dist/Resenha-Setup.exe.blockmap dist/latest.yml --title "Resenha 1.0.1"
   ```
   O app dos amigos encontra a versão nova sozinho (ao abrir e a cada 6 h) e instala ao reiniciar.

No Windows, o NSIS não aceita acentos no caminho. Se a pasta tiver acento (ex.: `Usuário`),
copie o projeto para uma pasta sem acento antes de rodar o build.

## Testar localmente

- Servidor: em `server/`, `npx wrangler dev` (com `"servidor": "http://127.0.0.1:8787"` no config.json).
- Dois clientes no mesmo PC: `npx electron . --perfil=1` e `npx electron . --perfil=2`.
- Para o app usar o servidor local sem mexer no config.json: `set RESENHA_SERVIDOR=http://127.0.0.1:8787`.

- Testes do servidor: com o `wrangler dev` rodando, `npm test` em `server/`.
- Se o `wrangler dev` falhar com `SQLITE_CANTOPEN`, o caminho da pasta está longo demais: use
  `--persist-to C:/tmp/resenha`.

## Limites do plano grátis

O plano grátis da Cloudflare cobre com folga um grupo de amigos: chat e sinalização usam pouco.
Na transmissão, cada pessoa assistindo recebe uma cópia direto do PC de quem transmite
(720p60 ≈ 4 Mbps de upload por pessoa).
