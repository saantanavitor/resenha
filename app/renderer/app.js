// Interface do Resenha: grupos, canais, chat, salas de voz, transmissões e cargos.
'use strict';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...filhos) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'checked' || k === 'disabled' || k === 'value') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f.nodeType ? f : String(f));
  return el;
};

const { P, ID_TODOS, DESCRICOES } = window.Permissoes;

const ICONES = {
  texto: '#',
  voz: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z M16 9a4 4 0 0 1 0 6 M18.5 6.5a8 8 0 0 1 0 11" /></svg>',
  cadeado: '<svg viewBox="0 0 24 24" style="width:13px;height:13px"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>',
  micOff: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0 M12 18v3 M4 4l16 16" /></svg>',
  surdo: '<svg viewBox="0 0 24 24"><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /><path d="M4 4l16 16" /></svg>',
  olho: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>',
  lixo: '<svg viewBox="0 0 24 24" style="width:16px;height:16px"><path d="M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13" /></svg>',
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
const volumes = prefs.get('volumes', {}); // membroId -> { vol: 0..2, mudo }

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

function volumeDe(id) {
  return { vol: 1, mudo: false, ...volumes[id] };
}

function setVolume(id, dados) {
  volumes[id] = { ...volumeDe(id), ...dados };
  prefs.set('volumes', volumes);
  chamada?.rtc.aplicarVolume(id);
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
    this.cargos = [];
    this.mensagens = new Map(); // canalId -> [msg]
    this.fimHistorico = new Set();
    this.naoLidos = new Set();
    this.iceServers = [];
    this.tentativas = 0;
    this.encerrada = false;
    this.reentrarVoz = null;
  }

  // Formato esperado por Permissoes.*
  estado() {
    return { dono: this.grupo.dono, cargos: this.cargos, membros: this.membros };
  }

  pode(perm, membroId = this.eu) {
    return Permissoes.tem(this.estado(), membroId, perm);
  }

  posicao(membroId = this.eu) {
    return Permissoes.posicaoMaxima(this.estado(), membroId);
  }

  // Posso mexer em quem está abaixo de mim?
  acimaDe(membroId) {
    return membroId !== this.grupo.dono && this.posicao(membroId) < this.posicao();
  }

  // Cargo mais alto com cor (define a cor do nome).
  corDe(membroId) {
    const meus = new Set(this.membros.get(membroId)?.cargos || []);
    const cargo = this.cargos.filter((c) => meus.has(c.id) && c.cor).sort((a, b) => b.posicao - a.posicao)[0];
    return cargo?.cor || null;
  }

  cargoTopo(membroId) {
    const meus = new Set(this.membros.get(membroId)?.cargos || []);
    return this.cargos.filter((c) => meus.has(c.id)).sort((a, b) => b.posicao - a.posicao)[0] || null;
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
      if (e.code === 4002) {
        this.reentrarVoz = null;
        removerGrupo(this);
        toast(`Você foi removido do grupo "${this.grupo.nome}".`, 5000);
        return;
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
        this.cargos = msg.cargos || [];
        this.membros = new Map(msg.membros.map((m) => [m.id, m]));
        this.mensagens.clear();
        this.fimHistorico.clear();
        clearInterval(this.ping);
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
        this.sincronizarChamada();
        render();
        break;

      case 'membro-saiu':
        this.membros.delete(msg.id);
        this.sincronizarChamada();
        render();
        break;

      case 'cargos':
        this.cargos = msg.cargos;
        this.sincronizarChamada();
        render();
        break;

      case 'grupo':
        this.grupo = msg.grupo;
        this.g.nomeGrupo = msg.grupo.nome;
        salvarGrupos();
        render();
        break;

      case 'canais':
        this.canais = msg.canais;
        // Perdeu acesso ao canal aberto: limpa o cache dele.
        for (const id of [...this.mensagens.keys()]) if (!this.canais.some((c) => c.id === id)) this.mensagens.delete(id);
        render();
        if (this === conexaoAtiva()) carregarHistorico();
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

      case 'msg-apagada': {
        const lista = this.mensagens.get(msg.canal);
        if (lista) {
          const i = lista.findIndex((m) => m.id === msg.id);
          if (i >= 0) lista.splice(i, 1);
        }
        if (this === conexaoAtiva() && canalAberto[this.g.convite] === msg.canal) renderChat(false);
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

      case 'r': // voz retransmitida pelo servidor
        if (chamada?.conexao === this) chamada.rtc.receberRelay(msg.de, msg.d);
        return;

      case 'erro':
        toast(msg.mensagem, 3500);
        break;
    }
    // Atualiza a tela de configurações do grupo, menos enquanto alguém digita nela.
    const digitando = document.activeElement?.matches('#modalGrupoCfg input:not([type=checkbox])');
    if (!$('modalGrupoCfg').hidden && this === conexaoAtiva() && !digitando) renderGrupoCfg();
  }

  sincronizarChamada() {
    if (chamada?.conexao === this) chamada.rtc.sincronizar([...this.membros.values()]);
  }
}

function conexaoAtiva() {
  return conexoes.get(ativo);
}

function canalAtual() {
  const c = conexaoAtiva();
  if (!c) return null;
  const id = canalAberto[ativo];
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

function removerGrupo(c) {
  if (chamada?.conexao === c) encerrarChamada(true);
  c.fechar();
  conexoes.delete(c.g.convite);
  grupos = grupos.filter((g) => g.convite !== c.g.convite);
  salvarGrupos();
  if (ativo === c.g.convite) {
    ativo = grupos[0]?.convite || null;
    prefs.set('ativo', ativo);
  }
  for (const id of ['modalConfig', 'modalGrupoCfg', 'modalCanal']) $(id).hidden = true;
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
    volumeDe,
    podeFalar: (id) => conexao.pode(P.FALAR, id),
    semP2P: config.semP2P,
  });
  chamada = { conexao, rtc };
  rtc.setSaida(prefs.get('saida', ''));
  rtc.setMudo(mudo);
  rtc.setSurdo(surdo);
  render();
  try {
    await rtc.entrar(canalId, opcoesMic());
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
  if (!avisar) rtc.enviar = () => {};
  rtc.sair();
  chamada = null;
  focado = null;
  $('videoFoco').srcObject = null;
  render();
}

function semConexaoVoz(c, membroId) {
  return chamada?.conexao === c && chamada.rtc.semConexao().includes(membroId);
}

// Ícone ao lado do nome: 🔁 voz pelo servidor, ⚠ ainda sem voz.
function avisoVoz(c, membroId, comTexto) {
  if (!semConexaoVoz(c, membroId)) return null;
  const relay = chamada.rtc.viaServidor(membroId);
  return h('span', {
    class: 'aviso-voz',
    title: relay
      ? 'Voz passando pelo servidor (a rede bloqueou a conexão direta). Transmissão de tela indisponível com essa pessoa.'
      : 'Sem conexão de voz direta; tentando pelo servidor…',
  }, relay ? (comTexto ? '🔁 via servidor' : '🔁') : (comTexto ? '⚠ sem conexão' : '⚠'));
}

function emChamadaNoCanal(canalId) {
  return chamada && chamada.conexao === conexaoAtiva() && chamada.rtc.canal === canalId;
}

// ── Menu de contexto ─────────────────────────────────────────────────────────
function abrirMenu(e, itens) {
  e.preventDefault();
  e.stopPropagation();
  const menu = $('menu');
  const visiveis = itens.filter(Boolean);
  if (!visiveis.length) return;
  menu.replaceChildren(...visiveis);
  menu.hidden = false;
  const { innerWidth: w, innerHeight: hh } = window;
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(e.clientX, w - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(e.clientY, hh - r.height - 8)) + 'px';
}
function fecharMenu() {
  $('menu').hidden = true;
}
document.addEventListener('mousedown', (e) => { if (!$('menu').contains(e.target)) fecharMenu(); });
window.addEventListener('blur', fecharMenu);

const itemMenu = (texto, acao, classe = '') =>
  h('button', { class: 'menu-item ' + classe, onclick: () => { fecharMenu(); acao(); } }, texto);
const sepMenu = () => h('div', { class: 'menu-sep' });

// Clique direito em uma pessoa: volume só para mim + moderação.
function menuMembro(e, c, m) {
  const ehEu = m.id === c.eu;
  const itens = [h('div', { class: 'menu-titulo' }, m.nome)];

  if (!ehEu) {
    const v = volumeDe(m.id);
    const rotulo = h('span', {}, `${Math.round(v.vol * 100)}%`);
    const slider = h('input', { type: 'range', min: 0, max: 200, step: 1, value: Math.round(v.vol * 100) });
    slider.oninput = () => {
      rotulo.textContent = slider.value + '%';
      setVolume(m.id, { vol: slider.value / 100 });
    };
    slider.ondblclick = () => { slider.value = 100; slider.oninput(); };
    const caixa = h('input', { type: 'checkbox', checked: v.mudo });
    caixa.onchange = () => { setVolume(m.id, { mudo: caixa.checked }); renderFala(); };
    itens.push(
      h('div', { class: 'menu-volume' },
        h('div', { class: 'rotulo-vol' }, h('span', {}, 'Volume (só para você)'), rotulo),
        slider),
      h('label', { class: 'check' }, caixa, ' Silenciar para mim'),
    );
  }

  const moderar = [];
  if (c.pode(P.GERENCIAR_CARGOS) && (ehEu || c.acimaDe(m.id))) {
    moderar.push(itemMenu('Cargos…', () => abrirGrupoCfg('membros')));
  }
  if (!ehEu && c.pode(P.EXPULSAR) && c.acimaDe(m.id)) {
    moderar.push(itemMenu('Expulsar do grupo', () => expulsar(c, m), 'perigo'));
  }
  if (moderar.length) itens.push(sepMenu(), ...moderar);
  if (itens.length === 1) return; // nada a mostrar
  abrirMenu(e, itens);
}

function expulsar(c, m) {
  if (confirm(`Expulsar ${m.nome} do grupo? A pessoa pode voltar se tiver o código de convite.`)) {
    c.enviar({ type: 'expulsar', membro: m.id });
  }
}

function menuCanal(e, c, canal) {
  if (!c.pode(P.GERENCIAR_CANAIS)) return;
  abrirMenu(e, [
    h('div', { class: 'menu-titulo' }, canal.nome),
    itemMenu('Editar canal…', () => abrirEditarCanal(canal)),
    itemMenu('Apagar canal', () => apagarCanal(canal), 'perigo'),
  ]);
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
  $('conviteChip').textContent = c ? '▾' : '';
  $('grupoHeader').style.visibility = c ? 'visible' : 'hidden';
  $('grupoHeader').title = 'Opções do grupo';
  if (!c) { lista.replaceChildren(); return; }

  const atual = canalAtual();
  const membros = [...c.membros.values()];
  const podeCanais = c.pode(P.GERENCIAR_CANAIS);
  const secao = (titulo, tipo) => h('div', { class: 'secao' },
    h('span', {}, titulo),
    podeCanais ? h('button', { title: 'Criar canal', onclick: () => novoCanal(tipo) }, '+') : null);

  const itens = [];
  for (const tipo of ['texto', 'voz']) {
    itens.push(secao(tipo === 'texto' ? 'Canais de texto' : 'Salas de voz', tipo));
    for (const canal of c.canais.filter((x) => x.tipo === tipo)) {
      itens.push(h('div', {
        class: 'canal' + (atual?.id === canal.id ? ' ativo' : '') + (c.naoLidos.has(canal.id) ? ' nao-lido' : ''),
        onclick: () => abrirCanal(canal),
        oncontextmenu: (e) => menuCanal(e, c, canal),
      },
      h('span', { class: 'simbolo', html: ICONES[tipo] }),
      h('span', { class: 'nome' }, canal.nome),
      canal.privado ? h('span', { class: 'simbolo', title: 'Canal privado', html: ICONES.cadeado }) : null));

      if (tipo === 'voz') {
        const naSala = membros.filter((m) => m.online && m.voz === canal.id);
        if (naSala.length) {
          itens.push(h('div', { class: 'na-voz' }, naSala.map((m) => {
            const silenciadoPorMim = m.id !== c.eu && volumeDe(m.id).mudo;
            const semFala = !c.pode(P.FALAR, m.id);
            return h('div', { class: 'pessoa', oncontextmenu: (e) => menuMembro(e, c, m) },
              avatar(m),
              h('span', { class: 'nome', style: c.corDe(m.id) ? `color:${c.corDe(m.id)}` : null }, m.nome),
              m.stream ? h('span', { class: 'badge-vivo' }, 'AO VIVO') : null,
              avisoVoz(c, m.id, false),
              h('span', {
                class: 'icones',
                title: silenciadoPorMim ? 'Silenciado por você' : semFala ? 'Sem permissão para falar' : null,
                html: (m.surdo ? ICONES.surdo : (m.mudo || silenciadoPorMim || semFala) ? ICONES.micOff : ''),
              }));
          })));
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
  if (!c || !c.pode(P.GERENCIAR_CANAIS)) return;
  if (confirm(`Apagar o canal "${canal.nome}"? As mensagens dele serão perdidas.`)) {
    c.enviar({ type: 'canal-apagar', canal: canal.id });
    $('modalCanal').hidden = true;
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
    renderMain.ultimo = null;
    return;
  }
  $('canalTitulo').textContent = canal.nome;
  $('canalIcone').innerHTML = ICONES[canal.tipo];
  if (canal.tipo === 'texto') {
    const podeEscrever = c.pode(P.ENVIAR_MENSAGENS);
    $('entrada').disabled = !podeEscrever;
    $('entrada').placeholder = podeEscrever ? `Conversar em #${canal.nome}` : 'Você não tem permissão para enviar mensagens aqui.';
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
  const autor = c.membros.get(m.autor) || { nome: 'Ex-membro', cor: '#666' };
  const agrupa = anterior && anterior.autor === m.autor && m.ts - anterior.ts < 5 * 60 * 1000;
  const texto = h('div', { class: 'texto', html: linkificar(m.texto) });
  const podeApagar = m.autor === c.eu || c.pode(P.APAGAR_MENSAGENS);
  const acoes = podeApagar
    ? h('div', { class: 'acoes' }, h('button', {
        title: 'Apagar mensagem',
        html: ICONES.lixo,
        onclick: () => {
          if (confirm('Apagar esta mensagem?')) c.enviar({ type: 'msg-apagar', id: m.id });
        },
      }))
    : null;
  if (agrupa) {
    return h('div', { class: 'msg' }, h('div', { class: 'recuo' }, formatarHora(m.ts)), h('div', { class: 'corpo' }, texto), acoes);
  }
  const cor = c.corDe(m.autor);
  return h('div', { class: 'msg inicio' },
    avatar(autor),
    h('div', { class: 'corpo' },
      h('div', {},
        h('span', { class: 'autor', style: cor ? `color:${cor}` : null, oncontextmenu: (e) => autor.id && menuMembro(e, c, autor) }, autor.nome),
        h('span', { class: 'hora' }, formatarHora(m.ts, true))),
      texto),
    acoes);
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

let carregandoMais = false;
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
    v.muted = surdo;
    const saida = prefs.get('saida', '');
    if (v.setSinkId && v.sinkId !== saida) v.setSinkId(saida).catch(() => {});
    $('focoNome').textContent = assist.stream ? (c.membros.get(focado)?.nome || '') : `Conectando à tela de ${c.membros.get(focado)?.nome || ''}…`;
  } else {
    $('videoFoco').srcObject = null;
  }

  $('tiles').replaceChildren(...naSala.map((m) => {
    const ehEu = m.id === c.eu;
    const tile = h('div', { class: 'tile', 'data-fala-tile': m.id, oncontextmenu: (e) => menuMembro(e, c, m) });
    if (ehEu && rtc?.tela) {
      if (minhaPrevia.srcObject !== rtc.tela) minhaPrevia.srcObject = rtc.tela;
      tile.append(minhaPrevia);
    } else {
      tile.append(avatar(m));
    }
    const silenciado = m.mudo || m.surdo || (!ehEu && volumeDe(m.id).mudo) || !c.pode(P.FALAR, m.id);
    tile.append(h('div', { class: 'rotulo' },
      m.nome + (ehEu ? ' (você)' : ''),
      silenciado ? h('span', { html: m.surdo ? ICONES.surdo : ICONES.micOff }) : null,
      avisoVoz(c, m.id, true)));
    if (m.stream) tile.append(h('span', { class: 'badge-vivo' }, 'AO VIVO'));
    if (m.stream && !ehEu && rtc && semConexaoVoz(c, m.id) && !rtc.assistindo.has(m.id)) {
      tile.append(h('button', {
        class: 'assistir sempre',
        disabled: true,
        title: 'Sem conexão direta com essa pessoa: a rede de vocês bloqueia vídeo P2P.',
      }, 'Transmissão indisponível'));
    } else if (m.stream && !ehEu && rtc) {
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

// ── Membros (agrupados pelo cargo mais alto) ─────────────────────────────────
function renderMembros() {
  const c = conexaoAtiva();
  const box = $('membros');
  if (!c) { box.replaceChildren(); return; }
  const todos = [...c.membros.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const item = (m) => {
    const sala = m.voz && c.canais.find((x) => x.id === m.voz);
    const cor = c.corDe(m.id);
    return h('div', { class: 'membro' + (m.online ? '' : ' offline'), oncontextmenu: (e) => menuMembro(e, c, m) },
      h('div', { class: 'avatar-wrap' }, avatar(m), h('span', { class: 'status' + (m.online ? ' on' : '') })),
      h('div', { style: 'min-width:0;flex:1' },
        h('div', { class: 'nome', style: cor ? `color:${cor}` : null }, m.nome + (m.id === c.grupo.dono ? ' 👑' : '')),
        sala ? h('div', { class: 'sub' }, (m.stream ? 'Ao vivo em ' : 'Em ') + sala.nome) : null));
  };

  const blocos = [];
  const usados = new Set();
  const online = todos.filter((m) => m.online);
  for (const cargo of c.cargos.filter((x) => x.id !== ID_TODOS)) {
    const deste = online.filter((m) => !usados.has(m.id) && c.cargoTopo(m.id)?.id === cargo.id);
    if (!deste.length) continue;
    deste.forEach((m) => usados.add(m.id));
    blocos.push(h('h3', {}, `${cargo.nome} — ${deste.length}`), ...deste.map(item));
  }
  const resto = online.filter((m) => !usados.has(m.id));
  if (resto.length) blocos.push(h('h3', {}, `Online — ${resto.length}`), ...resto.map(item));
  const off = todos.filter((m) => !m.online);
  if (off.length) blocos.push(h('h3', {}, `Offline — ${off.length}`), ...off.map(item));
  box.replaceChildren(...blocos);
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
    // "Conectando…" só enquanto o servidor não confirmou ou nos primeiros segundos;
    // depois, quem não conectou aparece nomeado, sem travar o status da sala toda.
    const conectando = !confirmado || rtc.conectandoAinda();
    const nome = (id) => conexao.membros.get(id)?.nome;
    const sem = rtc.semConexao();
    const viaServidor = sem.filter((id) => rtc.viaServidor(id)).map(nome).filter(Boolean);
    const semVoz = sem.filter((id) => !rtc.viaServidor(id)).map(nome).filter(Boolean);
    $('vozStatus').textContent = rtc.tela ? 'Ao vivo' : conectando ? 'Conectando…' : 'Voz conectada';
    $('vozStatus').classList.toggle('conectando', (conectando || semVoz.length > 0) && !rtc.tela);
    $('vozCanal').textContent = `${canal?.nome || ''} / ${conexao.grupo.nome}` +
      (rtc.tela && rtc.espectadores.size ? ` · ${rtc.espectadores.size} assistindo` : '') +
      (rtc.semPermissaoFala ? ' · sem permissão para falar' : '');
    $('vozCanal').title = '';
    if (!conectando && (semVoz.length || viaServidor.length)) {
      $('vozCanal').textContent = semVoz.length
        ? `⚠ conectando com ${semVoz.join(', ')} pelo servidor…`
        : `🔁 voz via servidor com ${viaServidor.join(', ')}`;
      $('vozCanal').title = 'A rede não permitiu conexão direta com essas pessoas, então a voz passa pelo servidor do Resenha. A transmissão de tela entre vocês fica indisponível.';
    }
    const podeTransmitir = conexao.pode(P.TRANSMITIR);
    $('btnTransmitir').disabled = !podeTransmitir && !rtc.tela;
    $('btnTransmitir').classList.toggle('ligado', !!rtc.tela);
    $('btnTransmitir').title = rtc.tela ? 'Parar transmissão' : podeTransmitir ? 'Transmitir tela' : 'Sem permissão para transmitir';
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
  $('videoFoco').muted = surdo;
  renderUsuario();
}
$('btnSairVoz').onclick = () => encerrarChamada(true);

// Código para compartilhar: o servidor manda o atual (pode ter mudado se o dono trocou).
function codigoConvite(c) {
  return c.grupo?.convite || c.g.convite;
}

async function copiarConvite(c) {
  const codigo = codigoConvite(c);
  const aviso = c.grupo?.convitesPausados ? ' (os convites estão pausados)' : '';
  try {
    await navigator.clipboard.writeText(codigo);
    toast(`Código de convite copiado: ${codigo}${aviso}`);
  } catch {
    toast(`Código de convite: ${codigo}${aviso}`, 5000);
  }
}

$('grupoHeader').onclick = (e) => {
  const c = conexaoAtiva();
  if (!c) return;
  const r = $('grupoHeader').getBoundingClientRect();
  const gerencia = c.pode(P.GERENCIAR_GRUPO) || c.pode(P.GERENCIAR_CARGOS) || c.pode(P.EXPULSAR);
  abrirMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left + 8, clientY: r.bottom + 4 }, [
    itemMenu(c.grupo?.convitesPausados ? 'Convites pausados' : `Copiar convite (${codigoConvite(c)})`, () => copiarConvite(c)),
    itemMenu(gerencia ? 'Configurações do grupo…' : 'Ver cargos e membros…', () => abrirGrupoCfg('geral')),
    c.pode(P.GERENCIAR_CANAIS) ? sepMenu() : null,
    c.pode(P.GERENCIAR_CANAIS) ? itemMenu('Criar canal de texto', () => novoCanal('texto')) : null,
    c.pode(P.GERENCIAR_CANAIS) ? itemMenu('Criar sala de voz', () => novoCanal('voz')) : null,
  ]);
  e.stopPropagation();
};

// ── Transmitir: seletor de tela e de som ─────────────────────────────────────
let fontes = [];
let fonteSel = null;
let abaFonte = 'janela';
let audioAppDisponivel = false;

const hwndDe = (fonteId) => (fonteId.startsWith('window:') ? fonteId.split(':')[1] : null);

$('btnTransmitir').onclick = async () => {
  if (!chamada) return;
  if (chamada.rtc.tela) { chamada.rtc.pararTransmissao(); return; }
  fonteSel = null;
  $('fontesOk').disabled = true;
  $('fonteQualidade').value = prefs.get('qualidade', '720p60');
  $('modalFontes').hidden = false;
  $('fontes').replaceChildren(h('p', { class: 'dica' }, 'Carregando…'));
  [fontes, audioAppDisponivel] = await Promise.all([window.resenha.fontes(), window.resenha.audioApp.disponivel()]);
  renderFontes();
  renderOpcoesSom();
};

function renderFontes() {
  for (const b of document.querySelectorAll('[data-fonte]')) b.classList.toggle('ativa', b.dataset.fonte === abaFonte);
  const lista = fontes.filter((f) => f.tipo === abaFonte);
  $('fontes').replaceChildren(...(lista.length ? lista.map((f) => h('button', {
    class: 'fonte' + (fonteSel === f.id ? ' sel' : ''),
    onclick: () => escolherFonteUI(f),
    ondblclick: () => { escolherFonteUI(f); $('fontesOk').click(); },
  },
  f.thumb ? h('img', { class: 'thumb', src: f.thumb }) : h('div', { class: 'thumb' }),
  h('div', { class: 'fonte-nome' }, f.icone ? h('img', { src: f.icone }) : null, f.nome))) : [h('p', { class: 'dica' }, 'Nada encontrado.')]));
}

function escolherFonteUI(f) {
  fonteSel = f.id;
  $('fontesOk').disabled = false;
  // Janela escolhida: o som padrão passa a ser só o daquele app.
  const modo = prefs.get('somModo', 'app');
  if (f.tipo === 'janela') {
    $('fonteSom').value = modo === 'nenhum' ? 'nenhum' : audioAppDisponivel && modo === 'app' ? `app:${hwndDe(f.id)}` : 'sistema';
  }
  renderFontes();
}

// Opções: sem som, PC inteiro (menos o Resenha) ou só o som de um app aberto.
function renderOpcoesSom() {
  const atual = $('fonteSom').value;
  const janelas = fontes.filter((f) => f.tipo === 'janela');
  $('fonteSom').replaceChildren(
    h('option', { value: 'nenhum' }, 'Sem som'),
    ...(audioAppDisponivel ? janelas.map((f) => h('option', { value: `app:${hwndDe(f.id)}` }, `Só o som de: ${f.nome}`)) : []),
    h('option', { value: 'sistema' }, 'Todo o som do PC (inclui Discord, música…)'),
  );
  $('fonteSom').value = [...$('fonteSom').options].some((o) => o.value === atual) ? atual
    : prefs.get('somModo', 'app') === 'nenhum' ? 'nenhum' : 'sistema';
}

for (const b of document.querySelectorAll('[data-fonte]')) {
  b.onclick = () => { abaFonte = b.dataset.fonte; renderFontes(); };
}
$('fontesCancelar').onclick = () => ($('modalFontes').hidden = true);
$('fontesOk').onclick = async () => {
  if (!fonteSel || !chamada) return;
  const qualidade = $('fonteQualidade').value;
  const valorSom = $('fonteSom').value;
  const som = valorSom.startsWith('app:') ? { modo: 'app', hwnd: valorSom.slice(4) } : { modo: valorSom };
  prefs.set('qualidade', qualidade);
  prefs.set('somModo', som.modo);
  $('modalFontes').hidden = true;
  try {
    const stream = await chamada.rtc.transmitir(fonteSel, som, qualidade);
    if (som.modo === 'sistema' && !stream.getAudioTracks()[0]) toast('Transmitindo sem som: o Windows não liberou o áudio do PC.', 4000);
  } catch (e) {
    toast('Não foi possível transmitir: ' + e.message, 5000);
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
  const base = corpo.convite?.split('-')[0];
  if (!criar && grupos.some((g) => g.convite === base)) {
    $('modalGrupo').hidden = true;
    abrirGrupo(base);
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

// ── Configurações (microfone, saída, servidor) ───────────────────────────────
const testeMic = new TesteMic();
let ouvindoMic = false;

// Opções do microfone salvas (a 1.1 guardava só "ruido": true/false).
function opcoesMic() {
  const antigo = prefs.get('ruido', true);
  return {
    micId: prefs.get('mic', ''),
    ruido: prefs.get('ruidoModo', antigo === false ? 'desligada' : 'rnnoise'),
    gate: prefs.get('gate', true),
    gateDb: prefs.get('gateDb', -50),
  };
}

function nivelParaPorcento(rms) {
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100)); // -60 dB .. 0 dB
}

async function iniciarTesteMic() {
  const op = opcoesMic();
  const limiar = op.gate ? 10 ** (op.gateDb / 20) : LIMIAR_FALA;
  $('medidorLimiar').style.left = nivelParaPorcento(limiar) + '%';
  $('medidorLimiar').classList.toggle('desligado', !op.gate);
  $('cfgSensibilidade').disabled = !op.gate;
  $('medidorDica').textContent = op.ruido === 'gtcrn' || op.ruido === 'rnnoise'
    ? 'Carregando a supressão de ruído…'
    : 'Fale algo para testar. A barra mostra o que os outros vão ouvir.';
  try {
    await testeMic.iniciar(op, (rms) => {
      const ativo = rms > Math.max(limiar * 0.9, 0.002);
      $('medidorBarra').style.width = nivelParaPorcento(rms) + '%';
      $('medidorBarra').classList.toggle('ativo', ativo);
      if (ativo) $('medidorDica').textContent = 'Voz detectada ✔ É isso que os outros ouvem.';
    }, { ouvir: ouvindoMic, saidaId: prefs.get('saida', '') });
    if (!$('medidorBarra').classList.contains('ativo')) {
      $('medidorDica').textContent = 'Fale algo para testar. A barra mostra o que os outros vão ouvir.';
    }
  } catch (e) {
    $('medidorDica').textContent = 'Não foi possível abrir o microfone: ' + e.message;
  }
}

// Mudanças de microfone/ruído valem na hora: no teste e, se estiver numa sala, na call.
let timerMic = null;
function reaplicarMic(espera = 0) {
  clearTimeout(timerMic);
  timerMic = setTimeout(() => {
    iniciarTesteMic();
    aplicarMicNaChamada();
  }, espera);
}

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
  const op = opcoesMic();
  $('cfgRuido').value = op.ruido;
  $('cfgGate').checked = op.gate;
  $('cfgSensibilidade').value = op.gateDb;
  ouvindoMic = false;
  $('cfgOuvir').classList.remove('ligado');
  $('cfgServidor').value = prefs.get('servidor', '');
  $('cfgServidor').placeholder = config.servidor || '';
  $('cfgSairGrupo').hidden = !conexaoAtiva();
  $('modalConfig').hidden = false;
  iniciarTesteMic();
};

async function aplicarMicNaChamada() {
  if (!chamada) return;
  try {
    await chamada.rtc.trocarMic(opcoesMic());
  } catch (e) {
    toast('Não foi possível trocar o microfone: ' + e.message, 4000);
  }
}
$('cfgMic').onchange = () => {
  prefs.set('mic', $('cfgMic').value);
  reaplicarMic();
};
$('cfgRuido').onchange = () => {
  prefs.set('ruidoModo', $('cfgRuido').value);
  reaplicarMic();
};
$('cfgGate').onchange = () => {
  prefs.set('gate', $('cfgGate').checked);
  reaplicarMic();
};
$('cfgSensibilidade').oninput = () => {
  const db = Number($('cfgSensibilidade').value);
  prefs.set('gateDb', db);
  $('medidorLimiar').style.left = nivelParaPorcento(10 ** (db / 20)) + '%';
  reaplicarMic(400); // espera parar de arrastar
};
$('cfgOuvir').onclick = () => {
  ouvindoMic = !ouvindoMic;
  $('cfgOuvir').classList.toggle('ligado', ouvindoMic);
  $('cfgOuvir').textContent = ouvindoMic ? '🎧 Parar de ouvir' : '🎧 Ouvir meu microfone';
  iniciarTesteMic();
};
$('cfgSaida').onchange = () => {
  prefs.set('saida', $('cfgSaida').value);
  chamada?.rtc.setSaida($('cfgSaida').value);
};
function fecharConfig() {
  clearTimeout(timerMic);
  ouvindoMic = false;
  $('cfgOuvir').textContent = '🎧 Ouvir meu microfone';
  testeMic.parar();
  $('modalConfig').hidden = true;
}
$('cfgFechar').onclick = () => {
  const novo = $('cfgServidor').value.trim();
  if (novo !== prefs.get('servidor', '')) {
    prefs.set('servidor', novo);
    toast('Servidor alterado. Reabra o Resenha.');
  }
  fecharConfig();
};
$('cfgSairGrupo').onclick = () => {
  const c = conexaoAtiva();
  if (!c || !confirm(`Sair do grupo "${c.grupo.nome}" neste PC?`)) return;
  fecharConfig();
  removerGrupo(c);
};

// ── Configurações do grupo: geral, cargos e membros ──────────────────────────
let abaGrupoCfg = 'geral';
let cargoSel = null;
let rascunhoCargo = null; // edição em andamento do cargo selecionado
let membroEditando = null;

function abrirGrupoCfg(aba) {
  abaGrupoCfg = aba;
  cargoSel = null;
  rascunhoCargo = null;
  membroEditando = null;
  $('modalGrupoCfg').hidden = false;
  renderGrupoCfg();
}

for (const b of document.querySelectorAll('[data-gaba]')) {
  b.onclick = () => { abaGrupoCfg = b.dataset.gaba; renderGrupoCfg(); };
}
$('gcFechar').onclick = () => ($('modalGrupoCfg').hidden = true);
$('gcNomeSalvar').onclick = () => conexaoAtiva()?.enviar({ type: 'grupo-editar', nome: $('gcNome').value.trim() });
$('gcConviteCopiar').onclick = () => conexaoAtiva() && copiarConvite(conexaoAtiva());
$('gcConviteTrocar').onclick = () => {
  const c = conexaoAtiva();
  if (c && confirm('Gerar um código novo? O código atual para de funcionar na hora (quem já está no grupo continua).')) {
    c.enviar({ type: 'convite-trocar' });
    toast('Código de convite trocado.');
  }
};
$('gcConvitePausar').onclick = () => {
  const c = conexaoAtiva();
  if (c) c.enviar({ type: 'convite-pausar', pausado: !c.grupo?.convitesPausados });
};
$('gcNovoCargo').onclick = () => conexaoAtiva()?.enviar({ type: 'cargo-criar', nome: 'novo cargo' });

function renderGrupoCfg() {
  const c = conexaoAtiva();
  if (!c) return;
  for (const b of document.querySelectorAll('[data-gaba]')) b.classList.toggle('ativa', b.dataset.gaba === abaGrupoCfg);
  for (const p of document.querySelectorAll('[data-gpainel]')) p.hidden = p.dataset.gpainel !== abaGrupoCfg;

  // Geral
  if (document.activeElement !== $('gcNome')) $('gcNome').value = c.grupo.nome;
  $('gcNome').disabled = !c.pode(P.GERENCIAR_GRUPO);
  $('gcNomeSalvar').hidden = !c.pode(P.GERENCIAR_GRUPO);
  $('gcConvite').value = codigoConvite(c);
  const gerencia = c.pode(P.GERENCIAR_GRUPO);
  $('gcConviteTrocar').hidden = !gerencia;
  $('gcConvitePausar').hidden = !gerencia;
  $('gcConvitePausar').textContent = c.grupo?.convitesPausados ? 'Retomar convites' : 'Pausar convites';
  $('gcConviteEstado').textContent = c.grupo?.convitesPausados
    ? 'Convites pausados: ninguém novo consegue entrar.'
    : 'Quem tiver este código consegue entrar no grupo.';

  // Cargos
  $('gcNovoCargo').hidden = !c.pode(P.GERENCIAR_CARGOS);
  if (cargoSel && !c.cargos.some((x) => x.id === cargoSel)) { cargoSel = null; rascunhoCargo = null; }
  $('gcCargos').replaceChildren(...c.cargos.map((cargo) => h('button', {
    class: 'cargo-item' + (cargo.id === cargoSel ? ' sel' : ''),
    onclick: () => { cargoSel = cargo.id; rascunhoCargo = null; renderGrupoCfg(); },
  }, h('span', { class: 'bolinha', style: cargo.cor ? `background:${cargo.cor}` : null }), h('span', { class: 'nome' }, cargo.nome))));
  renderEditorCargo(c);

  // Membros
  renderMembrosCfg(c);
}

function renderEditorCargo(c) {
  const box = $('gcEditor');
  const cargo = c.cargos.find((x) => x.id === cargoSel);
  if (!cargo) {
    box.replaceChildren(h('p', { class: 'vazio-editor' }, 'Escolha um cargo para ver ou editar as permissões.'));
    return;
  }
  const podeEditar = c.pode(P.GERENCIAR_CARGOS) && cargo.posicao < c.posicao();
  const minhas = Permissoes.permissoes(c.estado(), c.eu);
  rascunhoCargo ||= { nome: cargo.nome, cor: cargo.cor || '#99aab5', perms: cargo.perms };
  const r = rascunhoCargo;
  const ehTodos = cargo.id === ID_TODOS;

  const nome = h('input', { value: r.nome, maxlength: 30, disabled: !podeEditar || ehTodos });
  nome.oninput = () => (r.nome = nome.value);
  const cor = h('input', { type: 'color', value: r.cor, disabled: !podeEditar || ehTodos });
  cor.oninput = () => (r.cor = cor.value);

  const perms = DESCRICOES.map(([bit, titulo, desc]) => {
    const travada = !podeEditar || !(minhas & bit);
    const caixa = h('input', { type: 'checkbox', checked: !!(r.perms & bit), disabled: travada });
    caixa.onchange = () => { r.perms = caixa.checked ? r.perms | bit : r.perms & ~bit; };
    return h('label', { class: 'perm' + (travada ? ' travada' : '') }, caixa,
      h('div', {}, h('div', { class: 'perm-nome' }, titulo), h('div', { class: 'perm-desc' }, desc)));
  });

  const acoes = podeEditar ? h('div', { class: 'modal-acoes', style: 'justify-content:flex-start' },
    !ehTodos ? h('button', { class: 'btn small secundario', title: 'Subir', onclick: () => c.enviar({ type: 'cargo-mover', cargo: cargo.id, direcao: 'cima' }) }, '↑') : null,
    !ehTodos ? h('button', { class: 'btn small secundario', title: 'Descer', onclick: () => c.enviar({ type: 'cargo-mover', cargo: cargo.id, direcao: 'baixo' }) }, '↓') : null,
    !ehTodos ? h('button', {
      class: 'btn small perigo',
      onclick: () => { if (confirm(`Apagar o cargo "${cargo.nome}"?`)) c.enviar({ type: 'cargo-apagar', cargo: cargo.id }); },
    }, 'Apagar') : null,
    h('span', { class: 'espaco' }),
    h('button', {
      class: 'btn small',
      onclick: () => {
        c.enviar({ type: 'cargo-editar', cargo: cargo.id, nome: r.nome, cor: r.cor, perms: r.perms });
        rascunhoCargo = null;
        toast('Cargo salvo.');
      },
    }, 'Salvar'),
  ) : h('p', { class: 'dica' }, ehTodos ? '' : 'Você não pode editar este cargo (ele está no seu nível ou acima).');

  box.replaceChildren(...[
    h('div', { class: 'linha' }, nome, ehTodos ? null : cor),
    ehTodos ? h('p', { class: 'dica' }, 'O @todos vale para todo mundo do grupo.') : null,
    h('div', { style: 'margin-top:10px' }, ...perms),
    acoes,
  ].filter(Boolean));
}

function renderMembrosCfg(c) {
  const lista = [...c.membros.values()].sort((a, b) => c.posicao(b.id) - c.posicao(a.id) || a.nome.localeCompare(b.nome));
  const minhaPos = c.posicao();
  $('gcMembros').replaceChildren(...lista.map((m) => {
    const ehEu = m.id === c.eu;
    const gerenciavel = c.pode(P.GERENCIAR_CARGOS) && (ehEu || c.acimaDe(m.id));
    const meus = new Set(m.cargos);
    const chips = c.cargos.filter((x) => meus.has(x.id)).map((x) =>
      h('span', { class: 'chip' }, h('span', { class: 'bolinha', style: `background:${x.cor || '#99aab5'}` }), x.nome));
    const linha = h('div', { class: 'membro-cfg' },
      avatar(m),
      h('span', { class: 'nome', style: c.corDe(m.id) ? `color:${c.corDe(m.id)}` : null }, m.nome + (m.id === c.grupo.dono ? ' 👑' : '')),
      h('div', { class: 'chips' }, chips.length ? chips : h('span', { class: 'dica' }, 'sem cargos')),
      gerenciavel ? h('button', {
        class: 'btn small secundario',
        onclick: () => { membroEditando = membroEditando === m.id ? null : m.id; renderGrupoCfg(); },
      }, membroEditando === m.id ? 'Fechar' : 'Cargos') : null,
      !ehEu && c.pode(P.EXPULSAR) && c.acimaDe(m.id) ? h('button', { class: 'btn small perigo', onclick: () => expulsar(c, m) }, 'Expulsar') : null);

    if (membroEditando !== m.id) return linha;
    const caixas = c.cargos.filter((x) => x.id !== ID_TODOS).map((x) => {
      const caixa = h('input', { type: 'checkbox', checked: meus.has(x.id), disabled: x.posicao >= minhaPos });
      caixa.onchange = () => {
        const novos = new Set(m.cargos);
        caixa.checked ? novos.add(x.id) : novos.delete(x.id);
        c.enviar({ type: 'membro-cargos', membro: m.id, cargos: [...novos] });
      };
      return h('label', { class: 'check' }, caixa, h('span', { class: 'bolinha', style: `display:inline-block;width:10px;height:10px;border-radius:50%;background:${x.cor || '#99aab5'}` }), x.nome);
    });
    return h('div', {}, linha, h('div', { class: 'cargos-check', style: 'padding:0 8px 8px 50px' },
      caixas.length ? caixas : h('p', { class: 'dica' }, 'Crie cargos na aba Cargos.')));
  }));
}

// ── Editar canal ─────────────────────────────────────────────────────────────
let canalEditando = null;

function abrirEditarCanal(canal) {
  const c = conexaoAtiva();
  canalEditando = canal.id;
  $('ecNome').value = canal.nome;
  $('ecPrivado').checked = !!canal.privado;
  const marcados = new Set(canal.cargos || []);
  $('ecCargos').replaceChildren(...c.cargos.filter((x) => x.id !== ID_TODOS).map((x) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', value: x.id, checked: marcados.has(x.id) }), x.nome)));
  if (!$('ecCargos').children.length) $('ecCargos').append(h('p', { class: 'dica' }, 'Crie cargos nas configurações do grupo para usar canais privados.'));
  atualizarPrivado();
  $('modalCanal').hidden = false;
  $('ecNome').focus();
}
function atualizarPrivado() {
  for (const i of $('ecCargos').querySelectorAll('input')) i.disabled = !$('ecPrivado').checked;
}
$('ecPrivado').onchange = atualizarPrivado;
$('ecCancelar').onclick = () => ($('modalCanal').hidden = true);
$('ecApagar').onclick = () => {
  const canal = conexaoAtiva()?.canais.find((x) => x.id === canalEditando);
  if (canal) apagarCanal(canal);
};
$('ecSalvar').onclick = () => {
  const cargos = [...$('ecCargos').querySelectorAll('input:checked')].map((i) => i.value);
  conexaoAtiva()?.enviar({ type: 'canal-editar', canal: canalEditando, nome: $('ecNome').value.trim(), privado: $('ecPrivado').checked, cargos });
  $('modalCanal').hidden = true;
};

// ── Teclas e foco ────────────────────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  fecharMenu();
  if (!$('modalConfig').hidden) fecharConfig();
  for (const id of ['modalFontes', 'modalGrupoCfg', 'modalCanal']) $(id).hidden = true;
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
