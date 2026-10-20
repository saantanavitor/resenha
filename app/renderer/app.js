// Interface do Resenha: grupos, canais, chat, salas de voz e transmissões.
'use strict';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...filhos) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f.nodeType ? f : String(f));
  return el;
};

const ICONES = {
  texto: '#',
  voz: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z M16 9a4 4 0 0 1 0 6 M18.5 6.5a8 8 0 0 1 0 11" /></svg>',
  micOff: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0 M12 18v3 M4 4l16 16" /></svg>',
  surdo: '<svg viewBox="0 0 24 24"><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /><path d="M4 4l16 16" /></svg>',
  olho: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>',
};

// ── Preferências locais ──────────────────────────────────────────────────────
const prefs = {
  get(k, padrao) {
    try { const v = localStorage.getItem('resenha.' + k); return v == null ? padrao : JSON.parse(v); } catch { return padrao; }
  },
  set(k, v) {
    try { localStorage.setItem('resenha.' + k, JSON.stringify(v)); } catch {}
  },
};

let config = {};
let grupos = prefs.get('grupos', []); // [{ convite, nomeGrupo, membroId, token }]
const conexoes = new Map(); // convite -> Conexao
let ativo = prefs.get('ativo', null); // convite do grupo aberto
const canalAberto = prefs.get('canalAberto', {}); // convite -> canalId
let chamada = null; // { conexao, rtc: Chamada }
let focado = null; // membroId cuja transmissão está em destaque
let mudo = prefs.get('mudo', false);
let surdo = prefs.get('surdo', false);

function servidor() {
  return (prefs.get('servidor', '') || config.servidor || '').replace(/\/+$/, '');
}

function salvarGrupos() {
  prefs.set('grupos', grupos);
}

function toast(texto, ms = 2500) {
  const t = $('toast');
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

function avatar(m, classe = '') {
  return h('div', { class: 'avatar ' + classe, style: `background:${m?.cor || '#888'}`, 'data-fala': m?.id }, (m?.nome || '?')[0].toUpperCase());
}

// ── Conexão com um grupo ─────────────────────────────────────────────────────
class Conexao {
  constructor(g) {
    this.g = g;
    this.ws = null;
    this.online = false;
    this.grupo = { nome: g.nomeGrupo, convite: g.convite };
    this.membros = new Map();
    this.canais = [];
    this.mensagens = new Map(); // canalId -> [msg]
    this.fimHistorico = new Set();
    this.naoLidos = new Set();
    this.iceServers = [];
    this.tentativas = 0;
    this.encerrada = false;
    this.reentrarVoz = null;
  }

  conectar() {
    const base = servidor().replace(/^http/, 'ws');
    const q = new URLSearchParams({ convite: this.g.convite, membro: this.g.membroId, token: this.g.token });
    const ws = new WebSocket(`${base}/api/ws?${q}`);
    this.ws = ws;
    ws.onopen = () => { this.tentativas = 0; };
    ws.onmessage = (e) => { if (e.data !== 'pong') this.receber(JSON.parse(e.data)); };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.online = false;
      clearInterval(this.ping);
      if (chamada?.conexao === this) {
        this.reentrarVoz = chamada.rtc.canal;
        encerrarChamada(false);
      }
      render();
      if (e.code === 4001) {
        toast('Sua conta deste grupo conectou em outro lugar.');
        return;
      }
      if (this.encerrada) return;
      const espera = Math.min(15000, 1000 * 2 ** this.tentativas++);
      setTimeout(() => !this.encerrada && this.conectar(), espera);
    };
  }

  fechar() {
    this.encerrada = true;
    this.ws?.close();
  }

  enviar(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  receber(msg) {
    switch (msg.type) {
      case 'init':
        this.online = true;
        this.grupo = msg.grupo;
        this.eu = msg.eu;
        this.iceServers = msg.iceServers;
        this.canais = msg.canais;
        this.membros = new Map(msg.membros.map((m) => [m.id, m]));
        this.mensagens.clear();
        this.fimHistorico.clear();
        this.ping = setInterval(() => this.ws?.readyState === WebSocket.OPEN && this.ws.send('ping'), 20000);
        if (this.g.nomeGrupo !== msg.grupo.nome) { this.g.nomeGrupo = msg.grupo.nome; salvarGrupos(); }
        if (this === conexaoAtiva()) carregarHistorico();
        if (this.reentrarVoz) {
          const canal = this.reentrarVoz;
          this.reentrarVoz = null;
          entrarVoz(this, canal);
        }
        render();
        break;

      case 'membro':
        this.membros.set(msg.membro.id, msg.membro);
        if (chamada?.conexao === this) chamada.rtc.sincronizar([...this.membros.values()]);
        render();
        break;

      case 'canais':
        this.canais = msg.canais;
        render();
        break;

      case 'msg': {
        const lista = this.mensagens.get(msg.msg.canal);
        if (lista) lista.push(msg.msg);
        const vendo = this === conexaoAtiva() && canalAberto[this.g.convite] === msg.msg.canal && document.hasFocus();
        if (!vendo && msg.msg.autor !== this.eu) {
          this.naoLidos.add(msg.msg.canal);
          window.resenha.alertar();
        }
        if (this === conexaoAtiva() && canalAberto[this.g.convite] === msg.msg.canal) adicionarMensagem(msg.msg);
        renderRail();
        renderCanais();
        break;
      }

      case 'historico': {
        const atuais = this.mensagens.get(msg.canal) || [];
        this.mensagens.set(msg.canal, [...msg.msgs, ...atuais]);
        if (msg.fim) this.fimHistorico.add(msg.canal);
        if (this === conexaoAtiva() && canalAberto[this.g.convite] === msg.canal) renderChat(atuais.length === 0);
        break;
      }

      case 'sinal':
        if (chamada?.conexao === this) chamada.rtc.sinal(msg.de, msg.dados);
        break;
    }
  }
}

function conexaoAtiva() {
  return conexoes.get(ativo);
}

function canalAtual() {
  const c = conexaoAtiva();
  if (!c) return null;
  let id = canalAberto[ativo];
  let canal = c.canais.find((x) => x.id === id);
  if (!canal && c.canais.length) {
    canal = c.canais.find((x) => x.tipo === 'texto') || c.canais[0];
    canalAberto[ativo] = canal.id;
  }
  return canal || null;
}

function abrirCanal(canal) {
  canalAberto[ativo] = canal.id;
  prefs.set('canalAberto', canalAberto);
  conexaoAtiva()?.naoLidos.delete(canal.id);
  if (canal.tipo === 'voz' && !(chamada?.conexao === conexaoAtiva() && chamada.rtc.canal === canal.id)) {
    entrarVoz(conexaoAtiva(), canal.id);
  }
  if (canal.tipo === 'texto') carregarHistorico();
  render();
  if (canal.tipo === 'texto') $('entrada').focus();
}

function abrirGrupo(convite) {
  ativo = convite;
  prefs.set('ativo', ativo);
  carregarHistorico();
  render();
}

function carregarHistorico() {
  const c = conexaoAtiva();
  const canal = canalAtual();
  if (!c || !canal || canal.tipo !== 'texto' || !c.online) return;
  if (!c.mensagens.has(canal.id)) c.enviar({ type: 'historico', canal: canal.id });
}

// ── Voz ──────────────────────────────────────────────────────────────────────
async function entrarVoz(conexao, canalId) {
  if (chamada) encerrarChamada(true);
  const rtc = new Chamada({
    enviar: (m) => conexao.enviar(m),
    eu: conexao.eu,
    iceServers: conexao.iceServers,
    aoMudar: (tipo) => (tipo === 'fala' ? renderFala() : render()),
  });
  chamada = { conexao, rtc };
  rtc.setSaida(prefs.get('saida', ''));
  rtc.setMudo(mudo);
  rtc.setSurdo(surdo);
  render();
  try {
    await rtc.entrar(canalId, { micId: prefs.get('mic', ''), ruido: prefs.get('ruido', true) });
    conexao.enviar({ type: 'voz-estado', mudo, surdo });
    rtc.sincronizar([...conexao.membros.values()]);
  } catch (e) {
    if (chamada?.rtc === rtc) chamada = null;
    toast('Não foi possível usar o microfone: ' + e.message, 4000);
  }
  render();
}

function encerrarChamada(avisar = true) {
  if (!chamada) return;
  const { rtc } = chamada;
  if (avisar) rtc.sair();
  else {
    rtc.enviar = () => {};
    rtc.sair();
  }
  chamada = null;
  focado = null;
  $('videoFoco').srcObject = null;
  render();
}

function emChamadaNoCanal(canalId) {
  return chamada && chamada.conexao === conexaoAtiva() && chamada.rtc.canal === canalId;
}

// ── Renderização ─────────────────────────────────────────────────────────────
function render() {
  renderRail();
  renderCanais();
  renderMain();
  renderMembros();
  renderUsuario();
  renderFala();
}

function renderRail() {
  const rail = $('railGrupos');
  rail.replaceChildren(...grupos.map((g) => {
    const c = conexoes.get(g.convite);
    const temNaoLido = c && c.naoLidos.size > 0;
    const iniciais = (g.nomeGrupo || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 3).toUpperCase();
    return h('button', {
      class: 'rail-btn' + (g.convite === ativo ? ' ativo' : ''),
      title: g.nomeGrupo,
      onclick: () => abrirGrupo(g.convite),
    }, (g.convite === ativo || temNaoLido) ? h('span', { class: 'ponto' }) : null, iniciais);
  }));
}

function renderCanais() {
  const c = conexaoAtiva();
  const lista = $('canais');
  $('grupoNome').textContent = c ? c.grupo.nome : 'Resenha';
  $('conviteChip').textContent = c ? c.g.convite : '';
  $('grupoHeader').style.visibility = c ? 'visible' : 'hidden';
  if (!c) { lista.replaceChildren(); return; }

  const atual = canalAtual();
  const membros = [...c.membros.values()];
  const secao = (titulo, tipo) => h('div', { class: 'secao' },
    h('span', {}, titulo),
    h('button', { title: 'Criar canal', onclick: () => novoCanal(tipo) }, '+'));

  const itens = [];
  for (const tipo of ['texto', 'voz']) {
    itens.push(secao(tipo === 'texto' ? 'Canais de texto' : 'Salas de voz', tipo));
    for (const canal of c.canais.filter((x) => x.tipo === tipo)) {
      itens.push(h('div', {
        class: 'canal' + (atual?.id === canal.id ? ' ativo' : '') + (c.naoLidos.has(canal.id) ? ' nao-lido' : ''),
        onclick: () => abrirCanal(canal),
        oncontextmenu: (e) => { e.preventDefault(); apagarCanal(canal); },
      },
      h('span', { class: 'simbolo', html: ICONES[tipo] }),
      h('span', { class: 'nome' }, canal.nome)));

      if (tipo === 'voz') {
        const naSala = membros.filter((m) => m.online && m.voz === canal.id);
        if (naSala.length) {
          itens.push(h('div', { class: 'na-voz' }, naSala.map((m) => h('div', { class: 'pessoa' },
            avatar(m),
            h('span', { class: 'nome' }, m.nome),
            m.stream ? h('span', { class: 'badge-vivo' }, 'AO VIVO') : null,
            h('span', { class: 'icones', html: (m.surdo ? ICONES.surdo : m.mudo ? ICONES.micOff : '') }),
          ))));
        }
      }
    }
    if (novoCanal.tipo === tipo) {
      const input = h('input', { type: 'text', maxlength: 30, placeholder: 'nome do canal', class: 'novo-canal' });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim()) {
          c.enviar({ type: 'canal-criar', nome: input.value.trim(), tipo });
          novoCanal.tipo = null;
          renderCanais();
        } else if (e.key === 'Escape') {
          novoCanal.tipo = null;
          renderCanais();
        }
      });
      input.addEventListener('blur', () => setTimeout(() => { novoCanal.tipo = null; renderCanais(); }, 150));
      itens.push(h('div', { style: 'padding:4px 6px' }, input));
      setTimeout(() => input.focus());
    }
  }
  lista.replaceChildren(...itens);
}

function novoCanal(tipo) {
  novoCanal.tipo = tipo;
  renderCanais();
}

function apagarCanal(canal) {
  const c = conexaoAtiva();
  if (!c || c.eu !== c.grupo.dono) return;
  if (confirm(`Apagar o canal "${canal.nome}"? As mensagens dele serão perdidas.`)) {
    c.enviar({ type: 'canal-apagar', canal: canal.id });
  }
}

function renderMain() {
  const c = conexaoAtiva();
  const canal = canalAtual();
  $('semGrupo').hidden = !!c;
  $('chat').hidden = !c || !canal || canal.tipo !== 'texto';
  $('palco').hidden = !c || !canal || canal.tipo !== 'voz';
  $('conexao').textContent = c && !c.online ? 'reconectando…' : '';

  if (!c || !canal) {
    $('canalTitulo').textContent = '';
    $('canalIcone').innerHTML = '';
    return;
  }
  $('canalTitulo').textContent = canal.nome;
  $('canalIcone').innerHTML = ICONES[canal.tipo];
  if (canal.tipo === 'texto') {
    $('entrada').placeholder = `Conversar em #${canal.nome}`;
    if (renderMain.ultimo !== canal.id) renderChat(true);
  } else {
    renderPalco(c, canal);
  }
  renderMain.ultimo = canal.id;
}

// ── Chat ─────────────────────────────────────────────────────────────────────
function formatarHora(ts, completa) {
  const d = new Date(ts);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (!completa) return hora;
  const hoje = new Date();
  const ontem = new Date(Date.now() - 864e5);
  if (d.toDateString() === hoje.toDateString()) return `Hoje às ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem às ${hora}`;
  return `${d.toLocaleDateString('pt-BR')} ${hora}`;
}

function linkificar(texto) {
  const esc = texto.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  return esc.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (url) => `<a href="#" data-link="${url}">${url}</a>`);
}

function elementoMensagem(m, anterior) {
  const c = conexaoAtiva();
  const autor = c.membros.get(m.autor) || { nome: 'Alguém', cor: '#888' };
  const agrupa = anterior && anterior.autor === m.autor && m.ts - anterior.ts < 5 * 60 * 1000;
  const texto = h('div', { class: 'texto', html: linkificar(m.texto) });
  if (agrupa) {
    return h('div', { class: 'msg' }, h('div', { class: 'recuo' }, formatarHora(m.ts)), h('div', { class: 'corpo' }, texto));
  }
  return h('div', { class: 'msg inicio' },
    avatar(autor),
    h('div', { class: 'corpo' },
      h('div', {}, h('span', { class: 'autor', style: `color:${autor.cor}` }, autor.nome), h('span', { class: 'hora' }, formatarHora(m.ts, true))),
      texto));
}

function renderChat(rolarParaFim) {
  const c = conexaoAtiva();
  const canal = canalAtual();
  const box = $('mensagens');
  if (!c || !canal || canal.tipo !== 'texto') return;
  const msgs = c.mensagens.get(canal.id);
  const alturaAntes = box.scrollHeight - box.scrollTop;
  const itens = [];
  if (msgs && c.fimHistorico.has(canal.id)) {
    itens.push(h('div', { class: 'boas-vindas' }, h('h2', {}, `Bem-vindo a #${canal.nome}`), h('p', {}, 'Este é o começo do canal.')));
  }
  (msgs || []).forEach((m, i) => itens.push(elementoMensagem(m, msgs[i - 1])));
  box.replaceChildren(...itens);
  box.scrollTop = rolarParaFim ? box.scrollHeight : box.scrollHeight - alturaAntes;
}

function adicionarMensagem(m) {
  const box = $('mensagens');
  const noFim = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const lista = conexaoAtiva().mensagens.get(m.canal) || [];
  box.append(elementoMensagem(m, lista[lista.length - 2]));
  if (noFim || m.autor === conexaoAtiva().eu) box.scrollTop = box.scrollHeight;
}

$('mensagens').addEventListener('scroll', () => {
  const c = conexaoAtiva();
  const canal = canalAtual();
  const box = $('mensagens');
  if (!c || !canal || box.scrollTop > 40) return;
  const msgs = c.mensagens.get(canal.id);
  if (!msgs?.length || c.fimHistorico.has(canal.id) || carregandoMais) return;
  carregandoMais = true;
  c.enviar({ type: 'historico', canal: canal.id, antes: msgs[0].id });
  setTimeout(() => (carregandoMais = false), 600);
});
let carregandoMais = false;

$('mensagens').addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a) { e.preventDefault(); window.resenha.abrirLink(a.dataset.link); }
});

const entrada = $('entrada');
entrada.addEventListener('input', () => {
  entrada.style.height = 'auto';
  entrada.style.height = entrada.scrollHeight + 'px';
});
entrada.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const texto = entrada.value.trim();
    const canal = canalAtual();
    if (!texto || !canal) return;
    conexaoAtiva().enviar({ type: 'msg', canal: canal.id, texto });
    entrada.value = '';
    entrada.style.height = 'auto';
  }
});

// ── Palco (sala de voz) ──────────────────────────────────────────────────────
const minhaPrevia = h('video', { autoplay: true, muted: true, playsinline: true, style: 'width:100%;height:100%;object-fit:contain;background:#000' });
minhaPrevia.muted = true;

function renderPalco(c, canal) {
  const naSala = [...c.membros.values()].filter((m) => m.online && m.voz === canal.id);
  const conectado = emChamadaNoCanal(canal.id);
  const rtc = conectado ? chamada.rtc : null;

  $('palcoVazio').hidden = conectado;
  $('palcoVazio').querySelector('p').textContent = naSala.length
    ? `${naSala.length} pessoa${naSala.length > 1 ? 's' : ''} nesta sala.`
    : 'Ninguém nesta sala ainda.';

  // Transmissão em destaque
  if (rtc && focado && !rtc.assistindo.has(focado)) focado = null;
  if (rtc && !focado && rtc.assistindo.size) focado = [...rtc.assistindo.keys()].pop();
  const assist = focado && rtc?.assistindo.get(focado);
  $('palcoFoco').hidden = !assist;
  if (assist) {
    const v = $('videoFoco');
    if (v.srcObject !== assist.stream) v.srcObject = assist.stream || null;
    v.volume = Number($('focoVolume').value);
    const saida = prefs.get('saida', '');
    if (v.setSinkId && v.sinkId !== saida) v.setSinkId(saida).catch(() => {});
    $('focoNome').textContent = assist.stream ? (c.membros.get(focado)?.nome || '') : `Conectando à tela de ${c.membros.get(focado)?.nome || ''}…`;
  } else {
    $('videoFoco').srcObject = null;
  }

  $('tiles').replaceChildren(...naSala.map((m) => {
    const ehEu = m.id === c.eu;
    const tile = h('div', { class: 'tile', 'data-fala-tile': m.id });
    if (ehEu && rtc?.tela) {
      if (minhaPrevia.srcObject !== rtc.tela) minhaPrevia.srcObject = rtc.tela;
      tile.append(minhaPrevia);
    } else {
      tile.append(avatar(m));
    }
    tile.append(h('div', { class: 'rotulo' },
      m.nome + (ehEu ? ' (você)' : ''),
      (m.mudo || m.surdo) ? h('span', { html: m.surdo ? ICONES.surdo : ICONES.micOff }) : null));
    if (m.stream) tile.append(h('span', { class: 'badge-vivo' }, 'AO VIVO'));
    if (m.stream && !ehEu && rtc) {
      const vendo = rtc.assistindo.has(m.id);
      tile.append(h('button', {
        class: 'assistir' + (vendo ? '' : ' sempre'),
        onclick: () => {
          if (vendo) focado = m.id;
          else { rtc.assistir(m.id); focado = m.id; }
          render();
        },
        html: vendo ? 'Em destaque' : `${ICONES.olho} Assistir`,
      }));
    }
    return tile;
  }));

  if (!conectado) $('btnEntrarVoz').onclick = () => entrarVoz(c, canal.id);
}

$('btnPararAssistir').onclick = () => {
  if (chamada && focado) chamada.rtc.pararDeAssistir(focado);
  focado = null;
  render();
};
$('btnTelaCheia').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('palcoFoco').requestFullscreen();
};
$('videoFoco').ondblclick = () => $('btnTelaCheia').click();
$('focoVolume').oninput = () => ($('videoFoco').volume = Number($('focoVolume').value));
setInterval(async () => {
  if (!chamada || !focado || $('palcoFoco').hidden) return;
  $('focoStats').textContent = await chamada.rtc.estatisticas(focado);
}, 1000);

function renderFala() {
  const falando = chamada?.rtc.falando || new Set();
  for (const el of document.querySelectorAll('[data-fala]')) {
    el.classList.toggle('falando', falando.has(el.dataset.fala));
  }
  for (const el of document.querySelectorAll('[data-fala-tile]')) {
    el.classList.toggle('falando', falando.has(el.dataset.falaTile));
  }
}

// ── Membros ──────────────────────────────────────────────────────────────────
function renderMembros() {
  const c = conexaoAtiva();
  const box = $('membros');
  if (!c) { box.replaceChildren(); return; }
  const todos = [...c.membros.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const on = todos.filter((m) => m.online);
  const off = todos.filter((m) => !m.online);
  const item = (m) => {
    const sala = m.voz && c.canais.find((x) => x.id === m.voz);
    return h('div', { class: 'membro' + (m.online ? '' : ' offline') },
      h('div', { class: 'avatar-wrap' }, avatar(m), h('span', { class: 'status' + (m.online ? ' on' : '') })),
      h('div', { style: 'min-width:0;flex:1' },
        h('div', { class: 'nome' }, m.nome),
        sala ? h('div', { class: 'sub' }, (m.stream ? 'Ao vivo em ' : 'Em ') + sala.nome) : null));
  };
  box.replaceChildren(
    h('h3', {}, `Online — ${on.length}`), ...on.map(item),
    ...(off.length ? [h('h3', {}, `Offline — ${off.length}`), ...off.map(item)] : []));
}

// ── Painel do usuário e de voz ───────────────────────────────────────────────
function renderUsuario() {
  const c = conexaoAtiva();
  const eu = c?.membros.get(c.eu);
  $('usuarioPainel').style.visibility = eu ? 'visible' : 'hidden';
  if (eu) {
    $('meuAvatar').replaceWith(Object.assign(avatar(eu), { id: 'meuAvatar' }));
    $('meuNome').textContent = eu.nome;
  }
  $('btnMudo').classList.toggle('desligado', mudo || surdo);
  $('btnSurdo').classList.toggle('desligado', surdo);
  $('btnMudo').title = mudo ? 'Ativar microfone' : 'Silenciar microfone';
  $('btnSurdo').title = surdo ? 'Ativar áudio' : 'Desativar áudio';

  const painel = $('vozPainel');
  painel.hidden = !chamada;
  if (chamada) {
    const { conexao, rtc } = chamada;
    const canal = conexao.canais.find((x) => x.id === rtc.canal);
    const eu2 = conexao.membros.get(conexao.eu);
    const confirmado = eu2?.voz === rtc.canal;
    const conectando = !confirmado || [...rtc.voz.values()].some((v) => ['new', 'connecting'].includes(v.pc.connectionState));
    $('vozStatus').textContent = rtc.tela ? 'Ao vivo' : conectando ? 'Conectando…' : 'Voz conectada';
    $('vozStatus').classList.toggle('conectando', conectando && !rtc.tela);
    $('vozCanal').textContent = `${canal?.nome || ''} / ${conexao.grupo.nome}` +
      (rtc.tela && rtc.espectadores.size ? ` · ${rtc.espectadores.size} assistindo` : '');
    $('btnTransmitir').classList.toggle('ligado', !!rtc.tela);
    $('btnTransmitir').title = rtc.tela ? 'Parar transmissão' : 'Transmitir tela';
  }
}

$('btnMudo').onclick = () => {
  if (surdo) { surdo = false; mudo = false; } else mudo = !mudo;
  aplicarAudio();
};
$('btnSurdo').onclick = () => {
  surdo = !surdo;
  aplicarAudio();
};
function aplicarAudio() {
  prefs.set('mudo', mudo);
  prefs.set('surdo', surdo);
  if (chamada) {
    chamada.rtc.setMudo(mudo);
    chamada.rtc.setSurdo(surdo);
    chamada.conexao.enviar({ type: 'voz-estado', mudo, surdo });
  }
  renderUsuario();
}
$('btnSairVoz').onclick = () => encerrarChamada(true);

$('grupoHeader').onclick = async () => {
  const c = conexaoAtiva();
  if (!c) return;
  try {
    await navigator.clipboard.writeText(c.g.convite);
    toast(`Código de convite copiado: ${c.g.convite}`);
  } catch {
    toast(`Código de convite: ${c.g.convite}`, 5000);
  }
};

// ── Transmitir: seletor de tela ──────────────────────────────────────────────
let fontes = [];
let fonteSel = null;
let abaFonte = 'janela';

$('btnTransmitir').onclick = async () => {
  if (!chamada) return;
  if (chamada.rtc.tela) { chamada.rtc.pararTransmissao(); return; }
  fonteSel = null;
  $('fontesOk').disabled = true;
  $('fonteQualidade').value = prefs.get('qualidade', '720p60');
  $('fonteAudio').checked = prefs.get('somPc', true);
  $('modalFontes').hidden = false;
  $('fontes').replaceChildren(h('p', { class: 'dica' }, 'Carregando…'));
  fontes = await window.resenha.fontes();
  renderFontes();
};

function renderFontes() {
  for (const b of document.querySelectorAll('[data-fonte]')) b.classList.toggle('ativa', b.dataset.fonte === abaFonte);
  const lista = fontes.filter((f) => f.tipo === abaFonte);
  $('fontes').replaceChildren(...(lista.length ? lista.map((f) => h('button', {
    class: 'fonte' + (fonteSel === f.id ? ' sel' : ''),
    onclick: () => { fonteSel = f.id; $('fontesOk').disabled = false; renderFontes(); },
    ondblclick: () => { fonteSel = f.id; $('fontesOk').click(); },
  },
  f.thumb ? h('img', { class: 'thumb', src: f.thumb }) : h('div', { class: 'thumb' }),
  h('div', { class: 'fonte-nome' }, f.icone ? h('img', { src: f.icone }) : null, f.nome))) : [h('p', { class: 'dica' }, 'Nada encontrado.')]));
}

for (const b of document.querySelectorAll('[data-fonte]')) {
  b.onclick = () => { abaFonte = b.dataset.fonte; renderFontes(); };
}
$('fontesCancelar').onclick = () => ($('modalFontes').hidden = true);
$('fontesOk').onclick = async () => {
  if (!fonteSel || !chamada) return;
  const qualidade = $('fonteQualidade').value;
  const audio = $('fonteAudio').checked;
  prefs.set('qualidade', qualidade);
  prefs.set('somPc', audio);
  $('modalFontes').hidden = true;
  try {
    const stream = await chamada.rtc.transmitir(fonteSel, audio, qualidade);
    const faixa = stream.getAudioTracks()[0];
    if (audio && !faixa) toast('Transmitindo sem som: o Windows não liberou o áudio do PC.', 4000);
  } catch (e) {
    toast('Não foi possível transmitir: ' + e.message, 4000);
  }
};

// ── Criar / entrar em grupo ──────────────────────────────────────────────────
let abaGrupo = 'entrar';
function abrirModalGrupo() {
  $('apelido').value = prefs.get('apelido', '');
  $('convite').value = '';
  $('nomeGrupo').value = '';
  $('grupoErro').textContent = '';
  $('modalGrupo').hidden = false;
  $('grupoCancelar').hidden = grupos.length === 0;
  ($('apelido').value ? (abaGrupo === 'entrar' ? $('convite') : $('nomeGrupo')) : $('apelido')).focus();
}
function setAbaGrupo(aba) {
  abaGrupo = aba;
  for (const b of document.querySelectorAll('[data-aba]')) b.classList.toggle('ativa', b.dataset.aba === aba);
  for (const p of document.querySelectorAll('[data-painel]')) p.hidden = p.dataset.painel !== aba;
  $('grupoOk').textContent = aba === 'entrar' ? 'Entrar' : 'Criar grupo';
}
for (const b of document.querySelectorAll('[data-aba]')) b.onclick = () => setAbaGrupo(b.dataset.aba);
$('btnNovoGrupo').onclick = abrirModalGrupo;
$('btnComecar').onclick = abrirModalGrupo;
$('grupoCancelar').onclick = () => ($('modalGrupo').hidden = true);
for (const id of ['apelido', 'convite', 'nomeGrupo']) {
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('grupoOk').click(); });
}

$('grupoOk').onclick = async () => {
  const nome = $('apelido').value.trim();
  const erro = $('grupoErro');
  erro.textContent = '';
  if (!nome) { erro.textContent = 'Escolha um apelido.'; return; }
  const criar = abaGrupo === 'criar';
  const corpo = criar
    ? { nome, nomeGrupo: $('nomeGrupo').value.trim() }
    : { nome, convite: $('convite').value.trim().toLowerCase() };
  if (criar ? !corpo.nomeGrupo : !corpo.convite) {
    erro.textContent = criar ? 'Dê um nome ao grupo.' : 'Cole o código de convite.';
    return;
  }
  if (!criar && grupos.some((g) => g.convite === corpo.convite)) {
    $('modalGrupo').hidden = true;
    abrirGrupo(corpo.convite);
    return;
  }
  $('grupoOk').disabled = true;
  try {
    const r = await fetch(`${servidor()}/api/${criar ? 'grupos' : 'entrar'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const dados = await r.json();
    if (dados.erro) throw new Error(dados.erro);
    prefs.set('apelido', nome);
    const g = { convite: dados.convite, nomeGrupo: dados.nomeGrupo, membroId: dados.membro.id, token: dados.token };
    grupos.push(g);
    salvarGrupos();
    const c = new Conexao(g);
    conexoes.set(g.convite, c);
    c.conectar();
    $('modalGrupo').hidden = true;
    abrirGrupo(g.convite);
    if (criar) toast(`Grupo criado! Convite: ${g.convite} (clique no nome do grupo para copiar)`, 6000);
  } catch (e) {
    erro.textContent = e.message === 'Failed to fetch' ? 'Não foi possível falar com o servidor.' : e.message;
  } finally {
    $('grupoOk').disabled = false;
  }
};

// ── Configurações ────────────────────────────────────────────────────────────
$('btnConfig').onclick = async () => {
  let dispositivos = await navigator.mediaDevices.enumerateDevices();
  if (!dispositivos.some((d) => d.label)) {
    // Os nomes só aparecem depois de liberar o microfone uma vez.
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      dispositivos = await navigator.mediaDevices.enumerateDevices();
    } catch {}
  }
  const preencher = (sel, tipo, atual) => {
    sel.replaceChildren(h('option', { value: '' }, 'Padrão do Windows'),
      ...dispositivos.filter((d) => d.kind === tipo && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d) => h('option', { value: d.deviceId }, d.label || 'Dispositivo')));
    sel.value = atual;
    if (sel.value !== atual) sel.value = '';
  };
  preencher($('cfgMic'), 'audioinput', prefs.get('mic', ''));
  preencher($('cfgSaida'), 'audiooutput', prefs.get('saida', ''));
  $('cfgRuido').checked = prefs.get('ruido', true);
  $('cfgServidor').value = prefs.get('servidor', '');
  $('cfgServidor').placeholder = config.servidor || '';
  $('cfgSairGrupo').hidden = !conexaoAtiva();
  $('modalConfig').hidden = false;
};
$('cfgMic').onchange = () => {
  prefs.set('mic', $('cfgMic').value);
  if (chamada) toast('O novo microfone vale a partir da próxima vez que entrar na sala.');
};
$('cfgSaida').onchange = () => {
  prefs.set('saida', $('cfgSaida').value);
  chamada?.rtc.setSaida($('cfgSaida').value);
};
$('cfgRuido').onchange = () => prefs.set('ruido', $('cfgRuido').checked);
$('cfgFechar').onclick = () => {
  const novo = $('cfgServidor').value.trim();
  if (novo !== prefs.get('servidor', '')) {
    prefs.set('servidor', novo);
    toast('Servidor alterado. Reabra o Resenha.');
  }
  $('modalConfig').hidden = true;
};
$('cfgSairGrupo').onclick = () => {
  const c = conexaoAtiva();
  if (!c || !confirm(`Sair do grupo "${c.grupo.nome}" neste PC?`)) return;
  if (chamada?.conexao === c) encerrarChamada(true);
  c.fechar();
  conexoes.delete(c.g.convite);
  grupos = grupos.filter((g) => g.convite !== c.g.convite);
  salvarGrupos();
  ativo = grupos[0]?.convite || null;
  prefs.set('ativo', ativo);
  $('modalConfig').hidden = true;
  render();
};

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of ['modalFontes', 'modalConfig']) $(id).hidden = true;
  if (grupos.length) $('modalGrupo').hidden = true;
});
window.addEventListener('focus', () => {
  const c = conexaoAtiva();
  const canal = canalAtual();
  if (c && canal && c.naoLidos.delete(canal.id)) { renderRail(); renderCanais(); }
});

// ── Atualização automática ───────────────────────────────────────────────────
window.resenha.aoAtualizar?.((versao) => {
  $('avisoAtualizacaoTexto').textContent = `Versão ${versao} do Resenha pronta.` +
    (chamada ? ' Ela instala quando você fechar o app.' : '');
  $('avisoAtualizacao').hidden = false;
});
$('btnAtualizar').onclick = () => {
  if (chamada && !confirm('Reiniciar agora vai te desconectar da sala de voz. Continuar?')) return;
  window.resenha.instalarAtualizacao();
};
$('btnAtualizarDepois').onclick = () => ($('avisoAtualizacao').hidden = true);

// ── Início ───────────────────────────────────────────────────────────────────
(async () => {
  config = await window.resenha.config();
  if (config.perfil) document.title = `Resenha (perfil ${config.perfil})`;
  for (const g of grupos) {
    const c = new Conexao(g);
    conexoes.set(g.convite, c);
    c.conectar();
  }
  if (!conexoes.has(ativo)) ativo = grupos[0]?.convite || null;
  render();
  if (!grupos.length) abrirModalGrupo();
})();
