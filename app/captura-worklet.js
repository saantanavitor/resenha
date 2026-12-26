// Junta o áudio do microfone em blocos de 20 ms (960 amostras a 48 kHz, mono) e manda
// pela porta. Usado para codificar a voz em Opus quando ela vai pelo servidor.
const BLOCO = 960;

class Captura extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(BLOCO);
    this.n = 0;
  }

  process(entradas) {
    const canal = entradas[0]?.[0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      this.buf[this.n++] = canal[i];
      if (this.n === BLOCO) {
        this.port.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(BLOCO);
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('captura-voz', Captura);
