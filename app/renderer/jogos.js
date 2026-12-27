// O que dá para fazer com os móveis da casa: geladeira, sinuca e violão. E o mini-mapa.
'use strict';

// ── Geladeira ────────────────────────────────────────────────────────────────

const minhaMao = () => { const c = conexaoAtiva(); return c?.membros.get(c.eu)?.mao || null; };

// O balcão do bar abre a mesma janela, com o cardápio dele.
function abrirGeladeira(bar = false) {
  const mao = minhaMao();
  $('glTitulo').textContent = bar ? 'O que vai ser hoje?' : 'O que vai querer?';
  const cardapio = Casa.COMIDAS.map((k, i) => [k, i]).filter(([k]) => (bar ? k.bar : k.bar !== 1));
  if (bar) cardapio.sort(([a], [b]) => a.bar - b.bar);
  $('glItens').replaceChildren(...cardapio.map(([k, i]) => h('button', {
    class: 'dec-item' + (mao?.i === i ? ' sel' : ''),
    onclick: () => {
      conexaoAtiva().enviar({ type: 'pegar', i });
      $('modalGeladeira').hidden = true;
      toast(`${bar ? 'Saindo' : 'Você pegou'}: ${k.nome}. ${noCelular() ? 'Use o botão na tela' : 'Aperte Q'} para ${k.come ? 'dar uma mordida' : 'dar um gole'}.`, 4000);
    },
  }, Pixel.peca('mao_' + k.t, 0), h('span', {}, k.nome))));
  $('glGuardar').hidden = !mao;
  $('modalGeladeira').hidden = false;
}
$('glFechar').onclick = () => { $('modalGeladeira').hidden = true; };
$('glGuardar').onclick = () => { conexaoAtiva().enviar({ type: 'pegar', i: null }); $('modalGeladeira').hidden = true; };

let ultimoGole = 0;
function darGole() {
  if (!minhaMao() || performance.now() - ultimoGole < 600) return;
  ultimoGole = performance.now();
  conexaoAtiva().enviar({ type: 'gole' });
}

// ── Som ──────────────────────────────────────────────────────────────────────
// Sai pelo mixer da chamada: respeita "desativar áudio" e a saída escolhida.

const cordasProntas = new Map(); // nota MIDI -> AudioBuffer
function somDaCorda(ctx, midi) {
  if (!cordasProntas.has(midi)) { // corda dedilhada (Karplus-Strong)
    const sr = ctx.sampleRate;
    const n = Math.round(sr / (440 * 2 ** ((midi - 69) / 12)));
    const buf = ctx.createBuffer(1, Math.round(sr * 2.2), sr);
    const d = buf.getChannelData(0);
    let antes = 0;
    for (let i = 0; i < n; i++) { antes = antes * 0.45 + (Math.random() * 2 - 1) * 0.55; d[i] = antes; }
    for (let i = n; i < d.length; i++) d[i] = 0.9965 * 0.5 * (d[i - n] + d[i - n + (i > n ? -1 : 0)]);
    for (let i = 0; i < 2000; i++) d[d.length - 1 - i] *= i / 2000;
    cordasProntas.set(midi, buf);
  }
  return cordasProntas.get(midi);
}

function tocarNotas(notas, volume = 1, saida = null) {
  const rtc = chamada?.rtc;
  if (!rtc?.ctx || !volume) return;
  notas.forEach((m, i) => {
    const f = rtc.ctx.createBufferSource();
    const g = rtc.ctx.createGain();
    f.buffer = somDaCorda(rtc.ctx, m);
    g.gain.value = 0.5 * volume;
    f.connect(g).connect(saida || rtc.mestre);
    f.start(rtc.ctx.currentTime + i * 0.024);
  });
}

function estalo(volume) {
  const rtc = chamada?.rtc;
  if (!rtc?.ctx) return;
  const o = rtc.ctx.createOscillator();
  const g = rtc.ctx.createGain();
  const t = rtc.ctx.currentTime;
  o.frequency.setValueAtTime(1500, t);
  o.frequency.exponentialRampToValueAtTime(500, t + 0.03);
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  o.connect(g).connect(rtc.mestre);
  o.start(t);
  o.stop(t + 0.06);
}

// ── Violão ───────────────────────────────────────────────────────────────────

const CORDAS = [40, 45, 50, 55, 59, 64]; // mi lá ré sol si mi
const ACORDES = [ // casa em cada corda, da grave para a aguda; null não toca
  ['C', [null, 3, 2, 0, 1, 0]], ['D', [null, null, 0, 2, 3, 2]], ['E', [0, 2, 2, 1, 0, 0]], ['F', [1, 3, 3, 2, 1, 1]], ['G', [3, 2, 0, 0, 0, 3]],
  ['A', [null, 0, 2, 2, 2, 0]], ['B7', [null, 2, 1, 2, 0, 2]], ['Am', [null, 0, 2, 2, 1, 0]], ['Dm', [null, null, 0, 2, 3, 1]], ['Em', [0, 2, 2, 0, 0, 0]],
];
const TECLAS_CORDA = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN'];
let acorde = 0;
let abriuViolao = 0;
let violaoFora = null; // saída do violão dos outros, com o volume que eu escolhi
let tocandoFora = null; // { zona, timer } alguém tocando perto de mim
let modoViolao = prefs.get('violaoModo', 'batida'); // 'batida' (o mouse passa e toca) | 'dedilhar' (corda por corda)

// Dedilhados prontos: b = corda mais grave do acorde, B = o outro baixo; 3, 4 e 5 = sol, si e mi.
const DEDILHADOS = [
  ['Calmo', ['b', 3, 4, 5, 4, 3]],
  ['Subindo', ['b', 3, 4, 5]],
  ['Valsa', ['b', [3, 4, 5], [3, 4, 5]]],
  ['Viola', ['b', 4, 3, 5, 'B', 4, 3, 5]],
];
let dedilhado = Math.min(DEDILHADOS.length - 1, prefs.get('violaoDedilhado', 0));
let autoViolao = null; // { passo, timer } dedilhado tocando sozinho

function tocarCordas(quais) {
  const casas = ACORDES[acorde][1];
  const notas = [];
  for (const i of quais) {
    if (casas[i] == null) continue;
    notas.push(CORDAS[i] + casas[i]);
    const el = $('vlCordas').children[i];
    el.classList.remove('treme');
    void el.offsetWidth; // recomeça a animação
    el.classList.add('treme');
  }
  if (!notas.length) return;
  tocarNotas(notas);
  const c = conexaoAtiva();
  mundo.nota(c.eu);
  c.enviar({ type: 'corda', n: notas, v: Number($('vlPerto').value) / 100 });
}

function pararDedilhado() {
  clearTimeout(autoViolao?.timer);
  autoViolao = null;
  $('vlAuto').textContent = 'Tocar sozinho';
}

function alternarDedilhado() {
  if (autoViolao) return pararDedilhado();
  autoViolao = { passo: 0, zona: zonaAtual };
  $('vlAuto').textContent = 'Parar';
  const toque = () => {
    if (!autoViolao) return;
    if ($('modalViolao').hidden || !emCasa() || zonaAtual !== autoViolao.zona) { pararDedilhado(); return; }
    const padrao = DEDILHADOS[dedilhado][1];
    const p = padrao[autoViolao.passo++ % padrao.length];
    const graves = [0, 1, 2].filter((i) => ACORDES[acorde][1][i] != null);
    tocarCordas(p === 'b' ? [graves[0]] : p === 'B' ? [graves[1] ?? graves[0]] : [].concat(p));
    autoViolao.timer = setTimeout(toque, 30000 / Number($('vlRitmo').value)); // duas notas por batida
  };
  toque();
}

function escolherModoViolao(modo) {
  modoViolao = modo;
  prefs.set('violaoModo', modo);
  pararDedilhado();
  renderViolao();
}
for (const b of document.querySelectorAll('[data-violao]')) b.onclick = () => { b.blur(); escolherModoViolao(b.dataset.violao); };
$('vlAuto').onclick = () => { $('vlAuto').blur(); alternarDedilhado(); };
$('vlRitmo').value = prefs.get('violaoRitmo', 90);
$('vlRitmo').onchange = () => { prefs.set('violaoRitmo', Number($('vlRitmo').value)); $('vlRitmo').blur(); };
$('vlPerto').value = prefs.get('violaoPerto', 100);
$('vlPerto').oninput = () => mostrarVolume('vlPerto', 'vlPertoTxt');
$('vlPerto').onchange = () => { prefs.set('violaoPerto', Number($('vlPerto').value)); $('vlPerto').blur(); };
// O volume de quem ouve aparece em dois lugares: nas Configurações e na plaquinha de quem está tocando.
for (const id of ['cfgViolao', 'voVolume']) {
  $(id).value = prefs.get('violaoOuvir', 100);
  $(id).oninput = () => { prefs.set('violaoOuvir', Number($(id).value)); volumeDeQuemOuve(); };
}
function volumeDeQuemOuve() {
  const v = prefs.get('violaoOuvir', 100);
  $('cfgViolao').value = $('voVolume').value = v;
  mostrarVolume('cfgViolao', 'cfgViolaoTxt');
  mostrarVolume('voVolume', 'voTxt');
  if (violaoFora) violaoFora.gain.setTargetAtTime(v / 100, violaoFora.context.currentTime, 0.02);
}
function mostrarVolume(id, txt) { const v = Number($(id).value); $(txt).textContent = v ? `${v}%` : 'mudo'; }
mostrarVolume('vlPerto', 'vlPertoTxt');
volumeDeQuemOuve();

function renderViolao() {
  $('vlAcordes').replaceChildren(...ACORDES.map(([nome], i) => h('button', {
    class: 'btn secundario' + (i === acorde ? ' sel' : ''), onclick: () => { acorde = i; renderViolao(); },
  }, nome, h('kbd', {}, String((i + 1) % 10)))));
  for (const b of document.querySelectorAll('[data-violao]')) marcar(b, 'ativa', b.dataset.violao === modoViolao);
  const dedilhar = modoViolao === 'dedilhar';
  $('vlPainelDed').hidden = !dedilhar;
  $('vlDica').textContent = noCelular() ? (dedilhar ? 'Toque nas cordas uma de cada vez, ou deixe tocar sozinho e troque de acorde enquanto toca.' : 'Escolha o acorde e passe o dedo pelas cordas.') : dedilhar
    ? 'Clique em uma corda ou use as teclas Z a N para tocar uma de cada vez. Espaço liga e desliga o dedilhado sozinho, e você pode trocar de acorde (1 a 0) enquanto ele toca.'
    : 'Escolha o acorde (1 a 0) e passe o mouse pelas cordas. Espaço ou ↓ toca todas, ↑ toca ao contrário.';
  $('vlPadroes').replaceChildren(...DEDILHADOS.map(([nome], i) => h('button', {
    class: 'btn small secundario' + (i === dedilhado ? ' sel' : ''),
    onclick: () => { dedilhado = i; prefs.set('violaoDedilhado', i); if (autoViolao) autoViolao.passo = 0; renderViolao(); },
  }, nome)));
  const casas = ACORDES[acorde][1];
  [...$('vlCordas').children].forEach((el, i) => {
    el.classList.toggle('muda', casas[i] == null);
    el.firstChild.textContent = casas[i] == null ? '×' : casas[i] || '○';
  });
}

function abrirViolao() {
  if (!$('vlCordas').children.length) {
    $('vlCordas').replaceChildren(...CORDAS.map((_, i) => {
      const el = h('div', { class: 'corda' }, h('span', {}), h('i', {}), h('kbd', {}, TECLAS_CORDA[i].slice(3)));
      el.style.setProperty('--g', `${(5 - i * 0.7).toFixed(1)}px`);
      el.onpointerdown = (e) => { el.releasePointerCapture?.(e.pointerId); tocarCordas([i]); }; // com o dedo, solta para a próxima corda perceber
      // Só vale passar pela corda, não abrir a janela com o mouse já em cima dela.
      el.onpointerenter = () => { if (modoViolao === 'batida' && performance.now() - abriuViolao > 300) tocarCordas([i]); };
      return el;
    }));
  }
  $('modalViolao').hidden = false;
  abriuViolao = performance.now();
  renderViolao();
}
$('vlFechar').onclick = () => { $('modalViolao').hidden = true; pararDedilhado(); };

window.addEventListener('keydown', (e) => {
  if ($('modalViolao').hidden || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const n = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  const corda = TECLAS_CORDA.indexOf(e.code);
  if (n) { acorde = (Number(n[1]) + 9) % 10; renderViolao(); }
  else if (corda >= 0) tocarCordas([corda]);
  else if (e.code === 'Space' && modoViolao === 'dedilhar') alternarDedilhado();
  else if (e.code === 'Space' || e.code === 'ArrowDown') tocarCordas([0, 1, 2, 3, 4, 5]);
  else if (e.code === 'ArrowUp') tocarCordas([5, 4, 3, 2, 1, 0]);
  else return;
  e.preventDefault();
});

// Outra pessoa tocando perto de mim.
function aoTocarem(c, msg) {
  const perto = alcance(c, msg.id);
  if (!perto) return; // o violão não sai do cômodo dele
  mundo.nota(msg.id);
  const rtc = chamada?.rtc;
  if (!rtc?.ctx) return;
  if (violaoFora?.context !== rtc.ctx) {
    violaoFora = rtc.ctx.createGain();
    violaoFora.gain.value = prefs.get('violaoOuvir', 100) / 100;
    violaoFora.connect(rtc.mestre);
  }
  tocarNotas(msg.n, 0.8 * perto * (msg.v ?? 1), violaoFora);
  // Plaquinha com o volume: fica enquanto a pessoa toca e some um pouco depois.
  $('voNome').textContent = `${c.membros.get(msg.id)?.nome || 'Alguém'} no violão`;
  $('violaoOuvir').hidden = false;
  clearTimeout(tocandoFora?.timer);
  tocandoFora = { zona: zonaAtual, timer: setTimeout(esconderViolao, 8000) };
}

function esconderViolao() {
  if ($('violaoOuvir').matches(':hover') && emCasa()) { tocandoFora.timer = setTimeout(esconderViolao, 2000); return; }
  $('violaoOuvir').hidden = true;
  tocandoFora = null;
}

// Saí do cômodo: as notas que ainda soavam param junto.
function violaoAoTrocarDeComodo() {
  if (!tocandoFora || (emCasa() && zonaAtual === tocandoFora.zona)) return;
  clearTimeout(tocandoFora.timer);
  tocandoFora = null;
  $('violaoOuvir').hidden = true;
  const g = violaoFora;
  violaoFora = null; // o próximo violão ganha outra saída
  if (!g) return;
  g.gain.setTargetAtTime(0, g.context.currentTime, 0.05);
  setTimeout(() => g.disconnect(), 400);
}

// ── Sinuca ───────────────────────────────────────────────────────────────────

const CORES_BOLAS = ['#f4efe4', '#e8bd45', '#3f73c4', '#d5493f', '#7a4fb0', '#e98538', '#3f9a56', '#8c3030', '#2b2530'];
const BORDA = 16;
let tacada = null; // { s (simulação), resto } bola rolando
let mira = null; // { ang, carga } carga = quando começou a segurar
const bolinhas = [];

function bolinha(i) {
  if (bolinhas[i]) return bolinhas[i];
  const k = Pixel.tela(12, 12);
  const g = k.getContext('2d');
  const cor = CORES_BOLAS[i > 8 ? i - 8 : i];
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 12; x++) {
      const dx = x - 5.5;
      const dy = y - 5.5;
      const r = Math.hypot(dx, dy);
      if (r > 6) continue;
      g.fillStyle = i > 8 && Math.abs(dy) > 2.6 ? CORES_BOLAS[0] : cor;
      g.fillRect(x, y, 1, 1);
      g.fillStyle = r > 5 ? 'rgba(20,10,30,.45)' : dy > 2 ? 'rgba(20,10,30,.2)' : 'rgba(0,0,0,0)';
      g.fillRect(x, y, 1, 1);
    }
  }
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.fillRect(3, 3, 2, 2);
  return (bolinhas[i] = k);
}

const estadoSinuca = () => conexaoAtiva()?.sinuca;
const meuLugar = () => estadoSinuca()?.jogadores.indexOf(conexaoAtiva().eu) ?? -1;
// Alguém que está mesmo na sala de jogos ocupa a mesa?
// (se o servidor reiniciou no meio da partida, pode ter sobrado o lugar de quem já saiu)
const jogandoMesmo = (id) => !!id && mundo.zonaDe(id) === 'jogos';
const sinucaOcupada = () => !!estadoSinuca()?.jogadores.some((id) => id !== conexaoAtiva().eu && jogandoMesmo(id));
const possoTacar = () => { const s = estadoSinuca(); return !!s && !tacada && s.venceu === null && meuLugar() === s.vez; };

function abrirSinuca() {
  $('modalSinuca').hidden = false;
  tacada = null;
  mira = null;
  const s = estadoSinuca();
  // Mesa vazia: já entra jogando. Com alguém nela, abre como plateia.
  const sobrou = meuLugar() >= 0;
  if (sobrou) conexaoAtiva().enviar({ type: 'sinuca', a: 'levantar' });
  if (s && (sobrou || !sinucaOcupada())) conexaoAtiva().enviar({ type: 'sinuca', a: 'sentar' });
  renderSinuca();
  let antes = performance.now();
  const quadro = (t) => {
    if ($('modalSinuca').hidden) return;
    if (!emCasa() || zonaAtual !== 'jogos') { fecharSinuca(); return; }
    animarSinuca(Math.max(0, Math.min(0.05, (t - antes) / 1000)));
    antes = t;
    desenharSinuca();
    requestAnimationFrame(quadro);
  };
  requestAnimationFrame(quadro);
}

function fecharSinuca() {
  if ($('modalSinuca').hidden) return;
  $('modalSinuca').hidden = true;
  if (meuLugar() >= 0) conexaoAtiva().enviar({ type: 'sinuca', a: 'levantar' });
}
$('snFechar').onclick = fecharSinuca;
// Voltei de uma queda com o lugar guardado, mas não estou na mesa: libera para os outros.
setInterval(() => {
  if ($('modalSinuca').hidden && emCasa() && zonaAtual === 'jogos' && meuLugar() >= 0) conexaoAtiva().enviar({ type: 'sinuca', a: 'levantar' });
}, 2000);
$('snNova').onclick = () => conexaoAtiva()?.enviar({ type: 'sinuca', a: 'nova' });
$('snSentar').onclick = () => conexaoAtiva()?.enviar({ type: 'sinuca', a: 'sentar' });

function aoMudarSinuca(s, t) {
  if ($('modalSinuca').hidden) return;
  mira = null;
  tacada = t ? { s: Sinuca.comecar(t.antes, t.vx, t.vy), resto: 0, batidas: 0 } : null;
  if (tacada) estalo(0.25);
  renderSinuca();
}

function animarSinuca(dt) {
  if (!tacada) return;
  tacada.resto += dt * 240;
  while (tacada.resto >= 1) {
    tacada.resto--;
    if (Sinuca.passo(tacada.s)) continue;
    tacada = null;
    renderSinuca();
    return;
  }
  const { s } = tacada;
  if (s.batidas > tacada.batidas) { tacada.batidas = s.batidas; estalo(0.14); }
}

function renderSinuca() {
  const c = conexaoAtiva();
  const s = estadoSinuca();
  if (!s || $('modalSinuca').hidden) return;
  const nome = (id) => (id === c.eu ? 'Você' : c.membros.get(id)?.nome || 'Lugar vago');
  // Enquanto a bola rola, o placar não entrega o resultado.
  const detalhe = (id, i) => {
    if (!id || tacada) return '';
    if (s.grupos[i]) return `${s.grupos[i]} · faltam ${Sinuca.restam(s.bolas, s.grupos[i])}`;
    return s.jogadores[1 - i] ? 'grupo em aberto' : 'treino livre';
  };
  $('snPlacar').replaceChildren(...s.jogadores.map((id, i) => h('div', { class: 'sn-jogador' + (id && !tacada && s.vez === i && s.venceu === null ? ' vez' : '') },
    h('b', {}, nome(id)), h('small', {}, detalhe(id, i)))));
  const eu = meuLugar();
  const vez = s.jogadores[s.vez];
  $('snAviso').textContent = tacada ? 'Bola rolando…'
    : s.venceu !== null ? `${s.aviso} ${s.jogadores[s.venceu] === c.eu ? 'Você venceu' : nome(s.jogadores[s.venceu]) + ' venceu'}!`
      : `${s.aviso} ${possoTacar() ? noCelular() ? 'Arraste na mesa para mirar. Depois segure o botão e solte na força certa.' : 'Mire com o mouse, segure o botão para dar força e solte.' : vez ? `Vez de ${nome(vez)}.` : ''}`;
  $('snTacar').hidden = !possoTacar();
  $('snNova').hidden = eu < 0;
  $('snSentar').hidden = eu >= 0 || s.jogadores.every(jogandoMesmo);
  $('snPlateia').hidden = eu >= 0;
  $('snFechar').textContent = eu >= 0 ? 'Sair da mesa' : 'Parar de assistir';
}

function mirar(e) {
  if (!possoTacar() || mira?.carga) return;
  const r = $('snMesa').getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width * $('snMesa').width - BORDA) / 2;
  const py = ((e.clientY - r.top) / r.height * $('snMesa').height - BORDA) / 2;
  const [x, y] = estadoSinuca().bolas[0];
  if (Math.hypot(px - x, py - y) > 1) mira = { ang: Math.atan2(py - y, px - x) };
}
const forca = () => { const t = ((performance.now() - mira.carga) / 1100) % 2; return t < 1 ? t : 2 - t; }; // sobe e desce
$('snMesa').onpointermove = mirar;
$('snMesa').onpointerdown = (e) => {
  if (e.button) return;
  mirar(e);
  if (!mira || !possoTacar() || e.pointerType === 'touch') return; // com o dedo, a força é no botão
  mira.carga = performance.now();
  $('snMesa').setPointerCapture(e.pointerId);
};
$('snMesa').onpointercancel = $('snTacar').onpointercancel = () => { mira = null; };
$('snTacar').onpointerdown = (e) => {
  if (!possoTacar()) return;
  if (!mira) return toast('Arraste na mesa para mirar primeiro.');
  mira.carga = performance.now();
  $('snTacar').setPointerCapture(e.pointerId);
};
$('snMesa').onpointerup = $('snTacar').onpointerup = () => {
  if (!mira?.carga) return;
  if (possoTacar()) conexaoAtiva().enviar({ type: 'sinuca', a: 'tacar', ang: mira.ang, f: forca() });
  mira = null;
};

function desenharSinuca() {
  const s = estadoSinuca();
  if (!s) return;
  const cv = $('snMesa');
  const g = cv.getContext('2d');
  const { L, A, R, CACAPAS } = Sinuca;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#7d4a2c'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#b9763f'; g.fillRect(2, 2, cv.width - 4, cv.height - 4);
  g.fillStyle = '#7d4a2c'; g.fillRect(9, 9, cv.width - 18, cv.height - 18);
  g.fillStyle = '#1f6446'; g.fillRect(11, 11, cv.width - 22, cv.height - 22);
  g.translate(BORDA, BORDA);
  g.fillStyle = '#2f8a5f'; g.fillRect(0, 0, L * 2, A * 2);
  g.fillStyle = '#3a9a6c';
  for (let i = 0; i < 260; i++) g.fillRect((i * 97) % (L * 2), (i * 61) % (A * 2), 2, 1);
  g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(100, 0, 1, A * 2);
  g.fillStyle = '#17101c';
  for (const [x, y, r] of CACAPAS) { g.beginPath(); g.arc(x * 2, y * 2, r * 2 - 1, 0, 7); g.fill(); }
  const bolas = tacada ? tacada.s.b.map((b) => [b.x, b.y, b.viva]) : s.bolas;
  const mirando = mira && possoTacar();
  if (mirando) {
    const [x, y] = bolas[0];
    const ux = Math.cos(mira.ang);
    const uy = Math.sin(mira.ang);
    // Até onde a branca vai: primeira bola ou tabela no caminho
    let ate = Math.min(ux > 0 ? (L - R - x) / ux : ux < 0 ? (R - x) / ux : 1e9, uy > 0 ? (A - R - y) / uy : uy < 0 ? (R - y) / uy : 1e9);
    let alvo = null;
    bolas.forEach(([bx, by, viva], i) => {
      if (!i || !viva) return;
      const ao = (bx - x) * ux + (by - y) * uy;
      const lado2 = (bx - x) ** 2 + (by - y) ** 2 - ao * ao;
      if (ao <= 0 || lado2 >= 4 * R * R) return;
      const t = ao - Math.sqrt(4 * R * R - lado2);
      if (t < ate) { ate = t; alvo = [bx, by]; }
    });
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (let t = 6; t < ate; t += 4) g.fillRect(Math.round((x + ux * t) * 2), Math.round((y + uy * t) * 2), 2, 2);
    g.strokeStyle = 'rgba(255,255,255,.6)';
    g.beginPath(); g.arc((x + ux * ate) * 2, (y + uy * ate) * 2, R * 2 - 0.5, 0, 7); g.stroke();
    if (alvo) { // para onde a bola atingida sai
      const nx = (alvo[0] - x - ux * ate) / (2 * R);
      const ny = (alvo[1] - y - uy * ate) / (2 * R);
      for (let t = 4; t < 16; t += 3) g.fillRect(Math.round((alvo[0] + nx * t) * 2), Math.round((alvo[1] + ny * t) * 2), 2, 2);
    }
  }
  bolas.forEach(([x, y, viva], i) => {
    if (!viva) return;
    g.fillStyle = 'rgba(10,30,20,.35)';
    g.fillRect(Math.round(x * 2) - 4, Math.round(y * 2) + 3, 10, 4);
    g.drawImage(bolinha(i), Math.round(x * 2) - 6, Math.round(y * 2) - 6);
  });
  const f = mirando && mira.carga ? forca() : 0;
  $('snForca').style.width = `${Math.round(f * 100)}%`;
  if (mirando) { // o taco recua conforme a força
    g.save();
    g.translate(bolas[0][0] * 2, bolas[0][1] * 2);
    g.rotate(mira.ang);
    const r = -10 - f * 34;
    g.fillStyle = '#3f73c4'; g.fillRect(r - 2, -1, 2, 3);
    g.fillStyle = '#ecd9b0'; g.fillRect(r - 70, -1, 68, 3);
    g.fillStyle = '#7d4a2c'; g.fillRect(r - 130, -2, 60, 5);
    g.restore();
  }
}

// ── Mini-mapa ────────────────────────────────────────────────────────────────

let mapaLigado = prefs.get('mapa', !noCelular());
let vistaMapa = null; // { e, x0 } escala e começo, para o clique

function alternarMapa() {
  mapaLigado = !mapaLigado;
  prefs.set('mapa', mapaLigado);
  renderMapa();
}
$('btnMapa').onclick = alternarMapa;
$('mapaFechar').onclick = alternarMapa;
$('mapaTela').onclick = (e) => {
  if (!vistaMapa) return;
  const r = $('mapaTela').getBoundingClientRect();
  mundo.irAte(Math.floor((e.clientX - r.left) / vistaMapa.e + vistaMapa.x0), Math.floor((e.clientY - r.top) / vistaMapa.e));
};

const CORES_COMODO = { corredor: '#c98d55', quintal: '#6dab4f', jogos: '#4b4580', cinema: '#7a3552', reuniao: '#5b7fb0', sala: '#d0965d' };

function renderMapa() {
  const ver = mapaLigado && emCasa() && !!mundo?.planta && !decoracao;
  $('mapa').hidden = !ver;
  marcar($('btnMapa'), 'ligado', mapaLigado);
  if (!ver) return;
  const c = conexaoAtiva();
  const p = mundo.planta;
  const eu = mundo.pessoas.get(c.eu);
  if (!eu) return;
  const W = 256;
  const e = Math.max(3, W / p.largura);
  const H = Math.round(Casa.ALTURA * e);
  const x0 = Math.max(0, Math.min(p.largura - W / e, eu.px - W / e / 2)); // casa comprida: o mapa acompanha você
  vistaMapa = { e, x0 };
  const cv = $('mapaTela');
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#2a2a30';
  g.fillRect(0, 0, W, H);
  for (const k of p.comodos) {
    g.fillStyle = k.dono ? (k.dono === c.eu ? '#e8bd45' : '#8b8d98') : CORES_COMODO[k.id] || '#b9763f';
    g.fillRect((k.x - x0) * e, k.y * e, k.w * e - 0.5, k.h * e);
    for (const v of [k.porta, k.porta2]) if (v) g.fillRect((v.x - x0) * e, v.y * e, v.w * e, 2 * e);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 10px "Segoe UI", system-ui, sans-serif';
  const escritos = []; // nomes já postos, para um não cobrir o outro
  for (const q of [...mundo.pessoas.values()].sort((a, b) => (a.id === c.eu) - (b.id === c.eu))) {
    const x = (q.px + 0.5 - x0) * e;
    const y = (q.py + 0.5) * e;
    const souEu = q.id === c.eu;
    const nome = souEu ? 'Você' : q.nome.length > 11 ? q.nome.slice(0, 10) + '…' : q.nome;
    const lw = g.measureText(nome).width;
    const tx = Math.max(lw / 2 + 2, Math.min(W - lw / 2 - 2, x));
    const bate = (v) => escritos.some((o) => Math.abs(o.x - tx) < (o.lw + lw) / 2 + 2 && Math.abs(o.y - v) < 10);
    let ty = y > 16 ? y - 10 : y + 11;
    for (let i = 1; i < 12 && bate(ty); i++) ty = y + (i % 2 ? 11 + (i >> 1) * 10 : -10 - (i >> 1) * 10);
    ty = Math.max(6, Math.min(H - 6, ty));
    escritos.push({ x: tx, y: ty, lw });
    g.strokeStyle = '#121214';
    g.lineWidth = 3;
    g.strokeText(nome, tx, ty);
    g.fillStyle = souEu ? '#ffd978' : '#fff';
    g.fillText(nome, tx, ty);
    g.beginPath();
    g.arc(x, y, souEu ? 4.5 : 3.5, 0, 7);
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = souEu ? '#ffd978' : q.cor || '#fff';
    g.fill();
  }
}
setInterval(renderMapa, 120);
