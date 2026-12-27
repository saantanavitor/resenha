// O mundo em pixel art: desenha a casa, anima as pessoas e cuida do teclado e do mouse.
// Não sabe nada de rede: avisa quem usa por callbacks (aoPasso, aoClicar, aoBarrar…).
'use strict';

const Pixel = (() => {
  const S = window.SPRITES;
  const tela = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  // Mesma rampa de 5 tons do arte/gerar.py: escuros puxam para o roxo, claros para o amarelo.
  function rampa(hex) {
    const c = rgb(hex);
    return [[0.36, [41, 18, 61], 0.3], [0.66, [61, 26, 87], 0.16], [0.86, [102, 51, 102], 0.05], [1, [255, 255, 255], 0], [1.1, [255, 247, 204], 0.16]]
      .map(([f, alvo, q]) => c.map((v, i) => Math.round(Math.min(255, v * f * (1 - q) + alvo[i] * q))));
  }
  const clarear = (hex) => '#' + rgb(hex).map((v) => Math.round(v + (255 - v) * 0.22).toString(16).padStart(2, '0')).join('');

  const escurecer = (hex) => '#' + rgb(hex).map((v) => Math.round(v * 0.68).toString(16).padStart(2, '0')).join('');

  let folhaItens = null;
  let dadosItens = null;
  let dadosGente = null;
  const tingidas = new Map();
  const avatares = new Map();

  // Lê os pixels direto do PNG (RGBA de 8 bits). Pelo canvas não serve: Brave e Firefox
  // embaralham de leve o getImageData contra rastreamento, e as cores-chave se perdem.
  async function lerPng(src) {
    const b = Uint8Array.from(atob(src.split(',')[1]), (c) => c.charCodeAt(0));
    const v = new DataView(b.buffer);
    const width = v.getUint32(16);
    const height = v.getUint32(20);
    const partes = [];
    for (let p = 8; p < b.length; p += 12 + v.getUint32(p)) {
      if (v.getUint32(p + 4) === 0x49444154) partes.push(b.subarray(p + 8, p + 8 + v.getUint32(p))); // IDAT
    }
    const fluxo = new Blob(partes).stream().pipeThrough(new DecompressionStream('deflate'));
    const cru = new Uint8Array(await new Response(fluxo).arrayBuffer());
    const L = width * 4;
    const px = new Uint8ClampedArray(L * height);
    for (let y = 0; y < height; y++) {
      const filtro = cru[y * (L + 1)];
      for (let i = 0; i < L; i++) {
        const o = y * L + i;
        const a = i >= 4 ? px[o - 4] : 0; // esquerda
        const c = y ? px[o - L] : 0; // em cima
        const d = i >= 4 && y ? px[o - L - 4] : 0;
        let soma = 0;
        if (filtro === 1) soma = a;
        else if (filtro === 2) soma = c;
        else if (filtro === 3) soma = (a + c) >> 1;
        else if (filtro === 4) {
          const pa = Math.abs(c - d);
          const pc = Math.abs(a - d);
          const pd = Math.abs(a + c - 2 * d);
          soma = pa <= pc && pa <= pd ? a : pc <= pd ? c : d;
        }
        px[o] = (cru[y * (L + 1) + 1 + i] + soma) & 255;
      }
    }
    return new ImageData(px, width, height);
  }

  async function iniciar() {
    [dadosItens, dadosGente] = await Promise.all([lerPng(S.imgItens), lerPng(S.imgGente)]);
    folhaItens = true;
  }

  // Troca o letreiro da sala de jogos: a placa com o nome da casa entra no fim da folha de móveis.
  let nomeNaPlaca = null;
  let alturaItens = 0;
  function letreiro(nome) {
    if (nome === nomeNaPlaca) return;
    nomeNaPlaca = nome;
    alturaItens ||= dadosItens.height;
    const { w, h, px } = Letreiro.criar(nome);
    const W = dadosItens.width;
    const d = new Uint8ClampedArray(W * (alturaItens + h) * 4);
    d.set(dadosItens.data.subarray(0, W * alturaItens * 4));
    for (let y = 0; y < h; y++) d.set(px.subarray(y * w * 4, (y + 1) * w * 4), (alturaItens + y) * W * 4);
    dadosItens = new ImageData(d, W, alturaItens + h);
    Object.assign(S.itens.neon, { x: 0, y: alturaItens, w, h, ox: 0, oy: -64 });
    tingidas.clear();
  }

  // Pixels com azul = 1 são "chaves": vermelho diz qual cor trocar e verde diz o tom.
  function trocar(px, cores) {
    const rampas = S.chaves.map((k) => (cores[k] ? rampa(cores[k]) : null));
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 2] !== 1 || !px[i + 3]) continue;
      const r = rampas[px[i] - 10];
      if (!r) continue;
      const tom = r[px[i + 1] / 10];
      px[i] = tom[0]; px[i + 1] = tom[1]; px[i + 2] = tom[2];
    }
  }

  // Folha de móveis na cor c (índice de Casa.CORES).
  function folha(c = 0) {
    if (!tingidas.has(c)) {
      const d = new ImageData(new Uint8ClampedArray(dadosItens.data), dadosItens.width, dadosItens.height);
      trocar(d.data, { tinta: Casa.TINTAS[c], tinta_clara: clarear(Casa.TINTAS[c]) });
      const t = tela(d.width, d.height);
      t.getContext('2d').putImageData(d, 0, 0);
      tingidas.set(c, t);
    }
    return tingidas.get(c);
  }

  // Marcas dos acessórios (arte/acessorios.py), sobre o que já está embaixo: 2 escurece um tom,
  // 3 apaga (o cabelo que não cabe no chapéu) e 4 é a lente, que tinge sem esconder o olho.
  function agir(px, i, marca) {
    if (!px[i + 3]) return;
    if (marca === 3) { px[i + 3] = 0; return; }
    const chave = px[i + 2] === 1;
    if (marca === 2) {
      if (chave) px[i + 1] = Math.max(10, px[i + 1] - 10);
      else for (let k = 0; k < 3; k++) px[i + k] *= 0.75;
    } else if (!chave || px[i] !== 10 + S.chaves.indexOf('k_olho')) {
      [px[i], px[i + 1], px[i + 2]] = [196, 226, 232];
    }
  }

  // Dormindo: de cada olho sobra só a linha de baixo, e o resto vira pele.
  function fecharOlhos({ data: px, width: W }) {
    const olho = 10 + S.chaves.indexOf('k_olho');
    const eh = (i) => px[i + 3] && px[i + 2] === 1 && px[i] === olho;
    for (let i = 0; i < px.length - W * 4; i += 4) {
      if (eh(i) && eh(i + W * 4)) { px[i] = 10 + S.chaves.indexOf('k_pele'); px[i + 1] = 30; }
    }
  }

  // Folha de uma pessoa: 4 direções x 5 poses, já com cabelo, acessório, cores e contorno.
  // Cache com limite (LRU): o editor de visual gera uma variante por opção a cada clique
  // (renderer/casa-ui.js, renderVisual), então sem limite isso cresce sem parar.
  const LIMITE_AVATARES = 200;
  function pessoa(av, dormindo = false) {
    const chave = JSON.stringify(av) + (dormindo ? 'z' : '');
    if (avatares.has(chave)) {
      const t = avatares.get(chave);
      avatares.delete(chave);
      avatares.set(chave, t); // mais recente por último
      return t;
    }
    const A = Casa.AVATAR;
    const { cel: [cw, ch], camadas } = S.gente;
    const W = dadosGente.width;
    const acc = A.acessorio[av.acessorio];
    const embaixo = ['barba', 'mochila', 'cachecol'].includes(acc);
    const roupa = A.roupa[av.roupa || 0];
    const baixo = roupa === 'vestido' || roupa === 'jardineira' ? null : A.baixo[av.baixo || 0]; // peça única
    const usar = ['corpo', baixo, roupa, embaixo && acc, A.cabelo[av.cabelo], !embaixo && acc].filter((n) => camadas.includes(n));
    const d = new ImageData(W, ch);
    for (const nome of usar) {
      const ini = camadas.indexOf(nome) * ch * W * 4;
      const fim = ini + ch * W * 4;
      // Coroa e orelhas ficam em cima do cabelo alto, do boné e da touca, não dentro.
      const sobe = nome === acc && ['coroa', 'gatinho'].includes(acc) ? ({ black: 6, bone: 5, touca: 5 }[A.cabelo[av.cabelo]] || 0) * W * 4 : 0;
      for (let i = 0; i < d.data.length; i += 4) {
        const o = ini + i + sobe;
        if (o >= fim || !dadosGente.data[o + 3]) continue;
        const marca = dadosGente.data[o] ? 0 : dadosGente.data[o + 2];
        if (marca > 1 && marca < 5) agir(d.data, i, marca);
        else for (let k = 0; k < 4; k++) d.data[i + k] = dadosGente.data[o + k];
      }
    }
    if (dormindo) fecharOlhos(d);
    trocar(d.data, {
      k_pele: A.pele[av.pele], k_cabelo: A.corCabelo[av.corCabelo], k_blusa: A.blusa[av.blusa], k_calca: A.calca[av.calca],
      k_sapato: A.sapato[av.sapato], k_extra: A.extra[av.extra], k_olho: '#2a2030', k_boca: '#e58a78',
      k_pele2: A.pele[av.pele], k_roupa: A.blusa[av.blusa], k_roupa2: escurecer(A.blusa[av.blusa]), k_saia: A.calca[av.calca],
    });
    const antes = new Uint8ClampedArray(d.data);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (antes[i + 3]) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (ny < 0 || ny >= ch || nx < 0 || nx >= W || Math.floor(nx / cw) !== Math.floor(x / cw)) continue;
          const j = (ny * W + nx) * 4;
          if (!antes[j + 3]) continue;
          for (let k = 0; k < 3; k++) d.data[i + k] = antes[j + k] * 0.3 + [12, 4, 22][k];
          d.data[i + 3] = 255;
          break;
        }
      }
    }
    const t = tela(W, ch);
    t.getContext('2d').putImageData(d, 0, 0);
    avatares.set(chave, t);
    if (avatares.size > LIMITE_AVATARES) avatares.delete(avatares.keys().next().value);
    return t;
  }

  // Rosto para o chat e as listas; y = 27 mostra as roupas.
  function retrato(av, classe = 'retrato', y = 12) {
    const c = tela(26, 26);
    c.className = classe;
    if (folhaItens) c.getContext('2d').drawImage(pessoa(av), 11, y, 26, 26, 0, 0, 26, 26);
    return c;
  }

  // Este ponto do desenho tem móvel? (sombra não conta)
  function opaco(s, x, y) {
    const px = Math.floor(x);
    const py = Math.floor(y);
    return px >= 0 && py >= 0 && px < s.w && py < s.h && dadosItens.data[((s.y + py) * dadosItens.width + s.x + px) * 4 + 3] > 200;
  }

  // Um móvel sozinho, para a paleta de decoração.
  function amostra(t, g = 0, c = 0) {
    const s = S.itens[Casa.MOVEIS[t].giros ? `${t}_${g}` : t];
    const k = tela(s.w, s.h);
    k.getContext('2d').drawImage(folha(c), s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
    return k;
  }

  // ── Mesa gamer ─────────────────────────────────────────────────────────────
  const corRgb = (c, agora, n = 0) => (c < Casa.CORES.length ? c : Math.floor(agora / 260 + n) % 8);
  const SOBE = [0, 0, -8, 1]; // altura de cada gabinete em relação à torre, para o enfeite

  // Desenha o setup com a base da mesa em (x, y). costas: quem joga está atrás da mesa.
  function mesa(g, s, costas, x, y, agora, n = 0) {
    const lado = costas ? '_c' : '_f';
    const por = (nome, c, dy = 0) => {
      const p = S.itens['lan_' + nome + lado];
      g.drawImage(folha(c), p.x, p.y, p.w, p.h, x + p.ox, y + p.oy - dy, p.w, p.h);
      return p;
    };
    const luz = corRgb(s.rgb, agora, n);
    por('tampo' + s.tampo, s.corMesa);
    por('fita', luz);
    if (costas) por('teclado', s.corPad);
    por('gab' + s.gabinete, s.corPC);
    por('rgb' + s.gabinete, luz);
    if (s.enfeite) por('enf' + s.enfeite, 0, SOBE[s.gabinete]);
    const m = por('mon' + s.monitor, s.corMonitor);
    if (costas) { if (s.monitor !== 3) por('logo', luz); return; }
    const [tx, ty, tw, th] = m.tela;
    jogo(g, s.jogo, x + m.ox + tx, y + m.oy + ty, tw, th, agora + n * 777);
    por('teclado', s.corPad);
  }

  // O joguinho que passa no monitor.
  function jogo(g, tipo, x, y, w, h, t) {
    const r = (cor, a, b, c, d) => {
      const x0 = Math.max(0, Math.round(a));
      const y0 = Math.max(0, Math.round(b));
      const x1 = Math.min(w, Math.round(a + c));
      const y1 = Math.min(h, Math.round(b + d));
      if (x1 <= x0 || y1 <= y0) return;
      g.fillStyle = cor;
      g.fillRect(x + x0, y + y0, x1 - x0, y1 - y0);
    };
    const vai = (ms, ate) => ((t / ms) % 1) * ate;
    const onda = (ms, k = 0) => Math.sin(t / ms + k);
    const meio = w / 2;
    switch (Casa.MESA.jogo[tipo]) {
      case 'tiro': {
        r('#8fc7e0', 0, 0, w, h); r('#c9a66b', 0, h * 0.55, w, h); r('#9b7a4a', 2, h * 0.3, 6, h * 0.35); r('#9b7a4a', w - 9, h * 0.2, 7, h * 0.45);
        const ix = meio + onda(700) * w * 0.28;
        r('#3b3340', ix - 1, h * 0.4, 3, 5); r('#e0b088', ix - 1, h * 0.4 - 2, 3, 2);
        if (t % 900 < 120) r('#ffe08a', meio + 2, h - 6, 4, 3);
        r('#37323f', meio + 3, h - 4, 3, 4);
        r('#ffffff', meio - 2, h / 2, 5, 1); r('#ffffff', meio, h / 2 - 2, 1, 5);
        r('#d5493f', 1, h - 2, 7, 1);
        break;
      }
      case 'corrida': {
        r('#6fb6e8', 0, 0, w, h); r('#5da862', 0, h * 0.4, w, h);
        for (let i = Math.floor(h * 0.4); i < h; i++) {
          const f = (i - h * 0.4) / (h * 0.6);
          const cx = meio + onda(1500) * (1 - f) * 6;
          const l = 2 + f * w * 0.34;
          r('#5b5664', cx - l, i, l * 2, 1);
          if ((i * 1.5 - t / 45) % 6 < -3) { r('#efe9df', cx, i, 1, 1); r('#d5493f', cx - l - 1, i, 1, 1); r('#d5493f', cx + l, i, 1, 1); }
        }
        const cx = meio + onda(600) * 3;
        r('#d5493f', cx - 3, h - 5, 7, 3); r('#37323f', cx - 3, h - 2, 2, 1); r('#37323f', cx + 2, h - 2, 2, 1);
        break;
      }
      case 'futebol': {
        for (let i = 0; i < w; i += 8) r(i % 16 ? '#4c9e54' : '#57ab5f', i, 0, 8, h);
        r('#dff0dc', meio, 0, 1, h); r('#dff0dc', 0, h / 2 - 3, 1, 7); r('#dff0dc', w - 1, h / 2 - 3, 1, 7);
        for (let i = 0; i < 4; i++) {
          r('#f2bb3f', w * (0.15 + i * 0.17) + onda(500, i) * 3, h * (0.2 + ((i * 7) % 5) * 0.15) + onda(640, i * 2) * 2, 2, 2);
          r('#3f73c4', w * (0.85 - i * 0.17) + onda(560, i * 3) * 3, h * (0.25 + ((i * 3) % 5) * 0.14) + onda(480, i) * 2, 2, 2);
        }
        r('#ffffff', meio + onda(900) * w * 0.35, h / 2 + onda(610) * h * 0.3, 1, 1);
        break;
      }
      case 'blocos': {
        r('#8fc7f0', 0, 0, w, h); r('#ffffff', w - vai(9000, w + 10), 2, 7, 2);
        const p = Math.floor(t / 260);
        for (let i = 0; i < w / 3 + 1; i++) {
          const alt = 5 + Math.round(Math.sin((i + p) * 0.5) * 1.5 + Math.sin((i + p) * 0.23) * 1.5);
          r('#7d4a2c', i * 3, h - alt, 3, alt); r('#5da862', i * 3, h - alt, 3, 1);
          if ((i + p) % 9 === 0) { r('#5a3426', i * 3 + 1, h - alt - 3, 1, 3); r('#4c9e54', i * 3 - 1, h - alt - 5, 5, 3); }
        }
        r('#3fa7a3', meio - 1, h - 11 + Math.abs(onda(160)) * -2, 2, 3); r('#e0b088', meio - 1, h - 13 + Math.abs(onda(160)) * -2, 2, 2);
        break;
      }
      case 'nave': {
        r('#120f24', 0, 0, w, h);
        for (let i = 0; i < 9; i++) r('#cfd6ff', (i * 13.7) % w, (i * 5.3 + t / (90 + i * 12)) % h, 1, 1);
        for (let i = 0; i < 4; i++) r(['#ee85a5', '#57c98a'][i % 2], w * (0.2 + i * 0.18) + onda(800) * 3, 2 + (i % 2) * 3, 3, 2);
        const nx = meio + onda(800, 1) * w * 0.3;
        r('#ffe08a', nx, h - 5 - vai(420, h), 1, 3);
        r('#a9b4c4', nx - 2, h - 3, 5, 2); r('#43bcc9', nx, h - 4, 1, 2);
        break;
      }
      default: // planilha: alguém precisa trabalhar
        r('#f4f4f0', 0, 0, w, h); r('#2f8a5f', 0, 0, w, 2);
        for (let i = 4; i < h; i += 3) r('#cfcfca', 0, i, w, 1);
        for (let i = 6; i < w; i += 7) r('#cfcfca', i, 2, 1, h);
        for (let i = 0; i < Math.floor(t / 400) % 12; i++) r('#6b6673', 8 + (i % 3) * 7, 5 + Math.floor(i / 3) * 3, 4, 1);
    }
  }

  // Uma peça sozinha, para os botões do editor.
  function peca(nome, c) {
    const p = S.itens[nome];
    const k = tela(p.w, p.h);
    k.getContext('2d').drawImage(folha(c), p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
    return k;
  }

  // Bicho de estimação; passo 0 ou 1, d como nas pessoas.
  function pet(tipo, cor, d = 0, passo = 0) {
    return { s: S.itens[`pet_${Casa.AVATAR.pet[tipo]}${passo}_${d}`], f: folha(cor) };
  }

  return { pet, mesa, jogo, peca, iniciar, letreiro, folha, pessoa, retrato, amostra, opaco, itens: S.itens, gente: S.gente, tela };
})();

// Móveis com costas: ficam rentes à parede (a mesma lista está em ENCOSTAM, no arte/moveis.py).
const ENCOSTAM = new Set('cama cama_casal beliche criado_mudo guarda_roupa escrivaninha mesa_pc tv tv_pequena caixa_som estante violao teclado halteres fliper1 fliper2 cooler comoda arara penteadeira rack_game frigobar maquina_cafe aquario vitrola bateria bicicleta trofeus sofa2 sofa3 poltrona urso'.split(' '));
const VAO = 9; // entre o último ladrilho e as paredes dos lados sobra um pedaço de chão

const EMOTES = ['👋', '😂', '❤️', '👍', '🔥', '🍺', '💤', '🎉'];

// O que dá para fazer em cada lugar: aparece no letreiro e, de perto, no botão E.
const ROTULOS = {
  tv: 'TV do cômodo', avatar: 'Trocar de roupa', chat: 'Ler o mural', bater: 'Bater na porta', mesa: 'Personalizar minha mesa',
  geladeira: 'Pegar algo', bar: 'Pedir no balcão', jukebox: 'Jukebox', sinuca: 'Jogar sinuca', violao: 'Tocar violão', filme: 'Escolher o filme',
};

// A setinha dos lugares interativos.
let desenhoSeta = null;
function seta() {
  if (desenhoSeta) return desenhoSeta;
  desenhoSeta = Pixel.tela(9, 8);
  const g = desenhoSeta.getContext('2d');
  const pintar = (cor, folga) => {
    g.fillStyle = cor;
    [3, 3, 7, 5, 3, 1].forEach((l, y) => g.fillRect((9 - l) / 2 - folga, y + 1 - folga, l + folga * 2, 1 + folga * 2));
  };
  pintar('#1a1420', 1);
  pintar('#ffd34d', 0);
  return desenhoSeta;
}

// Para onde o boneco olha andando (dx, dy): 0 baixo, 1 esquerda, 2 cima, 3 direita. Na diagonal, de lado.
const ladoDe = (dx, dy) => (dx ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0);

class Mundo {
  constructor(canvas, cbs = {}) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.cbs = cbs;
    this.planta = null;
    this.pessoas = new Map();
    this.eu = null; // id de quem está jogando
    this.ativo = false; // só anda quem já entrou em casa
    this.teclas = new Map(); // tecla de andar apertada -> [dx, dy]; duas juntas dão a diagonal
    this.toque = null; // tecla solta antes de virar passo: ainda vale um
    this.rota = [];
    this.cam = null;
    this.zoom = null; // null = automático
    this.telas = new Map(); // zona -> <img> do vídeo que está passando
    this.video = null; // { zona, el } transmissão desenhada nas TVs do cômodo
    this.edicao = null; // { z, fantasma, sel } modo decoração do cômodo z
    this.cartaz = null; // { titulo, sub, img } o que o telão do cinema mostra parado
    this.mouse = null;
    this.liberado = null;
    this.ouvirEntrada();
    this.ultimo = performance.now();
    const quadro = (t) => {
      this.raf = requestAnimationFrame(quadro);
      if (document.hidden || this.oculto) return;
      this.atualizar(Math.min(0.1, (t - this.ultimo) / 1000));
      this.ultimo = t;
      this.desenhar(t);
    };
    this.raf = requestAnimationFrame(quadro);
    // Com a janela escondida não há quadros, mas os passos dos outros precisam continuar valendo.
    setInterval(() => {
      if (!document.hidden && !this.oculto) return;
      for (const p of this.pessoas.values()) this.assentar(p);
      this.ultimo = performance.now();
    }, 1000);
  }

  // Quantos pixels o móvel anda para o lado até encostar na parede. i: posição no mapa.
  encosto(i, k = this.planta.porId.get(Casa.zonaEm(this.planta, Math.floor(i.x), Math.max(i.y, 0)))) {
    const m = Casa.MOVEIS[i.t];
    if (!k || m.onde || !ENCOSTAM.has(i.t) || k.id === 'quintal') return 0;
    const b = Casa.base(i.t, i.g);
    const esq = i.x === k.x;
    const dir = i.x + b.w === k.x + k.w;
    if (esq === dir) return 0;
    if (i.g === (esq ? 3 : 1)) return esq ? -VAO : VAO; // de costas para a parede do lado
    if (i.g % 2) return 0;
    // De lado para a parede: encosta, a não ser que haja outro móvel colado nele.
    const x = esq ? i.x + b.w : i.x - 1;
    for (let y = i.y; y < i.y + b.h; y++) if (this.ocupa(x, y, i)) return 0;
    return esq ? -VAO : VAO;
  }
  ocupa(x, y, menos) {
    return this.planta.itens.some((o) => {
      if (Casa.MOVEIS[o.t].onde || (o.t === menos.t && o.x === menos.x && o.y === menos.y)) return false;
      const b = Casa.base(o.t, o.g);
      return x >= o.x && x < o.x + b.w && y >= o.y && y < o.y + b.h;
    });
  }

  // ── Estado ─────────────────────────────────────────────────────────────────

  setQuartos(quartos, comuns) {
    this.planta = Casa.montar(quartos, comuns);
    this.montarBase();
  }

  // lista: [{ id, nome, cor, avatar, casa: { x, y, d }, mudo, surdo, stream }] de quem está em casa
  setPessoas(lista, eu) {
    this.eu = eu;
    const ids = new Set(lista.map((m) => m.id));
    for (const id of this.pessoas.keys()) if (!ids.has(id)) this.pessoas.delete(id);
    for (const m of lista) {
      let p = this.pessoas.get(m.id);
      if (!p) {
        p = { id: m.id, x: m.casa.x, y: m.casa.y, d: m.casa.d || 0, px: m.casa.x, py: m.casa.y, fila: [], fase: 0 };
        this.pessoas.set(m.id, p);
      }
      Object.assign(p, { nome: m.nome, cor: m.cor, mudo: m.mudo, surdo: m.surdo, stream: m.stream, mao: m.mao || null, status: m.status || null });
      p.bicho = m.avatar?.pet ? { tipo: m.avatar.pet, cor: m.avatar.corPet } : null;
      p.folha = Pixel.pessoa(m.avatar, m.status === 'ausente');
    }
  }

  // Posição lógica (para áudio e cômodo): a última confirmada, não a da animação.
  posicao(id) {
    const p = this.pessoas.get(id);
    if (!p) return null;
    const f = p.fila[p.fila.length - 1];
    return f || { x: p.x, y: p.y, d: p.d };
  }

  zonaDe(id) {
    const p = this.posicao(id);
    return p && this.planta ? Casa.zonaEm(this.planta, p.x, p.y) : null;
  }

  // Passo de outra pessoa, ou correção do servidor para mim (volta).
  mover(id, { x, y, d, volta }) {
    const p = this.pessoas.get(id);
    if (!p) return;
    if (volta) {
      Object.assign(p, { x, y, d, px: x, py: y, fila: [] });
      if (id === this.eu) this.rota = [];
      return;
    }
    p.fila.push({ x, y, d });
    if (p.fila.length > 12) { p.fila.splice(0, p.fila.length - 2); }
  }

  assentar(p) {
    const f = p.fila.pop();
    if (f) Object.assign(p, f);
    p.fila = [];
    p.px = p.x;
    p.py = p.y;
  }

  balao(id, texto) {
    const p = this.pessoas.get(id);
    if (p) p.fala = { texto: texto.length > 90 ? texto.slice(0, 88) + '…' : texto, ate: performance.now() + 2500 + Math.min(5000, texto.length * 70) };
  }

  emote(id, e) {
    const p = this.pessoas.get(id);
    if (p) p.emote = { e, t: performance.now() };
  }

  // Alguém deu um gole ou mordida; mao é o que sobrou (null = acabou).
  gole(id, mao) {
    const p = this.pessoas.get(id);
    if (!p) return;
    p.bebeu = { i: p.mao?.i ?? mao?.i, t: performance.now() };
    const item = Casa.COMIDAS[p.bebeu.i];
    // Água, refri e comida ajudam a passar.
    if (item) p.alcool = { n: Math.max(0, Math.min(8, this.alcoolDe(p) + (item.alcool || -0.5) / Casa.GOLES)), t: performance.now() };
    p.mao = mao;
  }

  // Quantas doses a pessoa ainda tem no corpo: passa uma a cada dois minutos.
  alcoolDe(p) {
    return p.alcool ? Math.max(0, p.alcool.n - (performance.now() - p.alcool.t) / 120000) : 0;
  }

  nota(id) {
    const p = this.pessoas.get(id);
    if (p) p.nota = performance.now();
  }

  // O pet anda por onde o dono passou, um ladrilho atrás.
  moverPet(p, dt) {
    if (!p.bicho) { p.pet = null; return; }
    const longe = !p.pet || Math.hypot(p.px - p.pet.x, p.py - p.pet.y) > 5;
    if (longe) {
      const lado = [[-1, 0], [1, 0], [0, 1], [0, -1]].find(([a, b]) => Casa.livre(this.planta, Math.round(p.px) + a, Math.round(p.py) + b)) || [0, 0];
      p.pet = { x: p.px + lado[0], y: p.py + lado[1], d: p.d, fase: 0, trilha: [] };
    }
    const q = p.pet;
    const fim = q.trilha[q.trilha.length - 1] || q;
    if (Math.abs(fim.x - p.px) + Math.abs(fim.y - p.py) > 0.2 && (p.andando || q.trilha.length)) q.trilha.push({ x: p.px, y: p.py });
    let resto = dt * (5.5 + Math.max(0, q.trilha.length * 0.2 - 1.2) * 6);
    q.andando = false;
    while (resto > 0 && q.trilha.length && Math.hypot(p.px - q.x, p.py - q.y) > 0.95) {
      const a = q.trilha[0];
      const falta = Math.hypot(a.x - q.x, a.y - q.y);
      if (falta < 1e-4) { q.trilha.shift(); continue; }
      const anda = Math.min(resto, falta);
      const dx = a.x - q.x;
      const dy = a.y - q.y;
      q.x += (dx / falta) * anda;
      q.y += (dy / falta) * anda;
      q.d = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0;
      q.fase += anda;
      q.andando = true;
      resto -= anda;
    }
  }

  desenharPet(g, p, agora) {
    const q = p.pet;
    const { s, f } = Pixel.pet(p.bicho.tipo, p.bicho.cor, q.d, q.andando ? Math.floor(q.fase * 3) % 2 : 0);
    const x = Math.round(q.x * 32);
    const nada = Casa.naAgua(Math.round(q.x), Math.round(q.y));
    const y = Math.round(q.y * 32) + (nada ? 4 + Math.round(Math.sin(agora / 400)) : 0);
    if (!nada) { g.fillStyle = 'rgba(30,18,48,.25)'; g.fillRect(x + 9, y + 17, 14, 5); }
    const corta = nada ? 5 : 0;
    g.drawImage(f, s.x, s.y, s.w, s.h - corta, x + s.ox, y + s.oy, s.w, s.h - corta);
  }

  irAte(x, y) {
    const p = this.pessoas.get(this.eu);
    if (!p || !this.ativo) return;
    this.rota = Casa.caminho(this.planta, p, { x, y }, (a, b, de) => Casa.podeAndar(this.planta, de, a, b, this.eu, this.liberado));
  }

  possoPisar(x, y) {
    return Casa.podeAndar(this.planta, this.pessoas.get(this.eu), x, y, this.eu, this.liberado);
  }

  // Muda para onde estou olhando, sem sair do lugar.
  virar(d) {
    const p = this.pessoas.get(this.eu);
    if (!p || !this.ativo || p.d === d) return;
    p.d = d;
    this.cbs.aoPasso?.(p.x, p.y, d);
  }

  pararDeAndar() {
    this.teclas.clear();
    this.toque = null;
    this.rota = [];
  }

  // Direção das teclas apertadas agora. Em cada eixo vale a última.
  direcao() {
    let dx = 0;
    let dy = 0;
    for (const [a, b] of this.teclas.values()) { dx = a || dx; dy = b || dy; }
    return dx || dy ? [dx, dy] : null;
  }

  // Móvel com uso (TV, guarda-roupa, mural) ou porta trancada por perto.
  usoPerto() {
    const p = this.pessoas.get(this.eu);
    if (!p || !this.ativo || !this.planta) return null;
    for (const c of this.planta.comodos) {
      if (c.trancado && c.dono !== this.eu && this.liberado !== c.id && Math.abs(p.x - c.porta.x) <= 1
        && Math.abs(p.y - (c.porta.y + 0.5)) <= 2.5 && Casa.zonaEm(this.planta, p.x, p.y) === 'corredor') {
        return { uso: 'bater', comodo: c, x: c.porta.x + 0.5, y: c.porta.y };
      }
    }
    const z = this.zonaDe(this.eu);
    let melhor = null;
    for (const i of this.planta.itens) {
      const m = Casa.MOVEIS[i.t];
      if (!m.uso || i.t === 'telao' || Casa.zonaEm(this.planta, Math.floor(i.x), i.y) !== z) continue; // o telão só exibe: quem escolhe é o totem
      const b = Casa.base(i.t, i.g);
      const dx = Math.max(i.x - p.x, 0, p.x - (i.x + b.w - 1));
      const dy = Math.max(i.y - p.y, 0, p.y - (i.y + Math.max(1, b.h) - 1));
      const dist = Math.hypot(dx, dy);
      if (dist <= 1.5 && (!melhor || dist < melhor.dist)) melhor = { uso: m.uso, item: i, dist, x: i.x + b.w / 2, y: i.y - 1.2 };
    }
    // Transmitir dá para fazer de qualquer lugar, pela barra: a mesa gamer só serve para o dono personalizar.
    if (melhor?.uso === 'tela') return melhor.item.dono === this.eu ? { ...melhor, uso: 'mesa', x: melhor.item.x + 0.5, y: melhor.item.costas ? 2.75 : 8.95 } : null;
    return melhor;
  }

  // ── Entrada ────────────────────────────────────────────────────────────────

  ouvirEntrada() {
    const DIR = {
      ArrowDown: [0, 1], KeyS: [0, 1], Numpad2: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], Numpad4: [-1, 0],
      ArrowUp: [0, -1], KeyW: [0, -1], Numpad8: [0, -1], ArrowRight: [1, 0], KeyD: [1, 0], Numpad6: [1, 0],
      Numpad7: [-1, -1], Numpad9: [1, -1], Numpad1: [-1, 1], Numpad3: [1, 1],
    };
    const digitando = () => document.activeElement?.matches('input, textarea, select') || document.querySelector('.modal:not([hidden])');
    window.addEventListener('keydown', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.correndo = true;
      const v = DIR[e.code];
      const virando = v && e.ctrlKey && !this.edicao; // Ctrl + direção: vira sem andar
      if (digitando() || (e.ctrlKey && !virando && !(this.edicao && e.code === 'KeyD')) || e.altKey || e.metaKey) return;
      if (document.fullscreenElement && e.code !== 'KeyM') return; // vendo em tela cheia: o boneco fica parado
      if (virando) { e.preventDefault(); this.pararDeAndar(); this.virar(ladoDe(...v)); return; }
      if (e.ctrlKey) { if (!e.repeat) this.cbs.aoTecla?.(e); return; }
      if (v && this.edicao && this.cbs.aoSeta?.(ladoDe(...v))) { e.preventDefault(); return; }
      if (v) {
        e.preventDefault();
        if (e.repeat) return; // segurando: já está em this.teclas, a não ser que o Ctrl tenha parado o boneco
        this.teclas.delete(e.code);
        this.teclas.set(e.code, v);
        this.naoUsada = true;
        this.teclaEm = performance.now();
        this.toque = null;
        this.rota = [];
      } else if (!e.repeat) this.cbs.aoTecla?.(e);
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.correndo = false;
      if (!this.teclas.has(e.code)) return;
      if (this.naoUsada) { this.toque = this.direcao(); this.naoUsada = false; }
      this.teclas.delete(e.code);
      this.teclaEm = performance.now();
    });
    window.addEventListener('blur', () => { this.teclas.clear(); this.toque = null; this.correndo = false; });
    window.addEventListener('focusin', () => { if (digitando()) this.teclas.clear(); });

    this.cv.addEventListener('mousemove', (e) => { this.mouse = this.ladrilho(e); });
    this.cv.addEventListener('mouseleave', () => { if (!this.cbs.arrastando?.()) this.mouse = null; }); // arrastando além da borda, vale o último lugar
    this.cv.addEventListener('mousedown', (e) => {
      document.activeElement?.blur?.();
      const t = this.ladrilho(e);
      if (!t) return;
      if (e.button === 0 && e.ctrlKey && !this.edicao) { // Ctrl + clique: vira para lá sem andar
        const p = this.pessoas.get(this.eu);
        if (!p) return;
        const dx = t.fx - p.px - 0.5;
        const dy = t.fy - p.py - 0.5;
        this.pararDeAndar();
        return this.virar(Math.abs(dx) > Math.abs(dy) ? ladoDe(dx, 0) : ladoDe(0, dy));
      }
      const pessoa = this.pessoaEm(t);
      if (e.button === 0 && this.edicao) return this.cbs.aoDecorar?.(t, e);
      if (e.button === 0 && !pessoa) return this.irAte(t.x, t.y);
      if (pessoa) this.cbs.aoPessoa?.(pessoa.id, e);
      else if (e.button === 2) this.cbs.aoDireito?.(t, e);
    });
    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(1, Math.min(6, this.escala() + (e.deltaY < 0 ? 1 : -1)));
    }, { passive: false });
    this.ouvirToque();
  }

  // Com o dedo: tocar anda até lá (ou abre a pessoa), segurar anda atrás do dedo e dois
  // dedos dão zoom. Decorando, um dedo arrasta o móvel.
  ouvirToque() {
    const dedos = new Map();
    let toque = null; // { x, y, em, andou } dedo que pode virar um toque ou uma caminhada
    let pinca = null;
    let seguindo = null;
    let puxa = null; // decorando: { x, t, colocar, andou } dedo que arrasta o cômodo, não um móvel
    const parar = () => { clearInterval(seguindo); seguindo = null; toque = null; };
    const distancia = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    this.cv.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false }); // sem o clique de mouse de mentira
    this.cv.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      document.activeElement?.blur?.();
      this.cbs.aoTocar?.();
      dedos.set(e.pointerId, e);
      if (dedos.size === 2 && this.edicao) { this.mouse = this.dedo = null; this.cbs.aoSoltar?.(); puxa = { x: e.clientX, andou: true }; return; }
      if (dedos.size === 2) { parar(); this.rota = []; pinca = { d: distancia(), z: this.escala() }; return; }
      const t = this.ladrilho(e);
      if (dedos.size > 2 || !t) return;
      if (this.edicao) {
        const colocar = this.cbs.naMao?.(); // com um móvel novo na mão, só coloca se for um toque
        if (!colocar) { this.mouse = t; this.cbs.aoDecorar?.(t, e); }
        puxa = colocar || !this.edicao.sel ? { x: e.clientX, t, colocar, andou: false } : null;
        this.dedo = puxa ? null : e;
        return;
      }
      toque = { x: e.clientX, y: e.clientY, andou: false };
      seguindo = setInterval(() => {
        const d = dedos.get(e.pointerId);
        const l = d && this.ladrilho(d);
        if (!l || !toque) return parar();
        toque.andou = true;
        this.irAte(l.x, l.y);
      }, 280);
    });
    this.cv.addEventListener('pointermove', (e) => {
      if (!dedos.has(e.pointerId)) return;
      dedos.set(e.pointerId, e);
      if (pinca && dedos.size === 2) this.zoom = Math.max(1, Math.min(6, Math.round(pinca.z * distancia() / pinca.d)));
      else if (this.edicao && puxa) {
        if (!puxa.andou && Math.abs(e.clientX - puxa.x) < 8) return;
        this.andarCamera((puxa.x - e.clientX) * this.cv.width / this.cv.clientWidth / this.escala() / dedos.size);
        puxa.x = e.clientX;
        puxa.andou = true;
      } else if (this.edicao) { this.dedo = e; this.mouse = this.ladrilho(e); this.cbs.aoArrastar?.(); }
    });
    const soltar = (e) => {
      if (!dedos.delete(e.pointerId)) return;
      if (pinca) { if (!dedos.size) pinca = null; return; }
      if (this.edicao) {
        this.dedo = null;
        if (dedos.size) { puxa = { x: [...dedos.values()][0].clientX, andou: true }; return; }
        if (puxa?.colocar && !puxa.andou && e.type === 'pointerup') this.cbs.aoDecorar?.(puxa.t, e);
        puxa = null;
        this.cbs.aoSoltar?.();
        this.mouse = null;
        return parar();
      }
      const era = toque;
      parar();
      if (!era) return;
      if (era.andou) { this.rota = []; return; }
      const t = this.ladrilho(e);
      if (e.type === 'pointercancel' || !t) return;
      const pessoa = this.pessoaEm(t);
      if (pessoa) this.cbs.aoPessoa?.(pessoa.id, e);
      else this.irAte(t.x, t.y);
    };
    this.cv.addEventListener('pointerup', soltar);
    this.cv.addEventListener('pointercancel', soltar);
  }

  // No celular em pé, o painel de decoração fica embaixo (46% da tela, igual ao styles.css).
  painelEmbaixo() {
    return noCelular() && this.cv.clientHeight > this.cv.clientWidth;
  }

  // Decorando no celular, cômodo largo não cabe na tela em tamanho bom para o dedo: dá para arrastar.
  folgaDaCamera() {
    if (!this.edicao || !noCelular()) return 0;
    const util = this.cv.width - (this.painelEmbaixo() ? 0 : 330 * (window.devicePixelRatio || 1));
    return Math.max(0, (this.planta.porId.get(this.edicao.z).w * 32 + 24 - util / this.escala()) / 2);
  }
  andarCamera(dx) {
    if (!this.edicao) return;
    const folga = this.folgaDaCamera();
    const novo = Math.max(-folga, Math.min(folga, (this.edicao.pan || 0) + dx));
    if (this.cam) this.cam.x += novo - (this.edicao.pan || 0);
    this.edicao.pan = novo;
  }

  escala() {
    const larguraBoa = noCelular() ? 400 : 560;
    const z = this.zoom || Math.max(1, Math.min(6, Math.round(Math.min(this.cv.height / 420, this.cv.width / larguraBoa))));
    if (!this.edicao) return z;
    if (this.painelEmbaixo()) {
      const k = this.planta.porId.get(this.edicao.z);
      const livre = this.cv.height * 0.54 - 64 * (window.devicePixelRatio || 1);
      const dpr = window.devicePixelRatio || 1;
      const meio = (v) => Math.max(0.5, Math.floor(Math.min(v, livre / 300, dpr * 1.15) * 2) / 2);
      const inteiro = meio(this.cv.width / (k.w * 32 + 16));
      return inteiro * 32 >= 26 * dpr ? inteiro : meio(dpr * 1.15);
    }
    // Decorando: o quarto inteiro cabe no espaço que sobra ao lado do painel.
    const dpr = window.devicePixelRatio || 1;
    const cabe = Math.min((this.cv.width - 330 * dpr) / (this.planta.porId.get(this.edicao.z).w * 32 + 24), (this.cv.height - 150 * dpr) / 300);
    if (noCelular() && cabe * 32 < 22 * dpr) return Math.max(0.5, Math.floor(Math.min((this.cv.height - 150 * dpr) / 300, dpr) * 2) / 2);
    return cabe < 1 ? Math.max(0.4, cabe) : Math.min(z, Math.floor(cabe)); // a sala de jogos é larga: em janela pequena, encolhe
  }

  // Ladrilho (inteiro em x, y; exato em fx, fy) embaixo do mouse.
  ladrilho(e) {
    if (!this.cam) return null;
    const r = this.cv.getBoundingClientRect();
    const k = this.cv.width / r.width / this.escala() / 32;
    const fx = (e.clientX - r.left) * k + this.cam.ox / 32;
    const fy = (e.clientY - r.top) * k + this.cam.oy / 32;
    return { x: Math.floor(fx), y: Math.floor(fy), fx, fy };
  }

  pessoaEm(t) {
    return [...this.pessoas.values()].sort((a, b) => b.py - a.py)
      .find((p) => !this.escondida(p) && Math.abs(t.fx - (p.px + 0.5)) < 0.42 && t.fy > p.py - 0.6 && t.fy < p.py + 0.85);
  }

  // ── Simulação ──────────────────────────────────────────────────────────────

  atualizar(dt) {
    if (!this.planta) return;
    this.moverPortas(dt);
    for (const p of this.pessoas.values()) {
      const souEu = p.id === this.eu;
      let vel = souEu ? (this.correndo ? 9 : 5.5) : 5.5 + p.fila.length * 2.5;
      let resto = dt * vel;
      while (resto > 0) {
        if (p.px === p.x && p.py === p.y && !(souEu ? this.proximoPasso(p) : this.proximoDaFila(p))) break;
        const falta = Math.hypot(p.x - p.px, p.y - p.py); // na diagonal o passo é mais comprido: mesma velocidade
        if (falta > 2.5) { p.px = p.x; p.py = p.y; break; } // salto grande: aparece direto
        const anda = Math.min(resto, falta);
        p.px += ((p.x - p.px) * anda) / falta;
        p.py += ((p.y - p.py) * anda) / falta;
        if (Math.abs(p.x - p.px) + Math.abs(p.y - p.py) < 1e-6) { p.px = p.x; p.py = p.y; }
        p.fase += anda;
        resto -= anda;
      }
      p.andando = p.px !== p.x || p.py !== p.y;
      if (!p.andando) p.fase = 0;
      this.moverPet(p, dt);
    }
  }

  // As portas abrem para quem chega perto e fecham quando a pessoa passa. Trancada, só abre
  // para quem pode entrar ou já está dentro.
  moverPortas(dt) {
    this.portas ||= new Map(); // "x,y" da porta -> 0 fechada .. 1 aberta
    for (const k of this.planta.vaos) {
      const { x, y, w } = k.porta;
      const perto = [...this.pessoas.values()].some((p) => {
        if (p.px < x - 0.6 || p.px > x + w - 0.4 || p.py < y - 1.3 || p.py > y + 2.3) return false;
        if (!k.trancado || k.dono === p.id) return true;
        const noVao = p.py > y - 0.9 && p.py < y + 1.9;
        return noVao || Casa.zonaEm(this.planta, p.x, p.y) === k.id || (p.id === this.eu && this.liberado === k.id);
      });
      const a = this.portas.get(`${x},${y}`) || 0;
      this.portas.set(`${x},${y}`, Math.max(0, Math.min(1, a + (perto ? dt * 5 : -dt * 3))));
    }
  }

  desenharFolhas(g, k) {
    const { x, y, w } = k.porta;
    const a = this.portas?.get(`${x},${y}`) || 0;
    const dupla = w === 3;
    const sp = Pixel.itens[dupla ? 'folha_dupla' : 'folha_quarto'];
    const base = (y + 2) * 32 + sp.oy;
    const larg = Math.max(4, Math.round(sp.w * (1 - 0.86 * a * a * (3 - 2 * a)))); // abrindo, a folha aparece cada vez mais de lado
    const esq = x * 32 + sp.ox;
    g.drawImage(Pixel.folha(), sp.x, sp.y, sp.w, sp.h, esq, base, larg, sp.h);
    if (a > 0) { g.fillStyle = `rgba(30,18,48,${0.35 * a})`; g.fillRect(esq, base, larg, sp.h); }
    if (dupla) { // a outra folha é a mesma, espelhada
      g.save();
      g.translate((x + w) * 32 - sp.ox, 0);
      g.scale(-1, 1);
      g.drawImage(Pixel.folha(), sp.x, sp.y, sp.w, sp.h, 0, base, larg, sp.h);
      if (a > 0) g.fillRect(0, base, larg, sp.h);
      g.restore();
    }
    if (k.trancado && a < 0.3) { // cadeado
      const cx = x * 32 + 16;
      const cy = base + 26;
      g.fillStyle = '#37323f';
      g.fillRect(cx - 4, cy - 5, 8, 6);
      g.fillStyle = '#f2bb3f';
      g.fillRect(cx - 5, cy, 10, 8);
      g.fillStyle = '#7a4a1c';
      g.fillRect(cx - 1, cy + 2, 2, 4);
    }
  }

  proximoDaFila(p) {
    const f = p.fila.shift();
    if (!f) return false;
    Object.assign(p, f);
    return p.px !== p.x || p.py !== p.y;
  }

  proximoPasso(p) {
    if (!this.ativo) { this.toque = null; return false; }
    const teclas = this.toque || this.direcao();
    let v = teclas;
    if (v && !this.toque && !(v[0] && v[1]) && performance.now() - this.teclaEm < 40) return false; // a outra tecla da diagonal pode estar chegando (ou saindo)
    if (!v && this.rota.length) {
      const a = this.rota.shift();
      v = [a.x - p.x, a.y - p.y];
      if (Math.max(Math.abs(v[0]), Math.abs(v[1])) !== 1) { this.rota = []; return false; }
    }
    if (!v) return false;
    this.toque = null;
    this.naoUsada = false;
    // Diagonal tapada: com as teclas, escorrega pelo lado que estiver livre.
    const tentativas = teclas && v[0] && v[1] ? [v, [v[0], 0], [0, v[1]]] : [v];
    const passo = tentativas.find(([dx, dy]) => this.possoPisar(p.x + dx, p.y + dy));
    if (!passo) {
      this.rota = [];
      this.virar(ladoDe(...v));
      return false;
    }
    Object.assign(p, { x: p.x + passo[0], y: p.y + passo[1], d: ladoDe(...passo) });
    this.cbs.aoPasso?.(p.x, p.y, p.d);
    return true;
  }

  // ── Desenho ────────────────────────────────────────────────────────────────

  // Chão, paredes e tapetes não mudam: ficam prontos numa imagem só.
  montarBase() {
    const p = this.planta;
    const T = 32;
    const c = Pixel.tela(p.largura * T, p.altura * T);
    const g = c.getContext('2d');
    const piso = (nome, x, y, w, h) => {
      const s = Pixel.itens[nome];
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      for (let yy = Math.floor(y / 64) * 64; yy < y + h; yy += 64) {
        for (let xx = Math.floor(x / 64) * 64; xx < x + w; xx += 64) g.drawImage(Pixel.folha(), s.x, s.y, 64, 64, xx, yy, 64, 64);
      }
      g.restore();
    };
    const parede = (nome, cor, x0, x1, base) => {
      const s = Pixel.itens[nome];
      g.save();
      g.beginPath();
      g.rect(x0, base - 64, x1 - x0, 66);
      g.clip();
      for (let x = Math.floor(x0 / T) * T; x < x1; x += T) g.drawImage(Pixel.folha(cor || 0), s.x, s.y, s.w, s.h, x, base + s.oy, s.w, s.h);
      g.restore();
      // Sombra da parede no chão
      g.fillStyle = 'rgba(30,18,48,.22)';
      g.fillRect(x0, base, x1 - x0, 5);
    };
    const TOPO = '#4a3444';
    const BRILHO = '#6b4e60';
    const coluna = (x, y0, y1) => {
      const cx = x * T + 10;
      g.fillStyle = TOPO;
      g.fillRect(cx, y0, 12, y1 - y0);
      g.fillStyle = BRILHO;
      g.fillRect(cx, y0, 2, y1 - y0);
      g.fillStyle = 'rgba(30,18,48,.22)';
      g.fillRect(cx + 12, y0 + 64, 4, Math.max(0, y1 - y0 - 64));
    };

    for (const r of Casa.PEDRAS) piso('pis_pedra', r[0] * T, r[1] * T, r[2] * T, r[3] * T);
    const casa = p.comodos.filter((k) => k.id !== 'quintal');
    for (const k of casa) {
      const meio = k.id === 'corredor' ? [k.x * T + 16, k.w * T] : [(k.x - 0.5) * T, (k.w + 1) * T];
      piso(k.piso, meio[0], k.y * T, meio[1], k.h * T);
      if (k.faixa) { // outro piso no começo do cômodo, com uma soleira na divisa
        const x = (k.x + k.faixa.w) * T;
        piso(k.faixa.piso, meio[0], k.y * T, x - meio[0], k.h * T);
        g.fillStyle = '#5a3527';
        g.fillRect(x - 3, k.y * T, 6, k.h * T);
        g.fillStyle = '#c98a4f';
        g.fillRect(x - 2, k.y * T, 2, k.h * T);
      }
    }
    for (const k of casa) parede(k.parede, k.cor, (k.x - 0.5) * T + (k.id === 'corredor' ? T : 0), (k.x + k.w + 0.5) * T, k.y * T);
    parede('par_tijolo', 0, 13.5 * T, (p.fimBaixo + 0.5) * T, 25 * T);
    if (p.fimBaixo < p.largura - 1) parede('par_tijolo', 0, p.fimBaixo * T + 22, (p.largura - 0.5) * T, 16 * T); // embaixo a casa é mais curta
    for (const k of p.vaos) piso('pis_madeira', k.porta.x * T, k.porta.y * T, k.porta.w * T, 2 * T);
    // Paredes em pé: as de cima e as de baixo do corredor
    const xs = new Set(casa.filter((k) => k.porta).flatMap((k) => [`${k.x - 1},${k.y}`, `${k.x + k.w},${k.y}`]));
    const s = Pixel.itens.par_tijolo;
    for (const chave of xs) {
      const [x, y] = chave.split(',').map(Number);
      if (y < 10) coluna(x, 0, 298);
      else coluna(x, 448, 746);
    }
    coluna(p.largura - 1, 0, 16 * T - 54);
    g.drawImage(Pixel.folha(), s.x, s.y + 10, 12, s.h - 10, 13 * T + 10, 298, 12, 54);

    // Itens chatos e de parede entram direto; o resto é ordenado por profundidade.
    this.objetos = [];
    this.objetosDaEdicao = [];
    this.avisos = []; // lugares interativos: { zona, uso, i, x, y } em pixels do mapa, com a ponta da seta em (x, y)
    this.desvio = new Map(); // "x,y" -> quanto o assento andou para encostar na parede
    for (const i of p.itens) {
      const m = Casa.MOVEIS[i.t];
      if (i.setup) { // mesa gamer: montada por peças a cada quadro (o RGB e o jogo se mexem)
        this.objetos.push({ i, sp: { ox: 0, oy: -40, w: 80, h: 80 }, x: i.x * T, y: i.y * T - 40, zona: 'jogos', prof: (i.y + 1) * T });
        continue;
      }
      const sp = Pixel.itens[m.giros ? `${i.t}_${i.g}` : i.t];
      const lado = this.encosto(i);
      if (lado && m.senta) { // quem senta vai junto
        const b = Casa.base(i.t, i.g);
        for (let y = i.y; y < i.y + b.h; y++) for (let x = i.x; x < i.x + b.w; x++) this.desvio.set(`${x},${y}`, lado);
      }
      const o = { i, sp, folha: Pixel.folha(m.tinta ? i.c : 0), x: i.x * T + sp.ox + lado, y: i.y * T + sp.oy, zona: Casa.zonaEm(p, Math.floor(i.x), i.y) };
      if (this.edicao && o.zona === this.edicao.z) this.objetosDaEdicao.push(Object.assign(o, { prof: m.onde === 'tapete' ? -1 : m.onde === 'parede' ? 0 : (i.y + Casa.base(i.t, i.g).h) * T }));
      if (m.uso && i.t !== 'telao') { // o meio é o do móvel: o desenho tem a sombra de um lado só
        const base = Casa.base(i.t, i.g);
        this.avisos.push({ zona: o.zona, uso: m.uso, i, x: (i.x + base.w / 2) * T + lado, y: o.y - 2, pe: i.y + Math.max(1, base.h) - 1 + (m.onde === 'parede' ? 1 : 0), area: [o.x, o.y, sp.w, sp.h] });
      }
      if (m.onde === 'tapete') { g.drawImage(o.folha, sp.x, sp.y, sp.w, sp.h, o.x, o.y, sp.w, sp.h); continue; }
      const b = Casa.base(i.t, i.g);
      // Assento de frente fica atrás de quem senta; de costas, na frente.
      o.prof = m.onde === 'parede' ? i.y * T - 1 : m.senta ? (i.g === 2 ? (i.y + b.h) * T + 2 : i.y * T + 1) : m.livre ? i.y * T : (i.y + b.h) * T;
      if (m.onde === 'parede' && !sp.tela) { g.drawImage(o.folha, sp.x, sp.y, sp.w, sp.h, o.x, o.y, sp.w, sp.h); continue; }
      this.objetos.push(o);
    }
    for (const k of p.vaos) {
      const nome = k.porta.w === 3 ? 'portal' : 'porta_aberta';
      const sp = Pixel.itens[nome];
      this.objetos.push({ sp, folha: Pixel.folha(), x: k.porta.x * T + sp.ox, y: (k.porta.y + 2) * T + sp.oy, prof: (k.porta.y + 2) * T, porta: k });
    }
    // Cerca do quintal
    const cerca = (t, x, y) => { const sp = Pixel.itens[t]; this.objetos.push({ sp, folha: Pixel.folha(), x: x * T + sp.ox, y: y * T + sp.oy, prof: (y + 1) * T }); };
    for (let x = 1; x <= 12; x++) { cerca('cerca', x, 1); cerca('cerca', x, 24); }
    for (let y = 1; y <= 24; y++) cerca('cerca_v', 0, y);
    // Árvores fora da casa
    for (const [x, y] of [[-4, 3], [-6, 11], [-3, 19], [4, -3], [15, -3], [27, -4], [40, -3], [53, -4], [66, -3], [8, 28], [22, 29], [37, 28], [51, 29], [64, 28], [(p.fimBaixo + p.largura) >> 1, 21], [p.largura + 2, 5], [p.largura + 4, 14], [p.largura + 1, 22]]) cerca('arvore', x, y);
    this.base = c;
    this.grama = null;
  }

  desenhar(agora) {
    const { cv, g } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(cv.clientWidth * dpr);
    const h = Math.round(cv.clientHeight * dpr);
    if (!w || !h || !this.planta) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const z = this.escala();
    const eu = this.pessoas.get(this.eu);
    const alvo = eu ? { x: eu.px * 32 + 16, y: eu.py * 32 + 8 } : this.foco || { x: 22 * 32, y: 6 * 32 };
    if (this.edicao) {
      const k = this.planta.porId.get(this.edicao.z);
      const embaixo = this.painelEmbaixo();
      if (this.dedo && this.edicao.fantasma) { // levando um móvel até a beirada: o cômodo anda junto
        const r = cv.getBoundingClientRect();
        const fim = r.right - (embaixo ? 0 : 330);
        const lado = this.dedo.clientX < r.left + 36 ? -1 : this.dedo.clientX > fim - 36 ? 1 : 0;
        if (lado) { this.andarCamera(lado * 3); this.mouse = this.ladrilho(this.dedo); this.cbs.aoArrastar?.(); }
      }
      alvo.x = (this.edicao.pan || 0) + (k.x + k.w / 2) * 32 + (embaixo ? 0 : (165 * dpr) / z);
      alvo.y = (k.y + k.h / 2 - 1) * 32 + (embaixo ? h * 0.23 - 28 * dpr : 25 * dpr) / z;
    }
    if (!this.cam || Math.hypot(alvo.x - this.cam.x, alvo.y - this.cam.y) > 600) this.cam = { ...alvo };
    this.cam.x += (alvo.x - this.cam.x) * 0.18;
    this.cam.y += (alvo.y - this.cam.y) * 0.18;
    const ox = (this.cam.ox = Math.round((this.cam.x - w / z / 2) * z) / z);
    const oy = (this.cam.oy = Math.round((this.cam.y - h / z / 2) * z) / z);
    g.imageSmoothingEnabled = false;
    g.setTransform(z, 0, 0, z, Math.round(-ox * z), Math.round(-oy * z));

    if (!this.grama) {
      const s = Pixel.itens.pis_grama;
      const t = Pixel.tela(64, 64);
      t.getContext('2d').drawImage(Pixel.folha(), s.x, s.y, 64, 64, 0, 0, 64, 64);
      this.grama = g.createPattern(t, 'repeat');
    }
    g.fillStyle = this.grama;
    g.fillRect(ox, oy, w / z + 1, h / z + 1);
    g.drawImage(this.base, 0, 0);
    if (this.edicao) this.desenharGrade(g);

    const breu = this.quartosNoEscuro();
    const visivel = (x, y, lw, lh) => x < ox + w / z && x + lw > ox && y < oy + h / z && y + lh > oy;
    const lista = this.objetos.filter((o) => !(breu.get(o.zona) >= 1) && visivel(o.x, o.y, o.sp.w, o.sp.h));
    for (const p of this.pessoas.values()) {
      if (this.escondida(p)) continue;
      lista.push({ p, prof: (p.py + 1) * 32 + 1 });
      if (p.pet) lista.push({ pet: p, prof: (p.pet.y + 1) * 32 });
    }
    for (const [z, forca] of breu) {
      const k = this.planta.porId.get(z);
      const prof = (k.y + k.h) * 32 + 1;
      lista.push({ breu: k, forca, prof });
      for (const o of lista) if (o.porta === k) o.prof = Math.max(o.prof, prof + 1); // a porta fica à vista
    }
    lista.sort((a, b) => a.prof - b.prof);
    for (const o of lista) {
      if (o.p) { this.desenharPessoa(g, o.p, agora); continue; }
      if (o.pet) { this.desenharPet(g, o.pet, agora); continue; }
      if (o.breu) { this.desenharBreu(g, o.breu, o.forca); continue; }
      if (o.i?.setup) { Pixel.mesa(g, o.i.setup, o.i.costas, o.x, o.y + 40, agora, o.i.n); continue; }
      const { sp } = o;
      if (o.porta) this.desenharFolhas(g, o.porta);
      g.drawImage(o.folha, sp.x, sp.y, sp.w, sp.h, Math.round(o.x), Math.round(o.y), sp.w, sp.h);
      if (sp.tela) this.desenharTela(g, o, agora);
      if (o.porta) {
        const k = o.porta.porta;
        g.fillStyle = '#4a3444';
        g.fillRect(k.x * 32, (k.y + 2) * 32 - 64, k.w * 32, 10);
      }
    }
    if (this.edicao?.sel) this.desenharSelecao(g);
    if (this.edicao?.fantasma) this.desenharFantasma(g);
    this.desenharNoite(g, ox, oy, w / z, h / z);

    // Textos em resolução cheia, por cima de tudo
    g.setTransform(1, 0, 0, 1, 0, 0);
    this.desenharTextos(g, (x, y) => [(x - ox) * z, (y - oy) * z], dpr, agora);
    this.cbs.aoQuadro?.();
  }

  // Quarto trancado fica no escuro para quem não pode entrar. Quem já está dentro enxerga.
  noEscuro(k) {
    return !!k?.trancado && !!this.eu && this.zonaDe(this.eu) !== k.id && !Casa.podeEntrar(this.planta, k.id, this.eu, this.liberado);
  }

  escondida(p) {
    return p.id !== this.eu && this.noEscuro(this.planta.porId.get(Casa.zonaEm(this.planta, Math.round(p.px), Math.round(p.py))));
  }

  // zona -> 0..1: a luz apaga e acende aos poucos.
  quartosNoEscuro() {
    this.breu ||= new Map();
    for (const z of this.breu.keys()) if (!this.planta.porId.has(z)) this.breu.delete(z);
    for (const k of this.planta.comodos) {
      if (!k.dono && !this.breu.has(k.id)) continue;
      const v = (this.breu.get(k.id) || 0) + (this.noEscuro(k) ? 0.07 : -0.07);
      if (v <= 0) this.breu.delete(k.id);
      else this.breu.set(k.id, Math.min(1, v));
    }
    return this.breu;
  }

  desenharBreu(g, k, forca) {
    const x = (k.x - 1) * 32 + 22;
    const y = k.y * 32 - 64;
    const w = (k.x + k.w) * 32 + 10 - x;
    const h = k.h * 32 + 64;
    g.globalAlpha = forca;
    g.fillStyle = '#1b1220';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#23182a';
    g.fillRect(x, y + 64, w, h - 64);
    // Cadeado em pixel no meio
    const cx = Math.round(x + w / 2);
    const cy = Math.round(y + 64 + (h - 64) / 2);
    g.fillStyle = '#4a3556';
    g.fillRect(cx - 8, cy - 14, 3, 12);
    g.fillRect(cx + 5, cy - 14, 3, 12);
    g.fillRect(cx - 6, cy - 17, 12, 3);
    g.fillRect(cx - 12, cy - 4, 24, 17);
    g.fillStyle = '#23182a';
    g.fillRect(cx - 2, cy + 1, 4, 4);
    g.fillRect(cx - 1, cy + 5, 2, 4);
    g.globalAlpha = 1;
  }

  desenharPessoa(g, p, agora) {
    const [cw, ch, pe] = Pixel.gente.cel;
    const parado = !p.andando;
    const tx = Math.round(p.px);
    const ty = Math.round(p.py);
    const assento = parado && this.planta.assento.get(`${tx},${ty}`);
    const agua = Casa.naAgua(tx, ty);
    let pose = 0;
    let d = p.d;
    let y = Math.round(p.py * 32) + 24;
    const zonzo = Math.min(1, Math.max(0, (this.alcoolDe(p) - 2) / 3)); // depois de duas doses, balança
    p.desvio = (assento != null && assento !== false && this.desvio.get(`${tx},${ty}`)) || 0;
    const x = Math.round(p.px * 32 + 16 + p.desvio + (zonzo ? Math.sin(agora / 380 + p.px) * 4 * zonzo : 0));
    if (assento != null && assento !== false) { pose = 3; d = assento; y -= 8; }
    else if (!parado) pose = [1, 0, 2, 0][Math.floor(p.fase * 2.4) % 4];
    else if (p.emote && p.emote.e === 0 && agora - p.emote.t < 2200) { pose = Math.floor(agora / 180) % 2 ? 4 : 0; d = 0; }
    else if (p.status === 'ausente') d = 0; // dorme de frente, para dar para ver
    const corta = agua ? 12 : 0;
    // O que está na mão: sobe até a boca a cada gole. De costas, o corpo esconde.
    const bebendo = p.bebeu && agora - p.bebeu.t < 500;
    const item = bebendo ? p.bebeu.i : p.mao?.i;
    const naMao = () => {
      const s = Pixel.itens['mao_' + Casa.COMIDAS[item].t];
      const mx = bebendo ? [0, -6, 0, 6][d] : [9, -5, 9, 5][d];
      g.drawImage(Pixel.folha(), s.x, s.y, s.w, s.h, Math.round(x + mx - s.w / 2), y - (bebendo ? 18 : 9) - s.h, s.w, s.h);
    };
    if (agua) y += 6 + Math.round(Math.sin(agora / 400 + x));
    else if (pose !== 3) {
      g.fillStyle = 'rgba(30,18,48,.28)';
      g.fillRect(x - 8, y - 2, 16, 4);
      g.fillRect(x - 6, y - 3, 12, 6);
    }
    if (Casa.COMIDAS[item] && d === 2) naMao();
    g.drawImage(p.folha, (d * 5 + pose) * cw, 0, cw, ch - pe + 4 - corta, x - cw / 2, y - ch + pe, cw, ch - pe + 4 - corta);
    if (Casa.COMIDAS[item] && d !== 2) naMao();
    if (agua) {
      g.fillStyle = 'rgba(201,241,250,.9)';
      g.fillRect(x - 10, y - corta + 3, 20, 1);
      g.fillRect(x - 7, y - corta + 4, 14, 1);
    }
    p.topo = y - 42;
  }

  desenharTela(g, o, agora) {
    const [tx, ty, tw, th] = o.sp.tela;
    const x = o.x + tx;
    const y = o.y + ty;
    const v = this.video?.zona === o.zona ? this.video.el : null;
    const fonte = v && v.videoWidth ? v : ['tv', 'jukebox'].includes(Casa.MOVEIS[o.i.t].uso) && this.telas.get(o.zona);
    if (!fonte || !(fonte.videoWidth || (fonte.complete && fonte.naturalWidth))) {
      if (o.i.t === 'telao') this.desenharCartaz(g, x, y, tw, th);
      return;
    }
    const fw = fonte.videoWidth || fonte.naturalWidth;
    const fh = fonte.videoHeight || fonte.naturalHeight;
    const k = Math.max(tw / fw, th / fh); // preenche a tela, cortando as sobras
    g.drawImage(fonte, (fw - tw / k) / 2, (fh - th / k) / 2, tw / k, th / k, x, y, tw, th);
    g.fillStyle = `rgba(160,200,255,${0.05 + 0.04 * Math.sin(agora / 130)})`;
    g.fillRect(x - 3, y - 3, tw + 6, th + 14);
  }

  // Telão parado: o filme em cartaz, ou a pergunta para quem chega.
  desenharCartaz(g, x, y, w, h) {
    const c = this.cartaz;
    if (!c) return;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = '#1b1430';
    g.fillRect(x, y, w, h);
    g.textBaseline = 'middle';
    const linha = (texto, px, peso, cor, tx, ty, max) => {
      g.fillStyle = cor;
      g.font = `${peso} ${px}px "Segoe UI", system-ui, sans-serif`;
      while (g.measureText(texto).width > max && texto.length > 2) texto = texto.replace(/.…?$/, '…');
      g.fillText(texto, tx, ty);
    };
    const pronto = c.img?.complete && c.img.naturalWidth;
    if (pronto) {
      const ph = h - 4;
      const pw = (ph * c.img.naturalWidth) / c.img.naturalHeight;
      g.imageSmoothingEnabled = true;
      g.drawImage(c.img, x + 8, y + 2, pw, ph);
      g.textAlign = 'left';
      const tx = x + 16 + pw;
      linha('EM CARTAZ', 6, 800, '#f2bb3f', tx, y + h * 0.22, w - pw - 22);
      linha(c.titulo, 11, 700, '#fff8ea', tx, y + h * 0.5, w - pw - 22);
      linha(c.sub, 6.5, 500, '#c9bcd8', tx, y + h * 0.78, w - pw - 22);
    } else {
      g.textAlign = 'center';
      linha(c.titulo, 11, 700, '#fff8ea', x + w / 2 + (c.play ? 9 : 0), y + h * 0.4, w - 12);
      if (c.play) { // a marca do Stremio: losango roxo com o play
        const cx = x + w / 2 - 23;
        const cy = y + h * 0.4;
        g.fillStyle = '#7b5bf5';
        for (let n = -6; n <= 6; n++) g.fillRect(Math.round(cx - (6 - Math.abs(n))), Math.round(cy + n), (6 - Math.abs(n)) * 2 + 1, 1);
        g.fillStyle = '#fff';
        for (let n = -3; n <= 3; n++) g.fillRect(Math.round(cx - 1), Math.round(cy + n), 4 - Math.abs(n), 1);
      }
      linha(c.sub, 6.5, 500, '#c9bcd8', x + w / 2, y + h * 0.7, w - 12);
    }
    g.restore();
  }

  // À noite (hora do PC) o lado de fora escurece; dentro de casa a luz fica acesa.
  desenharNoite(g, ox, oy, w, h) {
    const hora = new Date().getHours() + new Date().getMinutes() / 60;
    const forca = hora >= 19 || hora < 5 ? 0.45 : hora >= 17.5 ? (hora - 17.5) * 0.3 : hora < 6.5 ? (6.5 - hora) * 0.3 : 0;
    if (!forca) return;
    g.fillStyle = `rgba(24,18,74,${forca})`;
    g.beginPath();
    g.rect(ox, oy, w + 1, h + 1);
    // A casa por dentro, rente às paredes: [x0, x1, y0, y1]
    const cima = (this.planta.largura - 1) * 32;
    const baixo = this.planta.fimBaixo * 32;
    for (const [x0, x1, y0, y1] of [[426, cima + 22, 0, 352], [432, cima + 22, 352, 448], [426, cima + 22, 448, 458], [426, cima + 16, 458, 512],
      [426, baixo + 22, 512, 746], [432, baixo + 16, 746, 800]]) g.rect(x0, y0, x1 - x0, y1 - y0);
    g.fill('evenodd');
  }

  desenharGrade(g) {
    const c = this.planta.porId.get(this.edicao.z);
    g.strokeStyle = 'rgba(255,255,255,.28)';
    g.lineWidth = 1 / this.escala();
    for (let x = 0; x <= c.w; x++) { g.beginPath(); g.moveTo((c.x + x) * 32, c.y * 32); g.lineTo((c.x + x) * 32, (c.y + c.h) * 32); g.stroke(); }
    for (let y = 0; y <= c.h; y++) { g.beginPath(); g.moveTo(c.x * 32, (c.y + y) * 32); g.lineTo((c.x + c.w) * 32, (c.y + y) * 32); g.stroke(); }
  }

  desenharSelecao(g) {
    const s = this.edicao.sel;
    const c = this.planta.porId.get(this.edicao.z);
    const b = Casa.base(s.t, s.g);
    const parede = Casa.MOVEIS[s.t].onde === 'parede';
    const x = (c.x + s.x) * 32 + this.encosto({ ...s, x: c.x + s.x, y: c.y + s.y }, c);
    const y = (c.y + Math.max(0, s.y)) * 32 - (parede ? 54 : 0);
    const h = parede ? 54 : b.h * 32;
    g.fillStyle = 'rgba(88,101,242,.28)';
    g.fillRect(x, y, b.w * 32, h);
    g.strokeStyle = '#7983f5';
    g.lineWidth = 2;
    g.strokeRect(x + 1, y + 1, b.w * 32 - 2, h - 2);
  }

  // O móvel na mão: desliza até o lugar, um pouco erguido, com a vaga marcada no chão.
  desenharFantasma(g) {
    const f = this.edicao.fantasma;
    const c = this.planta.porId.get(this.edicao.z);
    const m = Casa.MOVEIS[f.t];
    const sp = Pixel.itens[m.giros ? `${f.t}_${f.g}` : f.t];
    const b = Casa.base(f.t, f.g);
    const x = (c.x + f.x) * 32 + (f.ok ? this.encosto({ ...f, x: c.x + f.x, y: c.y + f.y }, c) : 0);
    const y = (c.y + Math.max(0, f.y)) * 32;
    const v = this.edicao.voo;
    if (!v || v.t !== f.t || v.g !== f.g || Math.hypot(v.x - x, v.y - y) > 400) this.edicao.voo = { t: f.t, g: f.g, x, y };
    else { v.x += (x - v.x) * 0.4; v.y += (y - v.y) * 0.4; }
    const { x: vx, y: vy } = this.edicao.voo;
    const alto = m.onde === 'parede' ? 54 : b.h * 32;
    const topo = m.onde === 'parede' ? y - 54 : y;
    g.fillStyle = f.ok ? 'rgba(63,197,115,.35)' : 'rgba(224,50,56,.4)';
    g.fillRect(x, topo, b.w * 32, alto);
    g.strokeStyle = f.ok ? '#3fc573' : '#fa777c';
    g.lineWidth = 2;
    g.strokeRect(x + 1, topo + 1, b.w * 32 - 2, alto - 2);
    g.globalAlpha = f.ok ? 0.95 : 0.6;
    g.drawImage(Pixel.folha(m.tinta ? f.c : 0), sp.x, sp.y, sp.w, sp.h, Math.round(vx) + sp.ox, Math.round(vy) + sp.oy - (m.onde ? 0 : 4), sp.w, sp.h);
    g.globalAlpha = 1;
  }

  // Item do modo decoração embaixo do ponto (fx, fy): vale o desenho inteiro, o da frente primeiro.
  itemEm(t) {
    const achados = this.objetosDaEdicao.filter((o) => Pixel.opaco(o.sp, t.fx * 32 - o.x, t.fy * 32 - o.y));
    return achados.sort((a, b) => a.prof - b.prof).pop()?.i || null;
  }

  desenharTextos(g, tela, dpr, agora) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fonte = (px, peso = 600) => { g.font = `${peso} ${Math.round(px * dpr)}px "Segoe UI", system-ui, sans-serif`; };
    const pilula = (texto, x, y, { fundo, cor = '#fff', px = 11.5, peso = 600, sinal = null }) => {
      fonte(px, peso);
      const lw = g.measureText(texto).width + 12 * dpr + (sinal ? 12 * dpr : 0);
      const lh = (px + 6) * dpr;
      g.fillStyle = fundo;
      g.beginPath();
      g.roundRect(Math.round(x - lw / 2), Math.round(y - lh / 2), Math.round(lw), Math.round(lh), 7 * dpr);
      g.fill();
      g.fillStyle = cor;
      g.fillText(texto, x + (sinal ? 6 * dpr : 0), y + 0.5 * dpr);
      if (sinal) { // bolinha: verde falando, vermelha microfone fechado
        g.fillStyle = sinal;
        g.beginPath();
        g.arc(x - lw / 2 + 9 * dpr, y, 3.5 * dpr, 0, 7);
        g.fill();
      }
      return lh;
    };

    const eu = this.pessoas.get(this.eu);
    // Placas dos cômodos perto de mim
    if (eu && Casa.zonaEm(this.planta, eu.x, eu.y) === 'corredor') {
      for (const c of this.planta.vaos) {
        if (Math.abs(c.porta.x + c.porta.w / 2 - eu.px - 0.5) > 6) continue;
        const [x, y] = tela((c.porta.x + c.porta.w / 2) * 32, c.y < 10 ? c.porta.y * 32 + 2 : (c.porta.y + 1) * 32 - 8);
        pilula((c.trancado ? '🔒 ' : '') + c.nome, x, y, { fundo: 'rgba(18,18,20,.82)', cor: c.dono === this.eu ? '#b9bfff' : '#f2f3f5' });
      }
    }

    // Na lan house, o nome do dono de cada mesa
    if (eu && Casa.zonaEm(this.planta, eu.x, eu.y) === 'jogos') {
      for (const m of this.planta.mesas) {
        if (!m.nome) continue;
        const [x, y] = tela((m.x + 0.5) * 32, m.placa * 32);
        pilula(m.nome, x, y, { fundo: 'rgba(18,18,20,.82)', cor: m.dono === this.eu ? '#b9bfff' : '#f2f3f5', px: 10 });
      }
    }

    // Notas saindo da jukebox enquanto toca
    if (this.tocando?.has('jogos')) {
      const j = this.planta.itens.find((i) => i.t === 'jukebox');
      for (let k = 0; k < 3; k++) {
        const t = (agora / 2400 + k / 3) % 1;
        const [x, y] = tela((j.x + 0.5) * 32 + Math.sin(t * 7 + k * 2) * 12, j.y * 32 - 26 - t * 34);
        g.globalAlpha = Math.sin(t * Math.PI);
        fonte(17);
        g.fillStyle = ['#ffd978', '#ff8fc4', '#8fe3ec'][k];
        g.fillText(k % 2 ? '♫' : '♪', x, y);
      }
      g.globalAlpha = 1;
      g.fillStyle = '#fff';
    }

    const uso = !this.edicao && this.usoPerto();
    this.desenharAvisos(g, tela, dpr, agora, uso, pilula);

    const ordem = [...this.pessoas.values()].sort((a, b) => a.py - b.py);
    for (const p of ordem) {
      if (this.escondida(p)) continue;
      const [x, y0] = tela(p.px * 32 + 16 + (p.desvio || 0), p.topo ?? p.py * 32);
      let y = y0 - 9 * dpr;
      const fala = this.cbs.falando?.(p.id);
      const lh = pilula(p.nome + (this.alcoolDe(p) > 3 ? ' 🥴' : '') + (p.surdo ? ' 🎧' : '') + (p.status === 'ocupado' ? ' ⛔' : ''), x, y, {
        fundo: fala ? '#2f7d4a' : p.id === this.eu ? 'rgba(88,101,242,.92)' : 'rgba(18,18,20,.78)',
        sinal: fala ? '#b6ffc9' : p.mudo || p.surdo ? '#ff6b5e' : null,
      });
      y -= lh + 3 * dpr;
      if (p.stream) { y -= pilula('AO VIVO', x, y, { fundo: '#e03238', px: 9.5, peso: 800 }) + 3 * dpr; }
      if (p.status === 'ausente') { // dormindo: três letras z sobem uma atrás da outra
        const [zx0, zy0] = tela(p.px * 32 + 16 + (p.desvio || 0) + 15, (p.topo ?? p.py * 32) + 18);
        for (let n = 0; n < 3; n++) {
          const t = (agora / 3000 + n / 3) % 1;
          g.globalAlpha = Math.min(1, 4 * t, 3 * (1 - t));
          fonte(10 + 7 * t, 800);
          g.fillStyle = '#cfd8ff';
          g.strokeStyle = 'rgba(18,18,30,.75)';
          g.lineWidth = 3 * dpr;
          const zx = zx0 + (6 + 20 * t + Math.sin(t * 7) * 2) * dpr;
          const zy = zy0 - 24 * t * dpr;
          g.strokeText('z', zx, zy);
          g.fillText('z', zx, zy);
        }
        g.globalAlpha = 1;
      }
      if (p.nota && agora - p.nota < 900) { // tocando violão
        const t = (agora - p.nota) / 900;
        g.globalAlpha = 1 - t;
        fonte(20);
        g.fillStyle = '#ffd978';
        g.fillText('♪', x + (16 + Math.sin(t * 6) * 5) * dpr, y - 22 * t * dpr);
        g.fillStyle = '#fff';
        g.globalAlpha = 1;
      }
      if (p.fala && p.fala.ate > agora) this.desenharBalao(g, p.fala.texto, x, y, dpr, fonte);
      else if (p.emote && agora - p.emote.t < 2400) {
        const t = (agora - p.emote.t) / 2400;
        g.globalAlpha = t > 0.75 ? (1 - t) * 4 : 1;
        fonte(26);
        g.fillText(EMOTES[p.emote.e], x, y - (8 + 16 * Math.min(1, t * 3)) * dpr);
        g.globalAlpha = 1;
      }
    }

    this.uso = uso || null;
    if (uso) {
      const rotulo = uso.uso === 'sinuca' && this.cbs.sinucaOcupada?.() ? 'Assistir à sinuca' : ROTULOS[uso.uso];
      uso.rotulo = rotulo;
      if (noCelular()) return; // vira botão na tela
      const [x, y] = uso.letreiro || tela(uso.x * 32, uso.y * 32 - 8);
      pilula(`E  ·  ${rotulo}`, x, y, { fundo: '#5865f2', px: 12, peso: 700 });
    }
  }

  // Setinha no meio, acima de tudo que é interativo no cômodo; perto (ou com o mouse em cima), o
  // letreiro do que faz. No que está ao alcance, o letreiro é o botão E, no mesmo lugar.
  desenharAvisos(g, tela, dpr, agora, uso, pilula) {
    const eu = this.pessoas.get(this.eu);
    if (!eu || !this.ativo || this.edicao) return;
    const z = this.zonaDe(this.eu);
    const lista = this.avisos.filter((a) => a.zona === z);
    if (z === 'corredor') {
      for (const c of this.planta.comodos) {
        if (!c.trancado || c.dono === this.eu || this.liberado === c.id) continue;
        lista.push({ uso: 'bater', comodo: c, x: (c.porta.x + c.porta.w / 2) * 32, y: c.y < 10 ? c.porta.y * 32 - 8 : (c.porta.y + 1) * 32 - 18 });
      }
    }
    const [mx, my] = this.mouse ? [this.mouse.fx * 32, this.mouse.fy * 32] : [-1e4, -1e4];
    const px = Math.max(2, Math.round(dpr * 2));
    for (const a of lista) {
      a.longe = Math.hypot(a.x / 32 - eu.px - 0.5, (a.pe ?? a.y / 32) - eu.py); // do pé do móvel, não do topo do desenho
      const [ax, ay, aw, ah] = a.area || [a.x - 16, a.y - 12, 32, 32];
      a.apontado = mx >= ax && mx <= ax + aw && my >= ay && my <= ay + ah;
      a.aqui = !!uso && (uso.item ? a.i === uso.item : uso.comodo === a.comodo);
    }
    // Um letreiro por tipo de coisa, no lugar mais perto.
    const perto = new Set(lista.filter((a) => a.longe < 4.5 && a.uso !== uso?.uso).sort((a, b) => a.longe - b.longe)
      .filter((a, n, l) => l.findIndex((o) => o.uso === a.uso) === n).slice(0, 3));
    const s = seta();
    const w = s.width * px;
    const h = s.height * px;
    for (const a of lista) {
      const pulo = [0, 1, 2, 1][Math.floor(agora / 260 + a.x) % 4] * px;
      let [x, y] = tela(a.x, a.y);
      // O topo do móvel passou da tela, mas ele ainda aparece: a seta desce para dentro dela.
      if (a.area && tela(0, a.area[1] + a.area[3])[1] > 70 * dpr) y = Math.max(y, h + 2 * px + (a.aqui || perto.has(a) || a.apontado ? 22 : 1) * dpr);
      g.imageSmoothingEnabled = false;
      g.drawImage(s, Math.round(x - w / 2), Math.round(y - h - pulo), w, h);
      const ly = y - h - 2 * px - 11 * dpr;
      if (a.aqui) uso.letreiro = [x, ly];
      else if (perto.has(a) || a.apontado) pilula(ROTULOS[a.uso], x, ly, { fundo: 'rgba(18,18,20,.88)', cor: '#ffe08a', px: 11, peso: 700 });
    }
  }

  desenharBalao(g, texto, x, y, dpr, fonte) {
    fonte(13, 500);
    const linhas = [''];
    for (const palavra of texto.replace(/\s+/g, ' ').split(' ')) {
      const junta = (linhas[linhas.length - 1] + ' ' + palavra).trim();
      if (g.measureText(junta).width > 190 * dpr && linhas[linhas.length - 1]) linhas.push(palavra);
      else linhas[linhas.length - 1] = junta;
    }
    const alt = 17 * dpr;
    const lw = Math.min(260 * dpr, Math.max(...linhas.map((l) => g.measureText(l).width)) + 18 * dpr);
    const lh = linhas.length * alt + 10 * dpr;
    const by = y + 6 * dpr - lh;
    g.fillStyle = '#f2f3f5';
    g.strokeStyle = '#1a1a1e';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.roundRect(x - lw / 2, by, lw, lh, 10 * dpr);
    g.stroke();
    g.fill();
    g.fillStyle = '#1a1a1e';
    linhas.forEach((l, i) => g.fillText(l, x, by + 5 * dpr + alt * (i + 0.5), lw - 8 * dpr));
  }
}
