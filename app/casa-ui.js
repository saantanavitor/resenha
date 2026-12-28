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
    naMao: () => !!decoracao?.item && !decoracao.volta,
    aoTecla,
    aoSeta: empurrarItem,
    arrastando: () => !!decoracao?.volta,
    aoQuadro: () => { posicionarBarra(); atualizarAcoes(); },
    aoTocar: () => { $('emotes').hidden = true; },
    aoArrastar: () => { arrastarItem(); moverFantasma(); },
    aoSoltar: soltarArrasto,
    sinucaOcupada: () => sinucaOcupada(),
    falando: (id) => chamada?.rtc.falando.has(id),
  });
  window.mundo = mundo;
  $('mundo').addEventListener('mousemove', () => { arrastarItem(); moverFantasma(); cursorDecorar(); });
  if (noCelular()) lateral.aberto = false; // no celular ela cobre o mapa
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
    const k = mundo.planta.porId.get('q' + q.n);
    mundo.foco = { x: (k.x + k.w / 2) * 32, y: (k.y + k.h / 2) * 32 };
  }
  const z = mundo.ativo ? mundo.zonaDe(c.eu) : null;
  if (z !== zonaAtual) {
    zonaAtual = z;
    violaoAoTrocarDeComodo();
    fecharMenu();
  }
}

function aoMudarQuartos(c, zerar = false) {
  // Mudei de quarto com a decoração aberta: ela era do quarto antigo.
  if (decoracao?.conexao === c && !decoracao.comum && meuQuarto(c)?.n !== decoracao.n) fecharDecoracao();
  if (zerar) mundo.pessoas.clear();
  const comuns = decoracao?.conexao === c && decoracao.comum
    ? { ...c.comuns, [decoracao.z]: { w: decoracao.w, itens: decoracao.decor.itens } } : c.comuns;
  const quartos = decoracao?.conexao === c && !decoracao.comum
    ? c.quartos.map((q) => (q.dono === c.eu ? { ...q, decor: decoracao.decor } : q))
    : c.quartos;
  const antes = !zerar && mundo.plantaDe === c ? mundo.planta : null;
  const dono = (p) => p?.porId.get(mundo.liberado)?.dono;
  const donoAntes = dono(antes);
  Pixel.letreiro(c.grupo.nome);
  mundo.setQuartos(quartos, comuns);
  if (antes && donoAntes !== dono(mundo.planta)) mundo.liberado = null; // o quarto liberado mudou de dono
  mundo.plantaDe = c;
  atualizarCartaz();
  // A casa cresceu: muda todo mundo de lugar já, sem esperar o servidor confirmar.
  if (antes && !Casa.mesmaPlanta(antes, mundo.planta)) {
    for (const m of c.membros.values()) {
      const novo = m.casa && Casa.acompanhar(antes, mundo.planta, m.casa);
      if (!novo) continue;
      m.casa = novo;
      mundo.mover(m.id, { ...novo, volta: 1 });
    }
  }
  sincronizarMundo(c);
  renderTrocaQuarto();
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
  violaoAoTrocarDeComodo();
  if (decoracao && z !== decoracao.z) fecharDecoracao();
  aoEntrarNoCinema();
  render();
}

function irAtePessoa(id) {
  const p = mundo.posicao(id);
  fecharGaveta();
  if (p) mundo.irAte(p.x, p.y);
}

function irAteMesa(n) {
  const m = Casa.mesaDoQuarto(n);
  fecharGaveta();
  mundo.irAte(m.x, m.cadeira);
}

function irAteQuarto(n) {
  const k = mundo.planta.porId.get('q' + n);
  fecharGaveta();
  mundo.irAte(k.porta.x, n % 2 ? k.y : k.y + k.h - 1);
}

// Itens do menu de uma pessoa que dizem respeito à casa.
function acoesDeCasa(c, m) {
  if (!emCasa()) return [];
  const q = c.quartos.find((x) => x.dono === m.id);
  if (m.id === c.eu) return q ? [sepMenu(), itemMenu('Ir até a minha mesa gamer', () => irAteMesa(q.n)), itemMenu('Personalizar minha mesa gamer', () => abrirMesa()), itemMenu('Ir até o meu quarto', () => irAteQuarto(q.n))] : [];
  const meu = meuQuarto(c);
  return [
    sepMenu(),
    m.casa ? itemMenu('Ir até essa pessoa', () => irAtePessoa(m.id)) : null,
    q ? itemMenu('Ir até o quarto dela', () => irAteQuarto(q.n)) : null,
    q ? itemMenu('Ir até a mesa gamer dela', () => irAteMesa(q.n)) : null,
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
  const aberta = lateral.aberto && !decoracao?.comum; // arrumando um cômodo comum, o mapa usa a janela toda
  $('lateral').hidden = !c || !aberta;
  $('btnLateral').hidden = !c || !!decoracao?.comum;
  marcar($('app'), 'com-lateral', c && aberta);
  marcar($('app'), 'decorando', !!decoracao);
  $('conexao').textContent = c && !c.online && !c.deslocado ? 'reconectando…' : '';
  $('portaria').hidden = !c || !!chamada;
  if (!c) { $('comodo').hidden = $('btnArrumar').hidden = true; $('vivos').replaceChildren(); return; }

  $('grupoNome').textContent = c.grupo.nome;
  const membros = [...c.membros.values()];
  const emCasaAgora = membros.filter((m) => m.casa);
  $('portariaTitulo').textContent = c.grupo.nome;
  $('btnEntrarCasa').textContent = c.deslocado ? 'Usar aqui' : 'Entrar em casa';
  $('portariaInfo').textContent = c.deslocado ? 'Sua conta está aberta em outro aparelho.'
    : !c.online ? 'Conectando…'
    : emCasaAgora.length ? `Em casa agora: ${emCasaAgora.map((m) => m.nome).join(', ')}.`
      : 'Ninguém em casa ainda. Seja o primeiro!';
  $('btnEntrarCasa').disabled = !c.online && !c.deslocado;

  $('comodo').hidden = !dentro;
  $('btnArrumar').hidden = !dentro || !!decoracao || !c.pode(P.GERENCIAR_GRUPO) || !Casa.ARRUMAVEIS.includes(zonaAtual);
  if (dentro && zonaAtual) {
    const k = mundo.planta.porId.get(zonaAtual);
    const aqui = membros.filter((m) => m.casa && m.id !== c.eu && mundo.zonaDe(m.id) === zonaAtual);
    $('comodoNome').textContent = (k.trancado ? '🔒 ' : '') + (k.dono === c.eu ? 'Meu quarto' : k.nome);
    $('comodoInfo').textContent = k.aberto ? 'a voz chega só a quem está perto'
      : aqui.length ? `com ${aqui.map((m) => m.nome).join(', ')}` : 'só você aqui';
  }

  const rtc = chamada?.rtc;
  const minhaTela = dentro && rtc.tela && !verMinha
    ? [h('button', { class: 'placa vivo', onclick: () => { if (rtc.doSite) return abrirSite(); verMinha = true; render(); } }, h('span', { class: 'ao-vivo' }, 'AO VIVO'), rtc.doSite ? 'Mexer no filme' : 'Ver a minha transmissão')] : [];
  $('vivos').replaceChildren(...minhaTela, ...(!dentro ? [] : membros.filter((m) => m.stream && m.casa && m.id !== c.eu && !rtc.telasAbertas().includes(m.id)).map((m) => {
    const z = mundo.zonaDe(m.id);
    if (z !== zonaAtual) {
      return h('button', { class: 'placa vivo', onclick: () => irAtePessoa(m.id) }, h('span', { class: 'ao-vivo' }, 'AO VIVO'), `${m.nome} em ${nomeComodo(z)} · ir até lá`);
    }
    const sem = semConexaoVoz(c, m.id);
    return h('button', {
      class: 'placa vivo', title: sem ? 'A rede de vocês bloqueia vídeo direto: ele vem por outra pessoa que esteja aqui.' : null,
      onclick: () => { rtc.assistir(m.id); render(); },
    }, h('span', { class: 'ao-vivo' }, 'AO VIVO'), `Assistir ${m.nome}`);
  })));
}

$('btnEntrarCasa').onclick = () => { const c = conexaoAtiva(); if (c?.deslocado) c.usarAqui(); else if (c?.online) entrarCasa(c); };
$('btnPortariaAvatar').onclick = () => abrirAvatar();
$('btnEu').onclick = (e) => {
  const r = $('btnEu').getBoundingClientRect();
  $('btnEu').blur();
  const opcao = (texto, cor, atual, acao) => h('button', { class: 'menu-item com-ponto', onclick: () => { fecharMenu(); acao(); } }, h('i', { class: 'ponto ' + cor }), texto + (atual ? ' ✓' : ''));
  abrirMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.top - 180 }, [
    itemMenu('Mudar meu visual…', abrirAvatar),
    sepMenu(),
    opcao('Disponível', 'livre', !ocupado, () => ocupado && mudarOcupado(false)),
    opcao('Ocupado', 'ocupado', ocupado, () => !ocupado && mudarOcupado(true)),
    h('div', { class: 'menu-dica' }, `Parado por ${MINUTOS_AUSENTE} minutos, seu boneco dorme sozinho.`),
  ]);
};

function renderUsuario() {
  const c = conexaoAtiva();
  const eu = c?.membros.get(c.eu);
  $('dock').hidden = !eu;
  if (!eu) return;
  marcar($('dock'), 'fora', !chamada);
  $('meuAvatar').replaceChildren(avatar(eu));
  $('meuNome').textContent = eu.nome;
  $('meuPonto').className = 'ponto ' + (eu.status || 'livre');
  avisarJanela();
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
  const repasso = [...new Set([...rtc.repasses.values()].map((r) => r.para))];
  st.textContent = !emCasa() ? 'entrando…'
    : rtc.tela ? `ao vivo · ${rtc.quantosAssistem()} assistindo`
      : repasso.length ? `repassando o vídeo para ${nomes(repasso)}`
      : rtc.semPermissaoFala ? 'sem permissão para falar'
        : sem.length ? `⚠ conectando com ${nomes(sem)}…`
          : via.length ? `🔁 via servidor com ${nomes(via)}`
            : surdo ? 'sem ouvir ninguém' : mudo ? 'microfone fechado' : tecla.ligada ? `${tecla.qual.nome.length > 9 ? 'aperte' : `segure ${tecla.qual.nome}`} para falar` : 'em casa';
  if (perto.length) st.title = 'A rede não permitiu conexão direta com essas pessoas, então a voz passa pelo servidor do Resenha. A transmissão de tela passa por outra pessoa do cômodo.';
  if (repasso.length) st.title = 'A internet dessas pessoas não conecta direto com quem transmite, então o vídeo chega nelas pelo seu aparelho. Isso usa um pouco do seu upload.';

  const pode = conexao.pode(P.TRANSMITIR);
  $('btnTransmitir').disabled = !pode && !rtc.tela;
  marcar($('btnTransmitir'), 'ligado', rtc.tela);
  $('btnTransmitir').title = rtc.tela ? 'Parar transmissão' : pode ? 'Transmitir tela para quem está no cômodo' : 'Sem permissão para transmitir';
  marcar($('btnTv'), 'ligado', conexao.tvs.has(zonaAtual));
  const soTotem = zonaAtual === 'cinema' && !tvDaqui(); // o que passa no telão se escolhe no totem
  $('btnTv').disabled = !temTvAqui() || soTotem;
  $('btnTv').title = soTotem ? 'No cinema, o filme se escolhe no totem' : temTvAqui() ? '' : 'Este cômodo não tem TV';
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
  abrirMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left - 80, clientY: r.top - 196 }, itensDoQuarto(q));
  e.stopPropagation();
};

function itensDoQuarto(q) {
  return [
    itemMenu('Ir para o meu quarto', () => irAteQuarto(q.n)),
    itemMenu('Decorar o quarto', () => abrirDecoracao()),
    itemMenu('Personalizar minha mesa gamer', () => abrirMesa()),
    itemMenu('Trocar de quarto', () => abrirTrocaQuarto()),
    itemMenu(q.trancado ? 'Destrancar a porta' : 'Trancar a porta', () => {
      conexaoAtiva().enviar({ type: 'quarto-trancar', trancado: !q.trancado });
      toast(q.trancado ? 'Porta destrancada.' : 'Porta trancada. Quem quiser entrar precisa bater.');
    }),
  ];
}

// ── Teclas ───────────────────────────────────────────────────────────────────

function aoTecla(e) {
  if (decoracao && e.ctrlKey && e.code === 'KeyD') { e.preventDefault(); return duplicarItem(); }
  if (e.ctrlKey) return;
  if (decoracao && e.code === 'KeyR') return girarItem(e.shiftKey ? 3 : 1);
  if (decoracao && e.code === 'Escape') { if (decoracao.item) soltarItem(); else selecionar(null); return; }
  if (decoracao && (e.code === 'Delete' || e.code === 'Backspace')) return excluirItem();
  if (e.code === 'Tab') { e.preventDefault(); return alternarLateral(); }
  if (e.code === 'Enter' && conexaoAtiva() && document.activeElement?.tagName !== 'BUTTON') { e.preventDefault(); return abrirLateral('chat', true); }
  if (!emCasa()) return;
  if (e.code === 'KeyM') return $('btnMudo').click();
  if (e.code === 'KeyN') return alternarMapa();
  if (e.code === 'KeyQ') return darGole();
  if (e.code === 'KeyC' && mundo.uso?.uso === 'mesa' && !decoracao) { e.preventDefault(); return abrirMesa(); }
  // preventDefault: sem ele a letra "e" cai no campo de texto que a ação acabou de focar.
  if (e.code === 'KeyE') { e.preventDefault(); return usar(); }
  if (/^Digit[1-8]$/.test(e.code)) reagir(Number(e.code.slice(-1)) - 1); // o teclado numérico anda
}

function usar() {
  const u = mundo.uso;
  const c = conexaoAtiva();
  if (!u) return;
  if (u.uso === 'tv') abrirTv();
  if (u.uso === 'avatar') abrirAvatar();
  if (u.uso === 'geladeira') abrirGeladeira();
  if (u.uso === 'bar') abrirGeladeira(true);
  if (u.uso === 'filme') abrirCinema();
  if (u.uso === 'jukebox') abrirTv();
  if (u.uso === 'sinuca') abrirSinuca();
  if (u.uso === 'violao') abrirViolao();
  if (u.uso === 'mesa') abrirMesa();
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
  else if (decoracao?.sel) selecionar(null);
  else if (decoracao) descartarDecoracao();
}

// ── Porta trancada ───────────────────────────────────────────────────────────

function somDeBatida() {
  if (surdo || ocupado) return;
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
  if (!ocupado) window.resenha.alertar();
  const aviso = h('div', { class: 'batida painel-jogo', role: 'alert' },
    h('b', {}, `${nome} está batendo na sua porta`),
    h('div', { class: 'linha' },
      h('button', { class: 'btn small', onclick: () => { abrirPorta(c, id); aviso.remove(); } }, 'Deixar entrar'),
      h('button', { class: 'btn small secundario', onclick: () => aviso.remove() }, 'Agora não')));
  document.body.append(aviso);
  setTimeout(() => aviso.remove(), 30000);
}

// ── Trocar de quarto ─────────────────────────────────────────────────────────

function abrirTrocaQuarto() {
  $('modalQuarto').hidden = false;
  renderTrocaQuarto();
}
$('quartoFechar').onclick = () => { $('modalQuarto').hidden = true; };

const lugarDoQuarto = (n) => `${(n >> 1) + 1}º da fileira ${n % 2 ? 'de baixo' : 'de cima'}`;

function renderTrocaQuarto() {
  const c = conexaoAtiva();
  if ($('modalQuarto').hidden || !c || !mundo.planta) return;
  const linha = (k, nome, botao) => h('div', {}, h('span', {}, nome, h('small', {}, lugarDoQuarto(k.n))), botao);
  const quartos = mundo.planta.comodos.filter((k) => k.n != null).sort((a, b) => !!a.dono - !!b.dono || a.n - b.n);
  // Casa cheia: dá para abrir um quarto novo no fim do corredor.
  if (quartos.every((k) => k.dono)) quartos.unshift({ n: quartos.length, novo: true }, { n: quartos.length + 1, novo: true });
  $('listaQuartos').replaceChildren(...quartos.map((k) => {
    if (k.dono === c.eu) return linha(k, 'Seu quarto', '');
    if (!k.dono) {
      return linha(k, k.novo ? 'Quarto novo' : 'Quarto vago', h('button', { class: 'btn small', onclick: () => {
        c.enviar({ type: 'quarto-mudar', n: k.n });
        $('modalQuarto').hidden = true;
      } }, 'Mudar para cá'));
    }
    const m = c.membros.get(k.dono);
    return linha(k, k.nome, h('button', { class: 'btn small secundario', disabled: !m?.online, title: m?.online ? null : 'Só dá para propor a quem está online', onclick: (e) => {
      c.enviar({ type: 'quarto-propor', membro: k.dono });
      e.target.disabled = true;
      e.target.textContent = 'Proposta enviada';
    } }, m?.online ? 'Propor troca' : 'Offline'));
  }));
}

function aoProporem(c, id) {
  const nome = c.membros.get(id)?.nome || 'Alguém';
  document.querySelector('.proposta')?.remove();
  window.resenha.alertar();
  const responder = (aceito) => { c.enviar({ type: 'quarto-responder', de: id, aceito }); aviso.remove(); };
  const aviso = h('div', { class: 'batida proposta painel-jogo', role: 'alert' },
    h('b', {}, `${nome} quer trocar de quarto com você`),
    h('div', { class: 'linha' },
      h('button', { class: 'btn small', onclick: () => responder(true) }, 'Trocar'),
      h('button', { class: 'btn small secundario', onclick: () => responder(false) }, 'Agora não')));
  document.body.append(aviso);
  setTimeout(() => aviso.remove(), 60000);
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
  $('btnChatTxt').textContent = total ? `Chat (${total})` : 'Chat';
  marcar($('btnChat'), 'ligado', total);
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
    return h('div', { class: 'membro' + (m.online ? '' : ' offline'), oncontextmenu: (e) => menuMembro(e, c, m), onclick: (e) => { if (noCelular() && !e.target.closest('button')) menuMembro(e, c, m); } },
      avatar(m),
      h('div', { class: 'quem' },
        h('div', { class: 'nome', style: cor ? `color:${cor}` : null }, m.nome + (m.id === c.grupo.dono ? ' 👑' : '') + (m.id === c.eu ? ' (você)' : '')),
        h('div', { class: 'sub' }, m.stream ? h('span', { class: 'ao-vivo' }, 'AO VIVO') : null, m.online && m.status ? h('i', { class: 'ponto ' + m.status }) : null, (m.online && { ausente: 'ausente · ', ocupado: 'ocupado · ' }[m.status] || '') + onde)),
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
let tvMini = prefs.get('tvMini', true); // tocando, o painel vira uma barrinha no canto

const temTvAqui = () => emCasa() && !!mundo?.planta && Casa.temTv(mundo.planta, zonaAtual); // só TV e jukebox tocam
const tvDaqui = () => (emCasa() ? chamada.conexao.tvs.get(zonaAtual) : null) || null;
const tvPos = (t) => (t.tocando ? t.pos + (performance.now() - t.em) / 1000 : t.pos);
const tvPedir = (acao, extra = {}) => chamada?.conexao.enviar({ type: 'tv', acao, k: tvDaqui()?.fila[0].k, ...extra });

function abrirTv() {
  if (!temTvAqui()) return toast('Este cômodo não tem TV.');
  tvAberta = true;
  tvFechadaEm = null;
  tvMini = false;
  renderTv();
  if (!tvDaqui() && !noCelular()) $('tvLink').focus();
}
// Com vídeo tocando, o botão TV alterna entre a barrinha e o painel inteiro.
$('btnTv').onclick = () => {
  if ($('tvPainel').hidden) return abrirTv();
  if (tvDaqui()) return minimizarTv(!tvMini);
  $('tvFechar').click();
};
function minimizarTv(sim) {
  tvMini = sim;
  prefs.set('tvMini', sim);
  renderTv();
}
$('tvMinimizar').onclick = () => minimizarTv(!tvMini);

// Tela cheia do YouTube. O vídeo é um iframe e fica com o mouse para ele: em tela cheia, uma
// capa transparente por cima percebe o movimento (para mostrar os botões) e os dois cliques.
$('tvCheia').onclick = () => { $('tvCheia').blur(); alternarTelaCheia($('tvPainel')); };
$('tvCapa').ondblclick = () => alternarTelaCheia($('tvPainel'));
document.addEventListener('fullscreenchange', () => renderTv());
esconderParado($('tvPainel'));
$('tvFechar').onclick = () => {
  const t = tvDaqui();
  tvAberta = false;
  tvFechadaEm = t ? `${zonaAtual}/${t.fila[0].k}` : null;
  renderTv();
  if (t?.tocando) toast(zonaAtual === 'jogos' ? 'Jukebox desligada só para você. Clique em TV para voltar a ouvir.' : 'TV desligada só para você. Clique em TV para voltar a assistir.');
};

function renderTv() {
  const t = tvDaqui();
  const video = t?.fila[0];
  atualizarTelas();
  if (!temTvAqui()) { tvAberta = false; tvMini = prefs.get('tvMini', true); }
  const visivel = temTvAqui() && (tvAberta || (!!video && tvFechadaEm !== `${zonaAtual}/${video.k}`));
  // Sai da tela cheia antes de sumir, para não prender o mouse.
  const cheia = emTelaCheia($('tvPainel')) && visivel && !!video;
  if (!cheia && emTelaCheia($('tvPainel'))) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else { falsaCheia = null; $('tvPainel').classList.remove('falsa-cheia'); }
  }
  $('tvPainel').hidden = !visivel;
  marcar($('tvPainel'), 'cheia', cheia);
  $('tvCheia').title = cheia ? 'Sair da tela cheia' : 'Tela cheia, só para você';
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
  // O iframe não sai do lugar (senão o vídeo recomeça): só o CSS muda.
  const mini = tvMini && !!video && !cheia;
  marcar($('tvPainel'), 'mini', mini);
  $('tvMinimizar').hidden = !video;
  $('tvMinimizar').textContent = mini ? '▴' : '–';
  $('tvMinimizar').title = mini ? (zonaAtual === 'jogos' ? 'Abrir a jukebox e a fila' : 'Abrir a TV e a fila') : 'Minimizar';
  if (!visivel) return;

  $('tvTitulo').textContent = video ? video.titulo : zonaAtual === 'jogos' ? 'Jukebox' : `TV: ${nomeComodo(zonaAtual)}`;
  if (video) {
    $('tvTocar').title = t.tocando ? 'Pausar' : 'Continuar';
    $('tvTocar').innerHTML = `<svg viewBox="0 0 24 24"><path d="${t.tocando ? 'M6 4h4v16H6z M14 4h4v16h-4z' : 'M7 4v16l13-8z'}" /></svg><span>${$('tvTocar').title}</span>`;
    const quem = video.quem === chamada.conexao.eu ? 'você' : chamada.conexao.membros.get(video.quem)?.nome || 'alguém que se mudou';
    $('tvSub').textContent = `Posto por ${quem}` + (t.fila.length > 1 ? ` · mais ${t.fila.length - 1} na fila` : '');
    $('tvPular').disabled = t.fila.length < 2;
    $('tvVolume').value = prefs.get('tvVolume', 35);
  }
  const c = chamada.conexao;
  // A fila inteira, com quem pôs cada vídeo: todo mundo que está no cômodo vê a mesma lista.
  const linha = (v, i) => {
    const dono = c.membros.get(v.quem);
    const nome = v.quem === c.eu ? 'você' : dono?.nome || 'alguém que se mudou';
    return h('div', { class: 'tv-item' + (i ? '' : ' atual') },
      h('span', { class: 'tv-ordem' }, i || '▶'),
      h('img', { src: miniatura(v.id).src, alt: '' }),
      h('div', { class: 'tv-texto' },
        h('b', { title: v.titulo }, v.titulo),
        h('small', {}, 'Posto por ', h('span', { style: dono ? `color:${c.corDe(v.quem) || ''}` : null }, nome))),
      i ? h('button', { class: 'x', title: 'Tirar da fila', onclick: () => c.enviar({ type: 'tv', acao: 'tirar', k: v.k }) }, '×') : null);
  };
  const proximos = t?.fila.slice(1) || [];
  const rolagem = $('tvFila').scrollTop;
  $('tvFila').hidden = !video;
  $('tvFila').replaceChildren(...(video ? [
    h('h3', {}, 'Tocando agora'), linha(video, 0),
    h('h3', {}, `A seguir: ${proximos.length}`),
    ...(proximos.length ? proximos.map((v, i) => linha(v, i + 1)) : [h('p', { class: 'dica' }, 'Nada na fila. Cole um link acima.')]),
  ] : []));
  $('tvFila').scrollTop = rolagem;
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
  // No celular o vídeo também para sozinho (tela apagada, outro app): não pausa a TV de todo mundo.
  if (NO_NAVEGADOR && (ev === 'pausou' || ev === 'tocou')) return;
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
function miniatura(id) {
  if (!miniaturas.has(id)) miniaturas.set(id, Object.assign(new Image(), { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }));
  return miniaturas.get(id);
}
function atualizarTelas() {
  const c = conexaoAtiva();
  mundo.telas.clear();
  mundo.tocando = new Set([...(c?.tvs || [])].filter(([, t]) => t.tocando).map(([z]) => z));
  for (const [z, t] of c?.tvs || []) {
    mundo.telas.set(z, miniatura(t.fila[0].id));
  }
}

// ── Decorar o quarto ─────────────────────────────────────────────────────────
// item: o que está na mão (do catálogo, ou arrastado: "volta" é de onde saiu).
// sel: o móvel do quarto que está selecionado, com os botões Girar e Excluir em cima.
let decoracao = null; // { conexao, n, decor, item, volta, sel, antes: [], aba, cor }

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
  comecarDecoracao({ conexao: c, z: 'q' + q.n, n: q.n, max: Casa.MAX_ITENS, decor: structuredClone(q.decor || Casa.decorPadrao(q.n)) }, 'Decorar meu quarto');
}

// Sala, reuniões, jogos e cinema: só quem administra a casa.
function arrumarComodo() {
  const c = conexaoAtiva();
  const k = mundo.planta.porId.get(zonaAtual);
  if (!emCasa() || !Casa.ARRUMAVEIS.includes(zonaAtual)) return;
  const itens = mundo.planta.itens.filter((i) => i.comum === k.id).map(({ comum, ...i }) => ({ ...i, x: i.x - k.x, y: Casa.MOVEIS[i.t].onde === 'parede' ? -1 : i.y - k.y }));
  comecarDecoracao({ conexao: c, z: k.id, comum: true, w: k.w, max: Casa.MAX_COMUM, decor: { itens } }, `Arrumar: ${k.nome}`);
}
$('btnArrumar').onclick = () => { $('btnArrumar').blur(); arrumarComodo(); };

function comecarDecoracao(dados, titulo) {
  const c = dados.conexao;
  decoracao = { ...dados, item: null, volta: null, sel: null, antes: [], aba: 'chao', cor: 0 };
  mundo.edicao = { z: dados.z, fantasma: null, pan: 0 };
  mundo.andarCamera((mundo.pessoas.get(mundo.eu)?.px + 0.5 - mundo.planta.porId.get(dados.z).x - mundo.planta.porId.get(dados.z).w / 2) * 32 || 0); // cômodo largo: começa por onde estou
  $('decTitulo').textContent = titulo;
  $('decSuperficies').hidden = !!dados.comum;
  mundo.rota = [];
  $('decorar').hidden = false;
  aoMudarQuartos(c);
  renderDecoracao();
  renderTopo();
}

const cabeAqui = (itens, novo) => (decoracao.comum
  ? Casa.cabeComum(mundo.planta.porId.get(decoracao.z), itens, novo)
  : Casa.cabe(decoracao.n, itens, novo));

// O que dá para colocar: os móveis de quarto e, no cômodo comum, também os que são de lá.
function catalogo() {
  const { comum, z, decor } = decoracao;
  const deLa = new Set(comum ? Casa.padraoComum(mundo.planta.porId.get(z)).map((i) => i.t) : []);
  const jaTem = new Set(decor.itens.map((i) => i.t));
  const lista = Object.entries(Casa.MOVEIS);
  return [...lista.filter(([t, m]) => !m.q && deLa.has(t) && (t === 'escritorio' || !jaTem.has(t))), ...lista.filter(([, m]) => m.q)];
}

function fecharDecoracao() {
  const c = decoracao?.conexao;
  decoracao = null;
  mundo.edicao = null;
  cursorDecorar();
  $('decorar').hidden = $('decBarra').hidden = true;
  if (c && c === conexaoAtiva()) aoMudarQuartos(c);
  renderTopo();
}

function descartarDecoracao() {
  const mudou = decoracao.mudou;
  fecharDecoracao();
  if (mudou) toast('Decoração fechada sem salvar.');
}

function mudarDecor(dados, lembrar = true) {
  if (lembrar) decoracao.antes.push(structuredClone(decoracao.decor));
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
  if (!decoracao.comum) {
    opcoes($('decParede'), Casa.PAREDES, decor.parede);
    opcoes($('decPiso'), Casa.PISOS, decor.piso);
    cores($('decCorParede'), Casa.CORES, decor.cor, (i) => mudarDecor({ cor: i }));
  }
  cores($('decCorItem'), Casa.CORES, cor, (i) => {
    decoracao.cor = i;
    if (decoracao.item) decoracao.item.c = i;
    if (decoracao.sel && Casa.MOVEIS[decoracao.sel.t].tinta) return trocarItem(decoracao.sel, { ...decoracao.sel, c: i });
    renderDecoracao();
  });
  for (const b of document.querySelectorAll('[data-dec]')) marcar(b, 'ativa', b.dataset.dec === aba);
  $('decSuperficies').hidden = !!decoracao.comum || (noCelular() && aba !== 'parede'); // no celular o espaço é da lista de móveis
  const rolagem = $('decItens').scrollTop;
  $('decItens').replaceChildren(...catalogo().filter(([, m]) => (m.onde || 'chao') === aba).map(([t, m]) =>
    h('button', { class: 'dec-item' + (item?.t === t ? ' sel' : ''), title: m.nome, onclick: () => (decoracao.item?.t === t ? soltarItem() : pegarItem({ t, g: 0, c: cor })) },
      Pixel.amostra(t, 0, m.tinta ? cor : 0), h('span', {}, m.nome))));
  $('decItens').scrollTop = rolagem;
  $('decDesfazer').disabled = !decoracao.antes.length;
  $('decDica').textContent = noCelular() ? (item ? 'Toque no cômodo para colocar. Toque de novo no móvel da lista para desistir.' : `Toque em um móvel para girar, duplicar ou excluir. Arraste para mover.${mundo.folgaDaCamera() ? ' Arraste o chão para ver o resto.' : ''} ${decor.itens.length} de ${decoracao.max}.`) : item
    ? `Clique no cômodo para colocar.${Casa.MOVEIS[item.t].giros ? ' R gira.' : ''} Esc cancela.`
    : `Arraste para mover. Com um móvel selecionado: setas ajustam, R gira, Ctrl+D duplica e Del exclui. ${decor.itens.length} de ${decoracao.max}.`;
  const { sel } = decoracao;
  mundo.edicao.sel = sel;
  $('decBarra').hidden = !sel;
  if (sel) {
    const gira = Casa.MOVEIS[sel.t].giros;
    $('decGirar').disabled = !gira;
    $('decGirar').title = gira ? 'Girar (R)' : Casa.MOVEIS[sel.t].onde === 'parede' ? 'Itens de parede não giram' : 'Este item é igual de todos os lados';
  }
}

function selecionar(i) {
  decoracao.sel = i;
  if (i && Casa.MOVEIS[i.t].tinta) decoracao.cor = i.c || 0;
  renderDecoracao();
}

// Os botões acompanham o móvel na tela (chamado a cada quadro do mapa).
function posicionarBarra() {
  const i = decoracao?.sel;
  if (!i || !mundo.cam) return;
  const k = mundo.planta.porId.get(decoracao.z);
  const m = Casa.MOVEIS[i.t];
  const s = Pixel.itens[m.giros ? `${i.t}_${i.g || 0}` : i.t];
  const b = Casa.base(i.t, i.g);
  const topo = (k.y + Math.max(0, i.y)) * 32 + (m.onde === 'tapete' ? 0 : s.oy);
  const r = $('mundo').getBoundingClientRect();
  const e = (mundo.escala() * r.width) / $('mundo').width;
  const barra = $('decBarra');
  const x = r.left + ((k.x + i.x + b.w / 2) * 32 - mundo.cam.ox) * e - barra.offsetWidth / 2;
  const y = r.top + (topo - mundo.cam.oy) * e - barra.offsetHeight - 8;
  barra.style.left = Math.round(Math.max(r.left + 8, Math.min(r.right - barra.offsetWidth - 8, x))) + 'px';
  barra.style.top = Math.round(Math.max(r.top + 64, y)) + 'px';
}

function trocarItem(velho, novo) {
  decoracao.sel = novo;
  mudarDecor({ itens: decoracao.decor.itens.map((i) => (i === velho ? novo : i)) });
}

function pegarItem(item) {
  if (decoracao.volta) devolverItem();
  decoracao.item = item;
  decoracao.sel = null;
  mundo.edicao.fantasma = null;
  renderDecoracao();
}
function soltarItem() {
  if (decoracao?.item) pegarItem(null);
}
// Arrasto cancelado: o móvel volta para onde estava.
function devolverItem() {
  const { volta } = decoracao;
  Object.assign(decoracao, { volta: null, item: null });
  mundo.edicao.fantasma = null;
  decoracao.sel = volta;
  decoracao.antes.pop();
  mudarDecor({ itens: [...decoracao.decor.itens, volta] }, false);
}
// Girar roda o móvel no próprio eixo. A base muda de formato, então ele vai para a vaga mais
// perto de onde estava, de preferência com as costas na parede se já estava encostado em uma.
function girarItem(passo = 1) {
  const { item, sel, decor } = decoracao;
  const vira = (i, n) => ({ ...i, g: ((i.g || 0) + n) % 4 });
  if (item) {
    if (!Casa.MOVEIS[item.t].giros) return;
    const antes = Casa.base(item.t, item.g);
    Object.assign(item, vira(item, passo));
    const b = Casa.base(item.t, item.g);
    if (decoracao.volta) { // continua preso pelo mesmo pedaço
      const { pega } = decoracao;
      decoracao.pega = { x: Math.floor(((pega.x + 0.5) / antes.w) * b.w), y: pega.y < 0 ? pega.y : Math.floor(((pega.y + 0.5) / antes.h) * b.h) };
    }
    return moverFantasma();
  }
  if (!sel) return;
  if (!Casa.MOVEIS[sel.t].giros) return toast($('decGirar').title + '.');
  const outros = decor.itens.filter((i) => i !== sel);
  const k = mundo.planta.porId.get(decoracao.z);
  const era = Casa.base(sel.t, sel.g);
  // Girando várias vezes seguidas, o eixo é sempre o mesmo: a volta inteira termina onde começou.
  const eixo = decoracao.eixo?.i === sel ? decoracao.eixo : { x: sel.x + era.w / 2, y: sel.y + era.h / 2 };
  const costas = (i) => { const b = Casa.base(i.t, i.g); return [i.y === 0, i.x + b.w === k.w, i.y + b.h === k.h, i.x === 0][i.g || 0]; };
  const encostado = ENCOSTAM.has(sel.t) && (sel.x === 0 || sel.y === 0 || sel.x + era.w === k.w || sel.y + era.h === k.h);
  for (const n of passo === 1 ? [1, 2, 3] : [3, 2, 1]) {
    const novo = vira(sel, n);
    const b = Casa.base(novo.t, novo.g);
    const vaga = vagaPerto(outros, novo, eixo.x - b.w / 2, eixo.y - b.h / 2, 2.6, (i) => (encostado && costas(i) ? -1.6 : 0));
    if (vaga) { decoracao.eixo = { ...eixo, i: vaga }; return trocarItem(sel, vaga); }
  }
  toast('Não há espaço para girar aqui. Arraste o móvel para um lugar mais livre.');
}

// O lugar livre mais perto de (x, y), até a distância longe. gosto: desconto para lugares melhores.
function vagaPerto(itens, novo, x, y, longe, gosto = () => 0) {
  let melhor = null;
  for (let dy = Math.floor(y - longe); dy <= y + longe; dy++) {
    for (let dx = Math.floor(x - longe); dx <= x + longe; dx++) {
      const i = { ...novo, x: dx, y: dy };
      const d = Math.hypot(dx - x, dy - y);
      if (d > longe) continue;
      const nota = d + gosto(i);
      if ((!melhor || nota < melhor.nota - 1e-6) && cabeAqui(itens, i)) melhor = { i, nota };
    }
  }
  return melhor?.i || null;
}

// Copia o móvel selecionado para a vaga mais perto, de preferência do lado direito. A cópia fica
// selecionada, então repetir vai enfileirando.
function duplicarItem() {
  const { sel, decor } = decoracao;
  if (!sel) return;
  const m = Casa.MOVEIS[sel.t];
  if (decor.itens.length >= decoracao.max) return toast('O cômodo já está cheio.');
  if (!m.q && sel.t !== 'escritorio') return toast('Desse só pode ter um no cômodo.');
  const b = Casa.base(sel.t, sel.g);
  const x = sel.x + b.w;
  const vaga = vagaPerto(decor.itens, sel, x, sel.y, 16, (n) => (n.y === sel.y && n.x >= x ? -1 : 0));
  if (!vaga) return toast('Não há mais espaço para outro igual.');
  decoracao.sel = vaga;
  mudarDecor({ itens: [...decor.itens, vaga] });
}

// Setas: empurram o móvel selecionado, um ladrilho por vez.
function empurrarItem(d) {
  if (!decoracao?.sel) return !!decoracao?.item;
  const { sel, decor } = decoracao;
  const parede = Casa.MOVEIS[sel.t].onde === 'parede';
  const passo = parede && decoracao.comum ? 0.5 : 1;
  const novo = { ...sel, x: sel.x + [0, -passo, 0, passo][d], y: sel.y + (parede ? 0 : [1, 0, -1, 0][d]) };
  if ((novo.x !== sel.x || novo.y !== sel.y) && cabeAqui(decor.itens.filter((i) => i !== sel), novo)) trocarItem(sel, novo);
  return true;
}

// A mãozinha mostra o que dá para pegar.
function cursorDecorar() {
  const t = mundo.mouse;
  $('mundo').style.cursor = !decoracao ? '' : decoracao.item ? 'grabbing' : t && moveisEm(t) ? 'grab' : '';
}
function excluirItem() {
  if (decoracao.item) {
    if (decoracao.volta) { decoracao.volta = null; decoracao.item = null; mundo.edicao.fantasma = null; return renderDecoracao(); }
    return soltarItem();
  }
  const { sel, decor } = decoracao;
  if (!sel) return;
  decoracao.sel = null;
  mudarDecor({ itens: decor.itens.filter((i) => i !== sel) });
}
function desfazerDecor() {
  if (decoracao.volta) devolverItem();
  const antes = decoracao.antes.pop();
  if (!antes) return;
  Object.assign(decoracao, { sel: null, item: null });
  mundo.edicao.fantasma = null;
  mudarDecor(antes, false);
}

// Ladrilho do mapa -> posição dentro do meu quarto (parede = linha -1).
function localNoQuarto(t, item) {
  const k = mundo.planta.porId.get(decoracao.z);
  const parede = item && Casa.MOVEIS[item.t].onde === 'parede';
  // No cômodo comum, o que é de parede anda de meio em meio ladrilho, para dar para centralizar.
  return { x: parede && decoracao.comum ? Math.floor((t.fx - k.x) * 2) / 2 : t.x - k.x, y: parede ? -1 : t.y - k.y };
}

function moverFantasma() {
  if (!decoracao?.item || !mundo.mouse) { if (mundo?.edicao) mundo.edicao.fantasma = null; return; }
  mundo.edicao.fantasma = lugarDoItem(mundo.mouse);
}

// Onde o que está na mão vai cair: embaixo do mouse, sem atravessar as paredes. Se ali não
// couber, a vaga colada; sem vaga nenhuma, fica vermelho. null = o mouse saiu do cômodo.
function lugarDoItem(t) {
  const { item, decor } = decoracao;
  const k = mundo.planta.porId.get(decoracao.z);
  if (t.fx < k.x - 1.5 || t.fx > k.x + k.w + 1.5 || t.fy < k.y - 2.5 || t.fy > k.y + k.h + 1) return null;
  const parede = Casa.MOVEIS[item.t].onde === 'parede';
  const novo = { t: item.t, g: item.g, c: item.c, ...localNoQuarto(t, item) };
  const b = Casa.base(novo.t, novo.g);
  if (decoracao.volta) ajustarPega(novo);
  else { // móvel novo: o mouse segura pelo meio
    novo.x -= Math.floor((b.w - 1) / 2);
    if (!parede) novo.y -= Math.floor((b.h - 1) / 2);
  }
  novo.x = Math.max(0, Math.min(k.w - b.w, novo.x));
  if (!parede) novo.y = Math.max(0, Math.min(k.h - b.h, novo.y));
  if (decor.itens.length >= decoracao.max) return { ...novo, ok: false };
  if (cabeAqui(decor.itens, novo)) return { ...novo, ok: true };
  const vaga = parede ? null : vagaPerto(decor.itens, novo, novo.x, novo.y, 1.5);
  return vaga ? { ...vaga, ok: true } : { ...novo, ok: false };
}

// Arrastando, o móvel continua preso pelo ponto em que foi pego.
function ajustarPega(novo) {
  if (!decoracao.volta) return;
  novo.x -= decoracao.pega.x;
  if (Casa.MOVEIS[novo.t].onde !== 'parede') novo.y -= decoracao.pega.y;
}

// O móvel embaixo do mouse. Vale clicar em qualquer parte do desenho; se não acertar nenhum,
// vale o ladrilho (móvel antes de tapete).
function moveisEm(t) {
  const { decor, z } = decoracao;
  const k = mundo.planta.porId.get(z);
  const i = mundo.itemEm(t);
  const igual = i && decor.itens.find((d) => d.t === i.t && d.x === i.x - k.x && (Casa.MOVEIS[d.t].onde === 'parede' || d.y === i.y - k.y));
  if (igual && Casa.MOVEIS[igual.t].onde !== 'tapete') return igual;
  const p = localNoQuarto(t);
  const achados = decor.itens.filter((d) => {
    const b = Casa.base(d.t, d.g);
    return Casa.MOVEIS[d.t].onde !== 'parede' && p.x >= d.x && p.x < d.x + b.w && p.y >= d.y && p.y < d.y + b.h;
  });
  return achados.filter((d) => Casa.MOVEIS[d.t].onde !== 'tapete').pop() || igual || achados.pop() || null;
}

function aoDecorar(t) {
  const { item, decor } = decoracao;
  if (item) {
    if (decor.itens.length >= decoracao.max) return toast('O cômodo já está cheio.');
    const lugar = lugarDoItem(t);
    if (!lugar) return;
    const { ok, ...novo } = lugar;
    if (!ok) return toast('Não cabe aí. A frente da porta precisa ficar livre.');
    const lembrar = !decoracao.volta;
    Object.assign(decoracao, { item: null, volta: null, sel: novo });
    mundo.edicao.fantasma = null;
    return mudarDecor({ itens: [...decor.itens, novo] }, lembrar);
  }
  const alvo = moveisEm(t);
  selecionar(alvo || null);
  decoracao.arrasto = alvo ? { alvo, ...t } : null;
}

// Segurou e puxou: o móvel selecionado sai do lugar e acompanha o mouse até soltar.
function arrastarItem() {
  const a = decoracao?.arrasto;
  const t = mundo.mouse;
  if (!a || !t || (t.x === a.x && t.y === a.y && Math.abs(t.fx - a.fx) < 0.4)) return;
  const { alvo } = a;
  const p = localNoQuarto(a, alvo);
  Object.assign(decoracao, {
    arrasto: null, sel: null, volta: alvo, item: { t: alvo.t, g: alvo.g || 0, c: alvo.c || 0 }, pega: { x: p.x - alvo.x, y: p.y - alvo.y },
  });
  mudarDecor({ itens: decoracao.decor.itens.filter((i) => i !== alvo) });
  moverFantasma();
}
window.addEventListener('mouseup', (e) => { if (e.button === 0) soltarArrasto(); });
function soltarArrasto() {
  if (!decoracao) return;
  decoracao.arrasto = null;
  if (!decoracao.volta) return;
  if (mundo.mouse) aoDecorar(mundo.mouse);
  if (decoracao.volta) devolverItem(); // não coube, ou soltou fora do quarto
}

$('decParede').onchange = () => mudarDecor({ parede: $('decParede').value });
$('decPiso').onchange = () => mudarDecor({ piso: $('decPiso').value });
for (const b of document.querySelectorAll('[data-dec]')) b.onclick = () => { decoracao.aba = b.dataset.dec; renderDecoracao(); };
$('decFechar').onclick = descartarDecoracao;
$('decGirar').onclick = () => { $('decGirar').blur(); girarItem(); };
$('decDuplicar').onclick = () => { $('decDuplicar').blur(); duplicarItem(); };
$('decExcluir').onclick = () => { $('decExcluir').blur(); excluirItem(); };
$('decDesfazer').onclick = desfazerDecor;
$('decPadrao').onclick = () => { decoracao.item = decoracao.sel = null; mudarDecor(decoracao.comum ? { itens: Casa.padraoComum(mundo.planta.porId.get(decoracao.z)) } : Casa.decorPadrao(decoracao.n)); };
$('decSalvar').onclick = () => {
  const { conexao, decor, comum, z, w } = decoracao;
  if (comum) {
    const texto = (itens) => JSON.stringify(itens.map((i) => [i.t, i.x, i.y, i.g || 0, i.c || 0]).sort());
    const padrao = texto(decor.itens) === texto(Casa.padraoComum(mundo.planta.porId.get(z)));
    conexao.enviar({ type: 'comodo-decorar', zona: z, itens: padrao ? null : decor.itens });
    conexao.comuns = { ...conexao.comuns, [z]: padrao ? undefined : { w, itens: decor.itens } };
    fecharDecoracao();
    return toast('Cômodo arrumado para todo mundo.');
  }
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

const NOMES_PET = ['Nenhum', 'Cachorro', 'Gato', 'Coelho', 'Capivara', 'Pato', 'Tartaruga'];

function abrirAvatar() {
  const c = conexaoAtiva();
  const eu = c?.membros.get(c.eu);
  if (!eu) return;
  visual = { ...Casa.limparAvatar(avatarDe(eu)) };
  $('avNome').value = eu.nome;
  ladoPrevia = 0;
  $('modalAvatar').hidden = false;
  renderVisual();
  $('avOpcoes').scrollTop = 0;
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
  desenharPrevia();
  const rolagem = $('avOpcoes').scrollTop;
  if (abaVisual === 'pet') {
    const natural = [0, 14, 15, 11, 12, 2, 3]; // cor de fábrica de cada bicho
    $('avOpcoes').replaceChildren(
      h('div', { class: 'av-grupo' }, h('span', { class: 'rotulo' }, 'Seu bicho'), h('div', { class: 'ms-tipos gl-itens' }, NOMES_PET.map((nome, i) => h('button', {
        class: 'dec-item' + (visual.pet === i ? ' sel' : ''), onclick: () => { visual.pet = i; visual.corPet = natural[i]; renderVisual(); },
      }, i ? Pixel.peca(`pet_${Casa.AVATAR.pet[i]}0_0`, visual.pet === i ? visual.corPet : natural[i]) : Pixel.tela(16, 16), h('span', {}, nome))))),
      visual.pet ? cor('corPet', 'Cor do bicho') : h('p', { class: 'av-nota' }, 'Escolha um bicho para seguir você pela casa.'),
    );
    return;
  }
  $('avOpcoes').replaceChildren(...(abaVisual === 'rosto' ? [
    estilo('cabelo', 'Cabelo'), cor('corCabelo', 'Cor do cabelo'), cor('pele', 'Pele'),
    estilo('acessorio', 'Acessório'), cor('extra', 'Cor do acessório, boné ou touca'),
  ] : [
    estilo('roupa', 'Parte de cima'), cor('blusa', 'Cor de cima'),
    pecaUnica ? h('p', { class: 'av-nota' }, 'Vestido e jardineira já vestem a parte de baixo.') : estilo('baixo', 'Parte de baixo'),
    Casa.AVATAR.roupa[visual.roupa] === 'vestido' ? '' : cor('calca', 'Cor de baixo'), cor('sapato', 'Tênis'),
  ]));
  $('avOpcoes').scrollTop = rolagem;
}
for (const b of document.querySelectorAll('[data-visual]')) b.onclick = () => { abaVisual = b.dataset.visual; renderVisual(); $('avOpcoes').scrollTop = 0; };
$('avSorte').onclick = () => {
  for (const [k, lista] of Object.entries(Casa.AVATAR)) if (k !== 'pet' && k !== 'corPet') visual[k] = Math.floor(Math.random() * lista.length);
  renderVisual();
};
$('avCancelar').onclick = () => { $('modalAvatar').hidden = true; };
$('avSalvar').onclick = () => {
  const c = conexaoAtiva();
  const nome = $('avNome').value.trim();
  if (!nome) return toast('Escolha um apelido.');
  c?.enviar({ type: 'avatar', avatar: visual });
  if (nome !== c?.membros.get(c.eu)?.nome) {
    c?.enviar({ type: 'apelido', nome });
    prefs.set('apelido', nome);
  }
  $('modalAvatar').hidden = true;
};

function desenharBoneco(cv, av, d, pose) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 48, 60);
  g.drawImage(Pixel.pessoa(av), (d * 5 + pose) * 48, 0, 48, 60, 0, 0, 48, 60);
}

// O boneco do editor fica parado; quem gira é a pessoa: botões, setas ou arrastando.
let ladoPrevia = 0; // 0 frente, 1 esquerda, 2 costas, 3 direita
function desenharPrevia() {
  desenharBoneco($('avPrevia'), visual, ladoPrevia, 0);
  $('avLado').textContent = ['Frente', 'Lado', 'Costas', 'Lado'][ladoPrevia];
}
function girarPrevia(passo) {
  ladoPrevia = (ladoPrevia + passo + 4) % 4;
  desenharPrevia();
}
$('avEsq').onclick = () => girarPrevia(1);
$('avDir').onclick = () => girarPrevia(-1);
$('avPrevia').onpointerdown = (e) => {
  let x = e.clientX;
  $('avPrevia').setPointerCapture(e.pointerId);
  $('avPrevia').onpointermove = (m) => {
    if (Math.abs(m.clientX - x) < 36) return;
    girarPrevia(m.clientX < x ? 1 : -1);
    x = m.clientX;
  };
};
$('avPrevia').onpointerup = $('avPrevia').onpointercancel = () => { $('avPrevia').onpointermove = null; };
window.addEventListener('keydown', (e) => {
  if ($('modalAvatar').hidden || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  girarPrevia(e.key === 'ArrowLeft' ? 1 : -1);
});

// ── Mesa gamer ───────────────────────────────────────────────────────────────
let setup = null; // { n, mesa, aba, costas }
const NOMES_MESA = {
  tampo: ['Simples', 'Com gavetas', 'Gamer', 'Vidro'],
  gabinete: ['Torre', 'Lateral de vidro', 'Cubo compacto', 'Aquário com watercooler'],
  enfeite: ['Nada', 'Boneco de herói', 'Plantinha', 'Troféu', 'Pato de borracha', 'Gato preto'],
  monitor: ['Um monitor', 'Dois monitores', 'Ultrawide', 'Tubo'],
  jogo: ['Tiro', 'Corrida', 'Futebol', 'Blocos', 'Nave', 'Planilha'],
  cadeira: ['Gamer', 'Escritório', 'Trono', 'Poltrona', 'Madeira'],
};

function abrirMesa() {
  const q = meuQuarto(conexaoAtiva());
  if (!q) return;
  setup = { n: q.n, mesa: Casa.limparMesa(q.n, q.mesa), aba: 'pc', costas: false };
  $('modalMesa').hidden = false;
  renderMesa();
  $('msOpcoes').scrollTop = 0;
  const animar = () => {
    if ($('modalMesa').hidden) return;
    desenharSetup();
    requestAnimationFrame(animar);
  };
  animar();
}

// A prévia mostra o conjunto como fica na lan house, com o seu boneco jogando.
function desenharSetup() {
  const { mesa, costas, n } = setup;
  const g = $('msPrevia').getContext('2d');
  const agora = performance.now();
  g.clearRect(0, 0, 80, 112);
  const y = costas ? 74 : 44;
  const cy = y + (costas ? -32 : 32);
  const t = Casa.MESA.cadeira[mesa.cadeira];
  const cadeira = () => {
    const s = Pixel.itens[`${t}_${costas ? 0 : 2}`];
    g.drawImage(Pixel.folha(Casa.MOVEIS[t].tinta ? mesa.corCadeira : 0), s.x, s.y, s.w, s.h, 8 + s.ox, cy + s.oy, s.w, s.h);
  };
  const boneco = () => {
    const [cw, ch, pe] = Pixel.gente.cel;
    const c = conexaoAtiva();
    const eu = c?.membros.get(c.eu);
    if (eu) g.drawImage(Pixel.pessoa(avatarDe(eu)), ((costas ? 0 : 2) * 5 + 3) * cw, 0, cw, ch - pe + 4, 24 - cw / 2, cy + 16 - ch + pe, cw, ch - pe + 4);
  };
  if (costas) { cadeira(); boneco(); }
  Pixel.mesa(g, mesa, costas, 8, y, agora, n);
  if (!costas) { boneco(); cadeira(); }
}

function renderMesa() {
  const { mesa, aba } = setup;
  const por = (k, v) => { mesa[k] = v; renderMesa(); };
  const tipo = (k, titulo, figura) => h('div', { class: 'av-grupo' }, h('span', { class: 'rotulo' }, titulo),
    h('div', { class: 'ms-tipos' }, NOMES_MESA[k].map((nome, i) => h('button', { class: 'dec-item' + (mesa[k] === i ? ' sel' : ''), title: nome, onclick: () => por(k, i) }, figura(i), h('span', {}, nome)))));
  const cor = (k, titulo) => {
    const el = h('div', { class: 'cores' });
    const lista = Casa.MESA[k].map((c) => (c === 'arco' ? 'linear-gradient(135deg, #d9534a, #e8bd45, #5da862, #4a7fd0, #8a62c4)' : c));
    cores(el, lista, mesa[k], (i) => por(k, i));
    if (k === 'rgb') el.lastElementChild.title = 'Arco-íris: vai mudando de cor';
    return h('div', { class: 'av-grupo' }, h('span', { class: 'rotulo' }, titulo), el);
  };
  const miniJogo = (i) => {
    const k = Pixel.tela(40, 20);
    Pixel.jogo(k.getContext('2d'), i, 0, 0, 40, 20, 5200);
    return k;
  };
  const paineis = {
    pc: () => [
      tipo('gabinete', 'Gabinete', (i) => Pixel.peca(`lan_gab${i}_f`, mesa.corPC)), cor('corPC', 'Cor do gabinete'), cor('rgb', 'Luz RGB'),
      tipo('enfeite', 'Em cima do gabinete', (i) => (i ? Pixel.peca(`lan_enf${i}_f`, 0) : Pixel.tela(16, 16))),
    ],
    monitor: () => [
      tipo('monitor', 'Monitor', (i) => Pixel.peca(`lan_mon${i}_f`, mesa.corMonitor)), cor('corMonitor', 'Cor do monitor'),
      tipo('jogo', 'O que está jogando', miniJogo), cor('corPad', 'Cor do mousepad'),
    ],
    mesa: () => [
      tipo('tampo', 'Mesa', (i) => Pixel.peca(`lan_tampo${i}_f`, mesa.corMesa)), cor('corMesa', 'Cor da mesa'),
      tipo('cadeira', 'Cadeira', (i) => { const t = Casa.MESA.cadeira[i]; return Pixel.amostra(t, 0, Casa.MOVEIS[t].tinta ? mesa.corCadeira : 0); }),
      Casa.MOVEIS[Casa.MESA.cadeira[mesa.cadeira]].tinta ? cor('corCadeira', 'Cor da cadeira') : h('p', { class: 'av-nota' }, 'A cadeira de madeira não muda de cor.'),
    ],
  };
  for (const b of document.querySelectorAll('[data-setup]')) marcar(b, 'ativa', b.dataset.setup === aba);
  $('msLado').textContent = setup.costas ? 'Visto por trás' : 'Visto pela frente';
  const rolagem = $('msOpcoes').scrollTop;
  $('msOpcoes').replaceChildren(...paineis[aba]());
  $('msOpcoes').scrollTop = rolagem;
}
for (const b of document.querySelectorAll('[data-setup]')) b.onclick = () => { setup.aba = b.dataset.setup; renderMesa(); $('msOpcoes').scrollTop = 0; };
$('msVirar').onclick = () => { setup.costas = !setup.costas; renderMesa(); };
$('msSorte').onclick = () => {
  for (const [k, lista] of Object.entries(Casa.MESA)) setup.mesa[k] = Math.floor(Math.random() * lista.length);
  renderMesa();
};
$('msCancelar').onclick = () => { $('modalMesa').hidden = true; };
$('msSalvar').onclick = () => {
  conexaoAtiva()?.enviar({ type: 'mesa-montar', mesa: setup.mesa });
  $('modalMesa').hidden = true;
  toast('Setup salvo. Sua mesa fica na sala de jogos.');
};

// O boneco da portaria acena de vez em quando.
function animarPrevias() {
  let t = 0;
  setInterval(() => {
    t++;
    const c = conexaoAtiva();
    const eu = c?.membros.get(c.eu);
    if (!$('portaria').hidden && eu) desenharBoneco($('portariaAvatar'), avatarDe(eu), 0, Math.floor(t / 2) % 12 < 4 ? 4 * (t % 2) : 0);
  }, 160);
}

// Depois de um clique na barra, Enter e espaço voltam a valer para o mapa, não para o botão.
$('dock').addEventListener('click', (e) => { if (e.detail) e.target.closest('button')?.blur(); });
