// Base da interface do Resenha: conexão com a casa, chat, voz, transmissão, ajustes e cargos.
// O que é da casa em si (mapa, TV, decoração, moradores) está em casa-ui.js.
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
let chamada = null; // { conexao, rtc: Chamada } enquanto estou em casa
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
  return h('div', { class: 'avatar ' + classe, style: `background:${m?.cor || '#888'}`, 'data-fala': m?.id },
    m?.id ? Pixel.retrato(avatarDe(m)) : (m?.nome || '?')[0].toUpperCase());
}

// Visual da pessoa; quem ainda não escolheu ganha um fixo, sorteado pelo id.
const avatarDe = (m) => m.avatar || Casa.avatarPadrao(m.id);

function volumeDe(id) {
  return { vol: 1, mudo: false, ...volumes[id] };
}

function setVolume(id, dados) {
  volumes[id] = { ...volumeDe(id), ...dados };
  prefs.set('volumes', volumes);
  chamada?.rtc.aplicarVolume(id);
}

// ── Conexão com um grupo ─────────────────────────────────────────────────────
const ESPERA_VOLTA = 60000; // ms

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
    this.reentrar = null; // { pos } para voltar ao mesmo lugar depois de uma queda
    this.telaGuardada = null; // a minha transmissão, enquanto a internet não volta
    this.querVer = new Map(); // telas que eu via quando caiu: membroId -> até quando reabrir sozinho
    this.quartos = [];
    this.sinuca = null; // a mesa da sala de jogos
    this.deslocado = false; // estou usando em outro aparelho
    this.tomar = !NO_NAVEGADOR; // ao conectar, tirar o outro aparelho do lugar (o PC, ao abrir, sempre faz isso)
    this.tvs = new Map(); // zona -> { fila, tocando, pos, em } (em = performance.now() de quando chegou)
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
    if (NO_NAVEGADOR) q.set('web', 1);
    if (!this.tomar) q.set('volta', 1);
    const ws = new WebSocket(`${base}/api/ws?${q}`);
    this.ws = ws;
    ws.onopen = () => { this.tentativas = 0; };
    ws.onmessage = (e) => { if (e.data !== 'pong') this.receber(JSON.parse(e.data)); };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.online = false;
      clearInterval(this.ping);
      if (chamada?.conexao === this) {
        this.reentrar = { pos: mundo?.posicao(this.eu) };
        for (const id of chamada.rtc.telasAbertas()) this.lembrarTela(id);
        if (![4001, 4002, 4003].includes(e.code)) this.guardarTela(chamada.rtc.soltarTela());
        encerrarChamada(false);
      }
      if (e.code === 4002) {
        this.reentrar = null;
        removerGrupo(this);
        toast(`Você foi removido da casa "${this.grupo.nome}".`, 5000);
        return;
      }
      if (e.code === 4003) {
        this.reentrar = null;
        removerGrupo(this);
        toast('Este celular foi desconectado da sua conta.', 5000);
        return;
      }
      this.deslocado = e.code === 4001;
      render();
      if (this.deslocado) return;
      if (this.encerrada) return;
      const espera = Math.min(15000, 1000 * 2 ** this.tentativas++);
      setTimeout(() => !this.encerrada && this.conectar(), espera);
    };
  }

  // Quanto tempo vale continuar sozinho de onde a queda parou.
  lembrarTela(id) { this.querVer.set(id, Date.now() + ESPERA_VOLTA); }

  guardarTela(guardada) {
    if (!guardada) return;
    this.telaGuardada = guardada;
    guardada.limite = setTimeout(() => {
      if (this.telaGuardada !== guardada) return;
      this.largarTela();
      toast('A internet demorou a voltar e a sua transmissão parou.', 5000);
    }, ESPERA_VOLTA);
  }

  largarTela() {
    const g = this.telaGuardada;
    if (!g) return;
    this.telaGuardada = null;
    clearTimeout(g.limite);
    g.tela.getTracks().forEach((t) => t.stop());
    g.audioApp?.parar();
    cuidarDoSite();
  }

  // Já em casa de novo: a transmissão continua de onde estava.
  retomarTela() {
    const { limite, ...g } = this.telaGuardada || {};
    if (!g.tela || chamada?.conexao !== this) return;
    if (!chamada.rtc.retomarTela(g)) return this.largarTela();
    clearTimeout(limite);
    this.telaGuardada = null;
    toast('Você voltou e a sua transmissão continuou.', 4000);
  }

  reabrirTelas() {
    for (const [id, ate] of this.querVer) {
      if (Date.now() > ate) { this.querVer.delete(id); continue; }
      if (!this.membros.get(id)?.stream || !chamada.rtc.membrosNaSala.has(id) || !chamada.rtc.mesmoComodo(id)) continue;
      this.querVer.delete(id);
      chamada.rtc.assistir(id);
    }
  }

  // Voltar a usar neste aparelho; quem estava em casa volta direto para dentro.
  usarAqui() {
    this.deslocado = false;
    this.tomar = true;
    this.conectar();
    render();
  }

  fechar() {
    this.encerrada = true;
    this.largarTela();
    this.ws?.close();
  }

  enviar(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  receber(msg) {
    switch (msg.type) {
      case 'init':
        this.online = true;
        this.deslocado = this.tomar = false; // daqui em diante, reconectar sozinho não tira o outro aparelho
        this.grupo = msg.grupo;
        this.eu = msg.eu;
        this.iceServers = msg.iceServers;
        this.canais = msg.canais;
        this.cargos = msg.cargos || [];
        this.membros = new Map(msg.membros.map((m) => [m.id, m]));
        this.quartos = msg.quartos || [];
        this.comuns = msg.comuns || {};
        this.cine = msg.cine || null;
        this.sinuca = msg.sinuca || null;
        this.tvs = new Map(Object.entries(msg.tvs || {}).map(([z, t]) => [z, { ...t, em: performance.now() }]));
        this.mensagens.clear();
        this.fimHistorico.clear();
        if (meuStatus()) this.enviar({ type: 'status', s: meuStatus() });
        clearInterval(this.ping);
        this.ping = setInterval(() => this.ws?.readyState === WebSocket.OPEN && this.ws.send('ping'), 20000);
        if (this.g.nomeGrupo !== msg.grupo.nome) { this.g.nomeGrupo = msg.grupo.nome; salvarGrupos(); }
        if (this === conexaoAtiva()) carregarHistorico();
        if (this === conexaoAtiva()) aoMudarQuartos(this, true);
        if (this.reentrar) {
          const { pos } = this.reentrar;
          this.reentrar = null;
          entrarCasa(this, pos);
        }
        render();
        break;

      case 'aparelho-codigo': mostrarCodigo(msg); break;
      case 'aparelho-conectado': aoConectarCelular(); break;

      case 'membro': {
        const antes = this.membros.get(msg.membro.id);
        this.membros.set(msg.membro.id, msg.membro);
        if (this === conexaoAtiva()) aoMudarMembro(this, antes, msg.membro);
        this.sincronizarChamada();
        render();
        break;
      }

      case 'quartos':
        this.quartos = msg.quartos;
        this.comuns = msg.comuns || {};
        if (this === conexaoAtiva()) aoMudarQuartos(this);
        this.sincronizarChamada();
        render();
        break;

      case 'm': // alguém deu um passo (ou o servidor me devolveu para o lugar certo)
        aoAndarem(this, msg);
        return;

      case 'tv':
        if (msg.tv) this.tvs.set(msg.zona, { ...msg.tv, em: performance.now() });
        else this.tvs.delete(msg.zona);
        if (this === conexaoAtiva()) renderTv();
        return;

      case 'cine': {
        const antes = this.cine;
        this.cine = msg.cine;
        if (this === conexaoAtiva()) aoMudarCine(antes);
        return;
      }

      case 'sinuca':
        this.sinuca = msg.s;
        if (this === conexaoAtiva()) aoMudarSinuca(msg.s, msg.tacada);
        return;

      case 'corda':
        if (this === conexaoAtiva()) aoTocarem(this, msg);
        return;

      case 'gole': {
        const m = this.membros.get(msg.id);
        if (m) m.mao = msg.mao;
        if (this === conexaoAtiva()) mundo?.gole(msg.id, msg.mao);
        return;
      }

      case 'emote':
        if (this === conexaoAtiva()) mundo?.emote(msg.id, msg.e);
        return;

      case 'batida':
        aoBaterem(this, msg.de);
        return;

      case 'troca':
        aoProporem(this, msg.de);
        return;

      case 'troca-resposta': {
        const nome = this.membros.get(msg.de)?.nome || 'A pessoa';
        toast(msg.aceito ? `${nome} aceitou: vocês trocaram de quarto.` : `${nome} não quis trocar de quarto agora.`, 4000);
        return;
      }

      case 'liberado':
        if (this === conexaoAtiva() && mundo) {
          mundo.liberado = msg.zona;
          toast(`${this.membros.get(msg.por)?.nome || 'O dono'} abriu a porta para você. Pode entrar!`, 4000);
        }
        return;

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
        if (this === conexaoAtiva()) aoMudarQuartos(this); // o nome está no letreiro da sala de jogos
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
        const vendo = this === conexaoAtiva() && canalAberto[this.g.convite] === msg.msg.canal && chatVisivel() && document.hasFocus();
        if (this === conexaoAtiva()) mundo?.balao(msg.msg.autor, msg.msg.texto);
        if (!vendo && msg.msg.autor !== this.eu) {
          this.naoLidos.add(msg.msg.canal);
          if (!ocupado) window.resenha.alertar();
        }
        if (this === conexaoAtiva() && canalAberto[this.g.convite] === msg.msg.canal) adicionarMensagem(msg.msg);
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
    if (chamada?.conexao !== this) return;
    chamada.rtc.sincronizar([...this.membros.values()]);
    const eu = this.membros.get(this.eu);
    if (!eu?.casa || eu.voz !== 'casa') return;
    if (this.telaGuardada) this.retomarTela();
    if (this.querVer.size) this.reabrirTelas();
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
  if (canal?.tipo !== 'texto') { // salas de voz só existem para quem ainda usa o app antigo
    canal = c.canais.find((x) => x.tipo === 'texto');
    if (canal) canalAberto[ativo] = canal.id;
  }
  return canal || null;
}

function abrirCanal(canal) {
  canalAberto[ativo] = canal.id;
  prefs.set('canalAberto', canalAberto);
  conexaoAtiva()?.naoLidos.delete(canal.id);
  carregarHistorico();
  render();
  $('entrada').focus();
}

function abrirGrupo(convite) {
  if (chamada && chamada.conexao.g.convite !== convite) encerrarChamada(true);
  ativo = convite;
  prefs.set('ativo', ativo);
  if (conexaoAtiva()?.online) aoMudarQuartos(conexaoAtiva(), true);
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
async function entrarCasa(conexao, pos = null) {
  if (chamada) encerrarChamada(true);
  const rtc = new Chamada({
    enviar: (m) => conexao.enviar(m),
    eu: conexao.eu,
    iceServers: conexao.iceServers,
    aoMudar: (tipo) => (tipo === 'fala' ? renderFala() : render()),
    volumeDe,
    podeFalar: (id) => conexao.pode(P.FALAR, id),
    semP2P: config.semP2P,
    alcance: (id) => alcance(conexao, id),
    aoPerderTela: (id) => conexao.lembrarTela(id),
    mesmoComodo: (id) => !!mundo && mundo.zonaDe(id) === mundo.zonaDe(conexao.eu),
  });
  chamada = { conexao, rtc };
  rtc.setSaida(prefs.get('saida', ''));
  rtc.setMudo(mudo);
  rtc.setSurdo(surdo);
  rtc.setTecla(tecla.ligada, tecla.apertada);
  render();
  try {
    await rtc.entrar('casa', opcoesMic(), { pos, mudo, surdo });
    if (rtc.avisoMic) toast(rtc.avisoMic, 6000);
    conexao.sincronizarChamada();
  } catch (e) {
    console.error(e);
    if (chamada?.rtc === rtc) { rtc.ctx.close().catch(() => {}); chamada = null; }
    toast('Não foi possível entrar em casa: ' + (e.message || e.name), 6000);
  }
  render();
}

function encerrarChamada(avisar = true) {
  if (!chamada) return;
  if (avisar) chamada.conexao.querVer.clear();
  const { rtc } = chamada;
  if (!avisar) rtc.enviar = () => {};
  rtc.sair();
  chamada = null;
  focado = null;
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
      ? 'Voz passando pelo servidor (a rede bloqueou a conexão direta). A transmissão de tela passa por outra pessoa do cômodo.'
      : 'Sem conexão de voz direta; tentando pelo servidor…',
  }, relay ? (comTexto ? '🔁 via servidor' : '🔁') : (comTexto ? '⚠ sem conexão' : '⚠'));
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
document.addEventListener('pointerdown', (e) => { if (!$('menu').contains(e.target)) fecharMenu(); });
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

  itens.push(...acoesDeCasa(c, m));
  const moderar = [];
  if (c.pode(P.GERENCIAR_CARGOS) && (ehEu || c.acimaDe(m.id))) {
    moderar.push(itemMenu('Cargos…', () => abrirGrupoCfg('membros')));
  }
  if (!ehEu && c.pode(P.EXPULSAR) && c.acimaDe(m.id)) {
    moderar.push(itemMenu('Expulsar da casa', () => expulsar(c, m), 'perigo'));
  }
  if (moderar.length) itens.push(sepMenu(), ...moderar);
  if (itens.length === 1) return; // nada a mostrar
  abrirMenu(e, itens);
}

function expulsar(c, m) {
  if (confirm(`Expulsar ${m.nome} da casa? A pessoa pode voltar se tiver o código de convite.`)) {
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
  renderTopo();
  renderCanais();
  renderChatEstado();
  renderPalco();
  renderMembros();
  renderUsuario();
  renderTv();
  renderFala();
  cuidarDoSite();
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
    itens.push(h('div', { class: 'boas-vindas' }, h('h2', {}, `#${canal.nome}`), h('p', {}, 'Este é o começo do canal.')));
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
function mandarMensagem() {
  const texto = entrada.value.trim();
  const canal = canalAtual();
  if (!texto || !canal) return;
  conexaoAtiva().enviar({ type: 'msg', canal: canal.id, texto });
  entrada.value = '';
  entrada.style.height = 'auto';
}
entrada.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mandarMensagem(); }
});
$('btnEnviar').onpointerdown = (e) => e.preventDefault(); // o teclado do celular continua aberto
$('btnEnviar').onclick = mandarMensagem;

// ── Transmissão em destaque ──────────────────────────────────────────────────
const minhaPrevia = h('video', { autoplay: true, playsinline: true });
minhaPrevia.muted = true;

const azulejos = new Map(); // id (ou 'eu') -> { el, v, nome, stats, aviso, ... }
let verMinha = false; // estou vendo a minha própria transmissão

// Uma tela do palco. Clicar destaca; dois cliques abrem em tela cheia.
function criarAzulejo(id) {
  const minha = id === 'eu';
  const v = h('video', { autoplay: true, playsinline: true });
  v.muted = minha;
  const a = { v, nome: h('b'), aviso: h('div', { class: 'tela-aviso', hidden: true }), stats: h('span', { class: 'stats' }) };
  const volume = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: 1, 'aria-label': 'Volume da transmissão' });
  volume.oninput = () => { v.volume = Number(volume.value); };
  a.el = h('div', { class: 'tela' }, v, a.aviso, h('div', { class: 'foco-barra' },
    h('span', { class: 'ao-vivo' }, 'AO VIVO'), a.nome, h('span', { class: 'espaco' }), a.stats,
    minha ? null : h('label', { class: 'volume' }, '🔊 ', volume),
    h('button', { class: 'btn small secundario', title: 'Só esta em tela cheia (ou dois cliques na imagem)', onclick: (e) => { e.currentTarget.blur(); alternarTelaCheia(a.el); } }, icone('M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5'), h('span', { class: 'rot-cheia' }, 'Tela cheia')),
    h('button', { class: 'btn small perigo', title: minha ? 'Parar de ver a minha tela (a transmissão continua)' : 'Fechar só esta', onclick: () => fecharTela(id) }, icone('M6 6l12 12 M18 6L6 18'), h('span', {}, 'Fechar'))));
  v.onclick = () => {
    if (document.fullscreenElement) return;
    focado = focado === id || azulejos.size < 2 ? null : id;
    render();
  };
  v.ondblclick = () => alternarTelaCheia(a.el);
  // Em tela cheia, a barra e o mouse somem quando o mouse para.
  esconderParado(a.el);
  return a;
}

function esconderParado(el) {
  let parado;
  const mexeu = () => {
    el.classList.remove('parado');
    clearTimeout(parado);
    parado = setTimeout(() => el.classList.add('parado'), 2500);
  };
  el.addEventListener('mousemove', mexeu);
  el.addEventListener('fullscreenchange', mexeu);
}

function icone(d) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
}

let falsaCheia = null;
const emTelaCheia = (el) => document.fullscreenElement === el || falsaCheia === el;

function alternarTelaCheia(el) {
  // iPhone: só vídeo tem tela cheia de verdade; o resto cobre a página.
  if (!el.requestFullscreen) {
    const v = el.querySelector('video');
    if (v?.webkitEnterFullscreen) return v.webkitEnterFullscreen();
    falsaCheia = falsaCheia === el ? null : el;
    el.classList.toggle('falsa-cheia', !!falsaCheia);
    return renderTv();
  }
  if (document.fullscreenElement) document.exitFullscreen();
  else el.requestFullscreen().catch(() => toast('Não foi possível abrir em tela cheia.'));
}
document.addEventListener('fullscreenchange', () => {
  for (const { el } of azulejos.values()) el.querySelector('.rot-cheia').textContent = document.fullscreenElement === el ? 'Sair da tela cheia' : 'Tela cheia';
});

function fecharTela(id) {
  if (id === 'eu') verMinha = false;
  else chamada?.rtc.fecharTela(id);
  render();
}

// O que está acontecendo enquanto o vídeo de alguém não chega.
function avisoTela(vista, nome, c) {
  if (vista.motivo === 'ninguem') return `A internet de vocês dois não deixa o vídeo de ${nome} vir direto, e ninguém aqui conseguiu repassar. Tentando de novo…`;
  if (vista.motivo === 'antigo') return `Não deu para receber o vídeo de ${nome}. Talvez falte essa pessoa atualizar o Resenha. Tentando de novo…`;
  const por = vista.por && c.membros.get(vista.por)?.nome;
  return por ? `Recebendo o vídeo de ${nome} por ${por}…` : vista.caiu ? `O vídeo de ${nome} caiu. Reconectando…` : `Conectando à tela de ${nome}…`;
}

function renderPalco() {
  const rtc = chamada?.rtc;
  const c = chamada?.conexao;
  const minha = rtc?.tela || null;
  if (!minha) verMinha = false;
  if (minhaPrevia.srcObject !== minha) { minhaPrevia.srcObject = minha; if (minha) minhaPrevia.play().catch(() => {}); }
  const ids = [...(rtc ? rtc.telasAbertas() : []), ...(verMinha ? ['eu'] : [])];
  for (const [id, a] of azulejos) {
    if (ids.includes(id)) continue;
    // Sai da tela cheia antes de sumir; senão a página continua presa nela e ignora o mouse.
    if (document.fullscreenElement === a.el) document.exitFullscreen().catch(() => {});
    a.v.srcObject = null;
    a.el.remove();
    azulejos.delete(id);
  }
  if (!azulejos.has(focado) && !ids.includes(focado)) focado = null;
  const saida = prefs.get('saida', '');
  for (const id of ids) {
    if (!azulejos.has(id)) {
      azulejos.set(id, criarAzulejo(id));
      $('telas').append(azulejos.get(id).el);
    }
    const a = azulejos.get(id);
    const vista = id === 'eu' ? null : rtc.assistindo.get(id);
    const stream = vista ? vista.stream : minha;
    if (a.v.srcObject !== stream) a.v.srcObject = stream || null;
    if (id !== 'eu') {
      a.v.muted = surdo;
      if (a.v.setSinkId && a.v.sinkId !== saida) a.v.setSinkId(saida).catch(() => {});
    }
    const nome = c.membros.get(id)?.nome || '';
    a.nome.textContent = id === 'eu' ? 'Sua tela' : nome;
    a.aviso.hidden = !vista || vista.ok;
    if (vista && !vista.ok) a.aviso.textContent = avisoTela(vista, nome, c);
    a.el.classList.toggle('destaque', focado === id);
  }
  $('palcoFoco').hidden = !ids.length;
  $('palcoFoco').classList.toggle('varias', ids.length > 1);
  // A transmissão também aparece na TV do cômodo, dentro do mapa.
  const naTv = focado && focado !== 'eu' ? focado : ids.find((id) => id !== 'eu' && azulejos.get(id).v.srcObject);
  const el = naTv ? azulejos.get(naTv).v : minha ? minhaPrevia : null;
  if (mundo) mundo.video = el ? { zona: mundo.zonaDe(c.eu), el } : null;
}

setInterval(async () => {
  const rtc = chamada?.rtc;
  if (!rtc) return;
  for (const [id, a] of azulejos) {
    if (id === 'eu') {
      const f = rtc.tela?.getVideoTracks()[0]?.getSettings();
      a.stats.textContent = f ? `${f.width}×${f.height} · ${rtc.quantosAssistem()} assistindo` : '';
    } else {
      const por = chamada.conexao.membros.get(rtc.assistindo.get(id)?.por)?.nome;
      a.stats.textContent = [por && `por ${por}`, await rtc.estatisticas(id)].filter(Boolean).join(' · ');
    }
  }
}, 1000);

function renderFala() {
  const falando = chamada?.rtc.falando || new Set();
  for (const el of document.querySelectorAll('[data-fala]')) {
    el.classList.toggle('falando', falando.has(el.dataset.fala));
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
  renderPalco();
  renderUsuario();
  renderTv();
}
$('btnSairVoz').onclick = () => encerrarChamada(true);

// ── Apertar para falar ───────────────────────────────────────────────────────
// No app de PC, o Windows avisa a tecla mesmo com um jogo na frente (main.js). No navegador,
// só com a página do Resenha na frente.
const tecla = { ligada: prefs.get('falaTecla', false), qual: prefs.get('falaTeclaQual', { vk: 86, code: 'KeyV', nome: 'V' }), apertada: false, global: false };
let timerTecla = null;
let escolhaTecla = false;
const botaoDaTecla = (b) => ({ 1: { vk: 4, nome: 'Botão do meio do mouse' }, 3: { vk: 5, nome: 'Botão lateral do mouse (voltar)' }, 4: { vk: 6, nome: 'Botão lateral do mouse (avançar)' } })[b];

function apertarTecla(sim) {
  // Escrevendo no chat, a letra é do texto, não do microfone.
  if (sim && tecla.qual.nome.length === 1 && document.hasFocus() && document.activeElement?.matches('input:not([type=range]):not([type=checkbox]), textarea')) return;
  if (sim && escolhaTecla) return;
  clearTimeout(timerTecla);
  const valer = () => {
    if (tecla.apertada === sim) return;
    tecla.apertada = sim;
    chamada?.rtc.setTecla(tecla.ligada, sim);
  };
  if (sim) valer();
  else timerTecla = setTimeout(valer, 250); // não corta o fim da última palavra
}

async function ligarTecla() {
  prefs.set('falaTecla', tecla.ligada);
  prefs.set('falaTeclaQual', tecla.qual);
  tecla.apertada = false;
  chamada?.rtc.setTecla(tecla.ligada, false);
  tecla.global = await window.resenha.vigiarTecla(tecla.ligada ? tecla.qual.vk : 0);
  renderUsuario();
}
window.resenha.aoTecla((v) => { if (v === null) { tecla.global = false; v = false; } apertarTecla(v); });

const ehATecla = (e) => tecla.ligada && !tecla.global && (e.code ? e.code === tecla.qual.code : botaoDaTecla(e.button)?.vk === tecla.qual.vk);
for (const [ev, sim] of [['keydown', true], ['keyup', false], ['mousedown', true], ['mouseup', false]]) {
  window.addEventListener(ev, (e) => { if (!e.repeat && ehATecla(e)) apertarTecla(sim); }, true);
}
window.addEventListener('blur', () => { if (tecla.ligada && !tecla.global) apertarTecla(false); });

function renderTecla() {
  $('cfgFala').value = tecla.ligada ? 'tecla' : 'voz';
  $('cfgTeclaLinha').hidden = !tecla.ligada;
  $('cfgTecla').textContent = escolhaTecla ? 'Aperte a tecla ou o botão do mouse…' : tecla.qual.nome;
  marcar($('cfgTecla'), 'ligado', escolhaTecla);
  $('cfgTeclaDica').textContent = NO_NAVEGADOR ? 'No navegador, só vale com o Resenha na frente. No app de Windows, vale também dentro dos jogos.'
    : 'Vale em qualquer programa. Se um jogo aberto como administrador não deixar, abra o Resenha como administrador também.';
}
function escolhendoTecla(sim) { escolhaTecla = sim; renderTecla(); }
$('cfgFala').onchange = () => { tecla.ligada = $('cfgFala').value === 'tecla'; escolhendoTecla(false); ligarTecla(); };
$('cfgTecla').onclick = () => { $('cfgTecla').blur(); setTimeout(() => escolhendoTecla(true)); };

function nomeDaTecla(e) {
  const lado = e.location === 1 ? ' esquerdo' : e.location === 2 ? ' direito' : '';
  const nomes = { Control: 'Ctrl' + lado, Shift: 'Shift' + lado, Alt: 'Alt' + lado, AltGraph: 'Alt direito', ' ': 'Espaço', CapsLock: 'Caps Lock', ArrowUp: 'Seta para cima', ArrowDown: 'Seta para baixo', ArrowLeft: 'Seta para a esquerda', ArrowRight: 'Seta para a direita' };
  if (/^Numpad\d$/.test(e.code)) return `${e.code.slice(-1)} do teclado numérico`;
  return nomes[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : /^(Dead|Unidentified|Process)$/.test(e.key) ? e.code : e.key);
}
window.addEventListener('keydown', (e) => {
  if (!escolhaTecla) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key === 'Escape') return setTimeout(() => escolhendoTecla(false));
  // Shift, Ctrl e Alt: o Windows tem um código para cada lado.
  const lados = { ShiftLeft: 160, ShiftRight: 161, ControlLeft: 162, ControlRight: 163, AltLeft: 164, AltRight: 165 };
  tecla.qual = { vk: lados[e.code] || e.keyCode, code: e.code, nome: nomeDaTecla(e) };
  escolhendoTecla(false);
  ligarTecla();
}, true);
window.addEventListener('mousedown', (e) => {
  const b = escolhaTecla && botaoDaTecla(e.button);
  if (!b) return;
  e.preventDefault();
  tecla.qual = b;
  escolhendoTecla(false);
  ligarTecla();
}, true);

// ── Ausente e ocupado ────────────────────────────────────────────────────────
const MINUTOS_AUSENTE = 10;
let ocupado = prefs.get('ocupado', false);
let ausente = false;
let ativoEm = performance.now(); // última vez que falei, transmiti ou assisti a algo
let statusEnviado = null;
function meuStatus() { return ocupado ? 'ocupado' : ausente ? 'ausente' : null; }
function enviarStatus() {
  const s = meuStatus();
  if (s === statusEnviado) return;
  statusEnviado = s;
  for (const c of conexoes.values()) if (c.online) c.enviar({ type: 'status', s });
}
function mudarOcupado(v) {
  ocupado = v;
  prefs.set('ocupado', v);
  enviarStatus();
  toast(v ? 'Você está ocupado. Batidas na porta e mensagens não chamam mais a sua atenção.' : 'Você está disponível.');
}
function tempoParado() { return window.resenha.tempoParado(); }
// Quem está vendo um filme não mexe no mouse, mas não está ausente.
async function verAusencia() {
  const rtc = chamada?.rtc;
  if (rtc && (rtc.tela || rtc.telasAbertas().length || rtc.falando.has(rtc.eu) || tvDaqui()?.tocando)) ativoEm = performance.now();
  const seg = Math.min(await tempoParado(), (performance.now() - ativoEm) / 1000);
  if (seg >= MINUTOS_AUSENTE * 60 === ausente) return;
  ausente = !ausente;
  enviarStatus();
}
setInterval(verAusencia, 3000);

// ── Janela e ícone perto do relógio ──────────────────────────────────────────
async function renderJanela(novas) {
  const o = await window.resenha.janela.opcoes(novas);
  $('cfgJanela').hidden = !o;
  if (!o) return;
  $('cfgBandeja').checked = o.bandeja;
  $('cfgIniciar').checked = o.iniciar;
}
$('cfgBandeja').onchange = () => renderJanela({ bandeja: $('cfgBandeja').checked });
$('cfgIniciar').onchange = () => renderJanela({ iniciar: $('cfgIniciar').checked });
window.resenha.janela.aoMudo(() => $('btnMudo').click());
window.resenha.janela.aoVisivel((v) => { if (window.mundo) mundo.oculto = !v; });
let estadoJanela = '';
function avisarJanela() {
  const e = { emCasa: !!chamada, mudo: mudo || surdo };
  if (JSON.stringify(e) === estadoJanela) return;
  estadoJanela = JSON.stringify(e);
  window.resenha.janela.estado(e);
}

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
  abrirMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.bottom + 6 }, [
    itemMenu(c.grupo?.convitesPausados ? 'Convites pausados' : `Copiar convite (${codigoConvite(c)})`, () => copiarConvite(c)),
    itemMenu(gerencia ? 'Configurações da casa…' : 'Ver cargos e moradores…', () => abrirGrupoCfg('geral')),
    sepMenu(),
    ...grupos.filter((g) => g.convite !== ativo).map((g) => itemMenu(`Ir para: ${g.nomeGrupo}${conexoes.get(g.convite)?.naoLidos.size ? ' •' : ''}`, () => abrirGrupo(g.convite))),
    itemMenu('Criar ou entrar em outra casa…', abrirModalGrupo),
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
  if (!podeTransmitir()) return toast('Este navegador não deixa transmitir a tela.');
  if (!possoTransmitirAqui()) return; // no cinema, só quem está com a vez
  fonteSel = null;
  appsComSom = null;
  $('fontesOk').disabled = true;
  $('fonteQualidade').value = prefs.get('qualidade', '720p60');
  $('modalFontes').hidden = false;
  if (NO_NAVEGADOR) { // quem escolhe a janela é o próprio navegador
    fonteSel = 'navegador';
    $('fontesOk').disabled = $('fontesWeb').hidden = false;
    $('fontes').hidden = document.querySelector('[data-fonte]').parentElement.hidden = true;
    $('fonteSom').replaceChildren(h('option', { value: 'sistema' }, 'Com som'), h('option', { value: 'nenhum' }, 'Sem som'));
    $('fonteSom').value = prefs.get('somModo', 'sistema') === 'nenhum' ? 'nenhum' : 'sistema';
    return;
  }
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
  if (f.tipo === 'janela' && $('fonteSom').value !== 'apps') {
    $('fonteSom').value = modo === 'nenhum' ? 'nenhum' : audioAppDisponivel && modo === 'app' ? `app:${hwndDe(f.id)}` : 'sistema';
  }
  renderFontes();
  renderSomApps();
}

// Apps que ficam de fora no modo "escolher" (nome do .exe). Vale também para os que abrirem depois.
let appsComSom = null;
const appsFora = () => prefs.get('somFora', ['discord.exe']);

async function renderSomApps() {
  const escolher = $('fonteSom').value === 'apps';
  $('somApps').hidden = !escolher;
  if (!escolher) return;
  if (!appsComSom) {
    $('somAppsLista').replaceChildren(h('p', { class: 'dica' }, 'Procurando apps…'));
    appsComSom = await window.resenha.audioApp.listar();
  }
  const fora = new Set(appsFora());
  $('somAppsLista').replaceChildren(...(appsComSom.length ? appsComSom.map((a) => h('label', { class: 'check', title: a.exe },
    h('input', { type: 'checkbox', checked: !fora.has(a.exe), onchange: (e) => {
      const lista = new Set(appsFora());
      if (e.target.checked) lista.delete(a.exe); else lista.add(a.exe);
      prefs.set('somFora', [...lista]);
    } }),
    a.icone ? h('img', { src: a.icone, alt: '' }) : '', a.nome)) : [h('p', { class: 'dica' }, 'Nenhum app com som aberto agora. O que abrir depois entra na transmissão.')]));
}
$('fonteSom').onchange = renderSomApps;

// Opções: sem som, PC inteiro (menos o Resenha), os apps escolhidos ou só o som de um app aberto.
function renderOpcoesSom() {
  const atual = $('fonteSom').value;
  const janelas = fontes.filter((f) => f.tipo === 'janela');
  $('fonteSom').replaceChildren(
    h('option', { value: 'nenhum' }, 'Sem som'),
    ...(audioAppDisponivel ? janelas.map((f) => h('option', { value: `app:${hwndDe(f.id)}` }, `Só o som de: ${f.nome}`)) : []),
    audioAppDisponivel ? h('option', { value: 'apps' }, 'Escolher os apps com som…') : '',
    h('option', { value: 'sistema' }, 'Todo o som do PC (inclui Discord, música…)'),
  );
  $('fonteSom').value = [...$('fonteSom').options].some((o) => o.value === atual) ? atual
    : prefs.get('somModo', 'app') === 'nenhum' ? 'nenhum'
      : prefs.get('somModo', 'app') === 'apps' && audioAppDisponivel ? 'apps' : 'sistema';
  renderSomApps();
}

for (const b of document.querySelectorAll('[data-fonte]')) {
  b.onclick = () => { abaFonte = b.dataset.fonte; renderFontes(); };
}
$('fontesCancelar').onclick = () => ($('modalFontes').hidden = true);
$('fontesOk').onclick = async () => {
  if (!fonteSel || !chamada) return;
  const qualidade = $('fonteQualidade').value;
  const valorSom = $('fonteSom').value;
  const som = valorSom.startsWith('app:') ? { modo: 'app', hwnd: valorSom.slice(4) } : { modo: valorSom, fora: appsFora() };
  prefs.set('qualidade', qualidade);
  prefs.set('somModo', som.modo);
  $('modalFontes').hidden = true;
  try {
    const stream = await chamada.rtc.transmitir(fonteSel, som, qualidade);
    if (som.modo === 'sistema' && !stream.getAudioTracks()[0]) {
      toast(NO_NAVEGADOR ? 'Transmitindo sem som. Para ir com som, transmita de novo e marque a opção de compartilhar o áudio.' : 'Transmitindo sem som: o Windows não liberou o áudio do PC.', 5000);
    }
  } catch (e) {
    if (NO_NAVEGADOR && e.name === 'NotAllowedError') return; // desistiu na janela do navegador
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
  $('grupoOk').textContent = aba === 'entrar' ? 'Entrar' : 'Criar casa';
}
for (const b of document.querySelectorAll('[data-aba]')) b.onclick = () => setAbaGrupo(b.dataset.aba);
$('btnComecar').onclick = abrirModalGrupo;
$('grupoCancelar').onclick = () => ($('modalGrupo').hidden = true);
for (const id of ['apelido', 'convite', 'nomeGrupo']) {
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('grupoOk').click(); });
}

$('grupoOk').onclick = async () => {
  const nome = $('apelido').value.trim();
  const erro = $('grupoErro');
  erro.textContent = '';
  // Código de "Conectar meu celular" (a segunda parte tem 8 letras; a do convite, 6): entra na conta que já existe.
  if (abaGrupo === 'entrar' && /^\w+-\w{8}$/.test($('convite').value.trim())) return conectarAparelho($('convite').value);
  if (!nome) { erro.textContent = 'Escolha um apelido.'; return; }
  const criar = abaGrupo === 'criar';
  const corpo = criar
    ? { nome, nomeGrupo: $('nomeGrupo').value.trim() }
    : { nome, convite: $('convite').value.trim().toLowerCase() };
  if (criar ? !corpo.nomeGrupo : !corpo.convite) {
    erro.textContent = criar ? 'Dê um nome à casa.' : 'Cole o código de convite.';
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
    if (criar) toast(`Casa criada! Convite: ${g.convite} (clique no nome da casa para copiar)`, 6000);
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
    // O celular já limpa o som do microfone; a IA por cima só gastaria bateria.
    ruido: prefs.get('ruidoModo', antigo === false ? 'desligada' : NO_NAVEGADOR ? 'navegador' : 'rnnoise'),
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
    sel.replaceChildren(h('option', { value: '' }, NO_NAVEGADOR ? 'Padrão do aparelho' : 'Padrão do Windows'),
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
  renderTecla();
  renderJanela();
  $('modalConfig').hidden = false;
  iniciarTesteMic();
};

async function aplicarMicNaChamada() {
  if (!chamada) return;
  try {
    await chamada.rtc.trocarMic(opcoesMic());
  } catch (e) {
    toast('Não foi possível trocar o microfone: ' + motivoMic(e), 4000);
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
  escolhendoTecla(false);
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
  if (!c || !confirm(`Sair da casa "${c.grupo.nome}" ${noCelular() ? 'neste celular' : NO_NAVEGADOR ? 'neste navegador' : 'neste PC'}? Seu quarto continua guardado, mas este aparelho perde o acesso.`)) return;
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
  if (c && confirm('Gerar um código novo? O código atual para de funcionar na hora (quem já mora na casa continua).')) {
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
    : 'Quem tiver este código consegue entrar na casa e ganha um quarto.';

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
    ehTodos ? h('p', { class: 'dica' }, 'O @todos vale para todo mundo da casa.') : null,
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
  if (!$('ecCargos').children.length) $('ecCargos').append(h('p', { class: 'dica' }, 'Crie cargos nas configurações da casa para usar canais privados.'));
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
  if (e.key !== 'Escape' || escolhaTecla) return;
  fecharMenu();
  if (!$('modalConfig').hidden) fecharConfig();
  for (const id of ['modalFontes', 'modalGrupoCfg', 'modalCanal', 'modalAvatar', 'modalQuarto', 'modalMesa', 'modalGeladeira', 'modalViolao', 'modalCinema', 'modalTmdb', 'modalSite', 'modalCelular']) $(id).hidden = true;
  fecharSinuca();
  fecharPaineis();
  if (grupos.length) $('modalGrupo').hidden = true;
});
window.addEventListener('focus', () => {
  const c = conexaoAtiva();
  const canal = canalAtual();
  if (c && canal && chatVisivel() && c.naoLidos.delete(canal.id)) renderCanais();
});

// ── Atualização automática ───────────────────────────────────────────────────
window.resenha.aoAtualizar?.((versao) => {
  $('avisoAtualizacaoTexto').textContent = `Versão ${versao} do Resenha pronta.` +
    (chamada ? ' Ela instala quando você sair do Resenha.' : '');
  $('avisoAtualizacao').hidden = false;
});
$('btnAtualizar').onclick = () => {
  if (chamada && !confirm('Reiniciar agora vai te tirar de casa. Continuar?')) return;
  window.resenha.instalarAtualizacao();
};
$('btnAtualizarDepois').onclick = () => ($('avisoAtualizacao').hidden = true);

// ── Início ───────────────────────────────────────────────────────────────────
// Espera todos os scripts da página (casa-ui.js vem depois deste).
window.addEventListener('DOMContentLoaded', async () => {
  config = await window.resenha.config();
  await iniciarCasa();
  if (tecla.ligada) ligarTecla();
  if (config.perfil) document.title = `Resenha (perfil ${config.perfil})`;
  for (const g of grupos) {
    const c = new Conexao(g);
    conexoes.set(g.convite, c);
    c.conectar();
  }
  if (!conexoes.has(ativo)) ativo = grupos[0]?.convite || null;
  render();
  if (NO_NAVEGADOR) lerCodigoDoEndereco();
  else if (!grupos.length) abrirModalGrupo();
});
