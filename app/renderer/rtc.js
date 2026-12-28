// Voz e transmissão de tela, direto entre os PCs (WebRTC).
//
// Voz: cada par de pessoas na casa tem uma conexão só de áudio, que fica pronta o tempo todo.
// O microfone só é enviado para quem está perto o bastante para ouvir (ver "alcance"): quem
// está em outro cômodo não recebe nada, nem silenciado. Quem tem o menor id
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
const ESPERA_TELA = 9000; // ms esperando o vídeo por um caminho antes de tentar outro
const soPorPonte = new Set(); // com quem a rede não deixa conectar direto: depois de uma queda, já vai pelo repasse
const MAX_REPASSES = 3; // para quantas pessoas eu repasso o vídeo de alguém
const ESPERA_CONEXAO = 10000; // ms tentando antes de avisar "sem conexão com fulano"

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

// Microfone escolhido; se ele sumiu (desconectado, id trocado) ou está preso em outro
// programa, usa o padrão do Windows.
async function capturarMic(micId, ruido) {
  const pedir = (deviceId) => navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId,
      echoCancellation: true,
      noiseSuppression: ruido === 'navegador',
      autoGainControl: true,
      channelCount: 1,
    },
  });
  if (!micId) return { bruto: await pedir() };
  try {
    return { bruto: await pedir({ exact: micId }) };
  } catch (e) {
    console.warn('microfone escolhido falhou:', e.name, e.message);
    return { bruto: await pedir(), aviso: 'O microfone escolhido não está disponível. Usando o padrão.' };
  }
}

// Sem microfone nenhum: faixa muda, só para poder entrar e ouvir os outros.
function micMudo() {
  const ctx = new AudioContext({ sampleRate: 48000 });
  return { stream: ctx.createMediaStreamDestination().stream, parar: () => ctx.close().catch(() => {}) };
}

const MOTIVOS_MIC = {
  NotFoundError: 'nenhum microfone encontrado',
  NotAllowedError: NO_NAVEGADOR ? 'o navegador está sem permissão para usar o microfone (libere nas permissões deste site)' : 'o Windows está bloqueando o microfone (Configurações → Privacidade → Microfone)',
  NotReadableError: 'outro programa está usando o microfone',
};
const motivoMic = (e) => MOTIVOS_MIC[e.name] || [e.name, e.message].filter(Boolean).join(': ');

async function abrirMic({ micId = '', ruido = 'rnnoise', gate = true, gateDb = -50 } = {}) {
  const { bruto, aviso } = await capturarMic(micId, ruido);
  const pararBruto = () => bruto.getTracks().forEach((t) => t.stop());
  const ia = PROCESSADORES[ruido];
  if (!ia && !gate) return { stream: bruto, bruto, parar: pararBruto, aviso };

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
      bruto,
      aviso,
      parar() {
        pararBruto();
        for (const no of nos) no.port.postMessage('destroy');
        ctx.close().catch(() => {});
      },
    };
  } catch (e) {
    ctx.close().catch(() => {});
    if (NO_NAVEGADOR) return { stream: bruto, bruto, parar: pararBruto, aviso }; // navegador sem o filtro: vai o som direto
    pararBruto();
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
  constructor({ enviar, eu, iceServers, aoMudar, volumeDe, podeFalar, semP2P, alcance, mesmoComodo, aoPerderTela }) {
    this.semP2P = !!semP2P;
    this.enviar = enviar; // (msg) => void, via WebSocket do grupo
    this.eu = eu;
    this.iceServers = iceServers;
    this.aoMudar = aoMudar || (() => {});
    this.volumeDe = volumeDe || (() => ({ vol: 1, mudo: false })); // volume local de cada pessoa
    this.podeFalar = podeFalar || (() => true); // quem não pode falar não é tocado

    this.alcance = alcance || (() => 1); // (id) => 0..1: quanto eu e essa pessoa nos ouvimos
    this.mesmoComodo = mesmoComodo || (() => true); // só dá para assistir a tela de quem está no mesmo cômodo

    this.aoPerderTela = aoPerderTela || (() => {}); // quem eu assistia caiu

    this.canal = null;
    this.mic = null;
    this.micPronto = null;
    this.mudo = false;
    this.surdo = false;
    this.soComTecla = this.teclaApertada = false;
    this.semPermissaoFala = false;

    // Mixer de saída: cada voz -> ganho próprio -> mestre (ensurdecer) -> alto-falante
    // 48 kHz fixo: é a taxa do Opus e do player da voz retransmitida pelo servidor.
    this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    this.mestre = this.ctx.createGain();
    this.mestre.connect(this.ctx.destination);

    this.voz = new Map(); // membroId -> { pc, audio, stream, fonte, ganho }
    this.membrosNaSala = new Set();

    this.tela = null; // MediaStream da minha transmissão
    this.audioApp = null; // captura de áudio de um aplicativo (quando usada)
    this.qualidade = QUALIDADES['720p60'];
    this.espectadores = new Map(); // membroId -> RTCPeerConnection (eu transmitindo)
    this.assistindo = new Map(); // membroId -> { pc, stream, ok, n, por, oculto, pedidos, ... } (ver tentarTela)
    this.indiretos = new Map(); // quem me assiste pelo repasse -> quem repassa
    this.repasses = new Map(); // "dono|para" -> { pc, dono, para, n }: vídeo dos outros que eu repasso
    this.tentativaTela = Date.now();

    this.falando = new Set();
    this.analisadores = new Map(); // membroId -> AnalyserNode
    this.fonteMic = null;
    this.timerFala = null;
  }

  // ── Entrar / sair da sala ──────────────────────────────────────────────────

  async entrar(canalId, opcoesMic, aviso = {}) {
    this.canal = canalId;
    this.avisoMic = null;
    this.micPronto = abrirMic(opcoesMic).catch((e) => {
      console.warn('sem microfone:', e.name, e.message);
      return { ...micMudo(), aviso: `Você entrou só ouvindo: ${motivoMic(e)}.` };
    }).then((mic) => {
      this.avisoMic = mic.aviso || null;
      this.usarMic(mic, opcoesMic);
      return mic.stream;
    });
    try {
      await this.micPronto;
    } catch (e) {
      this.canal = null;
      throw e;
    }
    if (this.canal !== canalId) return; // saiu enquanto o microfone abria
    this.enviar({ type: 'casa-entrar', ...aviso });
    this.iniciarDeteccaoFala();
    clearInterval(this.timerRelay);
    this.timerRelay = setInterval(() => this.atualizarRelay(), 1000);
  }

  usarMic(mic, opcoes = {}) {
    this.micObj = mic;
    this.mic = mic.stream;
    // Com o gate ligado, "falando" é o que passa pelo gate; sem ele, o limiar padrão.
    this.limiarLocal = opcoes.gate ? Math.max(dbParaRms(opcoes.gateDb ?? -50), 0.003) : LIMIAR_FALA;
    this.aplicarMudo();
    this.fonteMic?.disconnect();
    this.fonteMic = this.analisar(this.eu, mic.stream);
    this.relay?.usarMic(mic.stream);
  }

  // Troca o microfone (ou a supressão de ruído) sem sair da sala.
  async trocarMic(opcoesMic) {
    if (!this.canal) return;
    const novo = await abrirMic(opcoesMic);
    const faixa = novo.stream.getAudioTracks()[0];
    for (const v of this.voz.values()) if (v.enviando) await v.sender?.replaceTrack(faixa);
    const antigo = this.micObj;
    this.usarMic(novo, opcoesMic);
    this.micPronto = Promise.resolve(novo.stream);
    antigo?.parar();
  }

  sair() {
    if (!this.canal) return;
    this.pararTransmissao(false);
    for (const id of [...this.assistindo.keys()]) this.pararDeAssistir(id);
    for (const id of [...this.voz.keys()]) this.fecharVoz(id);
    this.relay?.parar();
    this.relay = null;
    clearInterval(this.timerRelay);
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

    for (const id of [...this.voz.keys()]) if (!naSala.has(id)) this.fecharVoz(id, true);
    for (const id of [...(this.tentandoDesde?.keys() || [])]) if (!naSala.has(id)) this.tentandoDesde.delete(id);
    for (const id of [...this.assistindo.keys()]) {
      const m = membros.find((x) => x.id === id);
      if (naSala.has(id) && m.stream) continue;
      const via = this.assistindo.get(id);
      this.pararDeAssistir(id, false);
      if (!naSala.has(id) && !via.oculto) this.aoPerderTela(id);
    }
    for (const id of [...this.indiretos.keys()]) if (!naSala.has(id)) this.indiretos.delete(id);
    for (const r of [...this.repasses.values()]) if (!naSala.has(r.para)) this.fecharRepasse(r.dono, r.para);
    for (const id of [...this.espectadores.keys()]) if (!naSala.has(id)) this.fecharEspectador(id);
    this.aplicarAlcance();

    // Sem permissão de falar: o próprio microfone fica fechado.
    this.semPermissaoFala = !this.podeFalar(this.eu);
    this.aplicarMudo();

    if (!confirmado) return;
    this.tentandoDesde ||= new Map();
    for (const id of naSala) {
      if (!this.tentandoDesde.has(id) && this.voz.get(id)?.pc.connectionState !== 'connected') {
        this.tentandoDesde.set(id, Date.now());
        setTimeout(() => this.aoMudar(), ESPERA_CONEXAO + 100);
      }
      if (!this.voz.has(id) && this.eu < id) this.ligarVoz(id);
    }
  }

  // Alguém (ou eu) andou: abre ou fecha o envio da minha voz e ajusta o volume de cada um.
  aplicarAlcance() {
    if (!this.canal) return;
    for (const [id, v] of this.voz) {
      this.aplicarEnvio(id, v);
      this.aplicarVolume(id);
    }
    for (const id of this.relay?.ganhos.keys() || []) if (!this.voz.has(id)) this.aplicarVolume(id);
    if (this.relay) for (const id of [...this.relay.destinos]) if (!this.alcance(id)) this.relay.destinos.delete(id);
    for (const id of [...this.assistindo.keys()]) if (!this.mesmoComodo(id)) this.pararDeAssistir(id);
    for (const id of [...this.espectadores.keys()]) if (!this.mesmoComodo(id)) this.fecharEspectador(id);
    for (const id of [...this.indiretos.keys()]) if (!this.mesmoComodo(id)) this.indiretos.delete(id);
    for (const r of [...this.repasses.values()]) if (!this.mesmoComodo(r.para)) this.fecharRepasse(r.dono, r.para, true);
  }

  aplicarEnvio(id, v) {
    const enviar = this.alcance(id) > 0;
    if (!v.sender || v.enviando === enviar) return;
    v.enviando = enviar;
    v.sender.replaceTrack(enviar ? this.mic?.getAudioTracks()[0] || null : null).catch(() => { v.enviando = null; });
  }

  // ── Voz ────────────────────────────────────────────────────────────────────

  novaPc(_id) {
    if (this.semP2P) return new RTCPeerConnection({ iceServers: [], iceTransportPolicy: 'relay' }); // teste: nunca conecta
    return new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
  }

  // Tenho conexão direta com essa pessoa agora?
  direto(id) {
    return this.voz.get(id)?.pc.connectionState === 'connected';
  }

  criarVoz(id) {
    const pc = this.novaPc(id);
    // O Chromium só entrega o áudio remoto ao WebAudio se o stream estiver num elemento
    // de mídia; ele fica mudo e o som real sai pelo mixer.
    const audio = new Audio();
    audio.muted = true;
    const entrada = { pc, audio, stream: null, fonte: null, ganho: this.ctx.createGain() };
    entrada.ganho.connect(this.mestre);
    this.voz.set(id, entrada);
    // Desde quando tentamos falar com essa pessoa (sobrevive às novas tentativas após falha).
    this.tentandoDesde ||= new Map();
    if (!this.tentandoDesde.has(id)) this.tentandoDesde.set(id, Date.now());
    setTimeout(() => this.aoMudar(), ESPERA_CONEXAO + 100);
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
      if (pc.connectionState === 'connected') { this.tentandoDesde.delete(id); soPorPonte.delete(id); }
      if (pc.connectionState === 'failed' && this.voz.get(id)?.pc === pc) {
        this.fecharVoz(id);
        if (this.eu < id && this.membrosNaSala.has(id)) setTimeout(() => this.ligarVoz(id), 1000);
      }
      this.aoMudar();
    };
    return entrada;
  }

  async ligarVoz(id) {
    const v = this.criarVoz(id);
    const { pc } = v;
    const mic = await this.micPronto;
    v.sender = pc.addTrack(mic.getAudioTracks()[0], mic);
    v.enviando = true;
    this.aplicarEnvio(id, v);
    await pc.setLocalDescription(await pc.createOffer());
    this.enviar({ type: 'sinal', para: id, dados: { k: 'voz', sdp: pc.localDescription } });
  }

  // Pessoas da sala com quem a voz não conectou depois de ESPERA_CONEXAO.
  semConexao() {
    const agora = Date.now();
    return [...this.membrosNaSala].filter((id) => {
      const v = this.voz.get(id);
      if (v?.pc.connectionState === 'connected') return false;
      const desde = this.tentandoDesde?.get(id);
      return desde != null && agora - desde > ESPERA_CONEXAO;
    });
  }

  // Ainda nos primeiros segundos, tentando conectar com alguém?
  conectandoAinda() {
    const agora = Date.now();
    return [...this.membrosNaSala].some((id) => {
      if (this.voz.get(id)?.pc.connectionState === 'connected') return false;
      const desde = this.tentandoDesde?.get(id);
      return desde == null || agora - desde <= ESPERA_CONEXAO;
    });
  }

  fecharVoz(id, saiu = false) {
    if (saiu) this.tentandoDesde?.delete(id);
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
    const { vol, mudo } = this.volumeDe(id);
    const alvo = mudo || !this.podeFalar(id) ? 0 : Math.max(0, Math.min(2, vol)) * this.alcance(id);
    this.voz.get(id)?.ganho.gain.setTargetAtTime(alvo, this.ctx.currentTime, 0.02);
    this.relay?.ganhos.get(id)?.gain.setTargetAtTime(alvo, this.ctx.currentTime, 0.02);
  }

  // ── Voz pelo servidor (quando a conexão direta falha) ─────────────────────

  // A cada segundo: quem está sem conexão direta passa a receber minha voz pelo
  // servidor; quem conectou direto sai do relay.
  atualizarRelay() {
    if (!this.canal || !this.mic) return;
    const sem = new Set(this.semConexao().filter((id) => this.alcance(id) > 0));
    if (sem.size && !this.relay) this.relay = new RelayVoz(this);
    if (!this.relay) return;
    const antes = [...this.relay.destinos].sort().join();
    for (const id of sem) this.relay.destinos.add(id);
    for (const id of [...this.relay.destinos]) if (!sem.has(id)) this.relay.destinos.delete(id);
    this.relay.atualizar();
    if ([...this.relay.destinos].sort().join() !== antes) this.aoMudar();
  }

  receberRelay(de, d) {
    if (!this.canal || !this.membrosNaSala.has(de)) return;
    if (this.voz.get(de)?.pc.connectionState === 'connected') return; // já tem conexão direta
    this.relay ||= new RelayVoz(this);
    this.relay.receber(de, d);
  }

  // Essa pessoa está falando comigo pelo servidor?
  viaServidor(id) {
    return !!this.relay && (this.relay.destinos.has(id) || this.relay.recebendo(id));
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
        case 'tela-pedir': return await this.adicionarEspectador(de, dados);
        case 'tela-parar':
          if (dados.o) return this.fecharRepasse(dados.o, de);
          this.indiretos.delete(de);
          this.fecharEspectador(de);
          return this.aoMudar();
        case 'tela-oculta': return this.marcarOculto(de, dados.oc);
        case 'tela-ponte': return this.indicarPonte(de, dados);
        case 'tela-via': return this.usarPonte(de, dados);
        case 'tela-repassar': return this.aceitarRepasse(de, dados);
        case 'tela-fim': return this.repasseAcabou(de, dados);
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
      const v = this.criarVoz(de);
      const { pc } = v;
      await pc.setRemoteDescription(sdp);
      const mic = await this.micPronto;
      v.sender = pc.addTrack(mic.getAudioTracks()[0], mic);
      v.enviando = true;
      this.aplicarEnvio(de, v);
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

  // Apertar para falar: ligado, o microfone só abre com a tecla apertada.
  setTecla(ligado, apertada) {
    this.soComTecla = ligado;
    this.teclaApertada = apertada;
    this.aplicarMudo();
  }

  calado() {
    return this.mudo || this.surdo || this.semPermissaoFala || (this.soComTecla && !this.teclaApertada);
  }

  aplicarMudo() {
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !this.calado()));
  }

  setSaida(id) {
    this.ctx.setSinkId?.(id || '').catch(() => {});
  }

  // ── Transmitir tela ────────────────────────────────────────────────────────

  // som: { modo: 'nenhum' | 'sistema' | 'app' | 'apps' | 'site', hwnd, fora }
  async transmitir(fonteId, som, qualidade) {
    if (!this.canal) throw new Error('Entre em casa para transmitir.');
    this.pararTransmissao(false);
    this.qualidade = QUALIDADES[qualidade] || QUALIDADES['720p60'];
    const { width, height, fps } = this.qualidade;

    const sistema = som.modo === 'sistema' || som.modo === 'site';
    await window.resenha.escolherFonte(fonteId, sistema);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps } },
      audio: sistema
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            // Todo o som do PC menos o próprio Resenha (os amigos não se ouvem de volta).
            restrictOwnAudio: som.modo !== 'site', // o site do cinema toca dentro do Resenha
            suppressLocalAudioPlayback: false,
          }
        : false,
      ...(NO_NAVEGADOR && {
        selfBrowserSurface: 'exclude', // a própria casa não aparece na lista
        surfaceSwitching: 'include',
        // Sem como tirar as vozes daqui do som do PC, só o som de uma guia: senão os amigos se ouvem de volta.
        systemAudio: navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio ? 'include' : 'exclude',
      }),
    });
    if (!this.canal) { // saiu de casa com a janela de escolha aberta
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Entre em casa para transmitir.');
    }

    if (som.modo === 'app' || som.modo === 'apps') {
      try {
        this.audioApp = await AudioDeApp.iniciar(som.modo === 'app' ? { hwnd: som.hwnd } : { fora: som.fora });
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
    this.doSite = som.modo === 'site';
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
    this.indiretos.clear();
    if (avisar) this.enviar({ type: 'stream', ativo: false });
    this.aoMudar();
  }

  // A internet caiu: solta a captura sem parar, para continuar dela quando eu voltar.
  soltarTela() {
    if (!this.tela) return null;
    const { tela, audioApp, doSite, qualidade } = this;
    this.tela = this.audioApp = null;
    // Sem redesenhar aqui: o cinema acharia que a transmissão acabou e fecharia o Stremio.
    for (const pc of this.espectadores.values()) pc.close();
    this.espectadores.clear();
    this.indiretos.clear();
    return { tela, audioApp, doSite, qualidade };
  }

  retomarTela(guardada) {
    const video = guardada.tela.getVideoTracks()[0];
    if (!this.canal || this.tela || video?.readyState !== 'live') return false;
    Object.assign(this, guardada);
    video.addEventListener('ended', () => this.pararTransmissao());
    this.enviar({ type: 'stream', ativo: true });
    this.aoMudar();
    return true;
  }

  // Quantas pessoas veem a minha tela: direto ou pelo repasse de alguém.
  quantosAssistem() {
    const todos = new Set(this.indiretos.keys());
    for (const [id, pc] of this.espectadores) if (!pc.oculto) todos.add(id);
    return todos.size;
  }

  marcarOculto(id, oculto) {
    const pc = this.espectadores.get(id);
    if (pc) pc.oculto = !!oculto;
    this.aoMudar();
  }

  // Essa pessoa não consegue receber direto de mim: escolhe no cômodo alguém que conecte com nós dois
  // (de preferência quem já está assistindo) e pede para repassar.
  indicarPonte(para, { n, via, nao }) {
    if (!this.tela || !this.membrosNaSala.has(para) || !this.mesmoComodo(para)) return;
    this.indiretos.delete(para);
    this.fecharEspectador(para);
    const fora = new Set([para, ...(Array.isArray(nao) ? nao : [])]);
    const carga = (id) => [...this.indiretos.values()].filter((x) => x === id).length;
    const vendo = (id) => Number(this.espectadores.get(id)?.connectionState === 'connected');
    const [por = null] = (Array.isArray(via) ? via : [])
      .filter((id) => !fora.has(id) && this.membrosNaSala.has(id) && this.mesmoComodo(id) && this.direto(id) && carga(id) < MAX_REPASSES)
      .sort((x, y) => vendo(y) - vendo(x) || carga(x) - carga(y));
    this.enviar({ type: 'sinal', para, dados: { k: 'tela-via', n, por } });
    if (por) {
      const { fps, kbps } = this.qualidade;
      this.indiretos.set(para, por);
      this.enviar({ type: 'sinal', para: por, dados: { k: 'tela-repassar', para, n, q: { fps, kbps } } });
    }
    this.aoMudar();
  }

  async adicionarEspectador(id, { n, oc } = {}) {
    if (!this.tela || !this.membrosNaSala.has(id) || !this.mesmoComodo(id)) return;
    this.fecharEspectador(id);
    this.indiretos.delete(id);
    const pc = this.novaPc(id);
    pc.n = n; // número da tentativa: resposta de uma tentativa velha não vale para esta
    pc.oculto = !!oc; // só recebe para repassar
    this.espectadores.set(id, pc);

    for (const track of this.tela.getTracks()) {
      const t = pc.addTransceiver(track, { direction: 'sendonly', streams: [this.tela] });
      if (track.kind === 'video') preferirCodec(t, 'video/H264');
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.enviar({ type: 'sinal', para: id, dados: { k: 'tela', l: 'e', n, cand: e.candidate } });
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.connectionState) && this.espectadores.get(id) === pc) this.fecharEspectador(id);
    };
    await pc.setLocalDescription(await pc.createOffer());
    this.enviar({ type: 'sinal', para: id, dados: { k: 'tela', l: 'e', n, sdp: pc.localDescription } });
    this.aoMudar();
  }

  fecharEspectador(id) {
    const pc = this.espectadores.get(id);
    if (!pc) return;
    pc.close();
    this.espectadores.delete(id);
    this.aoMudar();
  }

  async limitarEnvio(pc, { fps, kbps } = this.qualidade) {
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

  // Cada tela aberta tenta sozinha até dar certo: direto com quem transmite e, se a rede dos dois
  // não deixa, por alguém do cômodo que conecte com ambos. "oculto" é a tela que eu só recebo para repassar.
  assistir(id, oculto = false) {
    const ja = this.assistindo.get(id);
    if (ja) {
      if (ja.oculto && !oculto) this.ocultarTela(id, ja, false);
      return;
    }
    this.assistindo.set(id, {
      pc: null, stream: null, ok: false, caiu: false, motivo: null, n: 0, timer: null,
      modo: null, diretas: 0, por: null, nao: new Set(), oculto, pedidos: new Map(),
    });
    this.tentarTela(id);
  }

  // As telas que eu abri para ver.
  telasAbertas() {
    return [...this.assistindo].filter(([, a]) => !a.oculto).map(([id]) => id);
  }

  ocultarTela(id, a, oculto) {
    a.oculto = oculto;
    this.enviar({ type: 'sinal', para: id, dados: { k: 'tela-oculta', oc: oculto } });
    this.aoMudar();
  }

  // Fechei a tela. Se alguém depende de mim para ver, continuo recebendo só para repassar.
  fecharTela(id) {
    const a = this.assistindo.get(id);
    if (a?.pedidos.size) this.ocultarTela(id, a, true);
    else this.pararDeAssistir(id);
  }

  pararDeAssistir(id, avisar = true) {
    const a = this.assistindo.get(id);
    if (!a) return;
    this.assistindo.delete(id);
    clearTimeout(a.timer);
    this.largarRepasses(id, a);
    this.largarPonte(id, a);
    a.pc?.close();
    if (avisar) this.enviar({ type: 'sinal', para: id, dados: { k: 'tela-parar' } });
    this.aoMudar();
  }

  largarPonte(id, a) {
    if (a.por) this.enviar({ type: 'sinal', para: a.por, dados: { k: 'tela-parar', o: id } });
    a.por = null;
  }

  tentarTela(id) {
    const a = this.assistindo.get(id);
    if (!a) return;
    clearTimeout(a.timer);
    this.largarRepasses(id, a);
    this.largarPonte(id, a);
    a.pc?.close();
    a.pc = null;
    a.ok = false;
    a.n = ++this.tentativaTela;
    a.modo = a.oculto || (!soPorPonte.has(id) && a.diretas < (this.direto(id) ? 2 : 1) && !this.semConexao().includes(id)) ? 'direto' : 'ponte';
    this.enviar({ type: 'sinal', para: id, dados: a.modo === 'direto' ? { k: 'tela-pedir', n: a.n, oc: a.oculto }
      : { k: 'tela-ponte', n: a.n, nao: [...a.nao], via: [...this.membrosNaSala].filter((x) => x !== id && this.direto(x)) } });
    this.esperarTela(id, a);
    this.aoMudar();
  }

  esperarTela(id, a, ms = ESPERA_TELA) {
    const { n } = a;
    clearTimeout(a.timer);
    a.timer = setTimeout(() => this.telaFalhou(id, n), ms);
  }

  telaFalhou(id, n) {
    const a = this.assistindo.get(id);
    if (!a || a.n !== n) return;
    if (a.oculto) return this.pararDeAssistir(id); // quem dependia de mim procura outro
    if (a.ok) a.caiu = true;
    else if (a.por) a.nao.add(a.por);
    else if (a.modo === 'direto') a.diretas++;
    else return this.semPonte(id, a, 'antigo');
    this.tentarTela(id);
  }

  // Ninguém pode repassar agora: espera um pouco e recomeça do zero.
  semPonte(id, a, motivo) {
    const { n } = a;
    a.motivo = motivo;
    a.nao.clear();
    a.diretas = 0;
    clearTimeout(a.timer);
    a.timer = setTimeout(() => { if (this.assistindo.get(id) === a && a.n === n) this.tentarTela(id); }, 3000);
    this.aoMudar();
  }

  usarPonte(de, { n, por }) {
    const a = this.assistindo.get(de);
    if (!a || a.n !== n || a.modo !== 'ponte' || a.por) return;
    if (!por) return this.semPonte(de, a, 'ninguem');
    a.por = por;
    a.motivo = null;
    this.esperarTela(de, a, ESPERA_TELA + 3000); // quem repassa pode ainda ter que abrir o vídeo
    this.aoMudar();
  }

  repasseAcabou(de, { o, n }) {
    if (this.assistindo.get(o)?.por === de) this.telaFalhou(o, n);
  }

  telaConectou(id, a) {
    clearTimeout(a.timer);
    if (a.por && !this.direto(id)) soPorPonte.add(id);
    Object.assign(a, { ok: true, caiu: false, motivo: null, diretas: 0 });
    a.nao.clear();
    for (const para of a.pedidos.keys()) this.ligarRepasse(id, para);
    this.aoMudar();
  }

  // ── Repassar o vídeo de alguém ─────────────────────────────────────────────

  aceitarRepasse(dono, { para, n, q }) {
    const antes = this.repasses.has(`${dono}|${para}`) ? 1 : 0;
    // No celular gastaria o pacote de dados; e quem já recebe por repasse não repassa de novo.
    if (noCelular() || !this.membrosNaSala.has(para) || !this.mesmoComodo(para) || !this.mesmoComodo(dono) || !this.direto(para)
      || this.repasses.size - antes >= MAX_REPASSES || this.assistindo.get(dono)?.modo === 'ponte') {
      return this.enviar({ type: 'sinal', para, dados: { k: 'tela-fim', o: dono, n } });
    }
    this.assistir(dono, true);
    const a = this.assistindo.get(dono);
    const limite = (v, max) => (Number.isFinite(v) && v > 0 ? Math.min(v, max) : max);
    a.pedidos.set(para, { n, q: { fps: limite(q?.fps, 60), kbps: limite(q?.kbps, 7000) } });
    if (a.ok) this.ligarRepasse(dono, para);
  }

  async ligarRepasse(dono, para) {
    const a = this.assistindo.get(dono);
    const { n, q } = a.pedidos.get(para);
    const chave = `${dono}|${para}`;
    this.repasses.get(chave)?.pc.close();
    const pc = this.novaPc(para);
    this.repasses.set(chave, { pc, dono, para, n, q });
    this.aoMudar();
    const mandar = (dados) => this.enviar({ type: 'sinal', para, dados: { k: 'tela', l: 'e', o: dono, n, ...dados } });
    try {
      for (const track of a.stream.getTracks()) {
        const t = pc.addTransceiver(track, { direction: 'sendonly', streams: [a.stream] });
        if (track.kind === 'video') preferirCodec(t, 'video/H264');
      }
      pc.onicecandidate = (e) => { if (e.candidate) mandar({ cand: e.candidate }); };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' && this.repasses.get(chave)?.pc === pc) this.fecharRepasse(dono, para, true);
      };
      await pc.setLocalDescription(await pc.createOffer());
      mandar({ sdp: pc.localDescription });
    } catch (e) {
      console.warn('repasse', e);
      if (this.repasses.get(chave)?.pc === pc) this.fecharRepasse(dono, para, true);
    }
  }

  fecharRepasse(dono, para, avisar = false) {
    const chave = `${dono}|${para}`;
    const a = this.assistindo.get(dono);
    const n = a?.pedidos.get(para)?.n ?? this.repasses.get(chave)?.n;
    this.repasses.get(chave)?.pc.close();
    this.repasses.delete(chave);
    a?.pedidos.delete(para);
    if (avisar) this.enviar({ type: 'sinal', para, dados: { k: 'tela-fim', o: dono, n } });
    if (a?.oculto && !a.pedidos.size) this.pararDeAssistir(dono);
    this.aoMudar();
  }

  largarRepasses(dono, a) {
    for (const [para, { n }] of a.pedidos) {
      this.repasses.get(`${dono}|${para}`)?.pc.close();
      this.repasses.delete(`${dono}|${para}`);
      this.enviar({ type: 'sinal', para, dados: { k: 'tela-fim', o: dono, n } });
    }
    a.pedidos.clear();
  }

  // o: de quem é o vídeo, quando vem por repasse; n: número da tentativa; l: 'e' veio de quem envia
  // o vídeo, 'a' de quem assiste. Versões antigas não mandam nenhum dos três.
  async sinalTela(de, { sdp, cand, o, n, l }) {
    const dono = o || de;
    const a = this.assistindo.get(dono);
    const recebo = a && (a.por || dono) === de && (n === undefined || n === a.n) ? a : null;
    const envio = o ? this.repasses.get(`${o}|${de}`) : { pc: this.espectadores.get(de) };
    const enviado = envio?.pc && (n === undefined || n === (o ? envio.n : envio.pc.n)) ? envio.pc : null;
    if (sdp?.type === 'offer') {
      if (!recebo) return; // não pedi para assistir
      a.pc?.close();
      const pc = this.novaPc(de);
      a.pc = pc;
      const mandar = (dados) => this.enviar({ type: 'sinal', para: de, dados: { k: 'tela', l: 'a', o, n, ...dados } });
      pc.onicecandidate = (e) => { if (e.candidate) mandar({ cand: e.candidate }); };
      pc.ontrack = (e) => {
        try { e.receiver.jitterBufferTarget = 0; } catch {}
        a.stream = e.streams[0];
        this.aoMudar();
      };
      pc.onconnectionstatechange = () => {
        if (a.pc !== pc || this.assistindo.get(dono) !== a) return;
        const e = pc.connectionState;
        if (e === 'connected') this.telaConectou(dono, a);
        else if (e === 'failed' || e === 'closed') this.telaFalhou(dono, a.n);
        else if (e === 'disconnected') this.esperarTela(dono, a, 4000); // às vezes volta sozinha
      };
      await pc.setRemoteDescription(sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      mandar({ sdp: pc.localDescription });
    } else if (sdp?.type === 'answer') {
      if (!enviado) return;
      await enviado.setRemoteDescription(sdp);
      await this.limitarEnvio(enviado, envio.q);
    } else if (cand) {
      const pc = l === 'e' ? recebo?.pc : l === 'a' ? enviado : enviado || recebo?.pc;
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
          ? this.calado()
          : this.volumeDe(id).mudo || !this.podeFalar(id) || !this.alcance(id);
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

// ── Voz pelo servidor ────────────────────────────────────────────────────────
// Quando a rede de duas pessoas não permite conexão direta (CGNAT), a voz vai como
// pacotes Opus pelo WebSocket do grupo. Silêncio não é enviado (economiza a cota).
const QUADROS_POR_PACOTE = 3; // 3 × 20 ms por mensagem
const SILENCIO_RMS = 0.0005;

function paraBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function deBase64(texto) {
  const s = atob(texto);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

class RelayVoz {
  constructor(chamada) {
    this.ch = chamada;
    this.destinos = new Set(); // para quem estou mandando minha voz
    this.receptores = new Map(); // de quem estou recebendo: id -> { decoder, no, ganho, an, ts, ultimo }
    this.ganhos = new Map();
    this.stream = chamada.mic;
    this.lote = [];
    this.ts = 0;
    this.playerPronto = chamada.ctx.audioWorklet.addModule('pcm-worklet.js');
  }

  usarMic(stream) {
    this.stream = stream;
    if (this.cap) {
      this.pararCaptura();
      this.atualizar();
    }
  }

  atualizar() {
    if (this.destinos.size && !this.cap) this.iniciarCaptura();
    else if (!this.destinos.size && this.cap) this.pararCaptura();
    for (const [id, r] of this.receptores) {
      if (!this.ch.membrosNaSala.has(id)) this.fecharReceptor(id);
      else if (!this.ch.analisadores.has(id)) this.ch.analisadores.set(id, r.an);
    }
  }

  // ── Enviar ──
  async iniciarCaptura() {
    if (!this.stream) return;
    if (typeof AudioEncoder === 'undefined') { // navegador antigo
      if (!this.avisou) toast('Este navegador não consegue mandar a voz pelo servidor. Tente em outra rede ou atualize o celular.', 7000);
      this.avisou = true;
      return;
    }
    const cap = {};
    this.cap = cap;
    cap.ctx = new AudioContext({ sampleRate: 48000 });
    await cap.ctx.audioWorklet.addModule('captura-worklet.js');
    if (this.cap !== cap) return cap.ctx.close().catch(() => {});
    const no = new AudioWorkletNode(cap.ctx, 'captura-voz', { numberOfInputs: 1, numberOfOutputs: 0 });
    cap.ctx.createMediaStreamSource(this.stream).connect(no);
    cap.encoder = new AudioEncoder({ output: (pedaco) => this.aoCodificar(pedaco), error: (e) => console.warn('opus', e) });
    cap.encoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 24000, opus: { frameDuration: 20000 } });
    no.port.onmessage = (e) => this.aoBloco(e.data);
  }

  aoBloco(f32) {
    const enc = this.cap?.encoder;
    if (!enc || enc.state !== 'configured') return;
    this.ts += 20000;
    let soma = 0;
    for (let i = 0; i < f32.length; i++) soma += f32[i] * f32[i];
    if (this.ch.calado() || Math.sqrt(soma / f32.length) < SILENCIO_RMS) return this.enviarLote();
    enc.encode(new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: f32.length, numberOfChannels: 1, timestamp: this.ts, data: f32 }));
  }

  aoCodificar(pedaco) {
    const b = new Uint8Array(pedaco.byteLength);
    pedaco.copyTo(b);
    this.lote.push(b);
    if (this.lote.length >= QUADROS_POR_PACOTE) this.enviarLote();
  }

  // Pacote: [tamanho (2 bytes)][quadro Opus] repetido.
  enviarLote() {
    if (!this.lote.length) return;
    const total = this.lote.reduce((n, b) => n + 2 + b.length, 0);
    const pacote = new Uint8Array(total);
    let p = 0;
    for (const b of this.lote) {
      pacote[p] = b.length >> 8;
      pacote[p + 1] = b.length & 255;
      pacote.set(b, p + 2);
      p += 2 + b.length;
    }
    this.lote = [];
    const d = paraBase64(pacote);
    for (const id of this.destinos) this.ch.enviar({ type: 'r', p: id, d });
  }

  pararCaptura() {
    const cap = this.cap;
    this.cap = null;
    this.lote = [];
    if (!cap) return;
    try { cap.encoder?.close(); } catch {}
    cap.ctx?.close().catch(() => {});
  }

  // ── Receber ──
  async receber(de, d) {
    if (typeof AudioDecoder === 'undefined') return;
    await this.playerPronto;
    let r = this.receptores.get(de);
    if (!r) {
      const ctx = this.ch.ctx;
      const no = new AudioWorkletNode(ctx, 'pcm-player', { outputChannelCount: [2] });
      const ganho = ctx.createGain();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      no.connect(ganho).connect(this.ch.mestre);
      no.connect(an);
      const decoder = new AudioDecoder({
        output: (dados) => {
          const n = dados.numberOfFrames;
          const f = new Float32Array(n);
          dados.copyTo(f, { planeIndex: 0, format: 'f32-planar' });
          dados.close();
          const pcm = new Int16Array(n * 2);
          for (let i = 0; i < n; i++) {
            const v = Math.max(-1, Math.min(1, f[i])) * 32767;
            pcm[2 * i] = v;
            pcm[2 * i + 1] = v;
          }
          no.port.postMessage(pcm, [pcm.buffer]);
        },
        error: (e) => console.warn('opus', e),
      });
      decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
      r = { decoder, no, ganho, an, ts: 0, ultimo: Date.now() };
      this.receptores.set(de, r);
      this.ganhos.set(de, ganho);
      this.ch.analisadores.set(de, an);
      this.ch.aplicarVolume(de);
      this.ch.aoMudar();
    }
    r.ultimo = Date.now();
    const pacote = deBase64(d);
    for (let p = 0; p + 2 <= pacote.length;) {
      const n = (pacote[p] << 8) | pacote[p + 1];
      const quadro = pacote.subarray(p + 2, p + 2 + n);
      p += 2 + n;
      if (r.decoder.state === 'configured') {
        r.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: (r.ts += 20000), data: quadro }));
      }
    }
  }

  recebendo(id) {
    const r = this.receptores.get(id);
    return !!r && Date.now() - r.ultimo < 60000;
  }

  fecharReceptor(id) {
    const r = this.receptores.get(id);
    if (!r) return;
    try { r.decoder.close(); } catch {}
    r.no.disconnect();
    r.ganho.disconnect();
    this.receptores.delete(id);
    this.ganhos.delete(id);
    if (this.ch.analisadores.get(id) === r.an) this.ch.analisadores.delete(id);
  }

  parar() {
    this.pararCaptura();
    for (const id of [...this.receptores.keys()]) this.fecharReceptor(id);
    this.destinos.clear();
  }
}

// ── Áudio de um ou vários aplicativos ────────────────────────────────────────
// O processo principal roda um ajudante nativo (Windows Process Loopback) que captura só o
// som do app escolhido ({ hwnd }) ou de todos menos alguns ({ fora: ['discord.exe'] }) e manda PCM 16-bit estéreo 48 kHz; aqui ele vira uma faixa.
const AudioDeApp = {
  async iniciar(alvo) {
    const r = await window.resenha.audioApp.iniciar(alvo);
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
