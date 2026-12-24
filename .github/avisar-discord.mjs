// O bot do Resenha: posta a versão publicada no canal dele, em todo servidor do Discord onde
// foi convidado. Lê os dados do evento do GitHub.
import fs from 'node:fs';

const SITE = 'https://saantanavitor.github.io/resenha/';
const API = process.env.DISCORD_API || 'https://discord.com/api/v10';
const token = process.env.DISCORD_TOKEN;
const canal = (process.env.DISCORD_CANAL || '').trim().replace(/^#/, '').toLowerCase();
if (!token) throw new Error('Falta o segredo DISCORD_TOKEN no repositório.');
if (!canal) throw new Error('Falta a variável DISCORD_CANAL (nome do canal) no repositório.');

const evento = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const antiga = !evento.release; // pedido à mão: anuncia de novo a versão escolhida
const release = evento.release || await buscar(evento.inputs.versao);

async function buscar(versao) {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/releases/tags/${encodeURIComponent(versao)}`);
  if (!r.ok) throw new Error(`Não achei a versão ${versao}: ${r.status}`);
  return r.json();
}

const notas = (release.body || '').trim();
const LIMITE = 3500; // o Discord aceita até 4096 na descrição

const corpo = {
  allowed_mentions: { parse: [] }, // as notas nunca marcam ninguém
  embeds: [{
    title: antiga ? `Novidades do ${release.name || release.tag_name}` : `${release.name || release.tag_name} saiu!`,
    url: release.html_url,
    description: `${notas.length > LIMITE ? notas.slice(0, LIMITE) + '…' : notas}\n\n**Já tem o app?** Feche e abra o Resenha para atualizar.\n**Ainda não tem?** [Baixe aqui](${SITE}).`,
    color: 0xf2b63d,
    timestamp: release.published_at,
  }],
};

async function discord(caminho, corpoJson) {
  for (let i = 0; ; i++) {
    const r = await fetch(API + caminho, {
      method: corpoJson ? 'POST' : 'GET',
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (https://github.com, 1.0)' },
      body: corpoJson && JSON.stringify(corpoJson),
    });
    if (r.ok) return r.json();
    if (i >= 4 || (r.status !== 429 && r.status < 500)) throw new Error(`O Discord recusou ${caminho}: ${r.status} ${await r.text()}`);
    await new Promise((ok) => setTimeout(ok, 3000 * (i + 1)));
  }
}

let enviados = 0;
let falhas = 0;
for (const servidor of await discord('/users/@me/guilds')) {
  try {
    // 0 = canal de texto, 5 = canal de anúncios
    const alvo = (await discord(`/guilds/${servidor.id}/channels`)).find((c) => [0, 5].includes(c.type) && c.name.toLowerCase() === canal);
    if (!alvo) throw new Error(`não achei o canal #${canal}`);
    await discord(`/channels/${alvo.id}/messages`, corpo);
    enviados++;
  } catch (e) { // um servidor com problema não impede os outros
    falhas++;
    console.error(`Servidor ${servidor.id}: ${e.message}`);
  }
}
if (!enviados && !falhas) throw new Error('O bot ainda não foi convidado para nenhum servidor.');
console.log(`${release.tag_name}: enviado em ${enviados} servidor(es), ${falhas} com falha.`);
if (falhas) process.exitCode = 1;
