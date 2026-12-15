// Teste do servidor: com "npm run dev" rodando, execute "npm test".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './src/casa.js';
import './src/sinuca.js';

const { Casa } = globalThis;
const BASE = process.env.RESENHA_SERVIDOR || 'http://127.0.0.1:8787';
assert.equal(fs.readFileSync('src/casa.js', 'utf8'), fs.readFileSync('../app/renderer/casa.js', 'utf8'), 'casa.js do app e do servidor estão diferentes: rode "npm run casa" em app/');

const api = async (rota, corpo) => (await fetch(`${BASE}/api/${rota}`, { method: 'POST', body: JSON.stringify(corpo) })).json();

class Cliente {
  constructor(conta) {
    this.id = conta.membro.id;
    this.msgs = [];
    this.ws = new WebSocket(`${BASE.replace('http', 'ws')}/api/ws?convite=${conta.convite}&membro=${this.id}&token=${conta.token}`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m); if (m.type === 'quartos' || m.type === 'init') this.planta = Casa.montar(m.quartos); };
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

const ana = await api('grupos', { nome: 'Ana', nomeGrupo: 'Teste' });
const a = new Cliente(ana);
const init = await a.espera('init');
assert.equal(init.membros[0].quarto, 0);
const bia = await api('entrar', { nome: 'Bia', convite: ana.convite });
const b = new Cliente(bia);
const ib = await b.espera('init');
assert.equal(ib.membros.find((m) => m.id === b.id).quarto, 1);
assert.equal((await a.espera('quartos')).quartos.length, 2);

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
b.ir(21, 8);
b.enviar({ type: 'tv', acao: 'por', video: 'jNQXAC9IVRw' });
const tv = await a.espera('tv', (m) => m.zona === 'sala');
assert.ok(tv.tv.tocando);
console.log('título do vídeo:', tv.tv.fila[0].titulo);
assert.ok(!a.msgs.some((m) => m.type === 'r'), 'voz vazou para outro cômodo');
b.ir(21, 11);
assert.equal((await a.espera('tv')).tv.tocando, false);
b.ir(21, 8);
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
