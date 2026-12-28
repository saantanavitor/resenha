// Servidor do Resenha (Cloudflare Workers + Durable Objects, plano grátis).
//
// O servidor guarda grupos, cargos, canais e mensagens, e faz a "apresentação" das
// conexões WebRTC (sinalização). Voz e vídeo NÃO passam por aqui: vão direto entre os PCs.

import { DurableObject } from 'cloudflare:workers';
import './casa.js'; // planta da casa, igual à do app (globalThis.Casa)
import './sinuca.js'; // física e regras, iguais às do app (globalThis.Sinuca)
import { PAGINA_TV } from './tv.js';
import { P, TODAS, PADRAO_TODOS, ID_TODOS, permissoes, tem, posicaoMaxima, podeVerCanal } from './permissoes.js';

const MAX_MEMBROS = 50;
const MAX_CANAIS = 30;
const MAX_CARGOS = 25;
const MAX_TEXTO = 2000;
const MENSAGENS_POR_CANAL = 5000;
const HORA = 60 * 60 * 1000;
const CODIGO_VALE = 5 * 60 * 1000; // código para conectar o celular
const MAX_APARELHOS = 5; // celulares por pessoa
const ENTRADAS_POR_IP_HORA = 3; // novos membros vindos do mesmo endereço
const ENTRADAS_POR_GRUPO_HORA = 15; // novos membros no grupo todo
const MAX_FILA_TV = 50;
const EMOTES = 8;
const { Casa, Sinuca } = globalThis;
const CORES = ['#f47b67', '#f8a532', '#48b784', '#45a6d8', '#9b84ec', '#e776b5', '#e8c547', '#5ec4c4'];
const ALFABETO = 'abcdefghjkmnpqrstuvwxyz23456789'; // sem caracteres ambíguos (0/o, 1/l/i)

const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

function aleatorio(n, alfabeto = ALFABETO) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return [...bytes].map((b) => alfabeto[b % alfabeto.length]).join('');
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(texto) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
}

function limpar(texto, max) {
  return String(texto ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function corValida(cor) {
  return /^#[0-9a-f]{6}$/i.test(String(cor)) ? String(cor).toLowerCase() : null;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(dados, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

// Servidores ICE: STUN sempre; TURN da Cloudflare se você configurar as chaves
// (wrangler secret put TURN_KEY_ID / TURN_KEY_TOKEN). TURN ajuda quem está atrás de CGNAT.
async function iceServers(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return STUN;
  try {
    const r = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
      },
    );
    if (!r.ok) return STUN;
    const { iceServers: servers } = await r.json();
    // O Chromium bloqueia a porta 53; endereços TURN nela só atrasariam a conexão.
    const usaveis = (Array.isArray(servers) ? servers : [servers])
      .map((s) => ({ ...s, urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) }))
      .filter((s) => s.urls.length);
    return [...STUN, ...usaveis];
  } catch {
    return STUN;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    if (url.pathname === '/') return json({ app: 'resenha', ok: true });

    // Player da TV da casa (YouTube precisa de uma página https como "dona" do vídeo).
    if (url.pathname === '/tv') {
      return new Response(PAGINA_TV, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
    }

    if (url.pathname === '/api/grupos' && request.method === 'POST') {
      // Toda casa gasta a cota da conta que hospeda o servidor: criar só com CRIAR_CASAS = "sim".
      if (env.CRIAR_CASAS !== 'sim') return json({ erro: 'Este servidor não aceita casas novas. Para entrar, peça um código de convite.' }, 403);
      const body = await request.json().catch(() => ({}));
      const nomeGrupo = limpar(body.nomeGrupo, 40);
      const nome = limpar(body.nome, 24);
      if (!nomeGrupo || !nome) return json({ erro: 'Informe o nome do grupo e o seu apelido.' }, 400);
      // Código de convite = nome do Durable Object. Tenta de novo no caso raro de colisão.
      for (let i = 0; i < 3; i++) {
        const convite = aleatorio(8);
        const grupo = env.GRUPO.get(env.GRUPO.idFromName(convite));
        const r = await grupo.criar(convite, nomeGrupo, nome);
        if (!r.erro) return json(r);
      }
      return json({ erro: 'Não foi possível criar o grupo, tente de novo.' }, 500);
    }

    if (url.pathname === '/api/entrar' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      // Convite = "<grupo>" (antigo) ou "<grupo>-<segredo>" (depois que o dono troca o código).
      const [convite, segredo = ''] = limpar(body.convite, 32).toLowerCase().split('-');
      const nome = limpar(body.nome, 24);
      if (!convite || !nome) return json({ erro: 'Informe o código de convite e o seu apelido.' }, 400);
      const ip = request.headers.get('CF-Connecting-IP') || 'desconhecido';
      const grupo = env.GRUPO.get(env.GRUPO.idFromName(convite));
      const r = await grupo.entrar(nome, segredo, ip);
      return json(r, r.erro ? (r.status || 404) : 200);
    }

    // Celular lendo o QR code do PC: "<grupo>-<código de uso único>" vira um acesso só dele.
    if (url.pathname === '/api/conectar' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const [convite, codigo = ''] = limpar(body.codigo, 32).toLowerCase().split('-');
      if (!convite || !codigo) return json({ erro: 'Código incompleto. Ele tem duas partes, separadas por um traço.' }, 400);
      const ip = request.headers.get('CF-Connecting-IP') || 'desconhecido';
      const r = await env.GRUPO.get(env.GRUPO.idFromName(convite)).conectar(codigo, ip);
      return json(r, r.erro ? (r.status || 404) : 200);
    }

    if (url.pathname === '/api/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ erro: 'Esperado WebSocket' }, 426);
      const convite = (url.searchParams.get('convite') || '').toLowerCase();
      if (!convite) return json({ erro: 'Convite ausente' }, 400);
      const grupo = env.GRUPO.get(env.GRUPO.idFromName(convite));
      return grupo.fetch(request);
    }

    return json({ erro: 'Não encontrado' }, 404);
  },
};

export class Grupo extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS membros (id TEXT PRIMARY KEY, nome TEXT, token_hash TEXT, cor TEXT, criado INTEGER);
      CREATE TABLE IF NOT EXISTS canais (id TEXT PRIMARY KEY, nome TEXT, tipo TEXT, ordem INTEGER);
      CREATE TABLE IF NOT EXISTS mensagens (id INTEGER PRIMARY KEY AUTOINCREMENT, canal TEXT, autor TEXT, texto TEXT, ts INTEGER);
      CREATE INDEX IF NOT EXISTS mensagens_canal ON mensagens (canal, id);
      CREATE TABLE IF NOT EXISTS cargos (id TEXT PRIMARY KEY, nome TEXT, cor TEXT, perms INTEGER, posicao INTEGER);
      CREATE TABLE IF NOT EXISTS membro_cargos (membro TEXT, cargo TEXT, PRIMARY KEY (membro, cargo));
      CREATE TABLE IF NOT EXISTS entradas (ip TEXT, ts INTEGER);
      CREATE TABLE IF NOT EXISTS tvs (zona TEXT PRIMARY KEY, dados TEXT);
      CREATE TABLE IF NOT EXISTS aparelhos (token_hash TEXT PRIMARY KEY, membro TEXT, criado INTEGER);
      CREATE TABLE IF NOT EXISTS codigos (hash TEXT PRIMARY KEY, membro TEXT, ate INTEGER);
      CREATE TABLE IF NOT EXISTS tentativas (ip TEXT, ts INTEGER);
    `);
    // Grupos criados antes dos cargos: adiciona as colunas de canal privado.
    for (const col of ['privado INTEGER DEFAULT 0', "cargos TEXT DEFAULT '[]'"]) {
      try { this.sql.exec(`ALTER TABLE canais ADD COLUMN ${col}`); } catch {}
    }
    // Grupos de antes da casa: cada membro ganha quarto, avatar e decoração.
    for (const col of ['quarto INTEGER', 'avatar TEXT', 'decor TEXT', 'trancado INTEGER DEFAULT 0', 'mesa TEXT']) {
      try { this.sql.exec(`ALTER TABLE membros ADD COLUMN ${col}`); } catch {}
    }
    for (const { id } of this.sql.exec('SELECT id FROM membros WHERE quarto IS NULL ORDER BY criado, rowid').toArray()) {
      this.sql.exec('UPDATE membros SET quarto = ? WHERE id = ?', this.quartoVago(), id);
    }
    if (!this.sql.exec('SELECT 1 FROM cargos WHERE id = ?', ID_TODOS).toArray().length) {
      this.sql.exec('INSERT INTO cargos VALUES (?, ?, ?, ?, ?)', ID_TODOS, '@todos', null, PADRAO_TODOS, 0);
    }
    // Responde "ping" sem acordar o objeto (economiza a cota grátis).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  meta(k) {
    return this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v ?? null;
  }

  // ── Chamadas vindas do Worker (RPC) ────────────────────────────────────────

  async criar(convite, nomeGrupo, nome) {
    if (this.meta('nome')) return { erro: 'existe' };
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?), (?, ?)', 'nome', nomeGrupo, 'convite', convite);
    const canais = [['geral', 'texto'], ['jogos', 'texto'], ['Sala 1', 'voz'], ['Sala 2', 'voz']];
    canais.forEach(([n, t], i) =>
      this.sql.exec('INSERT INTO canais (id, nome, tipo, ordem) VALUES (?, ?, ?, ?)', aleatorio(10), n, t, i));
    const r = await this.novoMembro(nome);
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?)', 'dono', r.membro.id);
    return { convite, nomeGrupo, ...r };
  }

  async entrar(nome, segredo = '', ip = 'desconhecido') {
    const nomeGrupo = this.meta('nome');
    if (!nomeGrupo) return { erro: 'Código de convite não encontrado.' };
    const segredoAtual = this.meta('segredo');
    if (segredoAtual && segredo !== segredoAtual) return { erro: 'Código de convite inválido ou trocado pelo dono do grupo.' };
    if (this.meta('pausado') === '1') return { erro: 'Os convites deste grupo estão pausados.', status: 403 };
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM membros').one().n;
    if (total >= MAX_MEMBROS) return { erro: 'Este grupo está cheio.', status: 403 };

    // Contra entradas em massa (scripts): limite por endereço e por grupo.
    const agora = Date.now();
    this.sql.exec('DELETE FROM entradas WHERE ts < ?', agora - HORA);
    const doIp = this.sql.exec('SELECT COUNT(*) AS n FROM entradas WHERE ip = ?', ip).one().n;
    const doGrupo = this.sql.exec('SELECT COUNT(*) AS n FROM entradas').one().n;
    if (doIp >= ENTRADAS_POR_IP_HORA || doGrupo >= ENTRADAS_POR_GRUPO_HORA) {
      return { erro: 'Muitas entradas seguidas neste grupo. Tente de novo mais tarde.', status: 429 };
    }
    this.sql.exec('INSERT INTO entradas (ip, ts) VALUES (?, ?)', ip, agora);

    const r = await this.novoMembro(nome);
    this.broadcast({ type: 'membro', membro: this.membroPublico(r.membro.id) });
    this.enviarQuartos();
    return { convite: this.meta('convite'), nomeGrupo, ...r };
  }

  // ── Celulares da mesma conta ───────────────────────────────────────────────
  // O PC mostra um código que vale 5 minutos e uma vez só; quem lê ganha um token próprio.

  async novoCodigo(membro) {
    const codigo = aleatorio(8);
    const ate = Date.now() + CODIGO_VALE;
    this.sql.exec('DELETE FROM codigos WHERE membro = ? OR ate < ?', membro, Date.now());
    this.sql.exec('INSERT INTO codigos VALUES (?, ?, ?)', await sha256(codigo), membro, ate);
    return { codigo: `${this.meta('convite')}-${codigo}`, vale: CODIGO_VALE, aparelhos: this.quantosAparelhos(membro) };
  }

  quantosAparelhos(membro) {
    return this.sql.exec('SELECT COUNT(*) AS n FROM aparelhos WHERE membro = ?', membro).one().n;
  }

  async conectar(codigo, ip) {
    const nomeGrupo = this.meta('nome');
    const invalido = { erro: 'Código inválido ou vencido. Gere outro no PC.' };
    if (!nomeGrupo) return invalido;
    const hash = await sha256(codigo);
    const agora = Date.now();
    this.sql.exec('DELETE FROM tentativas WHERE ts < ?', agora - HORA);
    const doIp = this.sql.exec('SELECT COUNT(*) AS n FROM tentativas WHERE ip = ?', ip).one().n;
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM tentativas').one().n;
    if (doIp >= 10 || total >= 100) return { erro: 'Muitas tentativas seguidas. Tente de novo mais tarde.', status: 429 };
    const achado = this.sql.exec('SELECT membro FROM codigos WHERE hash = ? AND ate >= ?', hash, agora).toArray()[0];
    if (!achado) {
      this.sql.exec('INSERT INTO tentativas VALUES (?, ?)', ip, agora);
      return invalido;
    }
    this.sql.exec('DELETE FROM codigos WHERE membro = ?', achado.membro);
    const token = aleatorio(32);
    const tokenHash = await sha256(token);
    this.sql.exec('INSERT INTO aparelhos VALUES (?, ?, ?)', tokenHash, achado.membro, agora);
    this.sql.exec('DELETE FROM aparelhos WHERE membro = ? AND rowid NOT IN (SELECT rowid FROM aparelhos WHERE membro = ? ORDER BY rowid DESC LIMIT ?)', achado.membro, achado.membro, MAX_APARELHOS);
    for (const ws of this.ligados(achado.membro)) {
      try { ws.send(JSON.stringify({ type: 'aparelho-conectado', aparelhos: this.quantosAparelhos(achado.membro) })); } catch {}
    }
    return { convite: this.meta('convite'), nomeGrupo, membro: { id: achado.membro }, token };
  }

  // Aceita a conexão só para dizer por que ela não vale (uma recusa comum não chega ao navegador).
  recusar(codigo, motivo) {
    const [cliente, servidor] = Object.values(new WebSocketPair());
    servidor.accept();
    servidor.close(codigo, motivo);
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async novoMembro(nome) {
    const id = aleatorio(10);
    const token = aleatorio(32);
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM membros').one().n;
    const cor = CORES[total % CORES.length];
    const hash = await sha256(token);
    this.plantaAntes = this.planta();
    this.sql.exec('INSERT INTO membros (id, nome, token_hash, cor, criado, quarto) VALUES (?, ?, ?, ?, ?, ?)',
      id, nome, hash, cor, Date.now(), this.quartoVago());
    this.plantaAtual = null;
    return { membro: { id, nome, cor }, token };
  }

  // ── Casa ───────────────────────────────────────────────────────────────────

  quartoVago() {
    const usados = new Set(this.sql.exec('SELECT quarto FROM membros WHERE quarto IS NOT NULL').toArray().map((r) => r.quarto));
    let n = 0;
    while (usados.has(n)) n++;
    return n;
  }

  quartos() {
    return this.sql.exec('SELECT id, nome, quarto, trancado, decor, mesa FROM membros ORDER BY quarto').toArray()
      .map((m) => ({ n: m.quarto, dono: m.id, nome: m.nome, trancado: !!m.trancado, decor: m.decor ? JSON.parse(m.decor) : null, mesa: m.mesa ? JSON.parse(m.mesa) : null }));
  }

  // Móveis dos cômodos comuns que alguém arrumou: { sala: { w, itens }, ... }
  comuns() {
    return JSON.parse(this.meta('comuns') || '{}');
  }

  // Planta montada fica em memória: andar pela casa não lê o banco.
  planta() {
    this.plantaAtual ||= Casa.montar(this.quartos(), this.comuns());
    return this.plantaAtual;
  }

  enviarQuartos() {
    const antes = this.plantaAntes || this.plantaAtual;
    this.plantaAtual = this.plantaAntes = null;
    this.broadcast({ type: 'quartos', quartos: this.quartos(), comuns: this.comuns() });
    // Com morador novo a casa cresce: quem está nos quartos anda junto com eles. Quem ficou
    // dentro de um móvel novo ou de um quarto que sumiu volta para o seu quarto.
    const p = this.planta();
    for (const s of this.ligados()) {
      const a = s.deserializeAttachment();
      if (!a.casa || s.readyState !== WebSocket.OPEN) continue;
      let novo = Casa.acompanhar(antes, p, a.casa);
      if (!novo || !Casa.livre(p, novo.x, novo.y)) novo = Casa.inicio(p, this.quartoDe(a.membro));
      if (novo !== a.casa) this.moverPara(s, a, novo);
    }
  }

  // Muda moradores de quarto: trocas = [[membro, quarto novo], ...]. Decoração, mesa e
  // tranca vão junto; móvel que ficaria na frente da porta vai para o lugar livre mais perto.
  mudarQuartos(trocas) {
    this.plantaAntes = this.planta();
    const saiu = trocas.map(([id]) => 'q' + this.quartoDe(id));
    for (const [id, n] of trocas) {
      const m = this.sql.exec('SELECT quarto, decor, mesa FROM membros WHERE id = ?', id).toArray()[0];
      const decor = this.adaptarDecor(n, m.decor ? JSON.parse(m.decor) : Casa.decorPadrao(m.quarto));
      const mesa = Casa.limparMesa(m.quarto, m.mesa ? JSON.parse(m.mesa) : null);
      this.sql.exec('UPDATE membros SET quarto = ?, decor = ?, mesa = ? WHERE id = ?', n, JSON.stringify(decor), JSON.stringify(mesa), id);
    }
    const zonas = new Map();
    for (const s of this.ligados()) {
      const a = s.deserializeAttachment();
      if (a.casa) zonas.set(s, Casa.zonaEm(this.plantaAntes, a.casa.x, a.casa.y));
      const mudei = trocas.some(([id]) => id === a.membro);
      if (!saiu.includes(a.liberado) && !(mudei && a.troca)) continue;
      if (saiu.includes(a.liberado)) a.liberado = null;
      if (mudei) a.troca = null;
      s.serializeAttachment(a);
    }
    this.enviarQuartos();
    // Quem mudou e estava num dos quartos aparece no quarto novo.
    for (const [id, n] of trocas) {
      for (const s of this.ligados(id)) {
        if (saiu.includes(zonas.get(s))) this.moverPara(s, s.deserializeAttachment(), Casa.inicio(this.planta(), n));
      }
    }
  }

  adaptarDecor(n, decor) {
    const itens = [];
    const QW = 8;
    const QH = 7;
    for (const i of decor.itens) {
      if (Casa.cabe(n, itens, i)) { itens.push(i); continue; }
      const vagas = [];
      const parede = i.y === -1;
      for (let y = parede ? -1 : 0; y < (parede ? 0 : QH); y++) for (let x = 0; x < QW; x++) {
        const novo = { ...i, x, y };
        // Espera os outros móveis: não pode tomar o lugar de quem ainda vem na lista.
        if (Casa.cabe(n, [...itens, ...decor.itens.filter((o) => o !== i && !itens.includes(o))], novo)) vagas.push(novo);
      }
      const longe = (v) => Math.abs(v.x - i.x) + Math.abs(v.y - i.y);
      vagas.sort((a, b) => longe(a) - longe(b));
      if (vagas.length) itens.push(vagas[0]);
    }
    return Casa.limparDecor(n, { ...decor, itens });
  }

  quartoDe(membroId) {
    return this.sql.exec('SELECT quarto FROM membros WHERE id = ?', membroId).toArray()[0]?.quarto ?? 0;
  }

  // Muda alguém de lugar por decisão do servidor ("volta" faz o app da pessoa obedecer).
  moverPara(ws, att, pos) {
    const antes = att.casa && Casa.zonaEm(this.planta(), att.casa.x, att.casa.y);
    att.casa = pos;
    ws.serializeAttachment(att);
    this.broadcast({ type: 'm', id: att.membro, ...pos, volta: 1 });
    if (antes === 'jogos' && Casa.zonaEm(this.planta(), pos.x, pos.y) !== 'jogos') this.largarTaco(att.membro);
    this.passarNoCinema(ws, att, antes, Casa.zonaEm(this.planta(), pos.x, pos.y));
    this.ocupacaoTv(antes);
    this.ocupacaoTv(Casa.zonaEm(this.planta(), pos.x, pos.y));
  }

  andar(ws, att, msg) {
    const de = att.casa;
    if (!de) return;
    const p = this.planta();
    const { x, y } = msg;
    const d = [0, 1, 2, 3].includes(msg.d) ? msg.d : 0;
    const zonaDe = Casa.zonaEm(p, de.x, de.y);
    const zona = Casa.zonaEm(p, x, y);
    if (!Casa.podeAndar(p, de, x, y, att.membro, att.liberado)) { // parado no mesmo lugar também vale: só se virou
      ws.send(JSON.stringify({ type: 'm', id: att.membro, ...de, volta: 1 }));
      return;
    }
    att.casa = { x, y, d };
    ws.serializeAttachment(att);
    this.broadcast({ type: 'm', id: att.membro, x, y, d }, ws);
    if (zona !== zonaDe) {
      if (zonaDe === 'jogos') this.largarTaco(att.membro);
      this.passarNoCinema(ws, att, zonaDe, zona);
      this.ocupacaoTv(zonaDe);
      this.ocupacaoTv(zona);
    }
  }

  // ── Sinuca ─────────────────────────────────────────────────────────────────
  // Uma mesa por casa, com dois lugares. O estado fica guardado para sobreviver à hibernação.

  sinuca() {
    this.mesaSinuca ||= JSON.parse(this.meta('sinuca') || 'null') || Sinuca.novo();
    return this.mesaSinuca;
  }

  salvarSinuca(s, tacada) {
    this.mesaSinuca = s;
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'sinuca', JSON.stringify(s));
    this.broadcast({ type: 'sinuca', s, tacada });
  }

  // Saiu da sala, da casa ou fechou a mesa: o lugar fica livre.
  largarTaco(id, ignorar) {
    const s = this.sinuca();
    const i = s.jogadores.indexOf(id);
    if (i < 0 || (ignorar && this.estadoDe(id, ignorar).casa)) return;
    const jogadores = s.jogadores.map((j) => (j === id ? null : j));
    this.salvarSinuca({ ...s, jogadores, vez: 1 - i, grupos: [null, null], venceu: null, aviso: 'Quem quiser pode entrar na mesa.' });
  }

  jogarSinuca(att, msg, negar) {
    const p = this.planta();
    const naSala = (a) => a?.casa && Casa.zonaEm(p, a.casa.x, a.casa.y) === 'jogos';
    const eu = att.membro;
    if (!naSala(att)) return negar('Chegue perto da mesa de sinuca.');
    let s = this.sinuca();
    if (msg.a === 'levantar') return this.largarTaco(eu);
    if (msg.a === 'sentar') {
      if (s.jogadores.includes(eu)) return;
      const jogadores = s.jogadores.map((j) => (j && naSala(this.estadoDe(j)) ? j : null));
      const vaga = jogadores.indexOf(null);
      if (vaga < 0) return negar('A mesa já tem dois jogadores. Dá para assistir.');
      jogadores[vaga] = eu;
      s = Sinuca.novo(jogadores); // com gente nova, começa outra partida
      s.vez = jogadores[0] && jogadores[1] ? 1 - vaga : vaga;
      return this.salvarSinuca(s);
    }
    const i = s.jogadores.indexOf(eu);
    if (i < 0) return;
    if (msg.a === 'nova') return this.salvarSinuca({ ...Sinuca.novo(s.jogadores), vez: s.jogadores[1 - i] ? 1 - i : i });
    if (msg.a !== 'tacar' || s.venceu !== null || s.vez !== i) return;
    const ang = Number(msg.ang);
    const f = Number(msg.f);
    if (!Number.isFinite(ang) || !Number.isFinite(f)) return;
    const [vx, vy] = Sinuca.impulso(ang, Math.max(0, Math.min(1, f)));
    this.salvarSinuca(Sinuca.tacar(s, vx, vy), { antes: s.bolas, vx, vy });
  }

  // ── Cinema ─────────────────────────────────────────────────────────────────
  // Uma pessoa por vez escolhe o filme, e só ela transmite ou usa o telão: { dono, filme }.

  noCinema(a) {
    return !!a?.casa && Casa.zonaEm(this.planta(), a.casa.x, a.casa.y) === 'cinema';
  }

  cine() {
    const c = JSON.parse(this.meta('cine') || 'null');
    return c && this.ligados(c.dono).some((s) => this.noCinema(s.deserializeAttachment())) ? c : null;
  }

  salvarCine(c) {
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'cine', JSON.stringify(c));
    this.broadcast({ type: 'cine', cine: c });
    for (const s of this.ligados()) {
      const a = s.deserializeAttachment();
      if (a.stream && a.membro !== c?.dono && this.noCinema(a)) this.cortarTransmissao(s, a);
    }
  }

  cortarTransmissao(ws, att) {
    att.stream = false;
    ws.serializeAttachment(att);
    this.broadcastEstado(att.membro);
  }

  // Saiu do cinema ou da casa: a vez fica livre.
  largarCine(id, ignorar) {
    if (JSON.parse(this.meta('cine') || 'null')?.dono !== id) return;
    if (ignorar && this.noCinema(this.estadoDe(id, ignorar))) return;
    this.salvarCine(null);
  }

  // Quem já chega transmitindo fica com a vez, se ela estiver livre.
  passarNoCinema(ws, att, de, para) {
    if (de === para) return;
    if (de === 'cinema') this.largarCine(att.membro);
    if (para !== 'cinema' || !att.stream) return;
    const c = this.cine();
    if (!c) this.salvarCine({ dono: att.membro, filme: null });
    else if (c.dono !== att.membro) this.cortarTransmissao(ws, att);
  }

  // Posso usar o telão? Com a vez livre, usar já é pegar a vez.
  minhaVez(att, negar) {
    const c = this.cine();
    if (!c) this.salvarCine({ dono: att.membro, filme: null });
    else if (c.dono !== att.membro) {
      const nome = this.sql.exec('SELECT nome FROM membros WHERE id = ?', c.dono).toArray()[0]?.nome;
      negar(`Quem está escolhendo o filme agora é ${nome}.`);
      return false;
    }
    return true;
  }

  mexerNoCinema(att, msg, negar, admin) {
    if (!this.noCinema(att)) return negar('Chegue no cinema primeiro.');
    const c = this.cine();
    if (msg.a === 'pegar') return c?.dono === att.membro ? this.salvarCine(c) : this.minhaVez(att, negar);
    if (msg.a === 'largar') return c && (c.dono === att.membro || admin) && this.salvarCine(null);
    if (msg.a !== 'filme' || !this.minhaVez(att, negar)) return;
    const f = msg.filme || {};
    const titulo = limpar(f.titulo, 120);
    if (!titulo || !Number.isInteger(f.id) || f.id < 1) return negar('Não deu para ler esse filme. Tente abrir a página dele de novo.');
    this.salvarCine({ dono: att.membro, filme: {
      id: f.id, tipo: f.tipo === 'tv' ? 'tv' : 'movie', titulo,
      ano: /^\d{4}$/.test(f.ano) ? f.ano : '',
      poster: /^[\w-]{8,80}\.(jpg|png|webp)$/.test(f.poster) ? f.poster : null,
    } });
  }

  // ── TV (YouTube) de cada cômodo ────────────────────────────────────────────
  // { fila: [{ k, id, titulo, quem }], tocando, pos, desde, auto }: o primeiro da fila é o
  // que está passando; pos é o segundo do vídeo no instante "desde".

  tvs() {
    this.tvMapa ||= new Map(this.sql.exec('SELECT zona, dados FROM tvs').toArray().map((r) => [r.zona, JSON.parse(r.dados)]));
    return this.tvMapa;
  }

  tvPublica(t) {
    return { fila: t.fila, tocando: t.tocando, pos: t.tocando ? t.pos + (Date.now() - t.desde) / 1000 : t.pos };
  }

  salvarTv(zona, t) {
    if (t.fila.length) {
      this.tvs().set(zona, t);
      this.sql.exec('INSERT INTO tvs VALUES (?, ?) ON CONFLICT (zona) DO UPDATE SET dados = excluded.dados', zona, JSON.stringify(t));
    } else {
      this.tvs().delete(zona);
      this.sql.exec('DELETE FROM tvs WHERE zona = ?', zona);
    }
    this.broadcast({ type: 'tv', zona, tv: t.fila.length ? this.tvPublica(t) : null });
  }

  // O último a sair pausa a TV; o primeiro a entrar continua de onde parou.
  ocupacaoTv(zona, ignorar) {
    const t = zona && this.tvs().get(zona);
    if (!t) return;
    const p = this.planta();
    if (!Casa.temTv(p, zona)) return this.salvarTv(zona, { ...t, fila: [] }); // tiraram a TV do quarto
    if (!t.tocando && !t.auto) return;
    const temGente = this.ligados().some((s) => {
      const a = s !== ignorar && s.readyState === WebSocket.OPEN && s.deserializeAttachment();
      return a && a.casa && Casa.zonaEm(p, a.casa.x, a.casa.y) === zona;
    });
    if (temGente && t.auto) this.salvarTv(zona, { ...t, auto: false, tocando: true, desde: Date.now() });
    if (!temGente && t.tocando) this.salvarTv(zona, { ...t, pos: this.tvPublica(t).pos, tocando: false, auto: true });
  }

  async tv(att, msg, negar) {
    const zona = att.casa && Casa.zonaEm(this.planta(), att.casa.x, att.casa.y);
    if (!zona || !Casa.temTv(this.planta(), zona)) return negar('Este cômodo não tem TV.');
    if (zona === 'cinema' && !this.minhaVez(att, negar)) return;
    const agora = Date.now();
    let t = this.tvs().get(zona) || { fila: [], tocando: true, pos: 0, desde: agora };
    const pos = this.tvPublica(t).pos;
    const tempo = Math.max(0, Number(msg.t) || 0);
    const proximo = (fila) => ({ fila, tocando: true, pos: 0, desde: Date.now() });
    const ehAtual = t.fila[0] && msg.k === t.fila[0].k;

    switch (msg.acao) {
      case 'por': {
        const id = String(msg.video);
        if (!/^[\w-]{11}$/.test(id)) return negar('Esse link não parece ser de um vídeo do YouTube.');
        if (t.fila.length >= MAX_FILA_TV) return negar('A fila da TV está cheia.');
        let titulo = 'Vídeo do YouTube';
        try {
          const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`,
            { signal: AbortSignal.timeout(4000) });
          if ([400, 401, 403, 404].includes(r.status)) return negar('Esse vídeo não existe ou o dono não deixa tocar fora do YouTube.');
          if (r.ok) titulo = limpar((await r.json()).title, 120) || titulo;
        } catch {} // sem título, mas toca
        t = this.tvs().get(zona) || proximo([]); // pode ter mudado enquanto buscava o título
        if (!t.fila.length) t = proximo([]);
        return this.salvarTv(zona, { ...t, fila: [...t.fila, { k: aleatorio(6), id, titulo, quem: att.membro }] });
      }
      case 'pausar': return ehAtual && this.salvarTv(zona, { ...t, tocando: false, auto: false, pos });
      case 'tocar': return ehAtual && this.salvarTv(zona, { ...t, tocando: true, auto: false, pos, desde: agora });
      case 'ir': return ehAtual && this.salvarTv(zona, { ...t, pos: tempo, desde: agora });
      // "k" evita pular dois quando vários apps avisam o fim do mesmo vídeo.
      case 'pular': return ehAtual && this.salvarTv(zona, proximo(t.fila.slice(1)));
      case 'tirar': return !ehAtual && this.salvarTv(zona, { ...t, fila: t.fila.filter((v) => v.k !== msg.k) });
      case 'desligar': return this.salvarTv(zona, { ...t, fila: [] });
    }
  }

  // ── WebSocket ──────────────────────────────────────────────────────────────

  async fetch(request) {
    const url = new URL(request.url);
    const membroId = url.searchParams.get('membro') || '';
    const token = url.searchParams.get('token') || '';
    const row = this.sql.exec('SELECT token_hash FROM membros WHERE id = ?', membroId).toArray()[0];
    const hash = await sha256(token);
    const aparelho = row && row.token_hash !== hash
      ? this.sql.exec('SELECT token_hash FROM aparelhos WHERE token_hash = ? AND membro = ?', hash, membroId).toArray()[0]?.token_hash : null;
    if (!row || (row.token_hash !== hash && !aparelho)) {
      if (url.searchParams.get('web')) return this.recusar(4003, 'Aparelho desconectado');
      return new Response('Não autorizado', { status: 401 });
    }

    // Um login por pessoa: a conexão antiga é derrubada. Mas quem só está voltando sozinho
    // (rede caiu, celular desbloqueado) não toma o lugar do outro aparelho da pessoa.
    const antigos = this.ligados(membroId);
    if (url.searchParams.get('volta') && antigos.some((s) => (s.deserializeAttachment().aparelho || null) !== (aparelho || null))) {
      return this.recusar(4001, 'Conectado em outro lugar');
    }
    for (const antigo of antigos) {
      try { antigo.close(4001, 'Conectado em outro lugar'); } catch {}
    }

    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor, [membroId]);
    servidor.serializeAttachment({ membro: membroId, voz: null, mudo: false, surdo: false, stream: false, casa: null, aparelho: aparelho || null });

    const estado = this.estado();
    servidor.send(JSON.stringify({
      type: 'init',
      eu: membroId,
      grupo: this.grupoPublico(),
      cargos: estado.cargos,
      membros: this.todosMembros(),
      canais: this.canaisVisiveis(estado, membroId),
      quartos: this.quartos(),
      comuns: this.comuns(),
      cine: this.cine(),
      sinuca: this.sinuca(),
      tvs: Object.fromEntries([...this.tvs()].map(([z, t]) => [z, this.tvPublica(t)])),
      iceServers: await iceServers(this.env),
    }));
    this.broadcastEstado(membroId);
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const att = ws.deserializeAttachment();
    const eu = att.membro;

    // Mensagens frequentes (passos e voz retransmitida): sem ler o banco.
    if (msg.type === 'm') return this.andar(ws, att, msg);
    if (msg.type === 'r') return this.repassarVoz(att, msg);
    if (msg.type === 'corda') return this.tocarViolao(ws, att, msg);

    const estado = this.estado();
    const pode = (perm) => tem(estado, eu, perm);
    const negar = (texto) => ws.send(JSON.stringify({ type: 'erro', mensagem: texto }));

    switch (msg.type) {
      // ── Chat ──
      case 'msg': {
        const canal = this.canal(msg.canal);
        const texto = String(msg.texto ?? '').trim().slice(0, MAX_TEXTO);
        if (!canal || canal.tipo !== 'texto' || !texto || !podeVerCanal(estado, eu, canal)) return;
        if (!pode(P.ENVIAR_MENSAGENS)) return negar('Você não tem permissão para enviar mensagens.');
        const ts = Date.now();
        const { id } = this.sql
          .exec('INSERT INTO mensagens (canal, autor, texto, ts) VALUES (?, ?, ?, ?) RETURNING id', canal.id, eu, texto, ts)
          .one();
        if (id % 100 === 0) {
          this.sql.exec('DELETE FROM mensagens WHERE canal = ? AND id <= ?', canal.id, id - MENSAGENS_POR_CANAL);
        }
        this.broadcastCanal(estado, canal, { type: 'msg', msg: { id, canal: canal.id, autor: eu, texto, ts } });
        return;
      }

      case 'msg-apagar': {
        const m = this.sql.exec('SELECT id, canal, autor FROM mensagens WHERE id = ?', Number(msg.id)).toArray()[0];
        const canal = m && this.canal(m.canal);
        if (!canal || !podeVerCanal(estado, eu, canal)) return;
        if (m.autor !== eu && !pode(P.APAGAR_MENSAGENS)) return negar('Você não pode apagar mensagens dos outros.');
        this.sql.exec('DELETE FROM mensagens WHERE id = ?', m.id);
        this.broadcastCanal(estado, canal, { type: 'msg-apagada', id: m.id, canal: canal.id });
        return;
      }

      case 'historico': {
        const canal = this.canal(msg.canal);
        if (!canal || !podeVerCanal(estado, eu, canal)) return;
        const antes = Number(msg.antes) || Number.MAX_SAFE_INTEGER;
        const msgs = this.sql
          .exec('SELECT id, canal, autor, texto, ts FROM mensagens WHERE canal = ? AND id < ? ORDER BY id DESC LIMIT 50',
            canal.id, antes)
          .toArray()
          .reverse();
        ws.send(JSON.stringify({ type: 'historico', canal: canal.id, msgs, fim: msgs.length < 50 }));
        return;
      }

      // ── Voz ──
      case 'voz-entrar': {
        const canal = this.canal(msg.canal);
        if (!canal || canal.tipo !== 'voz' || !podeVerCanal(estado, eu, canal)) return;
        Object.assign(att, { voz: canal.id, stream: false, casa: null });
        this.largarCine(eu);
        break;
      }

      case 'voz-sair': {
        const zona = att.casa && Casa.zonaEm(this.planta(), att.casa.x, att.casa.y);
        Object.assign(att, { voz: null, stream: false, casa: null, mao: null });
        ws.serializeAttachment(att);
        this.largarTaco(eu);
        this.largarCine(eu);
        this.ocupacaoTv(zona);
        break;
      }

      case 'voz-estado':
        att.mudo = !!msg.mudo;
        att.surdo = !!msg.surdo;
        break;

      case 'status': { // ausente (dormindo) ou ocupado; nulo = disponível
        const s = ['ausente', 'ocupado'].includes(msg.s) ? msg.s : null;
        if (s === (att.status || null)) return;
        att.status = s;
        break;
      }

      case 'stream':
        if (!att.voz) return;
        if (msg.ativo && !pode(P.TRANSMITIR)) return negar('Você não tem permissão para transmitir.');
        if (msg.ativo && this.noCinema(att) && !this.minhaVez(att, negar)) {
          ws.send(JSON.stringify({ type: 'cine', cine: this.cine() }));
          return;
        }
        att.stream = !!msg.ativo;
        break;

      case 'sinal': {
        // Repasse de offer/answer/ICE para outra pessoa do grupo.
        for (const alvo of this.ligados(String(msg.para))) {
          alvo.send(JSON.stringify({ type: 'sinal', de: eu, dados: msg.dados }));
        }
        return;
      }

      // ── Casa ──
      case 'casa-entrar': {
        // Volta para onde estava (queda de conexão) ou começa no próprio quarto.
        const p = this.planta();
        const { x, y } = msg.pos || {};
        const volta = Casa.livre(p, x, y) && Casa.podeEntrar(p, Casa.zonaEm(p, x, y), eu);
        const casa = volta ? { x, y, d: 0 } : Casa.inicio(p, this.quartoDe(eu));
        Object.assign(att, { voz: 'casa', stream: false, casa, mudo: !!msg.mudo, surdo: !!msg.surdo });
        ws.serializeAttachment(att);
        if (!this.noCinema(att)) this.largarCine(eu);
        else if (this.cine()?.dono === eu) this.broadcast({ type: 'cine', cine: this.cine() }); // caiu e voltou: a vez continua
        this.ocupacaoTv(Casa.zonaEm(p, casa.x, casa.y));
        break;
      }

      case 'avatar':
        this.sql.exec('UPDATE membros SET avatar = ? WHERE id = ?', JSON.stringify(Casa.limparAvatar(msg.avatar)), eu);
        break;

      case 'emote':
        if (!att.casa || !Number.isInteger(msg.e) || msg.e < 0 || msg.e >= EMOTES) return;
        this.broadcast({ type: 'emote', id: eu, e: msg.e });
        return;

      case 'pegar': { // algo da geladeira; i nulo guarda de volta
        if (!att.casa) return;
        att.mao = Casa.COMIDAS[msg.i] ? { i: msg.i, n: Casa.GOLES } : null;
        break;
      }

      case 'gole':
        if (!att.mao) return;
        att.mao = att.mao.n > 1 ? { ...att.mao, n: att.mao.n - 1 } : null;
        ws.serializeAttachment(att);
        this.broadcast({ type: 'gole', id: eu, mao: att.mao });
        return;

      case 'cine':
        this.mexerNoCinema(att, msg, negar, pode(P.GERENCIAR_GRUPO));
        return;

      case 'comodo-decorar': { // itens nulo = volta ao padrão
        if (!pode(P.GERENCIAR_GRUPO)) return negar('Só quem administra a casa pode arrumar os cômodos.');
        if (!Casa.ARRUMAVEIS.includes(msg.zona)) return;
        const k = this.planta().porId.get(msg.zona);
        const comuns = this.comuns();
        if (Array.isArray(msg.itens)) comuns[k.id] = { w: k.w, itens: Casa.limparComum(k, msg.itens) };
        else delete comuns[k.id];
        this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'comuns', JSON.stringify(comuns));
        this.enviarQuartos();
        this.ocupacaoTv(k.id);
        return;
      }

      case 'sinuca':
        this.jogarSinuca(att, msg, negar);
        return;

      case 'apelido': {
        const nome = limpar(msg.nome, 24);
        if (!nome) return negar('Escolha um apelido.');
        this.sql.exec('UPDATE membros SET nome = ? WHERE id = ?', nome, eu);
        this.enviarQuartos(); // o nome aparece no quarto e na mesa
        this.broadcastEstado(eu);
        return;
      }

      case 'quarto-mudar': { // para um quarto vago; com a casa cheia, para um dos dois no fim do corredor
        const quartos = this.planta().comodos.filter((k) => k.n != null);
        const vagos = quartos.filter((k) => !k.dono).map((k) => k.n);
        if (!vagos.length) vagos.push(quartos.length, quartos.length + 1);
        if (!vagos.includes(msg.n)) return negar('Esse quarto não está mais vago.');
        this.mudarQuartos([[eu, msg.n]]);
        return;
      }

      case 'quarto-propor': {
        const alvos = msg.membro === eu ? [] : this.ligados(String(msg.membro));
        if (!alvos.length) return negar('Essa pessoa não está online para aceitar a troca.');
        for (const s of alvos) {
          s.serializeAttachment({ ...s.deserializeAttachment(), troca: eu });
          s.send(JSON.stringify({ type: 'troca', de: eu }));
        }
        return;
      }

      case 'quarto-responder': { // só vale para a última proposta que recebi
        const de = att.troca;
        if (!de || de !== msg.de) return negar('Essa proposta não vale mais.');
        att.troca = null;
        ws.serializeAttachment(att);
        if (msg.aceito && this.sql.exec('SELECT 1 FROM membros WHERE id = ?', de).toArray().length) {
          this.mudarQuartos([[eu, this.quartoDe(de)], [de, this.quartoDe(eu)]]);
        }
        for (const s of this.ligados(de)) s.send(JSON.stringify({ type: 'troca-resposta', de: eu, aceito: !!msg.aceito }));
        return;
      }

      case 'quarto-trancar':
        this.sql.exec('UPDATE membros SET trancado = ? WHERE id = ?', msg.trancado ? 1 : 0, eu);
        this.enviarQuartos();
        return;

      case 'quarto-decorar': {
        const decor = msg.decor ? JSON.stringify(Casa.limparDecor(this.quartoDe(eu), msg.decor)) : null; // null = padrão
        this.sql.exec('UPDATE membros SET decor = ? WHERE id = ?', decor, eu);
        this.enviarQuartos();
        this.ocupacaoTv('q' + this.quartoDe(eu));
        return;
      }

      case 'mesa-montar': // setup da mesa na lan house
        this.sql.exec('UPDATE membros SET mesa = ? WHERE id = ?', JSON.stringify(Casa.limparMesa(this.quartoDe(eu), msg.mesa)), eu);
        this.enviarQuartos();
        return;

      case 'quarto-bater': {
        const c = this.planta().porId.get('q' + msg.quarto);
        if (!att.casa || !c?.dono || c.dono === eu) return;
        const donos = this.ligados(c.dono);
        if (!donos.length) return negar('Ninguém atendeu: o dono do quarto não está online.');
        for (const s of donos) s.send(JSON.stringify({ type: 'batida', de: eu }));
        return;
      }

      case 'quarto-abrir': // deixa uma pessoa entrar no meu quarto trancado
        for (const s of this.ligados(String(msg.membro))) {
          const a = s.deserializeAttachment();
          a.liberado = 'q' + this.quartoDe(eu);
          s.serializeAttachment(a);
          s.send(JSON.stringify({ type: 'liberado', zona: a.liberado, por: eu }));
        }
        return;

      case 'quarto-por-fora': {
        const n = this.quartoDe(eu);
        for (const s of this.ligados(String(msg.membro))) {
          const a = s.deserializeAttachment();
          if (a.membro === eu || !a.casa || Casa.zonaEm(this.planta(), a.casa.x, a.casa.y) !== 'q' + n) continue;
          if (a.liberado === 'q' + n) a.liberado = null;
          this.moverPara(s, a, { x: this.planta().porId.get('q' + n).porta.x, y: n % 2 ? 13 : 11, d: 0 });
        }
        return;
      }

      case 'tv':
        await this.tv(att, msg, negar);
        return;

      // ── Canais ──
      case 'canal-criar': {
        if (!pode(P.GERENCIAR_CANAIS)) return negar('Você não tem permissão para criar canais.');
        const nome = limpar(msg.nome, 30);
        const tipo = msg.tipo === 'voz' ? 'voz' : 'texto';
        const total = this.sql.exec('SELECT COUNT(*) AS n FROM canais').one().n;
        if (!nome || total >= MAX_CANAIS) return;
        this.sql.exec('INSERT INTO canais (id, nome, tipo, ordem) VALUES (?, ?, ?, ?)', aleatorio(10), nome, tipo, total);
        this.enviarCanais();
        return;
      }

      case 'canal-editar': {
        if (!pode(P.GERENCIAR_CANAIS)) return negar('Você não tem permissão para editar canais.');
        const canal = this.canal(msg.canal);
        if (!canal) return;
        const nome = limpar(msg.nome, 30) || canal.nome;
        const privado = msg.privado == null ? canal.privado : !!msg.privado;
        const validos = new Set(estado.cargos.map((c) => c.id));
        const cargos = Array.isArray(msg.cargos) ? msg.cargos.filter((c) => validos.has(c) && c !== ID_TODOS) : canal.cargos;
        this.sql.exec('UPDATE canais SET nome = ?, privado = ?, cargos = ? WHERE id = ?',
          nome, privado ? 1 : 0, JSON.stringify(cargos), canal.id);
        this.aposMudancaDeAcesso();
        return;
      }

      case 'canal-apagar': {
        if (!pode(P.GERENCIAR_CANAIS)) return negar('Você não tem permissão para apagar canais.');
        const canal = this.canal(msg.canal);
        if (!canal) return;
        this.sql.exec('DELETE FROM canais WHERE id = ?', canal.id);
        this.sql.exec('DELETE FROM mensagens WHERE canal = ?', canal.id);
        this.aposMudancaDeAcesso();
        return;
      }

      // ── Cargos ──
      case 'cargo-criar': {
        if (!pode(P.GERENCIAR_CARGOS)) return negar('Você não tem permissão para gerenciar cargos.');
        if (estado.cargos.length >= MAX_CARGOS) return negar('Limite de cargos atingido.');
        const nome = limpar(msg.nome, 30) || 'novo cargo';
        // Novo cargo entra logo acima do @todos (abaixo de todos os outros).
        this.sql.exec('UPDATE cargos SET posicao = posicao + 1 WHERE posicao >= 1');
        this.sql.exec('INSERT INTO cargos VALUES (?, ?, ?, ?, ?)', aleatorio(10), nome, '#99aab5', 0, 1);
        this.enviarCargos();
        return;
      }

      case 'cargo-editar': {
        const cargo = estado.cargos.find((c) => c.id === msg.cargo);
        if (!cargo) return;
        if (!this.podeGerenciarCargo(estado, eu, cargo)) return negar('Você só pode editar cargos abaixo do seu.');
        const nome = cargo.id === ID_TODOS ? cargo.nome : (limpar(msg.nome, 30) || cargo.nome);
        const cor = cargo.id === ID_TODOS ? null : (msg.cor === undefined ? cargo.cor : corValida(msg.cor));
        let perms = cargo.perms;
        if (Number.isInteger(msg.perms)) {
          // Ninguém dá (ou tira) uma permissão que não tem.
          const minhas = permissoes(estado, eu);
          perms = (msg.perms & minhas & TODAS) | (cargo.perms & ~minhas);
        }
        this.sql.exec('UPDATE cargos SET nome = ?, cor = ?, perms = ? WHERE id = ?', nome, cor, perms, cargo.id);
        this.aposMudancaDeAcesso();
        return;
      }

      case 'cargo-mover': {
        const cargo = estado.cargos.find((c) => c.id === msg.cargo);
        if (!cargo || cargo.id === ID_TODOS) return;
        const ordenados = estado.cargos.filter((c) => c.id !== ID_TODOS).sort((a, b) => a.posicao - b.posicao);
        const i = ordenados.indexOf(cargo);
        const outro = ordenados[msg.direcao === 'cima' ? i + 1 : i - 1];
        if (!outro) return;
        if (!this.podeGerenciarCargo(estado, eu, cargo) || !this.podeGerenciarCargo(estado, eu, outro)) {
          return negar('Você só pode mover cargos abaixo do seu.');
        }
        this.sql.exec('UPDATE cargos SET posicao = ? WHERE id = ?', outro.posicao, cargo.id);
        this.sql.exec('UPDATE cargos SET posicao = ? WHERE id = ?', cargo.posicao, outro.id);
        this.aposMudancaDeAcesso();
        return;
      }

      case 'cargo-apagar': {
        const cargo = estado.cargos.find((c) => c.id === msg.cargo);
        if (!cargo || cargo.id === ID_TODOS) return;
        if (!this.podeGerenciarCargo(estado, eu, cargo)) return negar('Você só pode apagar cargos abaixo do seu.');
        this.sql.exec('DELETE FROM cargos WHERE id = ?', cargo.id);
        this.sql.exec('DELETE FROM membro_cargos WHERE cargo = ?', cargo.id);
        this.sql.exec('UPDATE cargos SET posicao = posicao - 1 WHERE posicao > ?', cargo.posicao);
        this.aposMudancaDeAcesso();
        return;
      }

      case 'membro-cargos': {
        const alvo = String(msg.membro);
        if (!estado.membros.has(alvo) || !Array.isArray(msg.cargos)) return;
        if (!pode(P.GERENCIAR_CARGOS)) return negar('Você não tem permissão para gerenciar cargos.');
        const minhaPos = posicaoMaxima(estado, eu);
        if (alvo !== eu && posicaoMaxima(estado, alvo) >= minhaPos) {
          return negar('Você só pode mudar cargos de quem está abaixo de você.');
        }
        const atuais = new Set(estado.membros.get(alvo).cargos);
        const novos = new Set(msg.cargos.map(String));
        for (const c of estado.cargos) {
          if (c.id === ID_TODOS || atuais.has(c.id) === novos.has(c.id)) continue;
          if (c.posicao >= minhaPos) continue; // não mexe em cargo igual/acima do seu
          if (novos.has(c.id)) this.sql.exec('INSERT OR IGNORE INTO membro_cargos VALUES (?, ?)', alvo, c.id);
          else this.sql.exec('DELETE FROM membro_cargos WHERE membro = ? AND cargo = ?', alvo, c.id);
        }
        this.aposMudancaDeAcesso();
        return;
      }

      case 'expulsar': {
        const alvo = String(msg.membro);
        if (!estado.membros.has(alvo) || alvo === eu || alvo === estado.dono) return;
        if (!pode(P.EXPULSAR)) return negar('Você não tem permissão para expulsar.');
        if (posicaoMaxima(estado, alvo) >= posicaoMaxima(estado, eu)) {
          return negar('Você só pode expulsar quem está abaixo de você.');
        }
        this.plantaAntes = this.planta();
        this.sql.exec('DELETE FROM membros WHERE id = ?', alvo);
        this.sql.exec('DELETE FROM membro_cargos WHERE membro = ?', alvo);
        this.sql.exec('DELETE FROM aparelhos WHERE membro = ?', alvo);
        this.sql.exec('DELETE FROM codigos WHERE membro = ?', alvo);
        for (const s of this.ligados(alvo)) {
          try { s.close(4002, 'Expulso do grupo'); } catch {}
        }
        this.broadcast({ type: 'membro-saiu', id: alvo });
        this.enviarQuartos();
        return;
      }

      // Só o aparelho principal liga ou desliga celulares.
      case 'aparelho-codigo': {
        if (att.aparelho) return negar('Conecte outros aparelhos pelo PC.');
        const r = await this.novoCodigo(eu);
        return ws.send(JSON.stringify({ type: 'aparelho-codigo', ...r }));
      }

      case 'aparelhos-sair': {
        if (att.aparelho) return negar('Desconecte os celulares pelo PC.');
        this.sql.exec('DELETE FROM aparelhos WHERE membro = ?', eu);
        this.sql.exec('DELETE FROM codigos WHERE membro = ?', eu);
        for (const s of this.ligados(eu)) {
          if (s.deserializeAttachment().aparelho) try { s.close(4003, 'Aparelho desconectado'); } catch {}
        }
        return;
      }

      case 'convite-trocar': {
        // Gera um código novo; o antigo para de funcionar (quem já entrou não é afetado).
        if (!pode(P.GERENCIAR_GRUPO)) return negar('Você não tem permissão para mudar o convite.');
        this.setMeta('segredo', aleatorio(6));
        this.broadcast({ type: 'grupo', grupo: this.grupoPublico() });
        return;
      }

      case 'convite-pausar': {
        if (!pode(P.GERENCIAR_GRUPO)) return negar('Você não tem permissão para mudar o convite.');
        this.setMeta('pausado', msg.pausado ? '1' : '0');
        this.broadcast({ type: 'grupo', grupo: this.grupoPublico() });
        return;
      }

      case 'grupo-editar': {
        if (!pode(P.GERENCIAR_GRUPO)) return negar('Você não tem permissão para editar o grupo.');
        const nome = limpar(msg.nome, 40);
        if (!nome) return;
        this.sql.exec('UPDATE meta SET v = ? WHERE k = ?', nome, 'nome');
        this.broadcast({ type: 'grupo', grupo: this.grupoPublico() });
        return;
      }

      default:
        return;
    }

    ws.serializeAttachment(att);
    this.broadcastEstado(eu);
  }

  async webSocketClose(ws) {
    const { membro, casa } = ws.deserializeAttachment();
    // Espera o socket sair da lista antes de anunciar que a pessoa ficou offline.
    queueMicrotask(() => {
      this.broadcastEstado(membro, ws);
      this.largarTaco(membro, ws);
      this.largarCine(membro, ws);
      if (casa) this.ocupacaoTv(Casa.zonaEm(this.planta(), casa.x, casa.y), ws);
    });
  }

  // Voz retransmitida (Opus) quando a conexão direta entre duas pessoas falha.
  // Só entre quem pode se ouvir, e pacotes pequenos.
  repassarVoz(att, msg) {
    if (!att.voz || typeof msg.d !== 'string' || msg.d.length > 4000) return;
    for (const alvo of this.ligados(String(msg.p))) {
      const a = alvo.deserializeAttachment();
      if (a.voz !== att.voz) continue;
      if (att.voz === 'casa' && !Casa.ouve(this.planta(), att.casa, a.casa)) continue;
      alvo.send(JSON.stringify({ type: 'r', de: att.membro, d: msg.d }));
    }
  }

  // Notas do violão: só para quem está ao alcance de ouvir.
  tocarViolao(ws, att, msg) {
    const n = Array.isArray(msg.n) ? msg.n.slice(0, 6).filter((m) => Number.isInteger(m) && m >= 36 && m <= 90) : [];
    if (!att.casa || !n.length) return;
    const v = Number.isFinite(msg.v) ? Math.max(0, Math.min(1, msg.v)) : 1; // volume que quem toca escolheu
    if (!v) return;
    // Só se toca onde há um violão, e o som fica nesse cômodo.
    const p = this.planta();
    const zona = Casa.zonaEm(p, att.casa.x, att.casa.y);
    if (!p.itens.some((i) => i.t === 'violao' && Casa.zonaEm(p, i.x, i.y) === zona)) return;
    const texto = JSON.stringify({ type: 'corda', id: att.membro, n, v });
    for (const alvo of this.ligados()) {
      const a = alvo !== ws && alvo.deserializeAttachment();
      if (a && a.casa && Casa.ouve(this.planta(), att.casa, a.casa)) alvo.send(texto);
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  // ── Permissões e estado ────────────────────────────────────────────────────

  estado() {
    const cargos = this.sql.exec('SELECT id, nome, cor, perms, posicao FROM cargos ORDER BY posicao DESC').toArray();
    const membros = new Map(this.sql.exec('SELECT id FROM membros').toArray().map((m) => [m.id, { cargos: [] }]));
    for (const { membro, cargo } of this.sql.exec('SELECT membro, cargo FROM membro_cargos').toArray()) {
      membros.get(membro)?.cargos.push(cargo);
    }
    return { dono: this.meta('dono'), cargos, membros };
  }

  podeGerenciarCargo(estado, eu, cargo) {
    return tem(estado, eu, P.GERENCIAR_CARGOS) && cargo.posicao < posicaoMaxima(estado, eu);
  }

  // Depois de mudar cargos/canais: reenvia tudo e tira de salas/transmissões quem perdeu acesso.
  aposMudancaDeAcesso() {
    const estado = this.estado();
    const canais = new Map(this.listarCanais().map((c) => [c.id, c]));
    for (const s of this.ligados()) {
      const a = s.deserializeAttachment();
      let mudou = false;
      if (a.voz && a.voz !== 'casa' && (!canais.has(a.voz) || !podeVerCanal(estado, a.membro, canais.get(a.voz)))) {
        Object.assign(a, { voz: null, stream: false });
        mudou = true;
      }
      if (a.stream && !tem(estado, a.membro, P.TRANSMITIR)) {
        a.stream = false;
        mudou = true;
      }
      if (mudou) s.serializeAttachment(a);
    }
    this.enviarCargos(estado);
    this.enviarCanais(estado);
    for (const m of this.todosMembros()) this.broadcast({ type: 'membro', membro: m });
  }

  enviarCargos(estado = this.estado()) {
    this.broadcast({ type: 'cargos', cargos: estado.cargos });
  }

  enviarCanais(estado = this.estado()) {
    for (const s of this.ligados()) {
      const { membro } = s.deserializeAttachment();
      try { s.send(JSON.stringify({ type: 'canais', canais: this.canaisVisiveis(estado, membro) })); } catch {}
    }
  }

  // ── Auxiliares ─────────────────────────────────────────────────────────────

  // "convite" é o código para compartilhar (com o segredo atual, se o dono já trocou).
  grupoPublico() {
    const base = this.meta('convite');
    const segredo = this.meta('segredo');
    return {
      nome: this.meta('nome'),
      convite: segredo ? `${base}-${segredo}` : base,
      dono: this.meta('dono'),
      convitesPausados: this.meta('pausado') === '1',
    };
  }

  setMeta(k, v) {
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', k, v);
  }

  canal(id) {
    return this.listarCanais().find((c) => c.id === String(id));
  }

  listarCanais() {
    return this.sql
      .exec('SELECT id, nome, tipo, privado, cargos FROM canais ORDER BY ordem, rowid')
      .toArray()
      .map((c) => ({ ...c, privado: !!c.privado, cargos: JSON.parse(c.cargos || '[]') }));
  }

  canaisVisiveis(estado, membroId) {
    return this.listarCanais().filter((c) => podeVerCanal(estado, membroId, c));
  }

  estadoDe(membroId, ignorar) {
    const ws = this.ligados(membroId).find((s) => s !== ignorar);
    if (!ws) return { online: false, voz: null, mudo: false, surdo: false, stream: false, casa: null, mao: null, status: null };
    const { voz, mudo, surdo, stream, casa = null, mao = null, status = null } = ws.deserializeAttachment();
    return { online: true, voz, mudo, surdo, stream, casa, mao, status };
  }

  cargosDe(membroId) {
    return this.sql.exec('SELECT cargo FROM membro_cargos WHERE membro = ?', membroId).toArray().map((r) => r.cargo);
  }

  membroPublico(id, ignorar) {
    const m = this.sql.exec('SELECT id, nome, cor, quarto, avatar FROM membros WHERE id = ?', id).toArray()[0];
    return m ? { ...m, avatar: m.avatar && JSON.parse(m.avatar), cargos: this.cargosDe(id), ...this.estadoDe(id, ignorar) } : null;
  }

  todosMembros() {
    return this.sql
      .exec('SELECT id, nome, cor, quarto, avatar FROM membros ORDER BY criado')
      .toArray()
      .map((m) => ({ ...m, avatar: m.avatar && JSON.parse(m.avatar), cargos: this.cargosDe(m.id), ...this.estadoDe(m.id) }));
  }

  broadcastEstado(membroId, ignorar) {
    const membro = this.membroPublico(membroId, ignorar);
    if (membro) this.broadcast({ type: 'membro', membro }, ignorar);
  }

  // Mensagens de um canal só vão para quem pode ver o canal.
  broadcastCanal(estado, canal, msg) {
    const texto = JSON.stringify(msg);
    for (const ws of this.ligados()) {
      const { membro } = ws.deserializeAttachment();
      if (!podeVerCanal(estado, membro, canal)) continue;
      try { ws.send(texto); } catch {}
    }
  }

  // As conexões abertas (de uma pessoa ou de todos). Quem ficou sem internet e voltou deixa a conexão
  // velha na lista por um tempo, já fechada: mandar algo por ela dá erro e a nova fica sem receber.
  ligados(membroId) {
    const todos = membroId === undefined ? this.ctx.getWebSockets() : this.ctx.getWebSockets(membroId);
    return todos.filter((s) => s.readyState === WebSocket.OPEN);
  }

  broadcast(msg, ignorar) {
    const texto = JSON.stringify(msg);
    for (const ws of this.ligados()) {
      if (ws === ignorar) continue;
      try { ws.send(texto); } catch {}
    }
  }
}
