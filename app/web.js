// O Resenha aberto no navegador (celular). No app de PC este arquivo não muda nada: quem
// fala com o Windows é o preload.js; aqui entra o equivalente do navegador, quando existe.
'use strict';

const NO_NAVEGADOR = !window.resenha;
const noCelular = () => document.documentElement.classList.contains('cel');
// No celular nenhum navegador deixa capturar a tela; no computador, quase todos deixam.
const podeTransmitir = () => !NO_NAVEGADOR || (!noCelular() && !!navigator.mediaDevices?.getDisplayMedia);

if (NO_NAVEGADOR) (() => {
  const raiz = document.documentElement;
  raiz.classList.add('web');

  // Altura de verdade da tela: desconta o teclado e as barras do navegador.
  const medir = () => {
    const vv = window.visualViewport;
    raiz.style.setProperty('--alt', Math.round(vv ? vv.height * vv.scale : window.innerHeight) + 'px');
    raiz.classList.toggle('cel', matchMedia('(pointer: coarse)').matches || window.innerWidth < 700);
    if (window.scrollY || vv?.offsetTop) window.scrollTo(0, 0);
  };
  medir();
  window.addEventListener('resize', medir);
  window.visualViewport?.addEventListener('resize', medir);

  // O navegador só solta o som depois de um toque, e corta quando a tela apaga.
  const abertos = new Set();
  const Base = window.AudioContext || window.webkitAudioContext;
  window.AudioContext = class extends Base {
    constructor(...a) { super(...a); abertos.add(this); }
    close() { abertos.delete(this); return super.close(); }
  };
  const acordar = () => {
    for (const c of abertos) if (c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => {});
    for (const v of document.querySelectorAll('video')) if (v.srcObject && v.paused) v.play().catch(() => {});
  };
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(ev, acordar, true);
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}

  // Em casa, a tela não apaga sozinha (apagada, o celular corta a voz).
  let trava = null;
  const manterAcesa = async () => {
    const quer = !document.hidden && !!chamada;
    if (quer && !trava && navigator.wakeLock) {
      try {
        trava = await navigator.wakeLock.request('screen');
        trava.addEventListener('release', () => { trava = null; });
      } catch {}
    } else if (!quer && trava) { trava.release().catch(() => {}); trava = null; }
  };
  setInterval(manterAcesa, 4000);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    acordar();
    manterAcesa();
    if (chamada?.rtc.micObj?.bruto?.getAudioTracks()[0]?.readyState === 'ended') aplicarMicNaChamada();
    tvEnviado = null; // o vídeo parou com a tela apagada: volta para o ponto certo
    enviarTv();
  });

  const nada = () => {};
  let ultimoToque = Date.now();
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focus']) window.addEventListener(ev, () => { ultimoToque = Date.now(); }, { capture: true, passive: true });
  window.resenha = {
    config: async () => (await fetch('config.json', { cache: 'no-cache' })).json(),
    lerModelo: async (nome) => new Uint8Array(await (await fetch('vendor/ruido/' + nome)).arrayBuffer()),
    abrirLink: (url) => window.open(url, '_blank', 'noopener'),
    alertar: nada,
    fontes: async () => [],
    escolherFonte: nada,
    audioApp: { disponivel: async () => false, listar: async () => [], iniciar: async () => ({ ok: false }), parar: nada, aoDados: () => nada },
    site: { abrir: nada, mover: nada, esconder: nada, fechar: nada, aoMudar: nada },
    vigiarTecla: async () => false,
    aoTecla: nada,
    janela: { opcoes: async () => null, estado: nada, aoVisivel: nada, aoMudo: nada },
    tempoParado: async () => (Date.now() - ultimoToque) / 1000,
    tmdb: { abrir: nada, mover: nada, fechar: nada, voltar: nada, aoMudar: nada },
    instalarAtualizacao: nada,
  };
})();
