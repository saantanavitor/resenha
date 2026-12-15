// A vida na república: liga o mapa (mundo.js) à conexão e à voz (app.js, rtc.js) e cuida
// da TV dos cômodos, da decoração do quarto, do visual e da lista de moradores.
'use strict';

let mundo = null;
let zonaAtual = null; // cômodo em que estou
let lateral = prefs.get('lateral', { aberto: true, aba: 'moradores' });

const emCasa = () => {
  const c = chamada?.conexao;
  return !!c && c.membros.get(c.eu)?.voz === 'casa';
};
const nomeComodo = (z) => mundo?.planta?.porId.get(z)?.nome || '';
const meuQuarto = (c) => c?.quartos.find((q) => q.dono === c.eu);
const marcar = (el, classe, sim) => el.classList.toggle(classe, !!sim);

async function iniciarCasa() {
  await Pixel.iniciar();
  mundo = new Mundo($('mundo'), {
    aoPasso: (x, y, d) => {
      const c = chamada.conexao;
      c.enviar({ type: 'm', x, y, d });
      const eu = c.membros.get(c.eu);
      if (eu) eu.casa = { x, y, d };
      aoMudarPosicao();
    },
    aoPessoa: (id, e) => {
      const c = conexaoAtiva();
      const m = c?.membros.get(id);
      if (m) menuMembro(e, c, m);
    },
    aoDireito: () => { if (decoracao) soltarItem(); },
    aoDecorar,
    aoTecla,
    falando: (id) => chamada?.rtc.falando.has(id),
  });
  window.mundo = mundo;
  $('mundo').addEventListener('mousemove', moverFantasma);
  aplicarLateral();
  animarPrevias();
}

// ── Sincronizar mapa, voz e conexão ──────────────────────────────────────────

// Quanto eu e essa pessoa nos ouvimos (0 a 1), pela posição de cada um na casa.
function alcance(c, id) {
  if (!mundo?.planta || c !== conexaoAtiva()) return 0;
  return Casa.ouve(mundo.planta, mundo.posicao(c.eu), mundo.posicao(id));
}

function sincronizarMundo(c) {
  if (!mundo || !c || c !== conexaoAtiva()) return;
  mundo.setPessoas([...c.membros.values()].filter((m) => m.casa).map((m) => ({ ...m, avatar: avatarDe(m) })), c.eu);
  mundo.ativo = emCasa();
  const q = meuQuarto(c);
  if (q) {
    const k = Casa.comodoDoQuarto(q.n);
    mundo.foco = { x: (k.x + k.w / 2) * 32, y: (k.y + k.h / 2) * 32 };
  }
  const z = mundo.ativo ? mundo.zonaDe(c.eu) : null;
  if (z !== zonaAtual) {
    zonaAtual = z;
    fecharMenu();
  }
}

function aoMudarQuartos(c, zerar = false) {
  if (zerar) mundo.pessoas.clear();
  const quartos = decoracao?.conexao === c
    ? c.quartos.map((q) => (q.dono === c.eu ? { ...q, decor: decoracao.decor } : q))
    : c.quartos;
  mundo.setQuartos(quartos);
  sincronizarMundo(c);
}

function aoMudarMembro(c, antes, m) {
  const chegou = m.casa && antes && !antes.casa && m.id !== c.eu;
  sincronizarMundo(c);
  if (chegou && emCasa()) toast(`${m.nome} chegou em casa.`);
}

function aoAndarem(c, msg) {
  const m = c.membros.get(msg.id);
  if (m?.casa) m.casa = { x: msg.x, y: msg.y, d: msg.d };
  if (c !== conexaoAtiva()) return;
  const antes = mundo.zonaDe(msg.id);
  mundo.mover(msg.id, msg);
  if (msg.id === c.eu) return aoMudarPosicao();
  chamada?.rtc.aplicarAlcance();
  if (antes !== mundo.zonaDe(msg.id)) { renderTopo(); renderMembros(); }
}

function aoMudarPosicao() {
  chamada?.rtc.aplicarAlcance();
  const z = mundo.zonaDe(chamada?.conexao.eu);
  if (z === zonaAtual) return;
  zonaAtual = z;
  if (decoracao && z !== 'q' + decoracao.n) fecharDecoracao();
  render();
}

function irAtePessoa(id) {
  const p = mundo.posicao(id);
  if (p) mundo.irAte(p.x, p.y);
}

function irAteQuarto(n) {
  const k = Casa.comodoDoQuarto(n);
  mundo.irAte(k.porta.x, n % 2 ? k.y : k.y + k.h - 1);
}

// Itens do menu de uma pessoa que dizem respeito à casa.
function acoesDeCasa(c, m) {
  if (!emCasa() || m.id === c.eu) return [];
  const q = c.quartos.find((x) => x.dono === m.id);
  const meu = meuQuarto(c);
  return [
    sepMenu(),
    m.casa ? itemMenu('Ir até essa pessoa', () => irAtePessoa(m.id)) : null,
    q ? itemMenu('Ir até o quarto dela', () => irAteQuarto(q.n)) : null,
    meu?.trancado && m.casa && mundo.zonaDe(m.id) !== 'q' + meu.n ? itemMenu('Deixar entrar no meu quarto', () => abrirPorta(c, m.id)) : null,
    meu && mundo.zonaDe(m.id) === 'q' + meu.n ? itemMenu('Pôr para fora do meu quarto', () => c.enviar({ type: 'quarto-por-fora', membro: m.id }), 'perigo') : null,
  ].filter(Boolean);
}

// ── Topo, dock e portaria ────────────────────────────────────────────────────

function renderTopo() {
  const c = conexaoAtiva();
  const dentro = emCasa();
  $('semGrupo').hidden = !!c;
  $('grupoHeader').hidden = !c;
  $('lateral').hidden = !c || !lateral.aberto;
  $('btnLateral').hidden = !c;
  marcar($('app'), 'com-lateral', c && lateral.aberto);
  $('conexao').textContent = c && !c.online ? 'reconectando…' : '';
  $('portaria').hidden = !c || !!chamada;
  if (!c) { $('comodo').hidden = true; $('vivos').replaceChildren(); return; }

  $('grupoNome').textContent = c.grupo.nome;
  const membros = [...c.membros.values()];
  const emCasaAgora = membros.filter((m) => m.casa);
  $('portariaTitulo').textContent = c.grupo.nome;
  $('portariaInfo').textContent = !c.online ? 'Conectando…'
    : emCasaAgora.length ? `Em casa agora: ${emCasaAgora.map((m) => m.nome).join(', ')}.`
      : 'Ninguém em casa ainda. Seja o primeiro!';
  $('btnEntrarCasa').disabled = !c.online;

  $('comodo').hidden = !dentro;
  if (dentro && zonaAtual) {
    const k = mundo.planta.porId.get(zonaAtual);
    const aqui = membros.filter((m) => m.casa && m.id !== c.eu && mundo.zonaDe(m.id) === zonaAtual);
    $('comodoNome').textContent = (k.trancado ? '🔒 ' : '') + (k.dono === c.eu ? 'Meu quarto' : k.nome);
    $('comodoInfo').textContent = k.aberto ? 'a voz chega só a quem está perto'
      : aqui.length ? `com ${aqui.map((m) => m.nome).join(', ')}` : 'só você aqui';
  }

  const rtc = chamada?.rtc;
  $('vivos').replaceChildren(...(!dentro ? [] : membros.filter((m) => m.stream && m.casa && m.id !== c.eu && !rtc.assistindo.has(m.id)).map((m) => {
    const z = mundo.zonaDe(m.id);
    if (z !== zonaAtual) {
      return h('button', { class: 'placa vivo', onclick: () => irAtePessoa(m.id) }, h('span', { class: 'ao-vivo' }, 'AO VIVO'), `${m.nome} em ${nomeComodo(z)} · ir até lá`);
    }
    const sem = semConexaoVoz(c, m.id);
    return h('button', {
      class: 'placa vivo', disabled: sem, title: sem ? 'A rede de vocês bloqueia vídeo direto entre os dois PCs.' : null,
      onclick: () => { rtc.assistir(m.id); focado = m.id; render(); },
    }, h('span', { class: 'ao-vivo' }, 'AO VIVO'), sem ? `${m.nome}: transmissão indisponível` : `Assistir ${m.nome}`);
  })));
}

$('btnEntrarCasa').onclick = () => { const c = conexaoAtiva(); if (c?.online) entrarCasa(c); };
$('btnPortariaAvatar').onclick = () => abrirAvatar();
$('btnEu').onclick = () => abrirAvatar();

function renderUsuario() {
  const c = conexaoAtiva();
  const eu = c?.membros.get(c.eu);
  $('dock').hidden = !eu;
  if (!eu) return;
  marcar($('dock'), 'fora', !chamada);
  $('meuAvatar').replaceChildren(avatar(eu));
  $('meuNome').textContent = eu.nome;
  marcar($('btnMudo'), 'desligado', mudo || surdo);
  marcar($('btnSurdo'), 'desligado', surdo);
  $('btnMudo').title = mudo ? 'Ativar microfone (M)' : 'Silenciar microfone (M)';
  $('btnSurdo').title = surdo ? 'Ativar áudio' : 'Desativar áudio';

  const st = $('vozStatus');
  st.title = '';
  if (!chamada) { st.textContent = 'fora de casa'; return; }
  const { conexao, rtc } = chamada;
  const nomes = (ids) => ids.map((id) => conexao.membros.get(id)?.nome).filter(Boolean).join(', ');
  const perto = rtc.semConexao().filter((id) => alcance(conexao, id) > 0);
  const via = perto.filter((id) => rtc.viaServidor(id));
  const sem = perto.filter((id) => !rtc.viaServidor(id));
  st.textContent = !emCasa() ? 'entrando…'
    : rtc.tela ? `ao vivo · ${rtc.espectadores.size} assistindo`
      : rtc.semPermissaoFala ? 'sem permissão para falar'
        : sem.length ? `⚠ conectando com ${nomes(sem)}…`
          : via.length ? `🔁 via servidor com ${nomes(via)}`
            : surdo ? 'sem ouvir ninguém' : mudo ? 'microfone fechado' : 'em casa';
  if (perto.length) st.title = 'A rede não permitiu conexão direta com essas pessoas, então a voz passa pelo servidor do Resenha. A transmissão de tela entre vocês fica indisponível.';

  const pode = conexao.pode(P.TRANSMITIR);
  $('btnTransmitir').disabled = !pode && !rtc.tela;
  marcar($('btnTransmitir'), 'ligado', rtc.tela);
  $('btnTransmitir').title = rtc.tela ? 'Parar transmissão' : pode ? 'Transmitir tela para quem está no cômodo' : 'Sem permissão para transmitir';
  marcar($('btnTv'), 'ligado', conexao.tvs.has(zonaAtual));
  $('btnTv').disabled = zonaAtual === 'corredor';
}

$('btnExpandir').onclick = () => {
  const grande = $('palcoFoco').classList.toggle('grande');
  $('btnExpandir').textContent = grande ? 'Diminuir' : 'Ampliar';
};

$('btnQuarto').onclick = (e) => {
  const c = conexaoAtiva();
  const q = meuQuarto(c);
  if (!q || !emCasa()) return;
  const r = $('btnQuarto').getBoundingClientRect();
  abrirMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left - 80, clientY: r.top - 130 }, [
    itemMenu('Ir para o meu quarto', () => irAteQuarto(q.n)),
    itemMenu('Decorar', () => abrirDecoracao()),
    itemMenu(q.trancado ? 'Destrancar a porta' : 'Trancar a porta', () => {
      c.enviar({ type: 'quarto-trancar', trancado: !q.trancado });
      toast(q.trancado ? 'Porta destrancada.' : 'Porta trancada. Quem quiser entrar precisa bater.');
    }),
  ]);
  e.stopPropagation();
};

// ── Teclas ───────────────────────────────────────────────────────────────────

function aoTecla(e) {
  if (decoracao && e.code === 'KeyR') return girarItem();
  if (decoracao && e.code === 'Delete') return soltarItem();
  if (e.code === 'Tab') { e.preventDefault(); return alternarLateral(); }
  if (e.code === 'Enter' && conexaoAtiva() && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); return abrirLateral('chat', true); }
  if (!emCasa()) return;
  if (e.code === 'KeyM') return $('btnMudo').click();
  if (e.code === 'KeyE') return usar();
  if (/^(Digit|Numpad)[1-8]$/.test(e.code)) reagir(Number(e.code.slice(-1)) - 1);
}

function usar() {
  const u = mundo.uso;
  const c = conexaoAtiva();
  if (!u) return;
  if (u.uso === 'tv') abrirTv();
  if (u.uso === 'avatar') abrirAvatar();
  if (u.uso === 'chat') abrirLateral('chat', true);
  if (u.uso === 'bater') {
    c.enviar({ type: 'quarto-bater', quarto: u.comodo.n });
    somDeBatida();
    toast(`Você bateu na porta: ${u.comodo.nome}.`);
  }
}

function reagir(e) {
  $('emotes').hidden = true;
  if (emCasa()) conexaoAtiva().enviar({ type: 'emote', e });
}
$('emotes').replaceChildren(...EMOTES.map((e, i) => h('button', { title: `Tecla ${i + 1}`, onclick: () => reagir(i) }, e)));
$('btnEmote').onclick = () => { $('emotes').hidden = !$('emotes').hidden; };

function fecharPaineis() {
  $('emotes').hidden = true;
  if (decoracao?.item) soltarItem();
  else if (decoracao) descartarDecoracao();
}

// ── Porta trancada ───────────────────────────────────────────────────────────

function somDeBatida() {
  if (surdo) return;
  const ctx = new AudioContext();
  for (const t of [0, 0.16, 0.36]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(190, ctx.currentTime + t);
    o.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + t + 0.08);
    g.gain.setValueAtTime(0.35, ctx.currentTime + t);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.11);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + t);
    o.stop(ctx.currentTime + t + 0.12);
  }
  setTimeout(() => ctx.close(), 900);
}

function abrirPorta(c, id) {
  c.enviar({ type: 'quarto-abrir', membro: id });
  toast(`${c.membros.get(id)?.nome} pode entrar no seu quarto.`);
}

function aoBaterem(c, id) {
  const nome = c.membros.get(id)?.nome || 'Alguém';
  document.querySelector('.batida')?.remove();
  somDeBatida();
  window.resenha.alertar();
  const aviso = h('div', { class: 'batida painel-jogo', role: 'alert' },
    h('b', {}, `${nome} está batendo na sua porta`),
    h('div', { class: 'linha' },
      h('button', { class: 'btn small', onclick: () => { abrirPorta(c, id); aviso.remove(); } }, 'Deixar entrar'),
      h('button', { class: 'btn small secundario', onclick: () => aviso.remove() }, 'Agora não')));
  document.body.append(aviso);
  setTimeout(() => aviso.remove(), 30000);
}

// ── Painel lateral: moradores e chat ─────────────────────────────────────────

const chatVisivel = () => lateral.aberto && lateral.aba === 'chat';

function aplicarLateral() {
  prefs.set('lateral', lateral);
  for (const b of document.querySelectorAll('[data-lado]')) marcar(b, 'ativa', b.dataset.lado === lateral.aba);
  for (const p of document.querySelectorAll('[data-ladopainel]')) p.hidden = p.dataset.ladopainel !== lateral.aba;
  const c = conexaoAtiva();
  const canal = c && canalAtual();
  if (chatVisivel() && canal) { c.naoLidos.delete(canal.id); carregarHistorico(); }
}
function abrirLateral(aba, focar) {
  lateral = { aberto: true, aba };
  aplicarLateral();
  render();
  if (aba === 'chat') renderChat(true);
  if (focar) $('entrada').focus();
}
function alternarLateral() {
  lateral.aberto = !lateral.aberto;
  aplicarLateral();
  render();
}
$('btnLateral').onclick = alternarLateral;
for (const b of document.querySelectorAll('[data-lado]')) b.onclick = () => abrirLateral(b.dataset.lado);
$('entrada').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); $('entrada').blur(); } });

function renderCanais() {
  const c = conexaoAtiva();
  const total = c?.naoLidos.size || 0;
  const abaChat = document.querySelector('[data-lado=chat]');
  abaChat.textContent = total ? `Chat (${total})` : 'Chat';
  $('btnLateral').textContent = lateral.aberto ? '»' : total ? `« Chat (${total})` : '«';
  if (!c) return $('canais').replaceChildren();
  if (document.activeElement?.classList.contains('novo-canal')) return;
  const atual = canalAtual();
  const itens = c.canais.filter((x) => x.tipo === 'texto').map((canal) => h('button', {
    class: 'canal' + (atual?.id === canal.id ? ' ativo' : '') + (c.naoLidos.has(canal.id) ? ' nao-lido' : ''),
    onclick: () => abrirCanal(canal),
    oncontextmenu: (e) => menuCanal(e, c, canal),
  }, (canal.privado ? '🔒 ' : '#') + canal.nome));
  if (novoCanal.tipo) {
    const input = h('input', { type: 'text', maxlength: 30, placeholder: 'nome do canal', class: 'novo-canal' });
    const fechar = () => { novoCanal.tipo = null; input.blur(); renderCanais(); };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && input.value.trim()) { c.enviar({ type: 'canal-criar', nome: input.value.trim(), tipo: 'texto' }); fechar(); }
      if (e.key === 'Escape') fechar();
    });
    input.addEventListener('blur', () => setTimeout(() => { if (novoCanal.tipo) fechar(); }, 150));
    itens.push(input);
    setTimeout(() => input.focus());
  } else if (c.pode(P.GERENCIAR_CANAIS)) {
    itens.push(h('button', { class: 'canal', title: 'Criar canal de texto', onclick: () => novoCanal('texto') }, '+'));
  }
  $('canais').replaceChildren(...itens);
}

let chatDesenhado = null;
function renderChatEstado() {
  const c = conexaoAtiva();
  const canal = canalAtual();
  const pode = c && canal && c.pode(P.ENVIAR_MENSAGENS);
  $('entrada').disabled = !pode;
  $('entrada').placeholder = !canal ? 'Nenhum canal de texto' : pode ? `Conversar em #${canal.nome}` : 'Você não tem permissão para escrever aqui.';
  const chave = canal ? `${ativo}/${canal.id}/${c.online}` : null;
  if (chave !== chatDesenhado) {
    chatDesenhado = chave;
    if (canal) renderChat(true);
    else $('mensagens').replaceChildren();
  }
}

function renderMembros() {
  const c = conexaoAtiva();
  const box = $('membros');
  if (!c) return box.replaceChildren();
  const todos = [...c.membros.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  const item = (m) => {
    const z = m.casa && mundo.zonaDe(m.id);
    const k = z && mundo.planta.porId.get(z);
    const onde = k ? (k.dono === m.id ? 'no próprio quarto' : k.nome) : m.online ? (m.voz ? 'numa sala do app antigo' : 'fora de casa') : 'offline';
    const cor = c.corDe(m.id);
    const ir = emCasa() && m.casa && m.id !== c.eu;
    return h('div', { class: 'membro' + (m.online ? '' : ' offline'), oncontextmenu: (e) => menuMembro(e, c, m) },
      avatar(m),
      h('div', { class: 'quem' },
        h('div', { class: 'nome', style: cor ? `color:${cor}` : null }, m.nome + (m.id === c.grupo.dono ? ' 👑' : '') + (m.id === c.eu ? ' (você)' : '')),
        h('div', { class: 'sub' }, m.stream ? h('span', { class: 'ao-vivo' }, 'AO VIVO') : null, onde)),
      m.casa ? h('span', { class: 'icones', html: m.surdo ? ICONES.surdo : m.mudo || !c.pode(P.FALAR, m.id) ? ICONES.micOff : '' }) : null,
      m.id !== c.eu && alcance(c, m.id) > 0 ? avisoVoz(c, m.id, false) : null,
      ir ? h('button', { class: 'btn small secundario', onclick: () => irAtePessoa(m.id) }, 'Ir até') : null);
  };
  const bloco = (titulo, lista) => (lista.length ? [h('h3', {}, `${titulo} — ${lista.length}`), ...lista.map(item)] : []);
  box.replaceChildren(
    ...bloco('Em casa', todos.filter((m) => m.casa)),
    ...bloco('Na rua', todos.filter((m) => m.online && !m.casa)),
    ...bloco('Offline', todos.filter((m) => !m.online)),
    h('button', { class: 'btn secundario chamar', onclick: () => copiarConvite(c) }, 'Chamar alguém para morar aqui'));
}

// ── TV do cômodo (YouTube) ───────────────────────────────────────────────────
// O servidor diz o que está passando em cada cômodo e em que segundo; cada app toca o
// vídeo num iframe (página /tv do servidor). Fechar o painel desliga a TV só para você.
let tvAberta = false;
let tvFechadaEm = null; // "zona/k" que fechei: não reabre sozinha
let tvQuadro = null;
let tvPronta = false;
let tvEnviado = null;
let tvArrastando = false;

const tvDaqui = () => (emCasa() ? chamada.conexao.tvs.get(zonaAtual) : null) || null;
const tvPos = (t) => (t.tocando ? t.pos + (performance.now() - t.em) / 1000 : t.pos);
const tvPedir = (acao, extra = {}) => chamada?.conexao.enviar({ type: 'tv', acao, k: tvDaqui()?.fila[0].k, ...extra });

function abrirTv() {
  if (zonaAtual === 'corredor') return toast('Entre em um cômodo para usar a TV.');
  tvAberta = true;
  tvFechadaEm = null;
  renderTv();
  if (!tvDaqui()) $('tvLink').focus();
}
$('btnTv').onclick = () => ($('tvPainel').hidden ? abrirTv() : $('tvFechar').click());
$('tvFechar').onclick = () => {
  const t = tvDaqui();
  tvAberta = false;
  tvFechadaEm = t ? `${zonaAtual}/${t.fila[0].k}` : null;
  renderTv();
  if (t?.tocando) toast('TV desligada só para você. Clique em TV para voltar a assistir.');
};

function renderTv() {
  const t = tvDaqui();
  const video = t?.fila[0];
  atualizarTelas();
  if (!emCasa() || zonaAtual === 'corredor') tvAberta = false;
  const visivel = emCasa() && zonaAtual !== 'corredor' && (tvAberta || (!!video && tvFechadaEm !== `${zonaAtual}/${video.k}`));
  $('tvPainel').hidden = !visivel;
  marcar($('btnTv'), 'ligado', video);

  if (!visivel || !video) {
    tvQuadro?.remove();
    tvQuadro = null;
    tvPronta = false;
    tvEnviado = null;
  } else if (!tvQuadro) {
    tvQuadro = h('iframe', { src: `${servidor()}/tv`, allow: 'autoplay; encrypted-media', title: 'TV do cômodo' });
    $('tvVideo').replaceChildren(tvQuadro);
  }
  $('tvVideo').hidden = $('tvControles').hidden = !video;
  if (!visivel) return;

  $('tvTitulo').textContent = video ? video.titulo : `TV: ${nomeComodo(zonaAtual)}`;
  if (video) {
    $('tvTocar').textContent = t.tocando ? 'Pausar' : 'Continuar';
    $('tvPular').disabled = t.fila.length < 2;
    $('tvVolume').value = prefs.get('tvVolume', 35);
  }
  const c = chamada.conexao;
  $('tvFila').replaceChildren(...(t?.fila.slice(1) || []).map((v) => h('li', {},
    h('span', { title: v.titulo }, v.titulo),
    h('small', {}, c.membros.get(v.quem)?.nome || ''),
    h('button', { class: 'x', title: 'Tirar da fila', onclick: () => c.enviar({ type: 'tv', acao: 'tirar', k: v.k }) }, '×'))));
  enviarTv();
}

function enviarTv() {
  const t = tvDaqui();
  if (!t || !tvQuadro || !tvPronta) return;
  const v = t.fila[0];
  const assinatura = [zonaAtual, v.k, t.tocando, t.em].join();
  tvQuadro.contentWindow.postMessage({
    cmd: 'estado', k: v.k, id: v.id, tocando: t.tocando, pos: tvPos(t), vol: prefs.get('tvVolume', 35), mudo: surdo, mudouTempo: assinatura !== tvEnviado,
  }, new URL(servidor()).origin);
  tvEnviado = assinatura;
}

window.addEventListener('message', (e) => {
  if (!tvQuadro || e.source !== tvQuadro.contentWindow || !e.data?.tv) return;
  const { tv: ev, k, t, dur, codigo } = e.data;
  const atual = tvDaqui()?.fila[0];
  if (ev === 'pronto') { tvPronta = true; enviarTv(); return; }
  if (ev === 'erro' && codigo === 'rede') return toast('Não deu para carregar o YouTube. Confira a internet.', 4000);
  if (!atual || k !== atual.k) return;
  if (ev === 'fim') tvPedir('pular');
  if (ev === 'erro') { toast(`O YouTube não deixou tocar "${atual.titulo}".`, 4000); tvPedir('pular'); }
  if (ev === 'pausou') tvPedir('pausar');
  if (ev === 'tocou') tvPedir('tocar');
  if (ev === 'tempo' && !tvArrastando) {
    $('tvTempo').max = Math.max(1, Math.floor(dur));
    $('tvTempo').value = t;
  }
});

$('tvTempo').oninput = () => { tvArrastando = true; };
$('tvTempo').onchange = () => { tvArrastando = false; tvPedir('ir', { t: Number($('tvTempo').value) }); };
$('tvTocar').onclick = () => tvPedir(tvDaqui()?.tocando ? 'pausar' : 'tocar');
$('tvPular').onclick = () => tvPedir('pular');
$('tvDesligar').onclick = () => tvPedir('desligar');
$('tvVolume').oninput = () => { prefs.set('tvVolume', Number($('tvVolume').value)); enviarTv(); };
$('tvForm').onsubmit = (e) => {
  e.preventDefault();
  const id = idDoYoutube($('tvLink').value);
  if (!id) return toast('Cole um link de vídeo do YouTube.');
  chamada?.conexao.enviar({ type: 'tv', acao: 'por', video: id });
  $('tvLink').value = '';
  tvAberta = true;
  tvFechadaEm = null;
};

function idDoYoutube(texto) {
  const t = texto.trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  return t.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/)?.[1] || null;
}

// A miniatura do vídeo aparece nas TVs do mapa.
const miniaturas = new Map();
function atualizarTelas() {
  const c = conexaoAtiva();
  mundo.telas.clear();
  for (const [z, t] of c?.tvs || []) {
    const { id } = t.fila[0];
    if (!miniaturas.has(id)) miniaturas.set(id, Object.assign(new Image(), { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }));
    mundo.telas.set(z, miniaturas.get(id));
  }
}

// ── Decorar o quarto ─────────────────────────────────────────────────────────
let decoracao = null; // { conexao, n, decor, item: {t,g,c} na mão, aba, cor }

function cores(el, lista, atual, aoEscolher) {
  el.replaceChildren(...lista.map((cor, i) => h('button', {
    class: 'cor' + (i === atual ? ' sel' : ''), style: `background:${cor}`, title: `Cor ${i + 1}`, onclick: () => aoEscolher(i),
  })));
}

function abrirDecoracao() {
  const c = conexaoAtiva();
  const q = meuQuarto(c);
  if (!q || !emCasa()) return;
  if (zonaAtual !== 'q' + q.n) {
    irAteQuarto(q.n);
    return toast('Indo para o seu quarto. Chegando lá, abra Decorar de novo.', 3500);
  }
  decoracao = { conexao: c, n: q.n, decor: structuredClone(q.decor || Casa.decorPadrao(q.n)), item: null, aba: 'chao', cor: 0 };
  mundo.edicao = { n: q.n, fantasma: null };
  mundo.rota = [];
  $('decorar').hidden = false;
  aoMudarQuartos(c);
  renderDecoracao();
}

function fecharDecoracao() {
  const c = decoracao?.conexao;
  decoracao = null;
  mundo.edicao = null;
  $('decorar').hidden = true;
  if (c && c === conexaoAtiva()) aoMudarQuartos(c);
}

function descartarDecoracao() {
  const mudou = decoracao.mudou;
  fecharDecoracao();
  if (mudou) toast('Decoração fechada sem salvar.');
}

function mudarDecor(dados) {
  decoracao.mudou = true;
  Object.assign(decoracao.decor, dados);
  aoMudarQuartos(decoracao.conexao);
  renderDecoracao();
}

function renderDecoracao() {
  const { decor, aba, item, cor } = decoracao;
  const opcoes = (sel, mapa, atual) => {
    sel.replaceChildren(...Object.entries(mapa).map(([k, nome]) => h('option', { value: k }, nome)));
    sel.value = atual;
  };
  opcoes($('decParede'), Casa.PAREDES, decor.parede);
  opcoes($('decPiso'), Casa.PISOS, decor.piso);
  cores($('decCorParede'), Casa.CORES, decor.cor, (i) => mudarDecor({ cor: i }));
  cores($('decCorItem'), Casa.CORES, cor, (i) => {
    decoracao.cor = i;
    if (decoracao.item) decoracao.item.c = i;
    renderDecoracao();
  });
  for (const b of document.querySelectorAll('[data-dec]')) marcar(b, 'ativa', b.dataset.dec === aba);
  const rolagem = $('decItens').scrollTop;
  $('decItens').replaceChildren(...Object.entries(Casa.MOVEIS).filter(([, m]) => m.q && (m.onde || 'chao') === aba).map(([t, m]) =>
    h('button', { class: 'dec-item' + (item?.t === t ? ' sel' : ''), title: m.nome, onclick: () => pegarItem({ t, g: 0, c: cor }) },
      Pixel.amostra(t, 0, m.tinta ? cor : 0), h('span', {}, m.nome))));
  $('decItens').scrollTop = rolagem;
  $('decDica').textContent = item
    ? `Clique no quarto para colocar.${Casa.MOVEIS[item.t].giros ? ' R gira.' : ''} Botão direito ou Delete descarta.`
    : `Escolha um item ou clique em um que já está no quarto para mover. ${decor.itens.length} de ${Casa.MAX_ITENS}.`;
}

function pegarItem(item) {
  decoracao.item = item;
  mundo.edicao.fantasma = null;
  renderDecoracao();
}
function soltarItem() {
  if (decoracao?.item) pegarItem(null);
}
function girarItem() {
  const i = decoracao?.item;
  if (!i || !Casa.MOVEIS[i.t].giros) return;
  i.g = (i.g + 1) % 4;
  moverFantasma();
}

// Ladrilho do mapa -> posição dentro do meu quarto (parede = linha -1).
function localNoQuarto(t, item) {
  const k = Casa.comodoDoQuarto(decoracao.n);
  const y = t.y - k.y;
  return { x: t.x - k.x, y: item && Casa.MOVEIS[item.t].onde === 'parede' ? (y >= -2 && y <= 0 ? -1 : -9) : y };
}

function moverFantasma() {
  if (!decoracao?.item || !mundo.mouse) { if (mundo?.edicao) mundo.edicao.fantasma = null; return; }
  const novo = { ...decoracao.item, ...localNoQuarto(mundo.mouse, decoracao.item) };
  novo.ok = decoracao.decor.itens.length < Casa.MAX_ITENS && Casa.cabe(decoracao.n, decoracao.decor.itens, novo);
  mundo.edicao.fantasma = novo;
}

function aoDecorar(t) {
  const { item, decor } = decoracao;
  if (item) {
    const novo = { t: item.t, g: item.g, c: item.c, ...localNoQuarto(t, item) };
    if (decor.itens.length >= Casa.MAX_ITENS) return toast('O quarto já está cheio.');
    if (!Casa.cabe(decoracao.n, decor.itens, novo)) return toast('Não cabe aí. A frente da porta precisa ficar livre.');
    decoracao.item = null;
    mundo.edicao.fantasma = null;
    return mudarDecor({ itens: [...decor.itens, novo] });
  }
  // Nada na mão: pega o que está embaixo do mouse (móvel antes de tapete).
  const p = localNoQuarto(t);
  const toca = (i) => {
    const b = Casa.base(i.t, i.g);
    if (Casa.MOVEIS[i.t].onde === 'parede') return p.y < 0 && p.y >= -2 && p.x >= i.x && p.x < i.x + b.w;
    return p.x >= i.x && p.x < i.x + b.w && p.y >= i.y && p.y < i.y + b.h;
  };
  const achados = decor.itens.filter(toca);
  const alvo = achados.filter((i) => Casa.MOVEIS[i.t].onde !== 'tapete').pop() || achados.pop();
  if (!alvo) return;
  decoracao.item = { t: alvo.t, g: alvo.g || 0, c: alvo.c || 0 };
  decoracao.cor = alvo.c || 0;
  mudarDecor({ itens: decor.itens.filter((i) => i !== alvo) });
  moverFantasma();
}

$('decParede').onchange = () => mudarDecor({ parede: $('decParede').value });
$('decPiso').onchange = () => mudarDecor({ piso: $('decPiso').value });
for (const b of document.querySelectorAll('[data-dec]')) b.onclick = () => { decoracao.aba = b.dataset.dec; renderDecoracao(); };
$('decFechar').onclick = descartarDecoracao;
$('decPadrao').onclick = () => { decoracao.item = null; mudarDecor(Casa.decorPadrao(decoracao.n)); };
$('decSalvar').onclick = () => {
  const { conexao, decor } = decoracao;
  conexao.enviar({ type: 'quarto-decorar', decor });
  const q = meuQuarto(conexao);
  if (q) q.decor = decor; // mostra já; o servidor confirma em seguida
  fecharDecoracao();
  toast('Quarto decorado.');
};

// ── Visual do personagem ─────────────────────────────────────────────────────
let visual = null;
let abaVisual = 'rosto';
const NOMES_VISUAL = {
  cabelo: ['Careca', 'Curto', 'Topete', 'Longo', 'Cacheado', 'Coque', 'Moicano', 'Boné', 'Touca', 'Tranças', 'Rabo de cavalo', 'Black power'],
  acessorio: ['Nenhum', 'Óculos', 'Óculos escuros', 'Headset', 'Barba', 'Chapéu de palha', 'Mochila', 'Coroa', 'Cachecol', 'Orelhas de gato'],
  roupa: ['Camiseta', 'Regata', 'Moletom', 'Jaqueta', 'Xadrez', 'Listrada', 'Camisa de time', 'Havaiana', 'Terno', 'Vestido', 'Jardineira'],
  baixo: ['Calça', 'Bermuda', 'Saia', 'Calça esportiva'],
};

function abrirAvatar() {
  const c = conexaoAtiva();
  const eu = c?.membros.get(c.eu);
  if (!eu) return;
  visual = { ...Casa.limparAvatar(avatarDe(eu)) };
  $('modalAvatar').hidden = false;
  renderVisual();
}

function renderVisual() {
  const estilo = (k, titulo) => h('div', { class: 'av-grupo' }, h('span', { class: 'rotulo' }, titulo),
    h('div', { class: 'av-estilos' }, NOMES_VISUAL[k].map((nome, i) => h('button', {
      class: 'av-estilo' + (visual[k] === i ? ' sel' : ''), title: nome, 'aria-label': nome, onclick: () => { visual[k] = i; renderVisual(); },
    }, ['roupa', 'baixo'].includes(k)
      ? Pixel.retrato({ ...visual, cabelo: 1, acessorio: 0, [k]: i }, 'retrato', 27)
      : Pixel.retrato({ ...visual, [k]: i })))));
  const cor = (k, titulo) => {
    const el = h('div', { class: 'cores' });
    cores(el, Casa.AVATAR[k], visual[k], (i) => { visual[k] = i; renderVisual(); });
    return h('div', { class: 'av-grupo' }, h('span', { class: 'rotulo' }, titulo), el);
  };
  const pecaUnica = ['vestido', 'jardineira'].includes(Casa.AVATAR.roupa[visual.roupa]);
  for (const b of document.querySelectorAll('[data-visual]')) marcar(b, 'ativa', b.dataset.visual === abaVisual);
  $('avOpcoes').replaceChildren(...(abaVisual === 'rosto' ? [
    estilo('cabelo', 'Cabelo'), cor('corCabelo', 'Cor do cabelo'), cor('pele', 'Pele'),
    estilo('acessorio', 'Acessório'), cor('extra', 'Cor do acessório, boné ou touca'),
  ] : [
    estilo('roupa', 'Parte de cima'), cor('blusa', 'Cor de cima'),
    pecaUnica ? h('p', { class: 'av-nota' }, 'Vestido e jardineira já vestem a parte de baixo.') : estilo('baixo', 'Parte de baixo'),
    Casa.AVATAR.roupa[visual.roupa] === 'vestido' ? '' : cor('calca', 'Cor de baixo'), cor('sapato', 'Tênis'),
  ]));
}
for (const b of document.querySelectorAll('[data-visual]')) b.onclick = () => { abaVisual = b.dataset.visual; renderVisual(); };
$('avSorte').onclick = () => {
  for (const [k, lista] of Object.entries(Casa.AVATAR)) visual[k] = Math.floor(Math.random() * lista.length);
  renderVisual();
};
$('avCancelar').onclick = () => { $('modalAvatar').hidden = true; };
$('avSalvar').onclick = () => {
  conexaoAtiva()?.enviar({ type: 'avatar', avatar: visual });
  $('modalAvatar').hidden = true;
};

// Bonecos animados da portaria e do editor (andam e giram devagar).
function animarPrevias() {
  const desenhar = (cv, av, d, pose) => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 48, 60);
    g.drawImage(Pixel.pessoa(av), (d * 5 + pose) * 48, 0, 48, 60, 0, 0, 48, 60);
  };
  let t = 0;
  setInterval(() => {
    t++;
    const d = [0, 1, 2, 3][Math.floor(t / 12) % 4];
    const pose = [1, 0, 2, 0][t % 4];
    if (!$('modalAvatar').hidden) desenhar($('avPrevia'), visual, d, pose);
    const c = conexaoAtiva();
    const eu = c?.membros.get(c.eu);
    if (!$('portaria').hidden && eu) desenhar($('portariaAvatar'), avatarDe(eu), 0, Math.floor(t / 2) % 12 < 4 ? 4 * (t % 2) : 0);
  }, 160);
}

// Depois de um clique na barra, Enter e espaço voltam a valer para o mapa, não para o botão.
$('dock').addEventListener('click', (e) => { if (e.detail) e.target.closest('button')?.blur(); });
