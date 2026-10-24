# Resenha

App de voz, chat e transmissão de tela para você e seus amigos. Cada um instala o app,
entra no grupo uma vez com o código de convite e pronto.

## ⬇️ Baixar

**[Baixar o Resenha para Windows](https://github.com/saantanavitor/resenha/releases/latest/download/Resenha-Setup.exe)**

1. Abra o `Resenha-Setup.exe`. Se o Windows mostrar "O Windows protegeu o computador",
   clique em **Mais informações** → **Executar assim mesmo** (o app não tem assinatura paga).
2. Escolha um apelido e cole o **código de convite** que seu amigo mandou.
3. Entre numa sala de voz. Para transmitir, clique no ícone de monitor no painel de voz.

O app se atualiza sozinho quando sai uma versão nova.

- **Grupos** com canais de texto e salas de voz.
- **Cargos e permissões**: cargos com cor e hierarquia; permissões para gerenciar grupo, canais
  e cargos, expulsar, apagar mensagens, enviar mensagens, falar e transmitir. **Canais privados**
  só para alguns cargos. Clique no nome do grupo → *Configurações do grupo*.
- **Voz** direto entre os PCs, com mudo, ensurdecer e o indicador de quem está falando.
  Se a rede de alguém bloquear a conexão direta (CGNAT), a voz passa automaticamente pelo
  servidor (Opus, sem enviar silêncio) — aparece "🔁 voz via servidor". Transmissão de tela
  entre essas pessoas fica indisponível nesse caso.
  Clique com o botão direito em alguém para mudar o **volume só para você** (0–200%) ou silenciar.
- **Transmitir** tela ou janela escolhendo de onde vem o som: **só o som de um aplicativo**
  (ex.: só o Valorant, sem o Discord), todo o som do PC (sem o próprio Resenha) ou sem som.
  Quem estiver na sala clica em *Assistir*.
- **Supressão de ruído por IA** (RNNoise ou GTCRN, rodando no seu PC) e **noise gate** com
  sensibilidade ajustável no medidor do microfone. Dá para ouvir o próprio microfone processado
  nas Configurações. Troca de microfone sem sair da sala.
- **Servidor** grátis na Cloudflare (Workers + Durable Objects): guarda grupos, cargos e
  mensagens e apresenta as conexões. Voz e vídeo não passam por ele.

## Estrutura

- `server/`: servidor (Cloudflare Worker). Código em [server/src/index.js](server/src/index.js);
  regras de permissão em [server/src/permissoes.js](server/src/permissoes.js).
- `app/`: app desktop (Electron).
  - [main.js](app/main.js): janela, seletor de tela, permissões do sistema, captura de som de app.
  - [renderer/app.js](app/renderer/app.js): interface.
  - [renderer/rtc.js](app/renderer/rtc.js): voz, mixer de volume e transmissão (WebRTC).
  - [renderer/permissoes.js](app/renderer/permissoes.js): cópia das regras de permissão (manter igual à do servidor).
  - [native/audio-app.cpp](app/native/audio-app.cpp): ajudante que captura o som de um único app
    (Windows Process Loopback, Windows 10 2004+). Compile com `native\build.cmd` (precisa do
    Visual Studio Build Tools com C++) antes de gerar o instalador.
  - [renderer/vendor/ruido](app/renderer/vendor/ruido): modelos e worklets de supressão de ruído,
    copiados de `@sapphi-red/web-noise-suppressor` (MIT) com `npm run vendor`.
  - [config.json](app/config.json): endereço do servidor embutido no app.

## Publicar o servidor (uma vez)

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

## Limites do plano grátis

O plano grátis da Cloudflare cobre com folga um grupo de amigos: chat e sinalização usam pouco.
Na transmissão, cada pessoa assistindo recebe uma cópia direto do PC de quem transmite
(720p60 ≈ 4 Mbps de upload por pessoa).
