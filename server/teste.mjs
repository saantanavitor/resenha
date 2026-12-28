// Teste do servidor: com "npm run dev" rodando, execute "npm test".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import './src/casa.js';
import './src/sinuca.js';

const { Casa } = globalThis;
const BASE = process.env.RESENHA_SERVIDOR || 'http://127.0.0.1:8787';
assert.equal(fs.readFileSync('src/casa.js', 'utf8'), fs.readFileSync('../app/renderer/casa.js', 'utf8'), 'casa.js do app e do servidor estão diferentes: rode "npm run casa" em app/');

const api = async (rota, corpo) => (await fetch(`${BASE}/api/${rota}`, { method: 'POST', body: JSON.stringify(corpo) })).json();

class Cliente {
  constructor(conta, extra = '') {
    this.id = conta.membro.id;
    this.msgs = [];
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/ws?convite=${conta.convite}&membro=${this.id}&token=${conta.token}${extra}`);
    this.fechou = new Promise((r) => { this.ws.onclose = (e) => r(e.code); });
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m); if (m.type === 'quartos' || m.type === 'init') this.planta = Casa.montar(m.quartos, m.comuns); };
  }
  enviar(m) { this.ws.send(JSON.stringify(m)); }
  async espera(tipo, filtro = () => true) {
    for (let i = 0; i < 120; i++) {
      const k = this.msgs.findIndex((m) => m.type === tipo && filtro(m));
      if (k >= 0) return this.msgs.splice(k, 1)[0];
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`não chegou: ${tipo}`);
  }
  andar(passos) { for (const p of passos) { this.enviar({ type: 'm', ...p, d: 0 }); this.pos = p; } }
  ir(x, y) { this.andar(Casa.caminho(this.planta, this.pos, { x, y })); }
}

// Conexão que nunca responde ao fechamento, como a de quem ficou sem internet.
async function ligacaoMuda(conta) {
  const { hostname, port } = new URL(BASE);
  const s = net.connect(port, hostname);
  s.write(`GET /api/ws?convite=${conta.convite}&membro=${conta.membro.id}&token=${conta.token} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\n\r\n`);
  await new Promise((r) => s.once('data', r));
  s.resume();
  return {
    enviar(m) { // texto curto, com máscara zerada
      const d = Buffer.from(JSON.stringify(m));
      assert.ok(d.length < 126);
      s.write(Buffer.concat([Buffer.from([0x81, 0x80 | d.length, 0, 0, 0, 0]), d]));
    },
    fim: () => s.destroy(),
  };
}

const ana = await api('grupos', { nome: 'Ana', nomeGrupo: 'Teste' });
const a = new Cliente(ana);
const init = await a.espera('init');
assert.equal(init.membros[0].quarto, 0);
const bia = await api('entrar', { nome: 'Bia', convite: ana.convite });
const b = new Cliente(bia);
const ib = await b.espera('init');
assert.equal(ib.membros.find((m) => m.id === b.id).quarto, 1);
assert.equal((await a.espera('quartos')).quartos.length, 2);

// Celular na mesma conta: código de uso único, sem mexer no acesso do PC
{
  a.enviar({ type: 'aparelho-codigo' });
  const { codigo } = await a.espera('aparelho-codigo');
  assert.ok(codigo.startsWith(ana.convite + '-'));
  assert.match((await api('conectar', { codigo: ana.convite + '-errado22' })).erro, /inválido/);
  const cel = await api('conectar', { codigo: codigo.toUpperCase() });
  assert.equal(cel.membro.id, a.id);
  assert.notEqual(cel.token, ana.token);
  assert.equal((await a.espera('aparelho-conectado')).aparelhos, 1);
  assert.match((await api('conectar', { codigo })).erro, /inválido/, 'o código valeu duas vezes');
  assert.equal(await new Cliente(cel, '&web=1&volta=1').fechou, 4001); // o PC está aberto: o celular não toma o lugar sozinho
  const m = new Cliente(cel, '&web=1');
  await m.espera('init');
  assert.equal(await a.fechou, 4001); // pediu para usar no celular: o PC sai
  m.enviar({ type: 'aparelho-codigo' });
  await m.espera('erro'); // celular não liga outro celular
  assert.equal(await new Cliente(ana, '&volta=1').fechou, 4001);
  const a2 = new Cliente(ana); // de volta ao PC, com o mesmo acesso de antes
  await a2.espera('init');
  assert.equal(await m.fechou, 4001);
  a2.enviar({ type: 'aparelhos-sair' });
  a2.enviar({ type: 'aparelho-codigo' });
  assert.equal((await a2.espera('aparelho-codigo')).aparelhos, 0);
  assert.equal(await new Cliente(cel, '&web=1').fechou, 4003);
  Object.assign(a, a2);
  a.msgs = a2.msgs;
  a2.ws.onmessage = (e) => { const x = JSON.parse(e.data); a.msgs.push(x); if (x.type === 'quartos') a.planta = Casa.montar(x.quartos, x.comuns); };
}

// Entrar em casa: cada um no seu quarto
a.enviar({ type: 'casa-entrar' });
b.enviar({ type: 'casa-entrar' });
a.pos = (await b.espera('membro', (m) => m.membro.id === a.id && m.membro.casa)).membro.casa;
b.pos = (await a.espera('membro', (m) => m.membro.id === b.id && m.membro.casa)).membro.casa;
assert.deepEqual(a.pos, Casa.inicio(a.planta, 0));

// Passo válido chega no outro; pulo é recusado e devolvido
a.andar([{ x: a.pos.x - 1, y: a.pos.y }]);
assert.equal((await b.espera('m')).x, Casa.inicio(a.planta, 0).x - 1);
a.enviar({ type: 'm', x: 5, y: 12, d: 0 });
assert.equal((await a.espera('m', (m) => m.volta)).x, a.pos.x);
{ // Diagonal: anda no espaço livre e não corta quina de parede
  const p = a.planta;
  let livres = 0;
  for (let y = 0; y < p.altura; y++) {
    for (let x = 0; x < p.largura; x++) {
      if (!Casa.livre(p, x, y)) continue;
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        if (!Casa.vizinho(p, { x, y }, x + dx, y + dy)) continue;
        livres++;
        assert.ok(Casa.zonaEm(p, x + dx, y) && Casa.zonaEm(p, x, y + dy), 'diagonal pela parede');
      }
    }
  }
  assert.ok(livres > 500);
  assert.ok(!Casa.vizinho(p, { x: 5, y: 12 }, 5.5, 12) && !Casa.vizinho(p, { x: 5, y: 12 }, 7, 12));
}

// Apelido novo aparece para os outros e no quarto
a.enviar({ type: 'apelido', nome: 'Aninha' });
await b.espera('membro', (m) => m.membro.id === a.id && m.membro.nome === 'Aninha');
await b.espera('quartos', (m) => m.quartos.some((q) => q.dono === a.id && q.nome === 'Aninha'));

// Quarto: mudar para um vago, recusar ocupado, trocar só com o aceite do outro
const donoDe = (m, n) => m.quartos.find((q) => q.n === n)?.dono;
a.enviar({ type: 'quarto-mudar', n: 1 });
assert.match((await a.espera('erro')).mensagem, /vago/);
a.enviar({ type: 'quarto-mudar', n: 3 });
let q3 = await b.espera('quartos', (m) => donoDe(m, 3) === a.id);
assert.equal(q3.quartos.find((q) => q.n === 3).decor.itens.length, Casa.decorPadrao(0).itens.length, 'a decoração vai junto');
assert.deepEqual(Casa.zonaEm(a.planta, ...(({ x, y }) => [x, y])(await a.espera('m', (m) => m.volta && Casa.zonaEm(a.planta, m.x, m.y) === 'q3'))), 'q3');
b.enviar({ type: 'quarto-responder', de: a.id, aceito: true });
assert.match((await b.espera('erro')).mensagem, /não vale/);
a.enviar({ type: 'quarto-propor', membro: b.id });
assert.equal((await b.espera('troca')).de, a.id);
b.enviar({ type: 'quarto-responder', de: a.id, aceito: true });
await a.espera('quartos', (m) => donoDe(m, 1) === a.id && donoDe(m, 3) === b.id);
assert.equal((await a.espera('troca-resposta')).aceito, true);
// De volta ao começo para o resto do teste
a.enviar({ type: 'quarto-mudar', n: 0 });
await a.espera('quartos', (m) => donoDe(m, 0) === a.id);
b.enviar({ type: 'quarto-mudar', n: 1 });
await a.espera('quartos', (m) => donoDe(m, 1) === b.id && donoDe(m, 0) === a.id);
await new Promise((r) => setTimeout(r, 300));
a.pos = Casa.inicio(a.planta, 0);
b.pos = Casa.inicio(b.planta, 1);
a.msgs.length = b.msgs.length = 0;

// Casa cheia: abre um quarto novo no fim do corredor; mais longe que isso, não
const cheia = await api('grupos', { nome: 'M0', nomeGrupo: 'Cheia' });
const m0 = new Cliente(cheia);
await m0.espera('init');
for (let i = 1; i < 4; i++) await api('entrar', { nome: 'M' + i, convite: cheia.convite });
await m0.espera('quartos', (m) => m.quartos.length === 4);
m0.enviar({ type: 'quarto-mudar', n: 6 });
assert.match((await m0.espera('erro')).mensagem, /vago/);
m0.enviar({ type: 'quarto-mudar', n: 5 });
await m0.espera('quartos', (m) => donoDe(m, 5) === m0.id);
m0.ws.close();

// Quarto trancado: não entra sem o dono deixar
a.enviar({ type: 'quarto-trancar', trancado: true });
await b.espera('quartos', (m) => m.quartos[0].trancado);
const porta = a.planta.porId.get('q0').porta;
b.ir(porta.x, porta.y + 2);
b.enviar({ type: 'm', x: porta.x, y: porta.y + 1, d: 2 }); // nem no vão da porta
assert.equal((await b.espera('m', (m) => m.volta)).y, porta.y + 2, 'entrou em quarto trancado');
b.enviar({ type: 'quarto-bater', quarto: 0 });
assert.equal((await a.espera('batida')).de, b.id);
a.enviar({ type: 'quarto-abrir', membro: b.id });
await b.espera('liberado');
b.msgs.length = a.msgs.length = 0;
b.ir(porta.x, porta.y - 1);
assert.equal((await a.espera('m', (m) => m.id === b.id && m.y < porta.y)).y, porta.y - 1);

// Voz retransmitida só entre quem se ouve
b.enviar({ type: 'r', p: a.id, d: 'oi' });
assert.equal((await a.espera('r')).d, 'oi');
a.enviar({ type: 'quarto-por-fora', membro: b.id });
b.pos = await b.espera('m', (m) => m.volta);
assert.equal(Casa.zonaEm(b.planta, b.pos.x, b.pos.y), 'corredor');
b.enviar({ type: 'r', p: a.id, d: 'vazou' });

// TV: pôr vídeo, pausar sozinha quando o cômodo esvazia e voltar quando alguém entra
b.enviar({ type: 'tv', acao: 'por', video: 'jNQXAC9IVRw' }); // no corredor não há TV
await b.espera('erro');
b.ir(17, 8);
b.enviar({ type: 'tv', acao: 'por', video: 'jNQXAC9IVRw' });
const tv = await a.espera('tv', (m) => m.zona === 'sala');
assert.ok(tv.tv.tocando);
console.log('título do vídeo:', tv.tv.fila[0].titulo);
assert.ok(!a.msgs.some((m) => m.type === 'r'), 'voz vazou para outro cômodo');
b.ir(17, 11);
assert.equal((await a.espera('tv')).tv.tocando, false);
b.ir(17, 8);
assert.equal((await a.espera('tv')).tv.tocando, true);
b.enviar({ type: 'tv', acao: 'pular', k: tv.tv.fila[0].k });
assert.equal((await a.espera('tv')).tv, null);
b.enviar({ type: 'tv', acao: 'por', video: '"><script>' });
await b.espera('erro');

// Decoração: o servidor descarta o que não cabe
a.enviar({ type: 'quarto-decorar', decor: { parede: 'x', piso: 'pis_taco', cor: 2, itens: [{ t: 'cama', x: 0, y: 0 }, { t: 'cama', x: 0, y: 1 }, { t: '__proto__', x: 1, y: 1 }, { t: 'sofa3', x: 7, y: 3 }] } });
const q = (await b.espera('quartos', (m) => m.quartos[0].decor)).quartos[0].decor;
assert.deepEqual([q.parede, q.piso, q.itens.length], ['par_lisa', 'pis_taco', 1]);

// Mesa da lan house: guarda o setup e troca o que for inválido pelo padrão
a.enviar({ type: 'mesa-montar', mesa: { tampo: 3, rgb: 10, corPC: 11, monitor: 99, jogo: '__proto__' } });
const mesa = (await b.espera('quartos', (m) => m.quartos[0].mesa)).quartos[0].mesa;
assert.deepEqual(mesa, { ...Casa.mesaPadrao(0), tampo: 3, rgb: 10, corPC: 11 });

// App antigo (1.4) continua funcionando nas salas de voz
const sala = init.canais.find((c) => c.tipo === 'voz');
b.enviar({ type: 'voz-entrar', canal: sala.id });
assert.equal((await a.espera('membro', (m) => m.membro.voz === sala.id)).membro.casa, null);

// Morador novo: a casa cresce (mesas e quartos) e quem está no quarto anda junto com ele
const largura = a.planta.largura;
const qx = a.planta.qx;
for (let n = 2; n < 8; n++) {
  const quartos = Array.from({ length: n }, (_, i) => ({ n: i, dono: 'm' + i, nome: 'M' + i }));
  const p = Casa.montar(quartos);
  assert.equal(p.mesas.filter((m) => m.dono).length, n, 'cada morador tem a sua mesa');
  for (const q of quartos) {
    const alvo = Casa.mesaDoQuarto(q.n);
    const fim = Casa.caminho(p, Casa.inicio(p, q.n), { x: alvo.x, y: alvo.cadeira }).pop();
    assert.deepEqual(fim, { x: alvo.x, y: alvo.cadeira }, 'dá para chegar na mesa ' + q.n);
  }
}
const p50 = Casa.montar(Array.from({ length: 50 }, (_, i) => ({ n: i, dono: 'm' + i, nome: 'M' + i })));
assert.ok(p50.qx > qx && p50.largura > largura);
const eu = Casa.inicio(a.planta, 0);
assert.deepEqual(Casa.acompanhar(a.planta, p50, eu), Casa.inicio(p50, 0));
assert.deepEqual(Casa.acompanhar(p50, a.planta, Casa.inicio(p50, 49)), null);
assert.deepEqual(Casa.acompanhar(a.planta, p50, { x: 20, y: 5, d: 0 }), { x: 20, y: 5, d: 0 });

// Bar: dá para chegar do quarto, pedir no balcão e pôr música na jukebox (a fila da sala de jogos)
a.msgs.length = b.msgs.length = 0;
const c1 = await api('entrar', { nome: 'Cida', convite: ana.convite });
const c = new Cliente(c1);
await c.espera('init');
c.enviar({ type: 'casa-entrar' });
c.pos = (await a.espera('membro', (m) => m.membro.id === c.id && m.membro.casa)).membro.casa;
c.ir(25, 5);
await a.espera('m', (m) => m.id === c.id && m.x === 25 && m.y === 5);
assert.equal(Casa.zonaEm(c.planta, 25, 5), 'jogos');
const chopp = Casa.COMIDAS.findIndex((k) => k.t === 'chopp');
c.enviar({ type: 'pegar', i: chopp });
assert.equal((await a.espera('membro', (m) => m.membro.id === c.id && m.membro.mao)).membro.mao.i, chopp);
c.enviar({ type: 'gole' });
assert.equal((await a.espera('gole')).mao.n, Casa.GOLES - 1);
c.enviar({ type: 'tv', acao: 'por', video: 'jNQXAC9IVRw' });
assert.equal((await a.espera('tv', (m) => m.zona === 'jogos')).tv.fila.length, 1);
// Violão: só onde há um, e só quem está no cômodo ouve
// A sala não tem violão; quem administra pode pôr um lá, e os outros não
c.enviar({ type: 'comodo-decorar', zona: 'sala', itens: [] });
assert.match((await c.espera('erro')).mensagem, /administra/);
const sala2 = a.planta.porId.get('sala');
const arrumada = [...Casa.padraoComum(sala2), { t: 'violao', x: 5, y: 0, g: 0, c: 0 }, { t: 'violao', x: 5, y: 0, g: 0, c: 0 }, { t: 'sinuca', x: 1, y: 5, g: 0, c: 0 }];
a.enviar({ type: 'comodo-decorar', zona: 'sala', itens: arrumada });
const { comuns } = await c.espera('quartos', (m) => m.comuns.sala);
assert.equal(comuns.sala.itens.length, arrumada.length - 2, 'entrou móvel repetido no lugar ou de outro cômodo');
assert.ok(!Casa.livre(c.planta, 19, 2) && Casa.livre(Casa.montar([]), 19, 2));
a.ir(18, 3);
await c.espera('m', (m) => m.id === a.id && m.x === 18 && m.y === 3);
c.msgs.length = 0;
c.enviar({ type: 'corda', n: [40] }); // no bar não há violão
a.enviar({ type: 'corda', n: [45] });
a.enviar({ type: 'emote', e: 0 });
await c.espera('emote'); // a nota de antes já teria chegado
assert.ok(!c.msgs.some((m) => m.type === 'corda'), 'o violão vazou para o bar');
c.ir(20, 5);
await a.espera('m', (m) => m.id === c.id && m.x === 20 && m.y === 5);
a.enviar({ type: 'corda', n: [50] });
assert.deepEqual((await c.espera('corda')).n, [50]);
assert.ok(!a.msgs.some((m) => m.type === 'corda'), 'tocou violão onde não há');

// Só TV toca YouTube; no cinema, telão e poltronas ficam no meio da sala
const so = (itens) => Casa.montar([{ n: 0, dono: 'x', nome: 'X', decor: { itens: itens.map((t, x) => ({ t, x: x * 2, y: 0, g: 0, c: 0 })) } }]);
assert.ok(!Casa.temTv(so(['vitrola', 'caixa_som', 'mesa_pc']), 'q0'));
assert.ok(Casa.temTv(so(['vitrola', 'tv_pequena']), 'q0') && Casa.temTv(p50, 'cinema') && !Casa.temTv(p50, 'quintal'));
for (const gente of [1, 4, 5, 6, 10, 11, 15, 16, 22, 50]) {
  const p = Casa.montar(Array.from({ length: gente }, (_, i) => ({ n: i, dono: 'm' + i, nome: 'M' + i })));
  const k = p.porId.get('cinema');
  const telao = p.itens.find((i) => i.t === 'telao');
  const cadeiras = p.itens.filter((i) => i.t === 'cadeira_cinema');
  const xs = cadeiras.map((i) => i.x);
  assert.ok(cadeiras.length >= gente && cadeiras.length < gente + 6, `cadeiras demais ou de menos para ${gente}: ${cadeiras.length}`);
  assert.equal(telao.x + 3.5, k.x + k.w / 2, 'telão fora do centro');
  assert.equal((Math.min(...xs) + Math.max(...xs) + 1) / 2, k.x + k.w / 2, 'cadeiras fora do centro');
  assert.ok(p.fimBaixo < p.largura);
  // Dá para chegar em todos os cômodos e quartos
  for (const z of p.comodos) {
    const alvo = z.porta ? { x: z.porta.x, y: z.y < 10 ? 8 : 16 } : { x: z.x, y: z.y + (z.h >> 1) };
    const fim = Casa.caminho(p, Casa.inicio(p, 0), alvo).pop() || Casa.inicio(p, 0);
    assert.equal(Casa.zonaEm(p, fim.x, fim.y), z.id, 'não dá para chegar em ' + z.id);
  }
}
// Móveis arrumados continuam cabendo quando a casa cresce ou encolhe, e o padrão cabe sempre
for (const gente of [1, 6, 12, 22, 50]) {
  const monta = (n, comuns) => Casa.montar(Array.from({ length: n }, (_, i) => ({ n: i, dono: 'm' + i, nome: 'M' + i })), comuns);
  for (const z of Casa.ARRUMAVEIS) {
    const k = monta(gente).porId.get(z);
    const padrao = Casa.padraoComum(k);
    assert.deepEqual(Casa.limparComum(k, padrao), padrao, `o padrão não cabe: ${z} com ${gente}`);
    for (const n of [1, 50]) {
      const p = monta(n, { [z]: { w: k.w, itens: padrao } });
      assert.equal(p.itens.filter((i) => i.comum === z).length, padrao.length, `sumiu móvel: ${z} de ${gente} para ${n}`);
    }
  }
}

// As duas portas da sala de jogos: livres, com passagem direta do corredor e sem móvel na frente
for (const gente of [1, 10, 11, 50]) {
  const quartos = Array.from({ length: gente }, (_, i) => ({ n: i, dono: 'm' + i, nome: 'M' + i }));
  const k = Casa.montar(quartos).porId.get('jogos');
  const noVao = { t: 'puff', x: k.porta2.x + 1 - k.x, y: 6, g: 0, c: 0 }; // salvo antes de a porta existir
  const p = Casa.montar(quartos, { jogos: { w: k.w, itens: [noVao] } });
  assert.equal(p.itens.filter((i) => i.comum === 'jogos').length, 1, 'o móvel da frente da porta sumiu');
  for (const v of [k.porta, k.porta2]) for (let x = v.x; x < v.x + 3; x++) {
    assert.equal(Casa.caminho(p, { x, y: 11 }, { x, y: 8 }).length, 3, 'porta tapada');
    assert.ok(!p.itens.some((i) => i.t === 'puff' && i.x === x && i.y === 8));
  }
}

// Cinema: uma pessoa por vez escolhe e transmite
c.ir(29, 17);
a.ir(30, 17);
await c.espera('m', (m) => m.id === a.id && m.x === 30 && m.y === 17);
a.msgs.length = c.msgs.length = 0;
c.enviar({ type: 'cine', a: 'pegar' });
assert.equal((await a.espera('cine')).cine.dono, c.id);
a.enviar({ type: 'stream', ativo: true });
assert.match((await a.espera('erro')).mensagem, /Cida/);
a.enviar({ type: 'tv', acao: 'por', video: 'jNQXAC9IVRw' });
assert.match((await a.espera('erro')).mensagem, /Cida/);
a.enviar({ type: 'cine', a: 'filme', filme: { id: 1, titulo: 'Outro' } });
await a.espera('erro');
a.msgs.length = 0;
c.enviar({ type: 'cine', a: 'filme', filme: { id: 693134, tipo: 'movie', titulo: 'Duna: Parte Dois', ano: '2024', poster: '../../x.jpg' } });
const cartaz = (await a.espera('cine')).cine;
assert.deepEqual(cartaz, { dono: c.id, filme: { id: 693134, tipo: 'movie', titulo: 'Duna: Parte Dois', ano: '2024', poster: null } });
c.enviar({ type: 'stream', ativo: true });
await a.espera('membro', (m) => m.membro.id === c.id && m.membro.stream);
a.enviar({ type: 'cine', a: 'largar' }); // quem administra tira a vez: a transmissão para
assert.equal((await c.espera('cine', (m) => !m.cine)).cine, null);
await a.espera('membro', (m) => m.membro.id === c.id && !m.membro.stream);
a.msgs.length = c.msgs.length = 0;
a.enviar({ type: 'stream', ativo: true }); // com a vez livre, transmitir já é pegar a vez
assert.equal((await c.espera('cine')).cine.dono, a.id);
a.ir(27, 13); // saiu da sala: libera
assert.equal((await c.espera('cine')).cine, null);
c.enviar({ type: 'cine', a: 'pegar' });
await a.espera('cine', (m) => m.cine?.dono === c.id);
a.ir(29, 18); // chega transmitindo com a vez ocupada: a transmissão para
await c.espera('membro', (m) => m.membro.id === a.id && !m.membro.stream);
// A internet de quem escolhe cai sem avisar (a conexão velha fica pendurada) e a pessoa volta para o cinema: a vez continua com ela.
{
  const velha = await ligacaoMuda(c1);
  velha.enviar({ type: 'casa-entrar', pos: { x: 29, y: 17 } });
  velha.enviar({ type: 'cine', a: 'pegar' });
  a.msgs.length = 0;
  await a.espera('cine', (m) => m.cine?.dono === c.id);
  const volta = new Cliente(c1, '&volta=1');
  assert.equal((await volta.espera('init')).cine, null);
  volta.enviar({ type: 'casa-entrar', pos: { x: 29, y: 17 } });
  a.enviar({ type: 'sinal', para: c.id, dados: { k: 'x' } });
  await volta.espera('sinal'); // os sinais chegam na conexão nova, sem tropeçar na velha
  assert.equal((await volta.espera('cine')).cine.dono, c.id);
  volta.enviar({ type: 'cine', a: 'pegar' }); // pedir de novo responde, em vez de ficar calado
  assert.equal((await volta.espera('cine')).cine.dono, c.id);
  volta.enviar({ type: 'stream', ativo: true });
  await a.espera('membro', (m) => m.membro.id === c.id && m.membro.stream);
  velha.fim();
  a.msgs.length = 0;
  c.ws = volta.ws;
}
c.ws.close(); // caiu: libera
await a.espera('cine', (m) => !m.cine);
a.enviar({ type: 'comodo-decorar', zona: 'sala', itens: null });
await a.espera('quartos', (m) => !m.comuns.sala);
a.enviar({ type: 'expulsar', membro: c.id });
await a.espera('quartos', (m) => m.quartos.length === 2);

// Expulsar libera o quarto
a.enviar({ type: 'expulsar', membro: b.id });
assert.equal((await a.espera('quartos', (m) => m.quartos.length === 1)).quartos[0].dono, a.id);

// Sinuca: a tacada é calculada no servidor e as bolas continuam na mesa
assert.equal(fs.readFileSync('src/sinuca.js', 'utf8'), fs.readFileSync('../app/renderer/sinuca.js', 'utf8'), 'sinuca.js do app e do servidor estão diferentes');
const { Sinuca } = globalThis;
const jogo = Sinuca.tacar(Sinuca.novo(['a', 'b']), ...Sinuca.impulso(0, 1));
assert.equal(jogo.n, 1);
assert.ok(jogo.bolas.every(([x, y]) => x > -9 && x < 209 && y > -9 && y < 109));
assert.notDeepEqual(jogo.bolas[8], Sinuca.novo().bolas[8]);
console.log('tudo certo ✔');
process.exit(0);
