// O cinema: quem está com a vez de escolher o filme, o cartaz no telão, a janela do TMDB e o site
// que toca aqui dentro.
'use strict';

const souQuemEscolhe = () => { const c = conexaoAtiva(); return !!c?.cine && c.cine.dono === c.eu; };
const nomeDe = (id) => conexaoAtiva()?.membros.get(id)?.nome || 'Alguém';
const enviarCine = (dados) => conexaoAtiva()?.enviar({ type: 'cine', ...dados });
const urlPoster = (f) => (f?.poster ? `https://image.tmdb.org/t/p/w342/${f.poster}` : null);
const nomeFilme = (f) => f.titulo + (f.ano ? ` (${f.ano})` : '');
let querTmdb = false; // pediu a vez: quando ela vier, abre a janela do cinema

// ── Vez de escolher ──────────────────────────────────────────────────────────

function abrirCinema() {
  $('modalCinema').hidden = false;
  renderCinema();
}

function renderCinema() {
  const c = conexaoAtiva();
  if ($('modalCinema').hidden || !c) return;
  const { cine } = c;
  const filme = cine?.filme;
  const minha = souQuemEscolhe();
  const fechar = () => { $('modalCinema').hidden = true; };
  const botao = (texto, onclick, classe = '') => h('button', { class: 'btn ' + classe, onclick }, texto);
  $('cnTitulo').textContent = !cine ? 'Quem vai escolher o filme?' : minha ? 'Você escolhe o filme' : `${nomeDe(cine.dono)} escolhe o filme`;
  $('cnTexto').textContent = !cine ? 'Só uma pessoa por vez escolhe e transmite no cinema. A vez acaba quando ela sai da sala.'
    : NO_NAVEGADOR && minha ? (podeTransmitir() ? 'Abra o filme no seu computador e transmita a guia ou a janela para todo mundo assistir. O cartaz no telão só dá para pôr pelo app de Windows.'
      : 'Para pôr um filme em cartaz e transmitir, use o Resenha no computador. Daqui dá para tocar YouTube no telão.')
    : !minha ? 'Quando essa pessoa sair do cinema ou passar a vez, você pode escolher.'
      : filme ? 'O filme já está em cartaz. Abra o Stremio aqui mesmo, ou transmita outra janela do seu PC.'
        : 'Abra o Stremio para passar um filme ou canal aqui no telão. Se quiser, coloque o cartaz pelo TMDB.';
  $('cnFilme').hidden = !filme;
  if (filme) {
    $('cnFilme').replaceChildren(...[
      filme.poster ? h('img', { src: urlPoster(filme), alt: '' }) : null,
      h('div', {}, h('b', {}, nomeFilme(filme)), h('span', { class: 'dica' }, 'Em cartaz')),
    ].filter(Boolean));
  }
  $('cnAcoes').replaceChildren(...[
    h('button', { class: 'x cn-x', title: 'Fechar', onclick: fechar }, '×'),
    !cine && podeTransmitir() ? botao('Eu escolho', () => { querTmdb = !NO_NAVEGADOR; enviarCine({ a: 'pegar' }); }) : null,
    minha || (cine && c.pode(P.GERENCIAR_GRUPO)) ? botao(minha ? 'Passar a vez' : 'Tirar a vez', () => enviarCine({ a: 'largar' }), 'secundario') : null,
    minha && !NO_NAVEGADOR ? botao(filme ? 'Trocar o cartaz' : 'Pôr cartaz (TMDB)', abrirTmdb, 'secundario') : null,
    minha && podeTransmitir() && !chamada?.rtc.tela ? botao('Transmitir uma janela', () => { fechar(); $('btnTransmitir').click(); }, NO_NAVEGADOR ? '' : 'secundario') : null,
    minha && !NO_NAVEGADOR ? botao('Abrir o Stremio', abrirSite) : null,
    NO_NAVEGADOR && (minha || !cine) ? botao('YouTube', () => { fechar(); abrirTv(); }, 'secundario') : null,
  ].filter(Boolean));
}

// O botão Transmitir pergunta aqui antes. Fora do cinema, cada um transmite quando quiser.
function possoTransmitirAqui() {
  if (zonaAtual !== 'cinema' || souQuemEscolhe()) return true;
  abrirCinema();
  return false;
}

function pararSeNaoForMinhaVez(vezLivre) {
  const c = conexaoAtiva();
  if (zonaAtual !== 'cinema' || !chamada?.rtc.tela || chamada.conexao !== c || souQuemEscolhe()) return;
  if (!c.cine && vezLivre) return; // cheguei transmitindo com a vez livre: o servidor já me dá a vez
  chamada.rtc.pararTransmissao();
  toast(c.cine ? `Sua transmissão parou: no cinema, quem escolhe agora é ${nomeDe(c.cine.dono)}.` : 'Sua vez no cinema acabou e a transmissão parou.', 4500);
}

function aoEntrarNoCinema() {
  if (zonaAtual !== 'cinema') {
    $('modalCinema').hidden = $('modalTmdb').hidden = $('modalSite').hidden = true;
    querTmdb = false;
    if (chamada?.rtc.tela && chamada.rtc.doSite) { chamada.rtc.pararTransmissao(); toast('Você saiu do cinema e o filme parou.'); }
    cuidarDoSite();
  }
  pararSeNaoForMinhaVez(true);
}

function aoMudarCine(antes) {
  const { cine, eu } = conexaoAtiva();
  atualizarCartaz();
  pararSeNaoForMinhaVez(false);
  if (!souQuemEscolhe()) $('modalTmdb').hidden = $('modalSite').hidden = true;
  if (cine) {
    if (cine.dono === eu && querTmdb) abrirCinema();
    querTmdb = false;
  }
  if (zonaAtual === 'cinema' && cine?.filme && cine.dono !== eu && cine.filme.id !== antes?.filme?.id) toast(`${nomeDe(cine.dono)} escolheu: ${nomeFilme(cine.filme)}`, 4000);
  renderCinema();
}

let posterAtual = null;
function atualizarCartaz() {
  if (!mundo) return;
  const cine = conexaoAtiva()?.cine;
  const url = urlPoster(cine?.filme);
  if (posterAtual?.src !== url) posterAtual = url ? Object.assign(new Image(), { src: url }) : null;
  mundo.cartaz = !cine ? { titulo: 'Stremio', sub: 'Escolha o filme no totem ao lado', play: true }
    : cine.filme ? { titulo: nomeFilme(cine.filme), sub: `escolhido por ${nomeDe(cine.dono)}`, img: posterAtual }
      : { titulo: `${nomeDe(cine.dono)} está escolhendo o filme`, sub: 'A sessão já começa' };
}

// ── Site do cinema ───────────────────────────────────────────────────────────
// O Stremio roda numa página à parte, que o main.js põe por cima de #stSite. Só ela vai na
// transmissão, com o som dela. Fechada a janela, continua tocando enquanto estiver no telão.
let siteAberto = false;
const siteNoTelao = () => !!chamada?.rtc.tela && chamada.rtc.doSite;
const areaDe = (el) => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; };

function abrirSite() {
  if (!souQuemEscolhe()) return;
  $('modalCinema').hidden = true;
  $('modalSite').hidden = false;
  if (!siteAberto) $('stAviso').textContent = 'Abrindo o Stremio…';
  siteAberto = true;
  window.resenha.site.abrir(areaDe($('stSite')));
  cuidarDoSite();
}

// Mantém os botões em dia e fecha a página quando ninguém mais precisa dela.
function cuidarDoSite() {
  if (NO_NAVEGADOR || !siteAberto) return;
  const noAr = siteNoTelao();
  if ($('modalSite').hidden && !noAr && !conexaoAtiva()?.telaGuardada?.doSite) { // se só a internet caiu, o filme espera
    siteAberto = false;
    return window.resenha.site.fechar();
  }
  $('stPassar').textContent = noAr ? 'Parar de passar no telão' : 'Passar no telão';
  marcar($('stPassar'), 'perigo', noAr);
  $('stTitulo').textContent = noAr ? `No telão · ${chamada.rtc.quantosAssistem()} assistindo` : 'Stremio';
  $('stDica').textContent = noAr ? 'Pode fechar esta janela: o filme continua no telão. Para mexer nele, clique em "Mexer no filme".'
    : 'Entre com a sua conta antes de passar no telão: ela fica guardada só neste PC. Deixe o Stremio do Windows aberto, é ele que carrega os vídeos.';
}

$('stPassar').onclick = async () => {
  if (!chamada) return;
  if (siteNoTelao()) return chamada.rtc.pararTransmissao();
  try {
    if (tvDaqui()) tvPedir('desligar'); // o YouTube que ficou no telão não toca junto
    await chamada.rtc.transmitir('site', { modo: 'site' }, prefs.get('qualidade', '720p60'));
  } catch (e) {
    toast('Não foi possível passar no telão: ' + e.message, 5000);
  }
};
$('stFechar').onclick = () => { $('modalSite').hidden = true; };
window.resenha.site.aoMudar((e) => {
  if (!e.erro) return;
  siteAberto = false;
  if (siteNoTelao()) chamada.rtc.pararTransmissao();
  $('stAviso').textContent = 'O Stremio não abriu. Confira a internet, feche e tente de novo.';
});
const moverSite = () => { if (!$('modalSite').hidden) window.resenha.site.mover(areaDe($('stSite'))); };
new ResizeObserver(moverSite).observe($('stSite'));
window.addEventListener('resize', moverSite);
new MutationObserver(() => {
  if (!$('modalSite').hidden) return;
  window.resenha.site.esconder();
  cuidarDoSite();
}).observe($('modalSite'), { attributes: true, attributeFilter: ['hidden'] });

// ── Janela do TMDB ───────────────────────────────────────────────────────────
// É o site de verdade, numa página separada que o main.js põe por cima de #tmSite.
let filmeAberto = null;

const areaTmdb = () => areaDe($('tmSite'));

function abrirTmdb() {
  if (!souQuemEscolhe()) return;
  $('modalCinema').hidden = true;
  $('modalTmdb').hidden = false;
  mostrarFilmeAberto(null);
  $('tmAviso').textContent = 'Abrindo o TMDB…';
  window.resenha.tmdb.abrir(areaTmdb());
}

function mostrarFilmeAberto(f) {
  filmeAberto = f;
  $('tmEscolher').disabled = !f;
  $('tmFilme').textContent = f ? nomeFilme(f) : 'Abra a página do filme ou da série';
}

window.resenha.tmdb.aoMudar((e) => {
  if ($('modalTmdb').hidden) return;
  if (e.fechar) { $('modalTmdb').hidden = true; return; }
  if (e.erro) { $('tmAviso').textContent = 'O TMDB não abriu. Confira a internet e tente de novo.'; return; }
  $('tmVoltar').disabled = !e.podeVoltar;
  mostrarFilmeAberto(e.filme);
});
new ResizeObserver(() => { if (!$('modalTmdb').hidden) window.resenha.tmdb.mover(areaTmdb()); }).observe($('tmSite'));
window.addEventListener('resize', () => { if (!$('modalTmdb').hidden) window.resenha.tmdb.mover(areaTmdb()); });
// Fechou de qualquer jeito (botão, Esc, saiu do cinema): a página do TMDB sai junto.
new MutationObserver(() => { if ($('modalTmdb').hidden) window.resenha.tmdb.fechar(); }).observe($('modalTmdb'), { attributes: true, attributeFilter: ['hidden'] });
$('tmVoltar').onclick = () => window.resenha.tmdb.voltar();
$('tmFechar').onclick = () => { $('modalTmdb').hidden = true; };
$('tmEscolher').onclick = () => {
  if (!filmeAberto) return;
  enviarCine({ a: 'filme', filme: filmeAberto });
  $('modalTmdb').hidden = true;
  abrirCinema();
};
