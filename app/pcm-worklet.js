// Toca PCM 16-bit estéreo (48 kHz, intercalado) que chega pela porta, com um buffer
// curto: começa após ~40 ms acumulados e descarta o excesso se passar de ~200 ms,
// para o som da transmissão não ir ficando atrasado.
const TAMANHO = 48000; // 1 s de quadros
const INICIO = 48000 * 0.04;
const MAXIMO = 48000 * 0.2;

class PcmPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.esq = new Float32Array(TAMANHO);
    this.dir = new Float32Array(TAMANHO);
    this.ler = 0;
    this.escrever = 0;
    this.tocando = false;
    this.port.onmessage = (e) => this.receber(new Int16Array(e.data.buffer, e.data.byteOffset, e.data.byteLength >> 1));
  }

  disponivel() {
    return (this.escrever - this.ler + TAMANHO) % TAMANHO;
  }

  receber(pcm) {
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      this.esq[this.escrever] = pcm[i] / 32768;
      this.dir[this.escrever] = pcm[i + 1] / 32768;
      this.escrever = (this.escrever + 1) % TAMANHO;
      if (this.escrever === this.ler) this.ler = (this.ler + 1) % TAMANHO; // estourou: perde o mais antigo
    }
    if (this.disponivel() > MAXIMO) this.ler = (this.escrever - INICIO + TAMANHO) % TAMANHO;
  }

  process(_entradas, saidas) {
    const [esq, dir] = saidas[0];
    const n = esq.length;
    if (!this.tocando && this.disponivel() >= INICIO) this.tocando = true;
    if (!this.tocando || this.disponivel() < n) {
      this.tocando = this.tocando && this.disponivel() > 0;
      return true; // silêncio (saídas já vêm zeradas)
    }
    for (let i = 0; i < n; i++) {
      esq[i] = this.esq[this.ler];
      dir[i] = this.dir[this.ler];
      this.ler = (this.ler + 1) % TAMANHO;
    }
    return true;
  }
}

registerProcessor('pcm-player', PcmPlayer);
