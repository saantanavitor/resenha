// Sinuca: física e regras. O servidor calcula cada tacada; o app repete a mesma conta só para
// animar. app/renderer/sinuca.js e server/src/sinuca.js são cópias idênticas ("npm run casa").
globalThis.Sinuca = (() => {
  const L = 200; // mesa de 200 x 100; a bola tem raio 3
  const A = 100;
  const R = 3;
  const DT = 1 / 240;
  const ATRITO = 55;
  const VMAX = 430;
  const FIM = 240 * 25; // no máximo 25 s de bola rolando
  const CACAPAS = [[0, 0, 6.2], [L, 0, 6.2], [0, A, 6.2], [L, A, 6.2], [L / 2, -2.5, 5.4], [L / 2, A + 2.5, 5.4]];

  // bolas: [x, y, naMesa]; 0 é a branca, 1-7 lisas, 8 preta, 9-15 listradas.
  function arrumar() {
    const ordem = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];
    const bolas = [[50, A / 2, 1]];
    let n = 0;
    for (let c = 0; c < 5; c++) for (let i = 0; i <= c; i++) bolas[ordem[n++]] = [140 + c * (R * 1.76), A / 2 + (i - c / 2) * (R * 2 + 0.08), 1];
    return bolas;
  }

  const novo = (jogadores = [null, null]) => ({ bolas: arrumar(), jogadores, vez: 0, grupos: [null, null], venceu: null, aviso: 'Bola branca na marca. Boa partida!', n: 0 });

  function comecar(bolas, vx, vy) {
    const b = bolas.map(([x, y, viva]) => ({ x, y, vx: 0, vy: 0, viva: !!viva }));
    b[0].vx = vx;
    b[0].vy = vy;
    return { b, primeira: null, caidas: [], batidas: 0, passos: 0 };
  }

  // Um passo de 1/240 s. Devolve false quando tudo parou.
  function passo(s) {
    const { b } = s;
    let mexendo = false;
    for (const p of b) {
      if (!p.viva || (!p.vx && !p.vy)) continue;
      mexendo = true;
      const v = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      const k = Math.max(0, v - ATRITO * DT) / v;
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * DT;
      p.y += p.vy * DT;
    }
    if (!mexendo || ++s.passos > FIM) return false;
    for (let i = 0; i < b.length; i++) {
      const p = b[i];
      if (!p.viva) continue;
      for (let j = i + 1; j < b.length; j++) {
        const q = b[j];
        if (!q.viva || (!p.vx && !p.vy && !q.vx && !q.vy)) continue;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const sobra = (2 * R - d) / 2;
        p.x -= nx * sobra; p.y -= ny * sobra;
        q.x += nx * sobra; q.y += ny * sobra;
        const rel = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
        if (rel <= 0) continue;
        const f = rel * 0.97;
        p.vx -= f * nx; p.vy -= f * ny;
        q.vx += f * nx; q.vy += f * ny;
        if (rel > 8) s.batidas++;
        if (i === 0 && s.primeira === null) s.primeira = j;
      }
    }
    for (let i = 0; i < b.length; i++) {
      const p = b[i];
      if (!p.viva) continue;
      if (CACAPAS.some(([x, y, r]) => (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) < r * r)) {
        Object.assign(p, { viva: false, vx: 0, vy: 0 });
        s.caidas.push(i);
        continue;
      }
      if (p.x < R) { p.x = R; p.vx = Math.abs(p.vx) * 0.8; }
      if (p.x > L - R) { p.x = L - R; p.vx = -Math.abs(p.vx) * 0.8; }
      if (Math.abs(p.x - L / 2) < 5) { // boca da caçapa do meio: sem tabela
        p.y = Math.max(-1, Math.min(A + 1, p.y));
        continue;
      }
      if (p.y < R) { p.y = R; p.vy = Math.abs(p.vy) * 0.8; }
      if (p.y > A - R) { p.y = A - R; p.vy = -Math.abs(p.vy) * 0.8; }
    }
    return true;
  }

  const grupoDe = (i) => (i === 8 ? 'preta' : i < 8 ? 'lisas' : 'listradas');
  const restam = (bolas, g) => bolas.filter((b, i) => i && b[2] && grupoDe(i) === g).length;

  // Aplica a tacada de quem está na vez e devolve o novo estado.
  function tacar(estado, vx, vy) {
    const s = comecar(estado.bolas, vx, vy);
    while (passo(s));
    const e = { ...estado, grupos: [...estado.grupos], n: estado.n + 1, aviso: '' };
    e.bolas = s.b.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, p.viva ? 1 : 0]);
    const dupla = estado.jogadores[0] && estado.jogadores[1];
    const eu = estado.vez;
    const outro = 1 - eu;
    const meu = estado.grupos[eu];
    const limpo = meu && !restam(estado.bolas, meu);
    const branca = s.caidas.includes(0);
    let falta = branca ? 'a branca caiu' : s.primeira === null ? 'não acertou nenhuma bola' : null;
    if (dupla && !falta) {
      const alvo = grupoDe(s.primeira);
      if (meu ? alvo !== (limpo ? 'preta' : meu) : alvo === 'preta') falta = 'acertou primeiro a bola errada';
    }
    if (branca) { // volta para a marca, ou para o lado dela se tiver bola em cima
      let x = 50;
      while (x > R && e.bolas.some((q, i) => i && q[2] && (q[0] - x) ** 2 + (q[1] - A / 2) ** 2 < 4 * R * R + 1)) x -= 1;
      e.bolas[0] = [x, A / 2, 1];
    }
    const certas = s.caidas.filter((i) => i && i !== 8);
    if (s.caidas.includes(8)) {
      if (dupla) {
        e.venceu = limpo && !falta ? eu : outro;
        e.aviso = limpo && !falta ? 'Matou a preta!' : 'A preta caiu antes da hora.';
      } else if (e.bolas.some((b, i) => i && b[2])) {
        e.bolas = arrumar();
        e.aviso = 'A preta caiu antes da hora. Mesa arrumada de novo.';
      } else { e.bolas = arrumar(); e.aviso = 'Mesa limpa! Arrumada para outra.'; }
      return e;
    }
    if (!dupla) {
      e.aviso = falta ? `Ih, ${falta}.` : certas.length ? `${certas.length} na caçapa!` : 'Nenhuma caiu.';
      return e;
    }
    if (!meu && !falta && certas.length) {
      e.grupos[eu] = grupoDe(certas[0]);
      e.grupos[outro] = e.grupos[eu] === 'lisas' ? 'listradas' : 'lisas';
    }
    const boa = !falta && certas.some((i) => grupoDe(i) === e.grupos[eu]);
    if (!boa) e.vez = outro;
    e.aviso = falta ? `Falta: ${falta}.` : boa ? 'Matou! Joga de novo.' : 'Não matou, passa a vez.';
    return e;
  }

  // Ângulo (radianos) e força (0 a 1) viram a velocidade da branca.
  const impulso = (ang, f) => [Math.cos(ang) * (40 + f * (VMAX - 40)), Math.sin(ang) * (40 + f * (VMAX - 40))];

  return { L, A, R, CACAPAS, novo, comecar, passo, tacar, impulso, grupoDe, restam };
})();
