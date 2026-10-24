// Servidor do Resenha (Cloudflare Workers + Durable Objects, plano grátis).
//
// O servidor guarda grupos, cargos, canais e mensagens, e faz a "apresentação" das
// conexões WebRTC (sinalização). Voz e vídeo NÃO passam por aqui: vão direto entre os PCs.

import { DurableObject } from 'cloudflare:workers';
import { P, TODAS, PADRAO_TODOS, ID_TODOS, permissoes, tem, posicaoMaxima, podeVerCanal } from './permissoes.js';

const MAX_MEMBROS = 50;
const MAX_CANAIS = 30;
const MAX_CARGOS = 25;
const MAX_TEXTO = 2000;
const MENSAGENS_POR_CANAL = 5000;
const HORA = 60 * 60 * 1000;
const ENTRADAS_POR_IP_HORA = 3; // novos membros vindos do mesmo endereço
const ENTRADAS_POR_GRUPO_HORA = 15; // novos membros no grupo todo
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

    if (url.pathname === '/api/grupos' && request.method === 'POST') {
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
    `);
    // Grupos criados antes dos cargos: adiciona as colunas de canal privado.
    for (const col of ['privado INTEGER DEFAULT 0', "cargos TEXT DEFAULT '[]'"]) {
      try { this.sql.exec(`ALTER TABLE canais ADD COLUMN ${col}`); } catch {}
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
    return { convite: this.meta('convite'), nomeGrupo, ...r };
  }

  async novoMembro(nome) {
    const id = aleatorio(10);
    const token = aleatorio(32);
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM membros').one().n;
    const cor = CORES[total % CORES.length];
    this.sql.exec('INSERT INTO membros VALUES (?, ?, ?, ?, ?)', id, nome, await sha256(token), cor, Date.now());
    return { membro: { id, nome, cor }, token };
  }

  // ── WebSocket ──────────────────────────────────────────────────────────────

  async fetch(request) {
    const url = new URL(request.url);
    const membroId = url.searchParams.get('membro') || '';
    const token = url.searchParams.get('token') || '';
    const row = this.sql.exec('SELECT token_hash FROM membros WHERE id = ?', membroId).toArray()[0];
    if (!row || row.token_hash !== (await sha256(token))) {
      return new Response('Não autorizado', { status: 401 });
    }

    // Um login por pessoa: a conexão antiga é derrubada.
    for (const antigo of this.ctx.getWebSockets(membroId)) {
      try { antigo.close(4001, 'Conectado em outro lugar'); } catch {}
    }

    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor, [membroId]);
    servidor.serializeAttachment({ membro: membroId, voz: null, mudo: false, surdo: false, stream: false });

    const estado = this.estado();
    servidor.send(JSON.stringify({
      type: 'init',
      eu: membroId,
      grupo: this.grupoPublico(),
      cargos: estado.cargos,
      membros: this.todosMembros(),
      canais: this.canaisVisiveis(estado, membroId),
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
        Object.assign(att, { voz: canal.id, stream: false });
        break;
      }

      case 'voz-sair':
        Object.assign(att, { voz: null, stream: false });
        break;

      case 'voz-estado':
        att.mudo = !!msg.mudo;
        att.surdo = !!msg.surdo;
        break;

      case 'stream':
        if (!att.voz) return;
        if (msg.ativo && !pode(P.TRANSMITIR)) return negar('Você não tem permissão para transmitir.');
        att.stream = !!msg.ativo;
        break;

      case 'sinal': {
        // Repasse de offer/answer/ICE para outra pessoa do grupo.
        for (const alvo of this.ctx.getWebSockets(String(msg.para))) {
          alvo.send(JSON.stringify({ type: 'sinal', de: eu, dados: msg.dados }));
        }
        return;
      }

      case 'r': {
        // Voz retransmitida (Opus) quando a conexão direta entre duas pessoas falha.
        // Só entre quem está na mesma sala, e pacotes pequenos.
        if (!att.voz || typeof msg.d !== 'string' || msg.d.length > 4000) return;
        for (const alvo of this.ctx.getWebSockets(String(msg.p))) {
          if (alvo.deserializeAttachment().voz !== att.voz) continue;
          alvo.send(JSON.stringify({ type: 'r', de: eu, d: msg.d }));
        }
        return;
      }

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
        this.sql.exec('DELETE FROM membros WHERE id = ?', alvo);
        this.sql.exec('DELETE FROM membro_cargos WHERE membro = ?', alvo);
        for (const s of this.ctx.getWebSockets(alvo)) {
          try { s.close(4002, 'Expulso do grupo'); } catch {}
        }
        this.broadcast({ type: 'membro-saiu', id: alvo });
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
    const { membro } = ws.deserializeAttachment();
    // Espera o socket sair da lista antes de anunciar que a pessoa ficou offline.
    queueMicrotask(() => this.broadcastEstado(membro, ws));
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
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment();
      let mudou = false;
      if (a.voz && (!canais.has(a.voz) || !podeVerCanal(estado, a.membro, canais.get(a.voz)))) {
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
    for (const s of this.ctx.getWebSockets()) {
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
    const ws = this.ctx.getWebSockets(membroId).find((s) => s !== ignorar && s.readyState === WebSocket.OPEN);
    if (!ws) return { online: false, voz: null, mudo: false, surdo: false, stream: false };
    const { voz, mudo, surdo, stream } = ws.deserializeAttachment();
    return { online: true, voz, mudo, surdo, stream };
  }

  cargosDe(membroId) {
    return this.sql.exec('SELECT cargo FROM membro_cargos WHERE membro = ?', membroId).toArray().map((r) => r.cargo);
  }

  membroPublico(id, ignorar) {
    const m = this.sql.exec('SELECT id, nome, cor FROM membros WHERE id = ?', id).toArray()[0];
    return m ? { ...m, cargos: this.cargosDe(id), ...this.estadoDe(id, ignorar) } : null;
  }

  todosMembros() {
    return this.sql
      .exec('SELECT id, nome, cor FROM membros ORDER BY criado')
      .toArray()
      .map((m) => ({ ...m, cargos: this.cargosDe(m.id), ...this.estadoDe(m.id) }));
  }

  broadcastEstado(membroId, ignorar) {
    const membro = this.membroPublico(membroId, ignorar);
    if (membro) this.broadcast({ type: 'membro', membro }, ignorar);
  }

  // Mensagens de um canal só vão para quem pode ver o canal.
  broadcastCanal(estado, canal, msg) {
    const texto = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const { membro } = ws.deserializeAttachment();
      if (!podeVerCanal(estado, membro, canal)) continue;
      try { ws.send(texto); } catch {}
    }
  }

  broadcast(msg, ignorar) {
    const texto = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === ignorar) continue;
      try { ws.send(texto); } catch {}
    }
  }
}
