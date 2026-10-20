// Servidor do Resenha (Cloudflare Workers + Durable Objects, plano grátis).
//
// O servidor guarda grupos, canais e mensagens, e faz a "apresentação" das conexões
// WebRTC (sinalização). Voz e vídeo NÃO passam por aqui: vão direto entre os PCs.

import { DurableObject } from 'cloudflare:workers';

const MAX_MEMBROS = 50;
const MAX_CANAIS = 30;
const MAX_TEXTO = 2000;
const MENSAGENS_POR_CANAL = 5000;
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
    return [...STUN, ...(Array.isArray(servers) ? servers : [servers])];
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
      const convite = limpar(body.convite, 16).toLowerCase();
      const nome = limpar(body.nome, 24);
      if (!convite || !nome) return json({ erro: 'Informe o código de convite e o seu apelido.' }, 400);
      const grupo = env.GRUPO.get(env.GRUPO.idFromName(convite));
      const r = await grupo.entrar(nome);
      return json(r, r.erro ? 404 : 200);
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
    `);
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
    canais.forEach(([n, t], i) => this.sql.exec('INSERT INTO canais VALUES (?, ?, ?, ?)', aleatorio(10), n, t, i));
    const r = await this.novoMembro(nome);
    this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?)', 'dono', r.membro.id);
    return { convite, nomeGrupo, ...r };
  }

  async entrar(nome) {
    const nomeGrupo = this.meta('nome');
    if (!nomeGrupo) return { erro: 'Código de convite não encontrado.' };
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM membros').one().n;
    if (total >= MAX_MEMBROS) return { erro: 'Este grupo está cheio.' };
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

    servidor.send(JSON.stringify({
      type: 'init',
      eu: membroId,
      grupo: { nome: this.meta('nome'), convite: this.meta('convite'), dono: this.meta('dono') },
      membros: this.todosMembros(),
      canais: this.listarCanais(),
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

    switch (msg.type) {
      case 'msg': {
        const canal = this.canal(msg.canal);
        const texto = String(msg.texto ?? '').trim().slice(0, MAX_TEXTO);
        if (!canal || canal.tipo !== 'texto' || !texto) return;
        const ts = Date.now();
        const { id } = this.sql
          .exec('INSERT INTO mensagens (canal, autor, texto, ts) VALUES (?, ?, ?, ?) RETURNING id', canal.id, eu, texto, ts)
          .one();
        if (id % 100 === 0) {
          this.sql.exec('DELETE FROM mensagens WHERE canal = ? AND id <= ?', canal.id, id - MENSAGENS_POR_CANAL);
        }
        this.broadcast({ type: 'msg', msg: { id, canal: canal.id, autor: eu, texto, ts } });
        return;
      }

      case 'historico': {
        const antes = Number(msg.antes) || Number.MAX_SAFE_INTEGER;
        const msgs = this.sql
          .exec('SELECT id, canal, autor, texto, ts FROM mensagens WHERE canal = ? AND id < ? ORDER BY id DESC LIMIT 50',
            String(msg.canal), antes)
          .toArray()
          .reverse();
        ws.send(JSON.stringify({ type: 'historico', canal: msg.canal, msgs, fim: msgs.length < 50 }));
        return;
      }

      case 'voz-entrar': {
        const canal = this.canal(msg.canal);
        if (!canal || canal.tipo !== 'voz') return;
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
        att.stream = !!msg.ativo;
        break;

      case 'sinal': {
        // Repasse de offer/answer/ICE para outra pessoa do grupo.
        for (const alvo of this.ctx.getWebSockets(String(msg.para))) {
          alvo.send(JSON.stringify({ type: 'sinal', de: eu, dados: msg.dados }));
        }
        return;
      }

      case 'canal-criar': {
        const nome = limpar(msg.nome, 30);
        const tipo = msg.tipo === 'voz' ? 'voz' : 'texto';
        const total = this.sql.exec('SELECT COUNT(*) AS n FROM canais').one().n;
        if (!nome || total >= MAX_CANAIS) return;
        this.sql.exec('INSERT INTO canais VALUES (?, ?, ?, ?)', aleatorio(10), nome, tipo, total);
        this.broadcast({ type: 'canais', canais: this.listarCanais() });
        return;
      }

      case 'canal-apagar': {
        if (eu !== this.meta('dono')) return;
        const canal = this.canal(msg.canal);
        if (!canal) return;
        this.sql.exec('DELETE FROM canais WHERE id = ?', canal.id);
        this.sql.exec('DELETE FROM mensagens WHERE canal = ?', canal.id);
        for (const s of this.ctx.getWebSockets()) {
          const a = s.deserializeAttachment();
          if (a.voz === canal.id) {
            Object.assign(a, { voz: null, stream: false });
            s.serializeAttachment(a);
          }
        }
        this.broadcast({ type: 'canais', canais: this.listarCanais() });
        for (const m of this.todosMembros()) this.broadcastEstado(m.id);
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

  // ── Auxiliares ─────────────────────────────────────────────────────────────

  canal(id) {
    return this.sql.exec('SELECT id, nome, tipo FROM canais WHERE id = ?', String(id)).toArray()[0];
  }

  listarCanais() {
    return this.sql.exec('SELECT id, nome, tipo FROM canais ORDER BY ordem, rowid').toArray();
  }

  estadoDe(membroId, ignorar) {
    const ws = this.ctx.getWebSockets(membroId).find((s) => s !== ignorar && s.readyState === WebSocket.OPEN);
    if (!ws) return { online: false, voz: null, mudo: false, surdo: false, stream: false };
    const { voz, mudo, surdo, stream } = ws.deserializeAttachment();
    return { online: true, voz, mudo, surdo, stream };
  }

  membroPublico(id, ignorar) {
    const m = this.sql.exec('SELECT id, nome, cor FROM membros WHERE id = ?', id).toArray()[0];
    return m ? { ...m, ...this.estadoDe(id, ignorar) } : null;
  }

  todosMembros() {
    return this.sql
      .exec('SELECT id, nome, cor FROM membros ORDER BY criado')
      .toArray()
      .map((m) => ({ ...m, ...this.estadoDe(m.id) }));
  }

  broadcastEstado(membroId, ignorar) {
    const membro = this.membroPublico(membroId, ignorar);
    if (membro) this.broadcast({ type: 'membro', membro }, ignorar);
  }

  broadcast(msg, ignorar) {
    const texto = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === ignorar) continue;
      try { ws.send(texto); } catch {}
    }
  }
}
