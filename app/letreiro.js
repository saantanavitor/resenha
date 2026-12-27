// O letreiro da sala de jogos: uma placa de madeira com o nome da casa, feita pixel a pixel.
'use strict';

const Letreiro = (() => {
  const L = 128; // cabe entre os dois fliperamas
  const A = 62;
  // Letras de 5x7: cada número é uma linha, com 5 bits.
  const LETRAS = {
    A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
    E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 14], H: [17, 17, 17, 31, 17, 17, 17],
    I: [7, 2, 2, 2, 2, 2, 7], J: [1, 1, 1, 1, 1, 17, 14], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
    Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
    U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17],
    Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
    0: [14, 17, 17, 17, 17, 17, 14], 1: [2, 6, 2, 2, 2, 2, 7], 2: [14, 17, 1, 6, 8, 16, 31], 3: [30, 1, 1, 14, 1, 1, 30], 4: [18, 18, 18, 31, 2, 2, 2],
    5: [31, 16, 30, 1, 1, 17, 14], 6: [14, 16, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 4, 4, 4], 8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 1, 14],
    '&': [12, 18, 20, 8, 21, 18, 13], '-': [0, 0, 0, 7, 0, 0, 0], '.': [0, 0, 0, 0, 0, 0, 1], ',': [0, 0, 0, 0, 0, 1, 2], "'": [1, 1, 0, 0, 0, 0, 0],
    '!': [1, 1, 1, 1, 1, 0, 1], '?': [14, 17, 1, 6, 4, 0, 4], '/': [1, 1, 2, 4, 8, 16, 16], '+': [0, 4, 4, 31, 4, 4, 0], ':': [0, 0, 1, 0, 1, 0, 0], '#': [10, 10, 31, 10, 31, 10, 10],
  };
  const ACENTOS = { '\u0301': [2, 4], '\u0300': [8, 4], '\u0302': [4, 10], '\u0303': [13, 22], '\u0308': [10, 0] }; // duas linhas acima da letra
  const LARGURA = { I: 3, 1: 3, '-': 3, '.': 1, ',': 2, "'": 1, '!': 1, ':': 1 };

  // Uma letra vira pontos acesos em x (0 = esquerda) e y (-3 a 8; 0 é o topo da letra).
  function pontos(ch) {
    const [base, ...marcas] = ch.normalize('NFD').toUpperCase();
    const larg = LARGURA[base] || 5;
    const p = [];
    const linha = (v, y, n) => { for (let i = 0; i < n; i++) if ((v >> (n - 1 - i)) & 1) p.push([i, y]); };
    (LETRAS[base] || []).forEach((v, y) => linha(v, y, larg));
    for (const m of marcas) {
      if (m === '\u0327') p.push([2, 7], [1, 8]); // cedilha
      else if (ACENTOS[m]) ACENTOS[m].forEach((v, i) => linha(larg === 3 ? v >> 1 : v, i - 3, larg));
    }
    return { p, larg };
  }

  const sabe = (ch) => ch === ' ' || !!LETRAS[ch.normalize('NFD')[0].toUpperCase()];
  const medir = (t) => [...t].reduce((n, c) => n + (c === ' ' ? 3 : pontos(c).larg) + 1, -1);

  // Quebra em até "max" linhas de até "cabe" pontos; null se não der.
  function quebrar(palavras, cabe, max) {
    const linhas = [];
    for (const w of palavras) {
      if (medir(w) > cabe) return null;
      const junta = linhas.length ? linhas[linhas.length - 1] + ' ' + w : '';
      if (junta && medir(junta) <= cabe) linhas[linhas.length - 1] = junta;
      else linhas.push(w);
    }
    return linhas.length <= max ? linhas : null;
  }

  function textoEm(palavras) {
    const grande = quebrar(palavras, 56, 2);
    if (grande) return { linhas: grande, grande: true };
    const picado = palavras.flatMap((w) => { // palavra maior que a placa: parte no meio
      const r = [];
      for (const c of w) { if (!r.length || medir(r[r.length - 1] + c) > 110) r.push(''); r[r.length - 1] += c; }
      return r;
    });
    return { linhas: quebrar(picado, 110, 9).slice(0, 3), grande: false };
  }

  // Mapa de pontos da linha; as letras grandes têm o dobro do tamanho, com as quinas suavizadas (Scale2x).
  function linhaEm(texto, grande) {
    const larg = medir(texto);
    const g = Array.from({ length: 13 }, () => new Uint8Array(larg + 1)); // 3 de acento, 7 da letra, 2 de cedilha
    let x = 0;
    for (const c of texto) {
      if (c === ' ') { x += 4; continue; }
      const l = pontos(c);
      for (const [px, py] of l.p) g[py + 3][x + px] = 1;
      x += l.larg + 1;
    }
    if (!grande) return { g, larg, topo: 3, alt: 7 };
    const em = (y, xx) => (g[y] && g[y][xx]) || 0;
    const d = Array.from({ length: 26 }, () => new Uint8Array(larg * 2));
    for (let y = 0; y < 13; y++) for (let i = 0; i < larg; i++) {
      const [c, cima, baixo, esq, dir] = [em(y, i), em(y - 1, i), em(y + 1, i), em(y, i - 1), em(y, i + 1)];
      const misto = cima !== baixo && esq !== dir;
      d[y * 2][i * 2] = misto && esq === cima ? esq : c;
      d[y * 2][i * 2 + 1] = misto && cima === dir ? dir : c;
      d[y * 2 + 1][i * 2] = misto && esq === baixo ? esq : c;
      d[y * 2 + 1][i * 2 + 1] = misto && baixo === dir ? dir : c;
    }
    return { g: d, larg: larg * 2, topo: 6, alt: 14 };
  }

  // Devolve a imagem (RGBA) da placa com o nome.
  function criar(nome) {
    const limpo = [...String(nome).normalize('NFC')].map((c) => (sabe(c) ? c : ' ')).join('').trim() || 'Casa';
    const { linhas, grande } = textoEm(limpo.split(/\s+/));
    const mapas = linhas.map((l) => linhaEm(l, grande));
    const acento = linhas.map((l) => /[\u0300-\u0303\u0308]/.test(l.normalize('NFD')));
    const passo = grande ? 5 : 4;
    const folga = (i) => (acento[i] ? (grande ? 5 : 2) : 0);
    const altTexto = mapas.reduce((n, m, i) => n + m.alt + folga(i) + (i ? passo : 0), 0);
    const w = Math.min(L - 2, Math.max(60, Math.max(...mapas.map((m) => m.larg)) + 18) + 1 & ~1);
    const h = Math.min(A - 8, altTexto + 14);
    const x0 = (L - w) / 2;
    const y0 = Math.round((A - 4 - h) / 2) + 3;

    const px = new Uint8ClampedArray(L * A * 4);
    const ponto = (x, y, cor, a = 255) => {
      if (x < 0 || y < 0 || x >= L || y >= A) return;
      const o = (y * L + x) * 4;
      px[o] = cor >> 16; px[o + 1] = (cor >> 8) & 255; px[o + 2] = cor & 255; px[o + 3] = a;
    };
    const caixa = (x, y, lw, lh, cor, a) => { for (let j = y; j < y + lh; j++) for (let i = x; i < x + lw; i++) ponto(i, j, cor, a); };

    caixa(x0 + 3, y0 + 4, w - 2, h, 0x1e1230, 80); // sombra na parede
    for (const cx of [x0 + 9, x0 + w - 11]) for (let y = 0; y < y0; y++) { caixa(cx, y, 2, 1, y % 3 ? 0xc98a4f : 0x5a3527); } // correntes
    caixa(x0 + 1, y0, w - 2, h, 0x2b1a20); // contorno, com as quinas cortadas
    caixa(x0, y0 + 1, w, h - 2, 0x2b1a20);
    caixa(x0 + 1, y0 + 1, w - 2, h - 2, 0xb9763f); // moldura
    caixa(x0 + 1, y0 + 1, w - 2, 1, 0xe0a565);
    caixa(x0 + 1, y0 + h - 2, w - 2, 1, 0x8a5230);
    caixa(x0 + 3, y0 + 3, w - 6, h - 6, 0x2b1a20);
    caixa(x0 + 4, y0 + 4, w - 8, h - 8, 0x4a2b26); // fundo escuro, com os veios da madeira
    for (let y = y0 + 9; y < y0 + h - 5; y += 7) for (let x = x0 + 5; x < x0 + w - 5; x++) if ((x * 7 + y * 13) % 23 > 5) ponto(x, y, 0x422521);

    let y = y0 + Math.floor((h - altTexto) / 2);
    mapas.forEach((m, k) => {
      y += folga(k) + (k ? passo : 0);
      const x = Math.round((L - m.larg) / 2);
      const cada = (faz) => m.g.forEach((l, j) => l.forEach((v, i) => { if (v) faz(x + i, y + j - m.topo, j - m.topo); }));
      cada((i, j) => { ponto(i + 1, j + 1, 0x24131a); if (grande) ponto(i, j + 2, 0x24131a); });
      cada((i, j, dentro) => ponto(i, j, dentro < m.alt * 0.55 ? 0xfff3dc : 0xf6cf72));
      y += m.alt;
    });
    return { w: L, h: A, px };
  }

  return { criar, L, A };
})();
