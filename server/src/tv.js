// Página do player da TV da casa (GET /tv). O app abre esta página num iframe porque o
// YouTube não aceita ser embutido por páginas file://. Ela só obedece ao app (postMessage).
export const PAGINA_TV = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="referrer" content="strict-origin-when-cross-origin"><title>TV do Resenha</title>
<style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden;border:0}</style></head>
<body><div id="p"></div>
<script>
(() => {
  const app = window.parent;
  if (app === window) return;
  const avisar = (ev, dados = {}) => app.postMessage({ tv: ev, ...dados }, '*');
  let player = null, pronto = false, quero = null, atual = null, trocando = false;

  function aplicar() {
    if (!pronto || !quero) return;
    player.setVolume(quero.vol);
    quero.mudo ? player.mute() : player.unMute();
    if (atual !== quero.k) {
      atual = quero.k;
      trocando = true;
      player[quero.tocando ? 'loadVideoById' : 'cueVideoById'](quero.id, quero.pos);
      return;
    }
    if (!quero.mudouTempo) return;
    if (Math.abs(player.getCurrentTime() - quero.pos) > 2) player.seekTo(quero.pos, true);
    quero.tocando ? player.playVideo() : player.pauseVideo();
  }

  window.addEventListener('message', (e) => {
    if (e.source !== app || !e.data || e.data.cmd !== 'estado') return;
    quero = e.data;
    if (!/^[\\w-]{11}$/.test(quero.id)) return;
    if (player) return aplicar();
    player = new YT.Player('p', {
      width: '100%', height: '100%', videoId: quero.id,
      playerVars: { autoplay: quero.tocando ? 1 : 0, start: Math.floor(quero.pos), controls: 0, disablekb: 1, rel: 0, playsinline: 1, fs: 0, hl: 'pt', cc_lang_pref: 'pt' },
      events: {
        onReady: () => { pronto = true; atual = quero.k; quero.mudouTempo = true; aplicar(); },
        onError: (x) => avisar('erro', { k: atual, codigo: x.data }),
        onStateChange: (x) => {
          // Ao trocar de vídeo, o YouTube ainda avisa a pausa do anterior: não é ninguém pausando.
          if (x.data === 1 || x.data === 5) trocando = false;
          if (trocando) return;
          if (x.data === 0) avisar('fim', { k: atual });
          // Clicou no vídeo: pausa/continua para todo mundo do cômodo.
          if (x.data === 2 && quero.tocando && atual === quero.k) { quero.tocando = false; avisar('pausou', { k: atual, t: player.getCurrentTime() }); }
          if (x.data === 1 && !quero.tocando && atual === quero.k) { quero.tocando = true; avisar('tocou', { k: atual, t: player.getCurrentTime() }); }
        },
      },
    });
  });

  setInterval(() => { if (pronto) avisar('tempo', { k: atual, t: player.getCurrentTime() || 0, dur: player.getDuration() || 0 }); }, 1000);
  window.onYouTubeIframeAPIReady = () => avisar('pronto');
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => avisar('erro', { codigo: 'rede' });
  document.head.append(s);
})();
</script></body></html>`;
