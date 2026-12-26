// QR code desenhado aqui mesmo, sem mandar o código de acesso para nenhum site.
// Só o que o Resenha precisa: versão 5, correção L, texto de até 106 bytes.
'use strict';

const QR = (() => {
  const N = 37;
  const DADOS = 108;
  const EC = 26;
  const EXP = [];
  const LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

  function correcao(dados) { // Reed-Solomon
    let g = [1];
    for (let i = 0; i < EC; i++) {
      const p = new Array(g.length + 1).fill(0);
      g.forEach((c, k) => { p[k] ^= c; p[k + 1] ^= mul(c, EXP[i]); });
      g = p;
    }
    const r = [...dados, ...new Array(EC).fill(0)];
    for (let i = 0; i < dados.length; i++) {
      const f = r[i];
      if (f) g.forEach((c, k) => { r[i + k] ^= mul(c, f); });
    }
    return r.slice(dados.length);
  }

  function bits(texto) {
    const b = [...new TextEncoder().encode(texto)];
    if (b.length > DADOS - 2) throw new Error('texto longo demais para o QR code');
    const s = [];
    const por = (v, n) => { for (let i = n - 1; i >= 0; i--) s.push((v >> i) & 1); };
    por(4, 4);
    por(b.length, 8);
    for (const x of b) por(x, 8);
    por(0, 4);
    const bytes = [];
    for (let i = 0; i < s.length; i += 8) bytes.push(s.slice(i, i + 8).reduce((a, x) => a * 2 + x, 0));
    for (let k = 0; bytes.length < DADOS; k++) bytes.push(k % 2 ? 0x11 : 0xec);
    return [...bytes, ...correcao(bytes)].flatMap((x) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (x >> i) & 1));
  }

  const MASCARAS = [
    (y, x) => (y + x) % 2 === 0, (y) => y % 2 === 0, (y, x) => x % 3 === 0, (y, x) => (y + x) % 3 === 0,
    (y, x) => ((y >> 1) + Math.floor(x / 3)) % 2 === 0, (y, x) => ((y * x) % 2) + ((y * x) % 3) === 0,
    (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2 === 0, (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2 === 0,
  ];

  function montar(dados, m) {
    const q = Array.from({ length: N }, () => new Array(N).fill(null));
    const alvo = (cy, cx, raio, cor) => {
      for (let y = cy - raio; y <= cy + raio; y++) for (let x = cx - raio; x <= cx + raio; x++) {
        if (q[y] && q[y][x] !== undefined) q[y][x] = cor(Math.max(Math.abs(y - cy), Math.abs(x - cx)));
      }
    };
    for (const [y, x] of [[3, 3], [3, N - 4], [N - 4, 3]]) alvo(y, x, 4, (d) => (d === 2 || d === 4 ? 0 : 1));
    alvo(30, 30, 2, (d) => (d === 1 ? 0 : 1));
    for (let i = 8; i < N - 8; i++) q[6][i] = q[i][6] = i % 2 ? 0 : 1;
    // Formato: correção L (01) + máscara, com BCH
    let f = (1 << 3) | m;
    let r = f << 10;
    for (let i = 14; i >= 10; i--) if ((r >> i) & 1) r ^= 0x537 << (i - 10);
    f = ((f << 10) | r) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const b = (f >> i) & 1;
      if (i < 6) q[i][8] = b; else if (i < 8) q[i + 1][8] = b; else q[N - 15 + i][8] = b;
      if (i < 8) q[8][N - 1 - i] = b; else if (i < 9) q[8][7] = b; else q[8][14 - i] = b;
    }
    q[N - 8][8] = 1;
    let k = 0;
    let sobe = true;
    for (let col = N - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < N; i++) {
        const y = sobe ? N - 1 - i : i;
        for (const x of [col, col - 1]) if (q[y][x] === null) q[y][x] = (dados[k++] || 0) ^ (MASCARAS[m](y, x) ? 1 : 0);
      }
      sobe = !sobe;
    }
    return q;
  }

  // Quanto menos blocos e faixas iguais, mais fácil de ler.
  function castigo(q) {
    let p = 0;
    for (const at of [(a, b) => q[a][b], (a, b) => q[b][a]]) {
      for (let a = 0; a < N; a++) for (let b = 1, n = 1; b < N; b++) {
        n = at(a, b) === at(a, b - 1) ? n + 1 : 1;
        if (n === 5) p += 3; else if (n > 5) p++;
      }
    }
    for (let y = 1; y < N; y++) for (let x = 1; x < N; x++) if (q[y][x] === q[y - 1][x] && q[y][x] === q[y][x - 1] && q[y][x] === q[y - 1][x - 1]) p += 3;
    return p;
  }

  function criar(texto) {
    const d = bits(texto);
    return MASCARAS.map((_, m) => montar(d, m)).sort((a, b) => castigo(a) - castigo(b))[0];
  }

  function desenhar(cv, texto) {
    const q = criar(texto);
    const e = 6;
    cv.width = cv.height = (N + 8) * e;
    const g = cv.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#000';
    q.forEach((l, y) => l.forEach((v, x) => { if (v) g.fillRect((x + 4) * e, (y + 4) * e, e, e); }));
  }

  return { criar, desenhar };
})();
