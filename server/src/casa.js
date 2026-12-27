// A república: planta da casa, móveis, colisão e quem ouve quem.
//
// O app e o servidor usam este MESMO arquivo: app/renderer/casa.js e server/src/casa.js são
// cópias idênticas (rode "npm run casa" em app/ depois de mexer). Tudo é medido em ladrilhos.
globalThis.Casa = (() => {
  // ── Móveis ─────────────────────────────────────────────────────────────────
  // w, h: base em ladrilhos. giros: tem 4 posições. senta: dá para sentar (não bloqueia).
  // onde: 'chao' (padrão) | 'tapete' | 'parede'. q: pode ser usado para decorar o quarto.
  const MOVEIS = {
    cama: { nome: 'Cama de solteiro', w: 1, h: 2, senta: 1, tinta: 1, q: 1 },
    cama_casal: { nome: 'Cama de casal', w: 2, h: 2, senta: 1, tinta: 1, q: 1 },
    criado_mudo: { nome: 'Criado-mudo', w: 1, h: 1, q: 1 },
    guarda_roupa: { nome: 'Guarda-roupa', w: 2, h: 1, q: 1, uso: 'avatar' },
    escrivaninha: { nome: 'Escrivaninha', w: 2, h: 1, q: 1 },
    mesa_pc: { nome: 'PC gamer', w: 2, h: 1, q: 1 },
    cadeira_gamer: { nome: 'Cadeira gamer', w: 1, h: 1, giros: 1, senta: 1, tinta: 1, q: 1 },
    cadeira: { nome: 'Cadeira', w: 1, h: 1, giros: 1, senta: 1, q: 1 },
    sofa3: { nome: 'Sofá grande', w: 3, h: 1, giros: 1, senta: 1, tinta: 1, q: 1 },
    sofa2: { nome: 'Sofá', w: 2, h: 1, giros: 1, senta: 1, tinta: 1, q: 1 },
    poltrona: { nome: 'Poltrona', w: 1, h: 1, giros: 1, senta: 1, tinta: 1, q: 1 },
    puff: { nome: 'Puff', w: 1, h: 1, senta: 1, tinta: 1, q: 1 },
    mesa_centro: { nome: 'Mesa de centro', w: 2, h: 1, q: 1 },
    tv: { nome: 'TV', w: 3, h: 1, q: 1, uso: 'tv' },
    tv_pequena: { nome: 'TV de tubo', w: 1, h: 1, q: 1, uso: 'tv' },
    caixa_som: { nome: 'Caixa de som', w: 1, h: 1, q: 1 },
    estante: { nome: 'Estante', w: 2, h: 1, q: 1 },
    violao: { nome: 'Violão', w: 1, h: 1, q: 1, uso: 'violao' },
    teclado: { nome: 'Teclado', w: 2, h: 1, q: 1 },
    halteres: { nome: 'Halteres', w: 1, h: 1, q: 1 },
    fliper1: { nome: 'Fliperama vermelho', w: 1, h: 1, q: 1 },
    fliper2: { nome: 'Fliperama azul', w: 1, h: 1, q: 1 },
    cachorro: { nome: 'Caramelo', w: 1, h: 1, q: 1 },
    planta: { nome: 'Planta', w: 1, h: 1, q: 1 },
    coqueirinho: { nome: 'Coqueirinho', w: 1, h: 1, q: 1 },
    abajur: { nome: 'Abajur', w: 1, h: 1, q: 1 },
    lixeira: { nome: 'Lixeira', w: 1, h: 1, q: 1 },
    cooler: { nome: 'Cooler', w: 1, h: 1, q: 1 },
    cadeira_bar: { nome: 'Cadeira de bar', w: 1, h: 1, giros: 1, senta: 1, q: 1 },
    mesa_bar: { nome: 'Mesa de bar', w: 1, h: 1, q: 1 },
    rede: { nome: 'Rede', w: 3, h: 1, senta: 1, tinta: 1, q: 1 },
    beliche: { nome: 'Beliche', w: 1, h: 2, senta: 1, tinta: 1, q: 1 },
    comoda: { nome: 'Cômoda', w: 2, h: 1, tinta: 1, q: 1, uso: 'avatar' },
    arara: { nome: 'Arara de roupas', w: 2, h: 1, tinta: 1, q: 1, uso: 'avatar' },
    penteadeira: { nome: 'Penteadeira', w: 2, h: 1, q: 1, uso: 'avatar' },
    rack_game: { nome: 'TV com videogame', w: 2, h: 1, q: 1, uso: 'tv' },
    frigobar: { nome: 'Frigobar', w: 1, h: 1, tinta: 1, q: 1 },
    maquina_cafe: { nome: 'Cantinho do café', w: 1, h: 1, q: 1 },
    aquario: { nome: 'Aquário', w: 2, h: 1, q: 1 },
    vitrola: { nome: 'Vitrola', w: 1, h: 1, q: 1 },
    bateria: { nome: 'Bateria', w: 2, h: 1, tinta: 1, q: 1 },
    telescopio: { nome: 'Telescópio', w: 1, h: 1, q: 1 },
    cavalete: { nome: 'Cavalete', w: 1, h: 1, q: 1 },
    urso: { nome: 'Ursão de pelúcia', w: 1, h: 1, tinta: 1, q: 1 },
    gato: { nome: 'Gato dorminhoco', w: 1, h: 1, tinta: 1, q: 1 },
    cacto: { nome: 'Cacto', w: 1, h: 1, q: 1 },
    lava: { nome: 'Luminária de lava', w: 1, h: 1, q: 1 },
    bicicleta: { nome: 'Bicicleta', w: 2, h: 1, tinta: 1, q: 1 },
    skate: { nome: 'Skate', w: 1, h: 1, tinta: 1, q: 1 },
    barraca: { nome: 'Cabaninha', w: 2, h: 2, tinta: 1, q: 1 },
    esteira: { nome: 'Esteira', w: 1, h: 2, q: 1 },
    trofeus: { nome: 'Estante de troféus', w: 1, h: 1, q: 1 },
    tapete_r: { nome: 'Tapete redondo', w: 3, h: 3, onde: 'tapete', tinta: 1, q: 1 },
    tapete_m: { nome: 'Tapete', w: 3, h: 2, onde: 'tapete', tinta: 1, q: 1 },
    tapete_g: { nome: 'Tapetão', w: 6, h: 3, onde: 'tapete', tinta: 1, q: 1 },
    tapete_felpudo: { nome: 'Tapete felpudo', w: 3, h: 2, onde: 'tapete', tinta: 1, q: 1 },
    tapete_arco: { nome: 'Tapete arco-íris', w: 3, h: 2, onde: 'tapete', q: 1 },
    tapete_gato: { nome: 'Tapete de gato', w: 2, h: 2, onde: 'tapete', tinta: 1, q: 1 },
    janela: { nome: 'Janela', w: 2, h: 0, onde: 'parede', q: 1 },
    quadro: { nome: 'Quadro', w: 1, h: 0, onde: 'parede', q: 1 },
    poster1: { nome: 'Pôster roxo', w: 1, h: 0, onde: 'parede', q: 1 },
    poster2: { nome: 'Pôster vermelho', w: 1, h: 0, onde: 'parede', q: 1 },
    poster3: { nome: 'Pôster azul', w: 1, h: 0, onde: 'parede', q: 1 },
    bandeira: { nome: 'Bandeira', w: 2, h: 0, onde: 'parede', q: 1 },
    prateleira: { nome: 'Prateleira', w: 2, h: 0, onde: 'parede', q: 1 },
    luzes: { nome: 'Pisca-pisca', w: 4, h: 0, onde: 'parede', q: 1 },
    espelho: { nome: 'Espelho', w: 1, h: 0, onde: 'parede', q: 1 },
    relogio: { nome: 'Relógio', w: 1, h: 0, onde: 'parede', q: 1 },
    dardos: { nome: 'Alvo de dardos', w: 1, h: 0, onde: 'parede', q: 1 },
    cortina: { nome: 'Janela com cortina', w: 2, h: 0, onde: 'parede', tinta: 1, q: 1 },
    tv_parede: { nome: 'TV de parede', w: 2, h: 0, onde: 'parede', q: 1, uso: 'tv' },
    neon_raio: { nome: 'Neon de raio', w: 1, h: 0, onde: 'parede', q: 1 },
    neon_coracao: { nome: 'Neon de coração', w: 1, h: 0, onde: 'parede', q: 1 },
    mapa: { nome: 'Mapa-múndi', w: 3, h: 0, onde: 'parede', q: 1 },
    vinis: { nome: 'Discos de vinil', w: 2, h: 0, onde: 'parede', q: 1 },
    fotos: { nome: 'Varal de fotos', w: 3, h: 0, onde: 'parede', q: 1 },
    ar: { nome: 'Ar-condicionado', w: 2, h: 0, onde: 'parede', q: 1 },
    katana: { nome: 'Katanas', w: 2, h: 0, onde: 'parede', tinta: 1, q: 1 },
    escudo: { nome: 'Escudo do time', w: 1, h: 0, onde: 'parede', tinta: 1, q: 1 },
    // Só nas áreas comuns
    neon: { nome: 'Letreiro da casa', w: 4, h: 0, onde: 'parede' },
    mural: { w: 2, h: 0, onde: 'parede', uso: 'chat' },
    armario_par: { w: 2, h: 0, onde: 'parede' },
    telao: { w: 7, h: 0, onde: 'parede', uso: 'tv' },
    geladeira: { w: 1, h: 1, uso: 'geladeira' }, fogao: { w: 1, h: 1 }, balcao: { w: 1, h: 1 }, pia: { w: 2, h: 1 }, filtro_barro: { nome: 'Filtro de barro', w: 1, h: 1 },
    mesa_lan: { w: 2, h: 1, uso: 'tela' }, // desenhada por peças: ver MESA
    escritorio: { nome: 'Cadeira de escritório', w: 1, h: 1, giros: 1, senta: 1, tinta: 1 }, trono: { w: 1, h: 1, giros: 1, senta: 1, tinta: 1 },
    mesa_jantar: { w: 3, h: 2, tinta: 1 },
    sinuca: { nome: 'Sinuca', w: 4, h: 2, uso: 'sinuca' }, pebolim: { nome: 'Pebolim', w: 2, h: 1 }, cadeira_cinema: { w: 1, h: 1, giros: 1, senta: 1 },
    totem_filme: { nome: 'Totem do cinema', w: 1, h: 1, uso: 'filme' }, // arte/cinema.py
    churrasqueira: { w: 2, h: 1 }, piscina: { w: 5, h: 4, onde: 'tapete' }, boia: { w: 1, h: 1, livre: 1 }, arvore: { w: 2, h: 1 },
    arbusto: { w: 1, h: 1 }, varal: { w: 3, h: 1 }, cerca: { w: 1, h: 1 }, cerca_v: { w: 1, h: 1 }, capacho: { w: 1, h: 1, onde: 'tapete' },
    balcao_bar: { nome: 'Balcão do bar', w: 6, h: 1, uso: 'bar' }, prateleira_bar: { nome: 'Garrafas', w: 5, h: 0, onde: 'parede' }, neon_bar: { nome: 'Neon do bar', w: 2, h: 0, onde: 'parede' }, // arte/bar.py
    jukebox: { nome: 'Jukebox', w: 1, h: 1, uso: 'jukebox' }, barril: { w: 1, h: 1 },
    mesa_reuniao: { nome: 'Mesa de reunião', w: 6, h: 2 }, quadro_branco: { nome: 'Quadro branco', w: 3, h: 0, onde: 'parede' }, // arte/reuniao.py
  };

  // Estes também têm as 4 posições (a mesma lista está em GIRAM, no arte/moveis.py).
  for (const t of 'cama cama_casal criado_mudo guarda_roupa escrivaninha mesa_pc mesa_centro tv tv_pequena caixa_som estante violao teclado halteres fliper1 fliper2 cachorro cooler rede beliche comoda arara penteadeira rack_game frigobar maquina_cafe aquario vitrola bateria telescopio cavalete urso gato bicicleta skate barraca esteira trofeus tapete_m tapete_g tapete_felpudo tapete_arco tapete_gato'.split(' ')) MOVEIS[t].giros = 1;

  for (const t of ['frigobar', 'cooler', 'maquina_cafe']) MOVEIS[t].uso = 'geladeira';

  const CORES = ['#d9534a', '#e98a3c', '#e8bd45', '#5da862', '#3fa7a3', '#4a7fd0', '#8a62c4', '#e07fa6', '#8d8794', '#e6dcc8'];
  const PISOS = { pis_madeira: 'Madeira', pis_taco: 'Taco', pis_carpete: 'Carpete', pis_xadrez: 'Ladrilho', pis_jogos: 'Neon' };
  const PAREDES = { par_lisa: 'Lisa', par_listras: 'Listrada', par_tijolo: 'Tijolinho' };

  const TINTAS = [...CORES, '#37323f', '#efe9df', '#b9763f', '#7d4a2c', '#d9964a', '#9c9aa6'];
  const AVATAR = {
    cabelo: ['careca', 'curto', 'topete', 'longo', 'cacheado', 'coque', 'moicano', 'bone', 'touca', 'tranca', 'rabo', 'black'],
    acessorio: ['nenhum', 'oculos', 'escuros', 'headset', 'barba', 'chapeu', 'mochila', 'coroa', 'cachecol', 'gatinho'],
    pele: ['#f6d0ae', '#e8b088', '#cf9064', '#a86b45', '#7c4a30', '#54311f'],
    corCabelo: ['#2b2230', '#5a3424', '#94592f', '#d9a441', '#c8502f', '#a9a4b0', '#e678a8', '#4f7fd6', '#57a866'],
    blusa: CORES,
    calca: ['#3c4f7c', '#37323f', '#7a5a3c', '#8d8794', '#4c6b48', '#8c3f46'],
    sapato: ['#efe9df', '#37323f', '#d5493f', '#4a7fd0', '#7d4a2c'],
    extra: CORES, // boné, touca, fone, mochila, cachecol…
    roupa: ['camiseta', 'regata', 'moletom', 'jaqueta', 'xadrez', 'listrada', 'time', 'havaiana', 'terno', 'vestido', 'jardineira'],
    baixo: ['calca', 'bermuda', 'saia', 'esportiva'],
    pet: ['nenhum', 'cachorro', 'gato', 'coelho', 'capivara', 'pato', 'tartaruga'], // segue o dono pela casa
    corPet: TINTAS,
  };

  // O que dá para pegar na geladeira ou pedir no bar (bar: 1 = só no bar, 2 = nos dois). A arte é
  // mao_<t>, em arte/pets.py e arte/bar.py. O número de cada um vai pela rede: novidades só no fim.
  const COMIDAS = [
    { t: 'cerveja', nome: 'Cerveja', bar: 2, alcool: 1 }, { t: 'refri', nome: 'Refrigerante', bar: 2 }, { t: 'agua', nome: 'Água', bar: 2 }, { t: 'suco', nome: 'Suco' },
    { t: 'energetico', nome: 'Energético' }, { t: 'cafe', nome: 'Café' }, { t: 'sanduiche', nome: 'Sanduíche', come: 1 },
    { t: 'pizza', nome: 'Pizza', come: 1 }, { t: 'sorvete', nome: 'Sorvete', come: 1 }, { t: 'banana', nome: 'Banana', come: 1 },
    { t: 'chopp', nome: 'Chopp', bar: 1, alcool: 1 }, { t: 'caipirinha', nome: 'Caipirinha', bar: 1, alcool: 1.5 },
    { t: 'cachaca', nome: 'Cachaça', bar: 1, alcool: 2 }, { t: 'vinho', nome: 'Vinho', bar: 1, alcool: 1 },
    { t: 'coxinha', nome: 'Coxinha', bar: 1, come: 1 }, { t: 'batata', nome: 'Batata frita', bar: 1, come: 1 }, { t: 'espetinho', nome: 'Espetinho', bar: 1, come: 1 },
  ];
  const GOLES = 5; // quantas vezes dá para beber ou morder

  // Setup de cada morador na lan house. As peças estão em arte/lan.py, na mesma ordem.
  const DA_MESA = TINTAS.slice(0, 14); // as últimas cores são só dos pets: o app 2.2.0 não as conhece
  const MESA = {
    tampo: ['simples', 'gavetas', 'gamer', 'vidro'],
    corMesa: DA_MESA,
    gabinete: ['torre', 'vidro', 'cubo', 'aquario'],
    corPC: DA_MESA,
    rgb: [...CORES, 'arco'], // arco = arco-íris, vai mudando de cor
    enfeite: ['nenhum', 'heroi', 'planta', 'trofeu', 'pato', 'gato'],
    monitor: ['unico', 'duplo', 'ultrawide', 'tubo'],
    corMonitor: DA_MESA,
    jogo: ['tiro', 'corrida', 'futebol', 'blocos', 'nave', 'planilha'],
    corPad: DA_MESA,
    cadeira: ['cadeira_gamer', 'escritorio', 'trono', 'poltrona', 'cadeira'],
    corCadeira: DA_MESA,
  };

  // Setup de quem ainda não escolheu.
  function mesaPadrao(n) {
    const cor = (n * 3 + 1) % CORES.length;
    return { tampo: 2, corMesa: 10, gabinete: n % 4, corPC: 10, rgb: cor, enfeite: 0, monitor: 0, corMonitor: 10, jogo: n % 5, corPad: cor, cadeira: 0, corCadeira: cor };
  }

  function limparMesa(n, m) {
    const r = {};
    const padrao = mesaPadrao(n);
    for (const k of Object.keys(MESA)) r[k] = indice(m?.[k], MESA[k], padrao[k]);
    return r;
  }

  // ── Planta ─────────────────────────────────────────────────────────────────
  // Linhas: 0-1 parede | 2-8 cômodos de cima | 9-10 parede | 11-13 corredor | 14-15 parede |
  // 16-22 cômodos de baixo | 23-24 parede de fora. Os quartos crescem para a direita, em
  // pares (um em cima, um embaixo), conforme entram moradores. A sala de jogos (com o bar) e o
  // cinema também crescem, cada um empurrando os quartos da sua fileira: a de baixo é mais curta.
  const ALTURA = 25;
  const QW = 8;
  const QH = 7;
  const PORTA_Q = 3; // a porta do quarto, contando da esquerda dele
  const MIN_QUARTOS = 4;
  const MAX_ITENS = 40;

  // Lan house: duas fileiras frente a frente, uma mesa por morador (mesa n = quarto n). A cada
  // 5 pares há um vão para passar.
  const LAN_X = 40;
  const MIN_PARES = 3;
  function mesaDoQuarto(n) {
    const par = n >> 1;
    const x = LAN_X + par * 2 + Math.floor(par / 5);
    return n % 2 ? { n, x, y: 6, cadeira: 7, placa: 8.25 } : { n, x, y: 5, cadeira: 4, placa: 4.95 };
  }

  const COMUNS = [
    { id: 'quintal', nome: 'Quintal', x: 1, y: 2, w: 12, h: 22, aberto: true, piso: 'pis_grama' },
    { id: 'corredor', nome: 'Corredor', x: 13, y: 11, w: 0, h: 3, aberto: true, piso: 'pis_madeira', parede: 'par_listras', cor: 4 },
    { id: 'sala', nome: 'Sala', x: 14, y: 2, w: 7, h: 7, piso: 'pis_madeira', parede: 'par_listras', cor: 4, porta: { x: 16, y: 9, w: 3 } },
    { id: 'reuniao', nome: 'Sala de reuniões', x: 14, y: 16, w: 12, h: 7, piso: 'pis_carpete', parede: 'par_lisa', cor: 5, porta: { x: 15, y: 14, w: 3 } },
    { id: 'jogos', nome: 'Jogos e bar', x: 22, y: 2, w: 0, h: 7, piso: 'pis_jogos', faixa: { piso: 'pis_taco', w: 10 }, parede: 'par_lisa', cor: 6, porta: { x: 31, y: 9, w: 3 } },
    { id: 'cinema', nome: 'Cinema', x: 27, y: 16, w: 0, h: 7, piso: 'pis_carpete', parede: 'par_escura', porta: { x: 27, y: 14, w: 1 } },
  ];

  // [móvel, x, y, giro, cor]. Na parede, y é a primeira linha do chão abaixo dela.
  const DECORACAO = [
    // Sala
    ['tapete_r', 16, 3, 0, 0], ['estante', 14, 2], ['tv', 16, 2], ['planta', 20, 2], ['poltrona', 15, 4, 3, 2], ['poltrona', 19, 4, 1, 2],
    ['sofa3', 16, 5, 2, 1], ['cachorro', 14, 8], ['abajur', 14, 6],
    // Sala de reuniões
    ['tv_parede', 19, 16], ['quadro_branco', 22, 16], ['filtro_barro', 14, 16], ['maquina_cafe', 25, 16], ['planta', 14, 22], ['coqueirinho', 25, 22], ['mesa_reuniao', 17, 19],
    ...[17, 18, 19, 20, 21, 22].flatMap((x) => [['escritorio', x, 18, 0, 10], ['escritorio', x, 21, 2, 10]]),
    // Bar, no lado esquerdo da sala de jogos
    // Tudo em volta do meio do bar (x = 27): garrafas, balcão, bancos e as duas mesas
    ['prateleira_bar', 24.5, 2], ['balcao_bar', 24, 4], ['neon_bar', 22, 2], ['jukebox', 30, 2],
    ...[24, 25, 26, 27, 28, 29].map((x) => ['cadeira_bar', x, 5, 2]),
    ...[24, 29].flatMap((x) => [['mesa_bar', x, 7], ['cadeira_bar', x - 1, 7, 3], ['cadeira_bar', x + 1, 7, 1]]),
    // Sala de jogos, em volta do meio da sinuca (x = 36)
    ['fliper1', 33, 2], ['neon', 34, 2], ['fliper2', 38, 2], ['sinuca', 34, 4], ['pebolim', 35, 7],
    // Corredor
    ['mural', 21, 11], ['quadro', 25, 11], ['relogio', 27, 11], ['poster1', 37, 11], ['planta', 29, 11], ['coqueirinho', 35, 11], ['quadro', 15, 11],
    // Quintal
    ['piscina', 2, 4], ['boia', 3, 5], ['cadeira_bar', 8, 5, 1], ['cadeira_bar', 8, 7, 1], ['caixa_som', 8, 2], ['churrasqueira', 10, 2], ['cooler', 12, 2],
    ['arbusto', 1, 2], ['arbusto', 2, 2], ['arbusto', 6, 2], ['varal', 2, 10], ['arvore', 1, 14], ['arvore', 10, 21], ['rede', 2, 20, 0, 5],
    ['mesa_bar', 9, 16], ['cadeira_bar', 8, 16, 3], ['cadeira_bar', 10, 16, 1], ['cadeira_bar', 9, 15, 0], ['cadeira_bar', 9, 17, 2],
    ['mesa_bar', 5, 16], ['cadeira_bar', 4, 16, 3], ['cadeira_bar', 6, 16, 1], ['cadeira_bar', 5, 17, 2], ['arbusto', 12, 23], ['arbusto', 7, 23], ['arbusto', 1, 23],
  ];
  const PEDRAS = [[6, 11, 8, 3], [7, 2, 6, 2], [8, 14, 4, 5]]; // caminho de pedra no quintal

  const decorPadrao = (n) => ({
    parede: ['par_lisa', 'par_listras'][n % 2],
    cor: (n * 3 + 5) % CORES.length,
    piso: ['pis_madeira', 'pis_taco'][(n >> 1) % 2],
    itens: [
      ['tapete_m', 2, 3, 0, (n * 3 + 1) % 10], ['cama_casal', 0, 0, 0, (n * 3) % 10], ['criado_mudo', 2, 0], ['guarda_roupa', 4, 0],
      ['escrivaninha', 6, 0], ['cadeira', 6, 1, 2], ['tv_pequena', 7, 2, 1], ['planta', 0, 6], ['poltrona', 7, 4, 1, (n * 3 + 2) % 10], [`poster${(n % 3) + 1}`, 1, -1],
    ].map(([t, x, y, g = 0, c = 0]) => ({ t, x, y, g, c })),
  });

  const colunas = (quartos) => Math.ceil(Math.max(MIN_QUARTOS, ...quartos.map((q) => q.n + 1)) / 2);

  // O cinema acompanha o número de moradores: fileiras de 5, até 3; depois elas é que aumentam.
  // Fileira e sala têm sempre largura ímpar, como o telão (7), e por isso ficam no mesmo centro.
  function cadeirasDoCinema(moradores) {
    const fileiras = Math.min(3, Math.max(1, Math.ceil(moradores / 5)));
    const porFileira = Math.max(5, Math.ceil(moradores / 3) | 1);
    return { porFileira, linhas: [[19], [18, 20], [18, 20, 22]][fileiras - 1] };
  }

  function comodoDoQuarto(n, qx, qxBaixo) {
    const embaixo = n % 2;
    const x = (embaixo ? qxBaixo : qx) + (n >> 1) * (QW + 1);
    return { id: 'q' + n, n, x, y: embaixo ? 16 : 2, w: QW, h: QH, porta: { x: x + PORTA_Q, y: embaixo ? 14 : 9, w: 1 } };
  }

  // Tamanho de um móvel já girado.
  function base(t, g = 0) {
    const m = MOVEIS[t];
    return m.giros && g % 2 ? { w: m.h, h: m.w } : { w: m.w, h: m.h };
  }

  // quartos: [{ n, dono, nome, trancado, decor }] dos moradores. Devolve a casa montada.
  // ── Móveis dos cômodos comuns ──────────────────────────────────────────────
  // Quem administra a casa pode arrumar estes. O que foi salvo é { w, itens }, com x e y contados
  // do canto do cômodo (parede = linha -1) e w = a largura dele naquele dia.
  const ARRUMAVEIS = ['sala', 'reuniao', 'jogos', 'cinema'];
  const MAX_COMUM = 60;

  function padraoComum(c) {
    const itens = DECORACAO.filter(([, x, y]) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h)
      .map(([t, x, y, g = 0, cor = 0]) => ({ t, x: x - c.x, y: MOVEIS[t].onde === 'parede' ? -1 : y - c.y, g, c: cor }));
    const por = (t, x, y, cor = 0) => itens.push({ t, x, y, g: 0, c: cor });
    if (c.id === 'jogos') { // na parede das mesas gamer, em volta do meio delas
      const lan = LAN_X - c.x;
      por('poster3', lan, -1);
      por('tv_parede', (lan + c.w - 1) / 2 - 1, -1);
      por('dardos', c.w - 2, -1);
      por('puff', c.w - 1, 6, 2);
    }
    if (c.id === 'cinema') por('totem_filme', c.w - 1, 0);
    return itens;
  }

  // c.fixos: o que não sai do lugar (mesas gamer, telão e poltronas do cinema).
  function cabeComum(c, itens, novo) {
    const m = MOVEIS[novo.t];
    if (!m || !(m.q || padraoComum(c).some((i) => i.t === novo.t))) return false;
    if (!Number.isInteger(m.onde === 'parede' ? novo.x * 2 : novo.x)) return false;
    return [c.porta, c.porta2].every((v) => !v || cabeEm({ w: c.w, h: c.h, px: v.x - c.x, pw: v.w, embaixo: c.y > 10 }, [...c.fixos, ...itens], novo));
  }

  function limparComum(c, lista) {
    const itens = [];
    for (const i of Array.isArray(lista) ? lista.slice(0, MAX_COMUM) : []) {
      if (!i || !Object.hasOwn(MOVEIS, i.t) || !Number.isFinite(i.x) || !Number.isInteger(i.y)) continue;
      const m = MOVEIS[i.t];
      const novo = { t: i.t, x: i.x, y: i.y, g: m.giros ? indice(i.g, [0, 1, 2, 3]) : 0, c: m.tinta ? indice(i.c, TINTAS) : 0 };
      if (cabeComum(c, itens, novo)) itens.push(novo);
    }
    return itens;
  }

  // O cômodo mudou de largura desde que foi arrumado: o que estava no terço da direita vai junto
  // com a parede, e o que estava no meio continua no meio.
  function itensDoComum(c, salvo) {
    if (!salvo) return padraoComum(c);
    const dif = c.w - salvo.w;
    const ini = c.id === 'jogos' ? LAN_X - c.x : 0; // só a parte das mesas gamer cresce
    const lista = salvo.itens.map((i) => {
      const lado = (i.x + base(i.t, i.g).w / 2 - ini) / (salvo.w - ini);
      const anda = lado > 2 / 3 ? dif : lado > 1 / 3 ? dif / 2 : 0;
      return { ...i, x: i.x + (MOVEIS[i.t].onde === 'parede' ? anda : Math.round(anda)) };
    });
    // O que ficou na frente de uma porta nova, ou em cima de outro móvel, vai para o lugar livre mais perto.
    const ficam = limparComum(c, lista);
    const igual = (a, b) => a.t === b.t && a.x === b.x && a.y === b.y;
    for (const i of lista.filter((a) => !ficam.some((b) => igual(a, b)))) {
      const vagas = [];
      for (let y = i.y < 0 ? -1 : 0; y < (i.y < 0 ? 0 : c.h); y++) for (let x = 0; x < c.w; x++) if (cabeComum(c, ficam, { ...i, x, y })) vagas.push({ ...i, x, y });
      const longe = (v) => Math.abs(v.x - i.x) + Math.abs(v.y - i.y);
      vagas.sort((a, b) => longe(a) - longe(b));
      if (vagas.length) ficam.push(vagas[0]);
    }
    return ficam;
  }

  function montar(quartos = [], comuns = {}) {
    const cols = colunas(quartos);
    const pares = Math.max(MIN_PARES, cols);
    const fim = mesaDoQuarto(pares * 2 - 1).x + 2; // primeira coluna livre depois das mesas
    const qx = fim + 2; // coluna do primeiro quarto
    const largura = qx + cols * (QW + 1);
    const cine = COMUNS.find((c) => c.id === 'cinema');
    const plateia = cadeirasDoCinema(quartos.length);
    const larguraCine = plateia.porFileira + 4;
    const qxBaixo = cine.x + larguraCine + 1;
    const fimBaixo = qxBaixo + cols * (QW + 1) - 1; // coluna da parede direita de baixo
    const porN = new Map(quartos.map((q) => [q.n, q]));
    const comodos = COMUNS.map((c) => {
      if (c.id === 'corredor') return { ...c, w: largura - 1 - c.x };
      if (c.id === 'jogos') { // a segunda porta fica embaixo do meio das mesas gamer
        return { ...c, w: fim + 1 - c.x, porta2: { ...c.porta, x: Math.floor((LAN_X + fim - c.porta.w) / 2) } };
      }
      return c.id === 'cinema' ? { ...c, w: larguraCine } : c;
    });
    const arrumaveis = comodos.filter((c) => ARRUMAVEIS.includes(c.id));
    const itens = DECORACAO.filter(([, x, y]) => !arrumaveis.some((c) => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h))
      .map(([t, x, y, g = 0, c = 0]) => ({ t, x, y, g, c }));
    const antesDosFixos = itens.length;
    const por = (t, x, y, g = 0, c = 0) => itens.push({ t, x, y, g, c });
    const mesas = [];
    for (let n = 0; n < pares * 2; n++) {
      const m = mesaDoQuarto(n);
      const q = porN.get(n);
      const setup = limparMesa(n, q?.mesa);
      mesas.push({ ...m, dono: q?.dono || null, nome: q?.nome || null });
      itens.push({ t: 'mesa_lan', x: m.x, y: m.y, g: 0, c: 0, setup, n, costas: !(n % 2), dono: q?.dono || null });
      por(MESA.cadeira[setup.cadeira], m.x, m.cadeira, n % 2 ? 2 : 0, setup.corCadeira);
    }
    // Cinema: telão no meio da parede e as cadeiras no meio da sala, embaixo dele
    por('telao', cine.x + (larguraCine - MOVEIS.telao.w) / 2, 16);
    for (const y of plateia.linhas) for (let k = 0; k < plateia.porFileira; k++) por('cadeira_cinema', cine.x + 2 + k, y, 2);
    const fixos = itens.slice(antesDosFixos);
    arrumaveis.forEach((c, k) => {
      const meus = fixos.filter((i) => i.x >= c.x && i.x < c.x + c.w && i.y >= c.y && i.y < c.y + c.h)
        .map((i) => ({ t: i.t, g: i.g, x: i.x - c.x, y: MOVEIS[i.t].onde === 'parede' ? -1 : i.y - c.y }));
      const comodo = { ...c, fixos: meus };
      comodos[comodos.indexOf(c)] = arrumaveis[k] = comodo;
      for (const i of itensDoComum(comodo, comuns?.[c.id])) itens.push({ ...i, x: c.x + i.x, y: c.y + Math.max(0, i.y), comum: c.id });
    });
    itens.push({ t: 'coqueirinho', x: largura - 2, y: 12, g: 0, c: 0 });
    for (let n = 0; n < cols * 2; n++) {
      const q = porN.get(n);
      const decor = q ? q.decor || decorPadrao(n) : { parede: 'par_lisa', cor: 9, piso: 'pis_madeira', itens: [] };
      const c = { ...comodoDoQuarto(n, qx, qxBaixo), dono: q?.dono || null, trancado: !!q?.trancado, nome: q ? `Quarto de ${q.nome}` : 'Quarto vago', piso: decor.piso, parede: decor.parede, cor: decor.cor };
      comodos.push(c);
      itens.push({ t: 'capacho', x: c.porta.x, y: n % 2 ? 13 : 11, g: 0, c: 0 });
      for (const i of decor.itens) itens.push({ ...i, x: c.x + i.x, y: c.y + Math.max(0, i.y), quarto: n });
    }

    const solido = new Uint8Array(largura * ALTURA).fill(1);
    const zona = new Array(largura * ALTURA).fill(null);
    const assento = new Map(); // "x,y" -> giro
    const abrir = (c, x0, y0, w, h) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { solido[y * largura + x] = 0; zona[y * largura + x] = c.id; }
    };
    for (const c of comodos) abrir(c, c.x, c.y, c.w, c.h);
    // O vão da porta conta como corredor: só se entra no cômodo ao passar dele.
    const corredor = comodos.find((c) => c.id === 'corredor');
    const vaos = comodos.flatMap((c) => [c.porta && c, c.porta2 && { ...c, porta: c.porta2 }].filter(Boolean)); // um por porta
    for (const c of vaos) abrir(corredor, c.porta.x, c.porta.y, c.porta.w, 2);
    for (const i of itens) {
      const m = MOVEIS[i.t];
      if (m.onde || m.livre) continue;
      const { w, h } = base(i.t, i.g);
      for (let y = i.y; y < i.y + h; y++) for (let x = i.x; x < i.x + w; x++) {
        if (m.senta) assento.set(`${x},${y}`, i.g || 0);
        else solido[y * largura + x] = 1;
      }
    }
    return { largura, altura: ALTURA, qx, qxBaixo, fimBaixo, mesas, comodos, vaos, itens, solido, zona, assento, porId: new Map(comodos.map((c) => [c.id, c])) };
  }

  const dentro = (p, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < p.largura && y < p.altura;
  const livre = (p, x, y) => dentro(p, x, y) && !p.solido[y * p.largura + x];
  const zonaEm = (p, x, y) => (dentro(p, x, y) ? p.zona[y * p.largura + x] : null);
  // Só TV (e a jukebox, no bar) toca YouTube. O telão pode começar em meio ladrilho.
  const temTv = (p, zona) => p.itens.some((i) => ['tv', 'jukebox'].includes(MOVEIS[i.t].uso) && zonaEm(p, Math.floor(i.x), i.y) === zona);
  const naAgua = (x, y) => x >= 2 && x <= 6 && y >= 4 && y <= 7;

  // Posição inicial: dentro do próprio quarto, ao lado da porta.
  function inicio(p, n) {
    const c = p.porId.get('q' + n);
    return { x: c.porta.x, y: n % 2 ? c.y : c.y + QH - 1, d: n % 2 ? 0 : 2 };
  }

  const mesmaPlanta = (a, b) => a.qx === b.qx && a.qxBaixo === b.qxBaixo;

  // A casa cresceu ou encolheu: onde fica agora quem estava em "pos"? Quem estava em um quarto
  // anda junto com ele. null = o lugar não existe mais.
  function acompanhar(antes, depois, pos) {
    if (!antes || mesmaPlanta(antes, depois)) return pos;
    const de = antes.porId.get(zonaEm(antes, pos.x, pos.y));
    const para = de && depois.porId.get(de.id);
    const novo = para ? { ...pos, x: pos.x + para.x - de.x } : pos;
    const z = zonaEm(depois, novo.x, novo.y);
    return z && z === zonaEm(antes, pos.x, pos.y) && livre(depois, novo.x, novo.y) ? novo : null;
  }

  // Posso entrar na zona? Quarto trancado só abre para o dono (ou quem ele deixou).
  function podeEntrar(p, id, membro, liberado) {
    const c = p.porId.get(id);
    return !!c && (!c.trancado || c.dono === membro || liberado === id);
  }

  // Um passo de "de" para (x, y). Porta trancada barra já no vão; quem está dentro pode sair.
  function podePassar(p, de, x, y, membro, liberado) {
    const zona = zonaEm(p, x, y);
    const zonaDe = zonaEm(p, de.x, de.y);
    if (zona !== zonaDe && !podeEntrar(p, zona, membro, liberado)) return false;
    const vao = (a, b) => p.comodos.find((c) => c.trancado && c.porta && a >= c.porta.x && a < c.porta.x + c.porta.w && (b === c.porta.y || b === c.porta.y + 1));
    const c = vao(x, y);
    return !c || podeEntrar(p, c.id, membro, liberado) || zonaDe === c.id || vao(de.x, de.y) === c;
  }

  // Quanto a ouve b (0 a 1). Cômodo fechado: todo mundo se ouve. Corredor e quintal: por
  // distância. De um cômodo para outro não passa nada.
  function ouve(p, a, b) {
    if (!a || !b) return 0;
    const z = zonaEm(p, a.x, a.y);
    if (!z || z !== zonaEm(p, b.x, b.y)) return 0;
    if (!p.porId.get(z).aberto) return 1;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    return Math.max(0, Math.min(1, (9 - d) / 6));
  }

  // Dá para ir de "de" até o vizinho (x, y), em linha reta ou na diagonal? A diagonal não corta
  // quina de parede nem passa espremida entre dois móveis.
  function vizinho(p, de, x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x - de.x) > 1 || Math.abs(y - de.y) > 1 || !livre(p, x, y)) return false;
    if (x === de.x || y === de.y) return true;
    return !!zonaEm(p, x, de.y) && !!zonaEm(p, de.x, y) && (livre(p, x, de.y) || livre(p, de.x, y));
  }

  // O passo inteiro: o lugar existe e a pessoa pode entrar nele. O servidor confere com esta mesma função.
  const podeAndar = (p, de, x, y, membro, liberado) => vizinho(p, de, x, y) && podePassar(p, de, x, y, membro, liberado);

  // Caminho mais curto até (x, y) ou até o ladrilho livre mais perto dele. A diagonal custa 1,4.
  // entra(x, y, de): se a pessoa pode dar aquele passo.
  function caminho(p, de, para, entra = () => true) {
    const w = p.largura;
    const ini = de.y * w + de.x;
    const antes = new Map([[ini, -1]]);
    const custo = new Map([[ini, 0]]);
    const filas = [[ini]]; // filas[c]: ladrilhos a custo c
    let melhor = ini;
    const dist = (i) => Math.abs((i % w) - para.x) + Math.abs(Math.floor(i / w) - para.y);
    for (let c = 0; c < filas.length && dist(melhor); c++) {
      for (const i of filas[c] || []) {
        if (custo.get(i) !== c) continue; // já achei um jeito mais curto
        if (dist(i) < dist(melhor)) melhor = i;
        const x = i % w;
        const y = Math.floor(i / w);
        for (const [dx, dy] of [[0, 1], [-1, 0], [0, -1], [1, 0], [-1, 1], [1, 1], [-1, -1], [1, -1]]) {
          const j = (y + dy) * w + x + dx;
          const novo = c + (dx && dy ? 14 : 10);
          if (novo >= (custo.get(j) ?? Infinity) || !vizinho(p, { x, y }, x + dx, y + dy) || !entra(x + dx, y + dy, { x, y })) continue;
          custo.set(j, novo);
          antes.set(j, i);
          (filas[novo] ||= []).push(j);
        }
      }
    }
    const passos = [];
    for (let i = melhor; i !== ini; i = antes.get(i)) passos.unshift({ x: i % w, y: Math.floor(i / w) });
    return passos;
  }

  // ── Validação do que vem de fora ───────────────────────────────────────────
  const indice = (v, lista, padrao = 0) => (Number.isInteger(v) && v >= 0 && v < lista.length ? v : padrao);

  function limparAvatar(a) {
    const r = {};
    for (const k of Object.keys(AVATAR)) r[k] = indice(a?.[k], AVATAR[k]);
    return r;
  }

  // Avatar de quem ainda não escolheu: sempre o mesmo para a mesma pessoa.
  function avatarPadrao(id) {
    let s = 7;
    for (const ch of String(id)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
    const r = {};
    for (const k of Object.keys(AVATAR)) { s = (s * 1103515245 + 12345) >>> 0; r[k] = (s >>> 16) % AVATAR[k].length; }
    r.pet = 0; // o bicho quem escolhe é a pessoa
    return r;
  }

  // Cabe no quarto n, junto com os outros móveis?
  function cabe(n, itens, novo) {
    return !!MOVEIS[novo.t]?.q && cabeEm({ w: QW, h: QH, px: PORTA_Q, pw: 1, embaixo: n % 2 === 1 }, itens, novo);
  }

  // k: { w, h, px, pw, embaixo } = tamanho do cômodo e onde começa e quanto mede a porta.
  function cabeEm(k, itens, novo) {
    const m = MOVEIS[novo.t];
    const { w, h } = base(novo.t, novo.g);
    const toca = (a, aw, b, bw) => a < b + bw && b < a + aw;
    if (novo.x < 0 || novo.x + w > k.w) return false;
    if (m.onde === 'parede') {
      if (novo.y !== -1) return false;
      if (k.embaixo && toca(novo.x, w, k.px, k.pw)) return false; // a porta fica nessa parede
      return !itens.some((i) => MOVEIS[i.t].onde === 'parede' && toca(novo.x, w, i.x, MOVEIS[i.t].w));
    }
    if (novo.y < 0 || novo.y + h > k.h) return false;
    if (m.onde === 'tapete') return true;
    const py = k.embaixo ? 0 : k.h - 1;
    if (toca(novo.x, w, k.px, k.pw) && toca(novo.y, h, py, 1)) return false;
    return !itens.some((i) => {
      if (MOVEIS[i.t].onde) return false;
      const b = base(i.t, i.g);
      return toca(novo.x, w, i.x, b.w) && toca(novo.y, h, i.y, b.h);
    });
  }

  function limparDecor(n, d) {
    const itens = [];
    for (const i of Array.isArray(d?.itens) ? d.itens.slice(0, MAX_ITENS) : []) {
      if (!i || !Object.hasOwn(MOVEIS, i.t) || !Number.isInteger(i.x) || !Number.isInteger(i.y)) continue;
      const m = MOVEIS[i.t];
      const novo = { t: i.t, x: i.x, y: i.y, g: m.giros ? indice(i.g, [0, 1, 2, 3]) : 0, c: m.tinta ? indice(i.c, CORES) : 0 };
      if (cabe(n, itens, novo)) itens.push(novo);
    }
    return {
      parede: Object.hasOwn(PAREDES, d?.parede) ? d.parede : 'par_lisa',
      piso: Object.hasOwn(PISOS, d?.piso) ? d.piso : 'pis_madeira',
      cor: indice(d?.cor, CORES),
      itens,
    };
  }

  return {
    COMIDAS, GOLES, MOVEIS, CORES, PISOS, PAREDES, AVATAR, ALTURA, QW, QH, PORTA_Q, MAX_ITENS, PEDRAS,
    montar, base, livre, zonaEm, temTv, naAgua, inicio, podeEntrar, podePassar, vizinho, podeAndar, ouve, caminho, decorPadrao, TINTAS, MESA, mesaPadrao, limparMesa, mesaDoQuarto, acompanhar, mesmaPlanta,
    limparAvatar, avatarPadrao, cabe, limparDecor, ARRUMAVEIS, MAX_COMUM, padraoComum, cabeComum, limparComum,
  };
})();
