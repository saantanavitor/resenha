// Voz e transmissão de tela, direto entre os PCs (WebRTC).
//
// Voz: cada par de pessoas na sala tem uma conexão só de áudio. Quem tem o menor id
// inicia a conexão, o que evita os dois "ligarem" ao mesmo tempo. As vozes recebidas
// passam por um mixer (WebAudio) com um volume por pessoa, que pode ir até 200%.
// Tela: quem transmite abre uma conexão separada para cada pessoa que clica em "Assistir".

const QUALIDADES = {
  '720p30': { width: 1280, height: 720, fps: 30, kbps: 2500 },
  '720p60': { width: 1280, height: 720, fps: 60, kbps: 4000 },
  '1080p30': { width: 1920, height: 1080, fps: 30, kbps: 4500 },
  '1080p60': { width: 1920, height: 1080, fps: 60, kbps: 7000 },
};

const LIMIAR_FALA = 0.01; // RMS (~ -40 dB) a partir do qual alguém conta como "falando"
const dbParaRms = (db) => 10 ** (db / 20);

// ── Microfone com supressão de ruído ─────────────────────────────────────────
// ruido: 'desligada' | 'navegador' (filtro básico do Chromium) | 'rnnoise' | 'gtcrn' (IA)
// gate: corta o som enquanto o nível fica abaixo de gateDb (você não está falando).
const PROCESSADORES = {
  rnnoise: { worklet: 'vendor/ruido/rnnoise-worklet.js', id: '@sapphi-red/web-noise-suppressor/rnnoise', modelo: 'rnnoise_simd.wasm' },
  gtcrn: { worklet: 'vendor/ruido/gtcrn-worklet.js', id: '@sapphi-red/web-noise-suppressor/gtcrn', modelo: 'gtcrn.wasm' },
};
const modelos = new Map(); // nome -> Promise<ArrayBuffer>

function carregarModelo(nome) {
  if (!modelos.has(nome)) {
    modelos.set(nome, window.resenha.lerModelo(nome).then((u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)));
  }
  return modelos.get(nome);
}

async function abrirMic({ micId = '', ruido = 'rnnoise', gate = true, gateDb = -50 } = {}) {
  const bruto = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: micId ? { exact: micId } : undefined,
      echoCancellation: true,
      noiseSuppression: ruido === 'navegador',
      autoGainControl: true,
      channelCount: 1,
    },
  });
  const pararBruto = () => bruto.getTracks().forEach((t) => t.stop());
  const ia = PROCESSADORES[ruido];
  if (!ia && !gate) return { stream: bruto, parar: pararBruto };

  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  const nos = [];
  try {
    let atual = ctx.createMediaStreamSource(bruto);
    if (ia) {
      const [, wasm] = await Promise.all([ctx.audioWorklet.addModule(ia.worklet), carregarModelo(ia.modelo)]);
      const no = new AudioWorkletNode(ctx, ia.id, { processorOptions: { maxChannels: 2, wasmBinary: wasm.slice(0) } });
      atual.connect(no);
      atual = no;
      nos.push(no);
    }
    if (gate) {
      await ctx.audioWorklet.addModule('vendor/ruido/gate-worklet.js');
      const no = new AudioWorkletNode(ctx, '@sapphi-red/web-noise-suppressor/noise-gate', {
        processorOptions: { openThreshold: gateDb, closeThreshold: gateDb - 6, holdMs: 350, maxChannels: 2 },
      });
      atual.connect(no);
      atual = no;
    }
    const destino = ctx.createMediaStreamDestination();
    atual.connect(destino);
    return {
      stream: destino.stream,
      parar() {
        pararBruto();
        for (const no of nos) no.port.postMessage('destroy');
        ctx.close().catch(() => {});
      },
    };
  } catch (e) {
    pararBruto();
    ctx.close().catch(() => {});
    throw e;
  }
}

// Nível (0..1) de um AnalyserNode, em RMS.
function nivelRms(an, buf) {
  an.getFloatTimeDomainData(buf);
  let soma = 0;
  for (let i = 0; i < buf.length; i++) soma += buf[i] * buf[i];
  return Math.sqrt(soma / buf.length);
}

class Chamada {
  constructor({ enviar, eu, iceServers, aoMudar, volumeDe, podeFalar }) {
    this.enviar = enviar; // (msg) => void, via WebSocket do grupo
    this.eu = eu;
    this.iceServers = iceServers;
    this.aoMudar = aoMudar || (() => {});
    this.volumeDe = volumeDe || (() => ({ vol: 1, mudo: false })); // volume local de cada pessoa
    this.podeFalar = podeFalar || (() => true); // quem não pode falar não é tocado

    this.canal = null;
    this.mic = null;
    this.micPronto = null;
    this.mudo = false;
    this.surdo = false;
    this.semPermissaoFala = false;

    // Mixer de saída: cada voz -> ganho próprio -> mestre (ensurdecer) -> alto-falante
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.mestre = this.ctx.createGain();
    this.mestre.connect(this.ctx.destination);

    this.voz = new Map(); // membroId -> { pc, audio, stream, fonte, ganho }
    this.membrosNaSala = new Set();

    this.tela = null; // MediaStream da minha transmissão
    this.audioApp = null; // captura de áudio de um aplicativo (quando usada)
    this.qualidade = QUALIDADES['720p60'];
    this.espectadores = new Map(); // membroId -> RTCPeerConnection (eu transmitindo)
    this.assistindo = new Map(); // membroId -> { pc, stream }

    this.falando = new Set();
    this.analisadores = new Map(); // membroId -> AnalyserNode
    this.fonteMic = null;
    this.timerFala = null;
  }

  // ── Entrar / sair da sala ──────────────────────────────────────────────────

  async entrar(canalId, opcoesMic) {
    this.canal = canalId;
    this.micPronto = abrirMic(opcoesMic).then((mic) => {
      this.usarMic(mic, opcoesMic);
      return mic.stream;
    });
    try {
      await this.micPronto;
    } catch (e) {
      this.canal = null;
      throw e;
    }
    this.enviar({ type: 'voz-entrar', canal: canalId });
    this.iniciarDeteccaoFala();
  }

  usarMic(mic, opcoes = {}) {
    this.micObj = mic;
    this.mic = mic.stream;
    // Com o gate ligado, "falando" é o que passa pelo gate; sem ele, o limiar padrão.
    this.limiarLocal = opcoes.gate ? Math.max(dbParaRms(opcoes.gateDb ?? -50), 0.003) : LIMIAR_FALA;
    this.aplicarMudo();
    this.fonteMic?.disconnect();
    this.fonteMic = this.analisar(this.eu, mic.stream);
  }

  // Troca o microfone (ou a supressão de ruído) sem sair da sala.
  async trocarMic(opcoesMic) {
    if (!this.canal) return;
    const novo = await abrirMic(opcoesMic);
    const faixa = novo.stream.getAudioTracks()[0];
    for (const { pc } of this.voz.values()) {
      for (const s of pc.getSenders()) if (s.track?.kind === 'audio') await s.replaceTrack(faixa);
    }
    const antigo = this.micObj;
    this.usarMic(novo, opcoesMic);
    this.micPronto = Promise.resolve(novo.stream);
    antigo?.parar();
  }

  sair() {
    if (!this.canal) return;
    this.pararTransmissao(false);
    for (const id of [...this.assistindo.keys()]) this.pararDeAssistir(id, false);
    for (const id of [...this.voz.keys()]) this.fecharVoz(id);
    this.micObj?.parar();
    this.micObj = null;
    this.mic = null;
    this.micPronto = null;
    this.canal = null;
    this.membrosNaSala.clear();
    clearInterval(this.timerFala);
    this.analisadores.clear();
    this.falando.clear();
    this.ctx.close().catch(() => {});
    this.enviar({ type: 'voz-sair' });
    this.aoMudar();
  }

  // Chamado sempre que a lista de membros/estados/cargos muda.
  sincronizar(membros) {
    if (!this.canal) return;
    const eu = membros.find((m) => m.id === this.eu);
    const confirmado = eu && eu.voz === this.canal;
    const naSala = new Set(membros.filter((m) => m.id !== this.eu && m.online && m.voz === this.canal).map((m) => m.id));
    this.membrosNaSala = naSala;

    for (const id of [...this.voz.keys()]) if (!naSala.has(id)) this.fecharVoz(id);
    for (const id of [...this.assistindo.keys()]) {
      const m = membros.find((x) => x.id === id);
      if (!naSala.has(id) || !m.stream) this.pararDeAssistir(id, false);
    }
    for (const id of [...this.espectadores.keys()]) if (!naSala.has(id)) this.fecharEspectador(id);
    for (const id of this.voz.keys()) this.aplicarVolume(id);

    // Sem permissão de falar: o próprio microfone fica fechado.
    this.semPermissaoFala = !this.podeFalar(this.eu);
    this.aplicarMudo();

    if (!confirmado) return;
    for (const id of naSala) {
      if (!this.voz.has(id) && this.eu < id) this.ligarVoz(id);
    }
  }

  // ── Voz ────────────────────────────────────────────────────────────────────

  novaPc() {
    return new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
  }

  criarVoz(id) {
    const pc = this.novaPc();
    // O Chromium só entrega o áudio remoto ao WebAudio se o stream estiver num elemento
    // de mídia; ele fica mudo e o som real sai pelo mixer.
    const audio = new Audio();
    audio.muted = true;
    const entrada = { pc, audio, stream: null, fonte: null, ganho: this.ctx.createGain() };
    entrada.ganho.connect(this.mestre);
    this.voz.set(id, entrada);
    this.aplicarVolume(id);

    pc.onicecandidate = (e) => {
      if (e.candidate) this.enviar({ type: 'sinal', para: id, dados: { k: 'voz', cand: e.candidate } });
    };
    pc.ontrack = (e) => {
      entrada.stream = e.streams[0] || new MediaStream([e.track]);
      audio.srcObject = entrada.stream;
      audio.play().catch(() => {});
      entrada.fonte?.disconnect();
      entrada.fonte = this.analisar(id, entrada.stream);
      entrada.fonte.connect(entrada.ganho);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && this.voz.get(id)?.pc === pc) {
        this.fecharVoz(id);
        if (this.eu < id && this.membrosNaSala.has(id)) setTimeout(() => this.ligarVoz(id), 1000);
      }
      this.aoMudar();
    };
    return entrada;
  }

  async ligarVoz(id) {
    const { pc } = this.criarVoz(id);
    const mic = await this.micPronto;
    for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
    await pc.setLocalDescription(await pc.createOffer());
    this.enviar({ type: 'sinal', para: id, dados: { k: 'voz', sdp: pc.localDescription } });
  }

  fecharVoz(id) {
    const v = this.voz.get(id);
    if (!v) return;
    v.pc.close();
    v.audio.srcObject = null;
    v.fonte?.disconnect();
    v.ganho.disconnect();
    this.voz.delete(id);
    this.analisadores.delete(id);
    this.falando.delete(id);
  }

  // Volume local (só para mim) de uma pessoa: 0 a 2 (= 200%).
  aplicarVolume(id) {
    const v = this.voz.get(id);
    if (!v) return;
    const { vol, mudo } = this.volumeDe(id);
    const alvo = mudo || !this.podeFalar(id) ? 0 : Math.max(0, Math.min(2, vol));
    v.ganho.gain.setTargetAtTime(alvo, this.ctx.currentTime, 0.02);
  }

  // ── Sinalização ────────────────────────────────────────────────────────────

  // Processa os sinais de cada pessoa em ordem (um ICE candidate não pode passar na frente do offer).
  sinal(de, dados) {
    this.filas ||= new Map();
    const fila = (this.filas.get(de) || Promise.resolve()).then(() => this.tratarSinal(de, dados));
    this.filas.set(de, fila);
    return fila;
  }

  async tratarSinal(de, dados) {
    try {
      switch (dados.k) {
        case 'voz': return await this.sinalVoz(de, dados);
        case 'tela-pedir': return await this.adicionarEspectador(de);
        case 'tela-parar': return this.fecharEspectador(de);
        case 'tela': return await this.sinalTela(de, dados);
      }
    } catch (e) {
      console.warn('sinal', dados.k, e);
    }
  }

  async sinalVoz(de, { sdp, cand }) {
    if (!this.canal) return;
    if (sdp && sdp.type === 'offer') {
      this.fecharVoz(de);
      const { pc } = this.criarVoz(de);
      await pc.setRemoteDescription(sdp);
      const mic = await this.micPronto;
      for (const t of mic.getAudioTracks()) pc.addTrack(t, mic);
      await pc.setLocalDescription(await pc.createAnswer());
      this.enviar({ type: 'sinal', para: de, dados: { k: 'voz', sdp: pc.localDescription } });
    } else if (sdp && sdp.type === 'answer') {
      await this.voz.get(de)?.pc.setRemoteDescription(sdp);
    } else if (cand) {
      await this.voz.get(de)?.pc.addIceCandidate(cand);
    }
  }

  // ── Mudo / surdo / saída ───────────────────────────────────────────────────

  setMudo(v) {
    this.mudo = v;
    this.aplicarMudo();
  }

  setSurdo(v) {
    this.surdo = v;
    this.mestre.gain.setTargetAtTime(v ? 0 : 1, this.ctx.currentTime, 0.02);
    this.aplicarMudo();
  }

  aplicarMudo() {
    const fechado = this.mudo || this.surdo || this.semPermissaoFala;
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !fechado));
  }

  setSaida(id) {
    this.ctx.setSinkId?.(id || '').catch(() => {});
  }

  // ── Transmitir tela ────────────────────────────────────────────────────────

  // som: { modo: 'nenhum' | 'sistema' | 'app', hwnd }
  async transmitir(fonteId, som, qualidade) {
    if (!this.canal) throw new Error('Entre em uma sala de voz para transmitir.');
    this.pararTransmissao(false);
    this.qualidade = QUALIDADES[qualidade] || QUALIDADES['720p60'];
    const { width, height, fps } = this.qualidade;

    const sistema = som.modo === 'sistema';
    await window.resenha.escolherFonte(fonteId, sistema);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps } },
      audio: sistema
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            // Todo o som do PC menos o próprio Resenha (os amigos não se ouvem de volta).
            restrictOwnAudio: true,
            suppressLocalAudioPlayback: false,
          }
        : false,
    });

    if (som.modo === 'app') {
      try {
        this.audioApp = await AudioDeApp.iniciar(som.hwnd);
        stream.addTrack(this.audioApp.faixa);
      } catch (e) {
        stream.getTracks().forEach((t) => t.stop());
        throw e;
      }
    }

    const video = stream.getVideoTracks()[0];
    video.contentHint = 'motion';
    video.addEventListener('ended', () => this.pararTransmissao());
    this.tela = stream;
    this.enviar({ type: 'stream', ativo: true });
    this.aoMudar();
    return stream;
  }

  pararTransmissao(avisar = true) {
    if (!this.tela) return;
    this.tela.getTracks().forEach((t) => t.stop());
    this.tela = null;
    this.audioApp?.parar();
    this.audioApp = null;
    for (const id of [...this.espectadores.keys()]) this.fecharEspectador(id);
    if (avisar) this.enviar({ type: 'stream', ativo: false });
    this.aoMudar();
  }

  async adicionarEspectador(id) {
    if (!this.tela || !this.membrosNaSala.has(id)) return;
    this.fecharEspectador(id);
    const pc = this.novaPc();
    this.espectadores.set(id, pc);

    for (const track of this.tela.getTracks()) {
      const t = pc.addTransceiver(track, { direction: 'sendonly', streams: [this.tela] });
      if (track.kind === 'video') preferirCodec(t, 'video/H264');
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.enviar({ type: 'sinal', para: id, dados: { k: 'tela', cand: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.connectionState) && this.espectadores.get(id) === pc) this.fecharEspectador(id);
    };
    await pc.setLocalDescription(await pc.createOffer());
    this.enviar({ type: 'sinal', para: id, dados: { k: 'tela', sdp: pc.localDescription } });
    this.aoMudar();
  }

  fecharEspectador(id) {
    const pc = this.espectadores.get(id);
    if (!pc) return;
    pc.close();
    this.espectadores.delete(id);
    this.aoMudar();
  }

  async limitarEnvio(pc) {
    const { fps, kbps } = this.qualidade;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== 'video') continue;
      const p = sender.getParameters();
      if (!p.encodings?.length) p.encodings = [{}];
      p.encodings[0].maxBitrate = kbps * 1000;
      p.encodings[0].maxFramerate = fps;
      p.degradationPreference = 'maintain-framerate';
      await sender.setParameters(p).catch(() => {});
    }
  }

  // ── Assistir transmissão de alguém ─────────────────────────────────────────

  assistir(id) {
    if (this.assistindo.has(id)) return;
    this.assistindo.set(id, { pc: null, stream: null });
    this.enviar({ type: 'sinal', para: id, dados: { k: 'tela-pedir' } });
    this.aoMudar();
  }

  pararDeAssistir(id, avisar = true) {
    const a = this.assistindo.get(id);
    if (!a) return;
    a.pc?.close();
    this.assistindo.delete(id);
    if (avisar) this.enviar({ type: 'sinal', para: id, dados: { k: 'tela-parar' } });
    this.aoMudar();
  }

  async sinalTela(de, { sdp, cand }) {
    if (sdp?.type === 'offer') {
      const a = this.assistindo.get(de);
      if (!a) return; // não pedi para assistir
      a.pc?.close();
      const pc = this.novaPc();
      a.pc = pc;
      pc.onicecandidate = (e) => {
        if (e.candidate) this.enviar({ type: 'sinal', para: de, dados: { k: 'tela', cand: e.candidate } });
      };
      pc.ontrack = (e) => {
        try { e.receiver.jitterBufferTarget = 0; } catch {}
        a.stream = e.streams[0];
        this.aoMudar();
      };
      pc.onconnectionstatechange = () => this.aoMudar();
      await pc.setRemoteDescription(sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      this.enviar({ type: 'sinal', para: de, dados: { k: 'tela', sdp: pc.localDescription } });
    } else if (sdp?.type === 'answer') {
      const pc = this.espectadores.get(de);
      if (!pc) return;
      await pc.setRemoteDescription(sdp);
      await this.limitarEnvio(pc);
    } else if (cand) {
      const pc = this.espectadores.get(de) || this.assistindo.get(de)?.pc;
      await pc?.addIceCandidate(cand);
    }
  }

  // ── Quem está falando ──────────────────────────────────────────────────────

  // Liga um stream a um analisador e devolve o nó de origem (para o mixer reaproveitar).
  analisar(id, stream) {
    const fonte = this.ctx.createMediaStreamSource(stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 512;
    fonte.connect(an);
    this.analisadores.set(id, an);
    return fonte;
  }

  iniciarDeteccaoFala() {
    clearInterval(this.timerFala);
    const buf = new Float32Array(512);
    this.timerFala = setInterval(() => {
      let mudou = false;
      for (const [id, an] of this.analisadores) {
        const silenciado = id === this.eu
          ? this.mudo || this.surdo || this.semPermissaoFala
          : this.volumeDe(id).mudo || !this.podeFalar(id);
        const limiar = id === this.eu ? this.limiarLocal || LIMIAR_FALA : LIMIAR_FALA;
        const fala = nivelRms(an, buf) > limiar && !silenciado;
        if (fala !== this.falando.has(id)) {
          fala ? this.falando.add(id) : this.falando.delete(id);
          mudou = true;
        }
      }
      if (mudou) this.aoMudar('fala');
    }, 120);
  }

  async estatisticas(id) {
    const pc = this.assistindo.get(id)?.pc;
    if (!pc) return '';
    const rel = await pc.getStats();
    const partes = [];
    rel.forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'video') {
        if (r.frameWidth) partes.push(`${r.frameWidth}×${r.frameHeight}`);
        if (r.framesPerSecond) partes.push(`${Math.round(r.framesPerSecond)} fps`);
      }
      if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded' && r.currentRoundTripTime != null) {
        partes.push(`${Math.round(r.currentRoundTripTime * 1000)} ms`);
      }
    });
    return partes.join(' · ');
  }
}

// ── Áudio de um único aplicativo ─────────────────────────────────────────────
// O processo principal roda um ajudante nativo (Windows Process Loopback) que captura
// só o som do app escolhido e manda PCM 16-bit estéreo 48 kHz; aqui ele vira uma faixa.
const AudioDeApp = {
  async iniciar(hwnd) {
    const r = await window.resenha.audioApp.iniciar(hwnd);
    if (!r.ok) throw new Error(r.erro || 'Não foi possível capturar o som do aplicativo.');
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('pcm-worklet.js');
    const no = new AudioWorkletNode(ctx, 'pcm-player', { outputChannelCount: [2] });
    const destino = ctx.createMediaStreamDestination();
    no.connect(destino);
    const parar = window.resenha.audioApp.aoDados((dados) => no.port.postMessage(dados, [dados.buffer]));
    return {
      faixa: destino.stream.getAudioTracks()[0],
      parar() {
        parar();
        window.resenha.audioApp.parar();
        ctx.close().catch(() => {});
      },
    };
  },
};

// Teste do microfone nas configurações (não entra na call). Mede o nível do som JÁ
// processado (o que os outros recebem) e, se pedido, toca de volta para você ouvir.
class TesteMic {
  async iniciar(opcoesMic, aoNivel, { ouvir = false, saidaId = '' } = {}) {
    this.parar();
    const id = (this.geracao = (this.geracao || 0) + 1);
    const mic = await abrirMic(opcoesMic);
    if (id !== this.geracao) { mic.parar(); return; } // outro teste começou enquanto abria
    this.mic = mic;
    this.stream = mic.stream;
    this.ctx = new AudioContext();
    const fonte = this.ctx.createMediaStreamSource(mic.stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 1024;
    fonte.connect(an);
    if (ouvir) {
      if (saidaId) await this.ctx.setSinkId?.(saidaId).catch(() => {});
      fonte.connect(this.ctx.destination);
    }
    const buf = new Float32Array(1024);
    const tick = () => {
      aoNivel(nivelRms(an, buf));
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  parar() {
    this.geracao = (this.geracao || 0) + 1;
    cancelAnimationFrame(this.raf);
    this.mic?.parar();
    this.ctx?.close().catch(() => {});
    this.mic = null;
    this.stream = null;
    this.ctx = null;
  }
}

function preferirCodec(transceiver, mime) {
  const caps = RTCRtpSender.getCapabilities?.('video');
  if (!caps) return;
  const pref = caps.codecs.filter((c) => c.mimeType.toLowerCase() === mime.toLowerCase());
  if (!pref.length) return;
  const resto = caps.codecs.filter((c) => c.mimeType.toLowerCase() !== mime.toLowerCase());
  try { transceiver.setCodecPreferences([...pref, ...resto]); } catch {}
}

window.Chamada = Chamada;
window.TesteMic = TesteMic;
window.LIMIAR_FALA = LIMIAR_FALA;
