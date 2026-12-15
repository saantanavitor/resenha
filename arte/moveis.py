# Modelos 3D da casa do Resenha (móveis, paredes, pisos). Usado por render.py, dentro do Blender.
#
# 1 unidade = 1 pixel; um ladrilho = 32. x = direita, y = fundo, z = altura. A frente dos
# objetos olha para -y (para quem está jogando). "tinta" é a cor que o app troca na hora.
import math
import random

T = 32


class Malha:
    def __init__(self):
        self.v, self.f, self.m = [], [], []

    def add(self, verts, faces, mat):
        n = len(self.v)
        self.v += verts
        self.f += [tuple(i + n for i in f) for f in faces]
        self.m += [mat] * len(faces)

    def caixa(self, x, y, z, w, d, h, mat, topo=None):
        v = [(x + a * w, y + b * d, z + c * h) for c in (0, 1) for b in (0, 1) for a in (0, 1)]
        self.add(v, [(0, 2, 3, 1), (0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6)], mat)
        self.add(v, [(4, 5, 7, 6)], topo or mat)

    def cil(self, cx, cy, z, r, h, mat, topo=None, r2=None, n=20):
        r2 = r if r2 is None else r2
        an = [2 * math.pi * i / n for i in range(n)]
        v = [(cx + r * math.cos(a), cy + r * math.sin(a), z) for a in an]
        v += [(cx + r2 * math.cos(a), cy + r2 * math.sin(a), z + h) for a in an]
        self.add(v, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], mat)
        self.add(v[n:], [tuple(range(n))], topo or mat)

    def bola(self, cx, cy, cz, rx, ry, rz, mat, n=20, corte=None):
        """Elipsoide; corte(x, y, z), em -1..1, diz quais faces ficam."""
        an, v, f = n // 2, [], []
        for i in range(an + 1):
            t = math.pi * i / an
            for j in range(n):
                p = 2 * math.pi * j / n
                v.append((math.sin(t) * math.cos(p), math.sin(t) * math.sin(p), math.cos(t)))
        for i in range(an):
            for j in range(n):
                q = (i * n + j, (i + 1) * n + j, (i + 1) * n + (j + 1) % n, i * n + (j + 1) % n)
                c = [sum(v[k][e] for k in q) / 4 for e in range(3)]
                if corte is None or corte(*c):
                    f.append(q)
        self.add([(cx + a * rx, cy + b * ry, cz + c * rz) for a, b, c in v], f, mat)

    def girar(self, vezes, w, d):
        """Gira 90° no sentido horário (visto de cima), mantendo a base encostada em (0, 0)."""
        for _ in range(vezes % 4):
            self.v = [(y, w - x, z) for x, y, z in self.v]
            w, d = d, w

    def juntar(self, outra, dx=0, dy=0):
        n = len(self.v)
        self.v += [(x + dx, y + dy, z) for x, y, z in outra.v]
        self.f += [tuple(i + n for i in f) for f in outra.f]
        self.m += outra.m


ITENS = {}


# Móveis do quarto que também giram (a mesma lista está no app/renderer/casa.js).
GIRAM = set('''cama cama_casal criado_mudo guarda_roupa escrivaninha mesa_pc mesa_centro tv tv_pequena caixa_som estante violao teclado halteres fliper1 fliper2 cachorro cooler rede beliche comoda arara penteadeira rack_game frigobar maquina_cafe aquario vitrola bateria telescopio cavalete urso gato bicicleta skate barraca esteira trofeus tapete_m tapete_g tapete_felpudo tapete_arco tapete_gato'''.split())


def item(nome, w, h, giros=1, **extra):
    """Registra um sprite com base de w x h ladrilhos; giros=4 cria nome_0..nome_3
    (frente para baixo, esquerda, cima, direita)."""
    giros = 4 if nome in GIRAM else giros
    def deco(fn):
        for g in range(giros):
            m = Malha()
            fn(m)
            m.girar(g, w * T, h * T)
            ww, hh = (h, w) if g % 2 else (w, h)
            ITENS[f'{nome}_{g}' if giros > 1 else nome] = dict(malha=m, w=ww, h=hh, **extra)
        return fn
    return deco


# ── Sala ─────────────────────────────────────────────────────────────────────
def sofa(m, w):
    L = w * T
    m.caixa(2, 5, 3, L - 4, 24, 8, 'tinta')
    larg = (L - 16) / w
    for i in range(w):
        m.caixa(8 + i * larg + .5, 4, 11, larg - 1, 17, 3, 'tinta')
    m.caixa(2, 22, 3, L - 4, 8, 22, 'tinta')
    m.caixa(1, 4, 2, 8, 26, 15, 'tinta')
    m.caixa(L - 9, 4, 2, 8, 26, 15, 'tinta')
    for x in (4, L - 7):
        m.caixa(x, 6, 0, 3, 3, 3, 'madeira_esc')


item('sofa3', 3, 1, 4)(lambda m: sofa(m, 3))
item('sofa2', 2, 1, 4)(lambda m: sofa(m, 2))
item('poltrona', 1, 1, 4)(lambda m: sofa(m, 1))


@item('puff', 1, 1)
def _(m):
    m.bola(16, 14, 7, 13, 11, 8, 'tinta')
    m.bola(16, 14, 14, 3, 2, 1.5, 'tinta')


@item('mesa_centro', 2, 1)
def _(m):
    for x in (5, 55):
        for y in (6, 23):
            m.caixa(x, y, 0, 4, 4, 9, 'madeira_esc')
    m.caixa(2, 4, 9, 60, 25, 4, 'madeira')
    m.caixa(10, 10, 13, 12, 9, 2, 'vermelho')
    m.caixa(11, 11, 15, 10, 8, 2, 'azul')
    m.cil(42, 16, 13, 4, 6, 'branco', 'cafe')


@item('tv', 3, 1)
def _(m):
    m.caixa(3, 6, 0, 90, 22, 13, 'madeira_esc', 'madeira')
    for i in range(3):
        m.caixa(7 + i * 29, 5, 3, 24, 1, 7, 'madeira')
        m.caixa(17 + i * 29, 4, 6, 4, 1, 2, 'ouro')
    m.caixa(40, 15, 13, 16, 8, 3, 'preto')
    m.caixa(13, 17, 16, 70, 4, 41, 'preto')
    m.caixa(16, 16, 19, 64, 1, 35, 'tela')


@item('estante', 2, 1)
def _(m):
    m.caixa(2, 10, 0, 60, 18, 56, 'madeira_esc', 'madeira')
    cores = ['vermelho', 'azul', 'ouro', 'verde', 'creme', 'roxo', 'laranja', 'ciano']
    for a in range(3):
        m.caixa(5, 9, 4 + a * 17, 54, 1, 14, 'preto')
        x, i = 7, a * 3
        while x < 53:
            if (a, i) in ((1, 5), (2, 9)):
                m.bola(x + 4, 8, 8 + a * 17, 4, 2, 4, 'folha')
                x += 9
            else:
                w = 3 + (i * 7 + a) % 3
                m.caixa(x, 7, 4 + a * 17, w, 2, 9 + (i * 5 + a) % 4, cores[(i * 3 + a) % 8])
                x += w
            i += 1


@item('planta', 1, 1)
def _(m):
    m.cil(16, 14, 0, 6, 10, 'barro', 'terra', r2=8)
    for x, y, z, r in ((16, 16, 22, 9), (9, 13, 18, 6), (23, 13, 19, 6), (15, 12, 30, 7), (21, 15, 28, 5)):
        m.bola(x, y, z, r, r * .7, r, 'folha', 10)


@item('coqueirinho', 1, 1)
def _(m):
    m.cil(16, 14, 0, 8, 12, 'branco', 'terra', r2=9)
    m.cil(16, 14, 12, 2, 18, 'madeira_esc', r2=1.5)
    for i in range(7):
        a = i * 2 * math.pi / 7 + .4
        for k in range(1, 5):
            m.bola(16 + math.cos(a) * k * 3.2, 14 + math.sin(a) * k * 2.2, 37 - k * k * .75, 3, 2.2, 1.8, 'folha', 8)


@item('abajur', 1, 1)
def _(m):
    m.cil(16, 14, 0, 7, 2, 'preto')
    m.cil(16, 14, 2, 1.5, 34, 'metal')
    m.cil(16, 14, 33, 9, 12, 'luz', r2=6)


def tapete(m, w, h, mat, borda, meio=None):
    m.caixa(2, 2, 0, w * T - 4, h * T - 4, .4, borda)
    m.caixa(5, 5, .1, w * T - 10, h * T - 10, .5, mat)
    m.caixa(8, 8, .2, w * T - 16, h * T - 16, .6, borda)
    m.caixa(10, 10, .3, w * T - 20, h * T - 20, .7, mat)
    if meio:
        for i in range(1, w * 2):
            for j in range(1, h * 2):
                if (i + j) % 2 == 0:
                    m.cil(i * 16, j * 16, 0, 4, 1.2, meio, n=4)


item('tapete_g', 6, 3, plano=1)(lambda m: tapete(m, 6, 3, 'tinta', 'creme', 'creme'))
item('tapete_m', 3, 2, plano=1)(lambda m: tapete(m, 3, 2, 'tinta', 'creme'))


@item('tapete_r', 3, 3, plano=1)
def _(m):
    for i, (r, c) in enumerate(((46, 'creme'), (42, 'tinta'), (31, 'creme'), (28, 'tinta'), (14, 'creme'), (11, 'tinta'))):
        m.cil(48, 48, 0, r, .3 + i * .1, c, n=40)


@item('capacho', 1, 1, plano=1)
def _(m):
    m.caixa(2, 8, 0, 28, 16, .5, 'palha')
    m.caixa(5, 11, .1, 22, 10, .6, 'madeira')


# ── Parede (z = altura na parede) ────────────────────────────────────────────
@item('janela', 2, 0, parede=1)
def _(m):
    m.caixa(6, -2, 12, 52, 3, 36, 'branco')
    m.caixa(9, -3, 15, 46, 1, 30, 'ceu')
    m.caixa(9, -3.4, 15, 46, .4, 6, 'folha')
    m.caixa(30, -4, 15, 3, 1, 30, 'branco')
    m.caixa(9, -4, 29, 46, 1, 2, 'branco')
    for x in (2, 51):
        m.caixa(x, -5, 10, 11, 2, 40, 'creme')
        m.caixa(x + 3, -5.5, 10, 2, 1, 40, 'palha')
        m.caixa(x + 7, -5.5, 10, 2, 1, 40, 'palha')
    m.caixa(0, -5, 49, 64, 2, 3, 'madeira_esc')


@item('quadro', 1, 0, parede=1)
def _(m):
    m.caixa(4, -2, 20, 24, 2, 24, 'madeira_esc')
    m.caixa(6, -3, 22, 20, 1, 20, 'ceu')
    m.caixa(6, -3.5, 22, 20, .5, 8, 'verde')
    m.bola(20, -3.5, 36, 3, .5, 3, 'ouro', 10)
    m.caixa(9, -4, 28, 6, .5, 6, 'vermelho')


def poster(a, b, c):
    def fn(m):
        m.caixa(6, -1, 17, 20, 1, 29, a)
        m.caixa(8, -1.5, 25, 16, .5, 18, b)
        m.bola(16, -2, 34, 5, .5, 5, c, 10)
        m.caixa(9, -1.5, 19, 14, .5, 2, c)
        m.caixa(11, -1.5, 22, 10, .5, 1, c)
    return fn


item('poster1', 1, 0, parede=1)(poster('preto', 'roxo', 'ouro'))
item('poster2', 1, 0, parede=1)(poster('creme', 'vermelho', 'branco'))
item('poster3', 1, 0, parede=1)(poster('azul', 'ciano', 'laranja'))


@item('bandeira', 2, 0, parede=1)
def _(m):
    m.caixa(8, -1, 16, 48, 1, 32, 'verde')
    m.add([(12, -2, 32), (32, -2, 20), (52, -2, 32), (32, -2, 44)], [(0, 1, 2, 3)], 'ouro')
    m.bola(32, -2.5, 32, 7, .4, 7, 'azul', 16)
    m.caixa(26, -3.2, 32, 12, .3, 1.5, 'branco')


@item('relogio', 1, 0, parede=1)
def _(m):
    m.bola(16, -1, 36, 9, 1, 9, 'madeira_esc', 20)
    m.bola(16, -2, 36, 7, 1, 7, 'branco', 20)
    m.caixa(15, -4, 36, 1.5, .5, 5, 'preto')
    m.caixa(15, -4, 35, 4, .5, 1.5, 'preto')


@item('neon', 4, 0, parede=1)
def _(m):
    letras = {'R': '110101110101101', 'E': '111100110100111', 'S': '111100111001111',
              'N': '10011101101110011001', 'H': '101101111101101', 'A': '010101111101101'}
    x = 8
    for ch in 'RESENHA':
        g = letras[ch]
        w = len(g) // 5
        for i, b in enumerate(g):
            if b == '1':
                m.caixa(x + (i % w) * 4, -2, 40 - (i // w) * 4, 4, 2, 4, 'neon')
        x += w * 4 + 4


@item('mural', 2, 0, parede=1)
def _(m):
    m.caixa(3, -2, 14, 58, 2, 34, 'madeira_esc')
    m.caixa(6, -3, 17, 52, 1, 28, 'palha')
    for x, z, c in ((9, 31, 'branco'), (22, 29, 'ouro'), (36, 32, 'ciano'), (12, 19, 'rosa'), (28, 18, 'branco'), (43, 20, 'verde')):
        m.caixa(x, -4, z, 10, .6, 10, c)
        m.caixa(x + 4, -5, z + 7, 2, .6, 2, 'vermelho')


@item('prateleira', 2, 0, parede=1)
def _(m):
    m.caixa(4, -8, 28, 56, 8, 3, 'madeira')
    for x, w, h, c in ((8, 4, 12, 'azul'), (12, 4, 10, 'vermelho'), (16, 5, 13, 'verde'), (38, 4, 11, 'ouro'), (42, 4, 12, 'roxo')):
        m.caixa(x, -6, 31, w, 4, h, c)
    m.cil(29, -4, 31, 3, 5, 'barro', 'terra')
    m.bola(29, -4, 39, 5, 3, 5, 'folha', 10)
    m.bola(52, -4, 35, 4, 2, 4, 'ouro', 10)


@item('dardos', 1, 0, parede=1)
def _(m):
    for i, (r, c) in enumerate(((12, 'preto'), (10, 'creme'), (8, 'verde'), (6, 'creme'), (3.5, 'vermelho'))):
        m.bola(16, -1 - i, 33 - i, r, .6, r, c, 24)


@item('armario_par', 2, 0, parede=1)
def _(m):
    m.caixa(0, -6, 26, 64, 6, 25, 'branco')
    for i in range(2):
        m.caixa(3 + i * 31, -7, 29, 27, 1, 19, 'creme')
        m.caixa(25 + i * 11, -8, 31, 2, 1, 5, 'metal')


@item('telao', 7, 0, parede=1)
def _(m):
    m.caixa(6, -3, 3, 212, 3, 50, 'preto')
    m.caixa(10, -4, 7, 204, 1, 43, 'tela')


@item('espelho', 1, 0, parede=1)
def _(m):
    m.caixa(5, -2, 20, 22, 2, 28, 'ouro')
    m.caixa(7, -3, 22, 18, 1, 24, 'ceu')
    for i in range(4):
        m.caixa(10 + i * 2, -3.4, 28 + i * 3, 3, .4, 3, 'branco')


@item('luzes', 4, 0, parede=1)
def _(m):
    for i in range(16):
        z = 44 - 7 * math.sin((i % 8) / 8 * math.pi)
        m.caixa(i * 8, -1, z + 3, 8, .5, 1, 'preto')
        m.bola(i * 8 + 4, -2, z, 2.2, 1, 2.5, ('luz', 'neon', 'ciano', 'ouro')[i % 4], 8)


# ── Cozinha ──────────────────────────────────────────────────────────────────
@item('geladeira', 1, 1)
def _(m):
    m.caixa(2, 5, 0, 28, 24, 52, 'branco')
    m.caixa(2, 4, 33, 28, 1, 1.5, 'cinza')
    m.caixa(5, 3, 37, 2, 2, 11, 'metal')
    m.caixa(5, 3, 16, 2, 2, 14, 'metal')
    for x, z, c in ((15, 42, 'vermelho'), (21, 40, 'azul'), (18, 25, 'ouro'), (23, 22, 'verde')):
        m.caixa(x, 3, z, 4, 1, 4, c)


@item('fogao', 1, 1)
def _(m):
    m.caixa(1, 5, 0, 30, 25, 22, 'branco', 'cinza')
    m.caixa(5, 4, 4, 22, 1, 11, 'preto')
    m.caixa(5, 3, 15, 22, 1, 1.5, 'metal')
    for i in range(4):
        m.caixa(5 + i * 6, 4, 18, 3, 1, 2, 'vermelho')
    for x in (9, 23):
        for y in (11, 23):
            m.cil(x, y, 22, 5, .7, 'preto')
    m.cil(23, 21, 23, 5, 7, 'vermelho', 'metal')
    m.caixa(1, 28, 22, 30, 2, 6, 'branco')


def balcao(m, w):
    m.caixa(0, 6, 0, w * T, 24, 20, 'branco')
    m.caixa(0, 3, 20, w * T, 28, 3, 'pedra')
    for i in range(w):
        m.caixa(3 + i * T, 5, 3, 26, 1, 14, 'creme')
        m.caixa(24 + i * T, 4, 10, 2, 1, 4, 'metal')


item('balcao', 1, 1)(lambda m: balcao(m, 1))


@item('pia', 2, 1)
def _(m):
    balcao(m, 2)
    m.caixa(14, 9, 22.5, 36, 16, 1, 'metal')
    m.caixa(17, 11, 23, 30, 12, .8, 'cinza')
    m.caixa(30, 25, 23, 3, 3, 9, 'metal')
    m.caixa(30, 18, 31, 3, 9, 2, 'metal')
    m.cil(56, 18, 23, 3, 8, 'verde')


@item('filtro_barro', 1, 1)
def _(m):
    balcao(m, 1)
    m.cil(16, 17, 23, 8, 12, 'barro')
    m.cil(16, 17, 35, 9, 2, 'barro')
    m.cil(16, 17, 37, 8, 9, 'barro')
    m.cil(16, 17, 46, 9, 3, 'barro', r2=5)
    m.caixa(15, 6, 26, 2, 4, 2, 'azul')


@item('mesa_jantar', 3, 2)
def _(m):
    for x in (6, 85):
        for y in (8, 52):
            m.caixa(x, y, 0, 5, 5, 17, 'madeira_esc')
    m.caixa(2, 5, 17, 92, 54, 4, 'madeira')
    m.caixa(34, 5, 21, 28, 54, .5, 'tinta')
    m.cil(48, 32, 21, 10, 4, 'creme', 'madeira_esc', r2=12)
    for x, y, c in ((44, 32, 'vermelho'), (51, 35, 'ouro'), (50, 28, 'laranja')):
        m.bola(x, y, 26, 4.5, 4, 4.5, c, 12)
    for x, y in ((16, 18), (16, 46), (80, 18), (80, 46)):
        m.cil(x, y, 21, 8, 1, 'branco')
        m.cil(x, y, 22, 5, .3, 'cinza')


@item('cadeira', 1, 1, 4)
def _(m):
    for x in (7, 22):
        for y in (7, 22):
            m.caixa(x, y, 0, 3, 3, 10, 'madeira_esc')
    m.caixa(6, 6, 10, 20, 20, 3, 'madeira')
    m.caixa(6, 23, 13, 20, 3, 17, 'madeira_esc')
    m.caixa(9, 22.5, 18, 14, 1, 8, 'madeira')


@item('lixeira', 1, 1)
def _(m):
    m.cil(16, 15, 0, 7, 17, 'metal', r2=8)
    m.cil(16, 15, 17, 8.5, 3, 'preto', r2=6)


# ── Banheiro ─────────────────────────────────────────────────────────────────
@item('vaso', 1, 1)
def _(m):
    m.caixa(7, 21, 0, 18, 8, 24, 'branco')
    m.caixa(14, 22, 24, 4, 3, 1.5, 'metal')
    m.cil(16, 13, 0, 6, 10, 'branco', r2=9)
    m.cil(16, 13, 10, 10, 2, 'branco')
    m.cil(16, 13, 12, 6, .3, 'ceu')


@item('pia_banheiro', 1, 1)
def _(m):
    m.cil(16, 16, 0, 5, 18, 'branco')
    m.caixa(3, 6, 18, 26, 22, 6, 'branco')
    m.cil(16, 15, 24, 8, .4, 'ceu')
    m.caixa(15, 24, 24, 3, 3, 6, 'metal')


@item('banheira', 2, 1)
def _(m):
    m.caixa(2, 4, 0, 60, 26, 16, 'branco')
    m.caixa(6, 8, 16, 52, 18, .5, 'agua')
    for x, y, r in ((15, 15, 4), (22, 19, 5), (29, 13, 3), (12, 21, 3)):
        m.bola(x, y, 17, r, r, r * .6, 'branco', 10)
    m.bola(44, 16, 19, 4, 3, 3, 'ouro', 10)
    m.bola(44, 14, 23, 2.5, 2.5, 2.5, 'ouro', 10)
    m.caixa(43, 10, 22, 2, 2, 1, 'laranja')


# ── Sala de jogos ────────────────────────────────────────────────────────────
@item('sinuca', 4, 2)
def _(m):
    for x in (6, 113):
        for y in (8, 48):
            m.caixa(x, y, 0, 9, 9, 13, 'madeira_esc')
    m.caixa(2, 4, 13, 124, 56, 8, 'madeira')
    m.caixa(8, 10, 21, 112, 44, .4, 'feltro')
    for x in (9, 64, 119):
        for y in (11, 53):
            m.cil(x, y, 21.5, 3.5, .5, 'preto', n=10)
    bolas = ('ouro', 'azul', 'vermelho', 'roxo', 'laranja', 'verde', 'preto', 'ciano', 'rosa', 'ouro')
    k = 0
    for c in range(4):
        for i in range(c + 1):
            m.bola(84 + c * 6, 32 - c * 3.2 + i * 6.4, 24, 2.8, 2.8, 2.8, bolas[k], 10)
            k += 1
    m.bola(38, 32, 24, 2.8, 2.8, 2.8, 'branco', 10)
    m.add([(10, 22, 23), (34, 30, 24), (34, 32, 24), (10, 24.5, 23)], [(0, 1, 2, 3)], 'palha')


def fliperama(cor, tela):
    def fn(m):
        m.caixa(3, 6, 0, 26, 22, 24, cor)
        m.caixa(3, 14, 24, 26, 14, 28, cor)
        m.caixa(3, 3, 22, 26, 12, 4, 'preto')
        m.caixa(6, 13, 28, 20, 1, 15, 'preto')
        m.caixa(8, 12, 30, 16, 1, 11, tela)
        m.caixa(3, 10, 45, 26, 6, 8, 'luz')
        m.caixa(6, 9, 47, 20, 1, 4, cor)
        m.caixa(9, 6, 26, 2, 2, 4, 'metal')
        m.bola(10, 7, 31, 2, 2, 2, 'vermelho', 8)
        for x, c in ((17, 'ouro'), (21, 'verde'), (25, 'ciano')):
            m.cil(x, 8, 26, 1.5, 1, c, n=8)
        m.caixa(10, 5, 5, 12, 1, 10, 'preto')
        m.caixa(13, 4, 10, 2, 1, 2, 'ouro')
    return fn


item('fliper1', 1, 1)(fliperama('vermelho', 'ciano'))
item('fliper2', 1, 1)(fliperama('azul', 'neon'))


def monitor(m, x, y, z, w=24):
    m.caixa(x + w / 2 - 4, y, z, 8, 6, 1.5, 'preto')
    m.caixa(x + w / 2 - 1.5, y + 3, z, 3, 2, 5, 'preto')
    m.caixa(x, y + 1, z + 4, w, 3, 17, 'preto')
    m.caixa(x + 2, y, z + 6, w - 4, 1, 13, 'tela')


@item('mesa_pc', 2, 1)
def _(m):
    for x in (3, 57):
        m.caixa(x, 4, 0, 4, 25, 17, 'preto')
    m.caixa(1, 3, 17, 62, 27, 3, 'madeira')
    monitor(m, 3, 20, 20, 28)
    monitor(m, 33, 20, 20, 19)
    m.caixa(8, 8, 20, 21, 7, 1.5, 'preto')
    m.caixa(9, 9, 21.5, 19, 5, .5, 'neon')
    m.caixa(33, 9, 20, 4, 5, 1.5, 'branco')
    m.caixa(54, 12, 20, 8, 15, 20, 'preto')
    m.caixa(56, 11, 23, 4, 1, 14, 'ciano')


def mesa_lan(m, costas):
    """Mesa da lan house; costas = quem joga está do outro lado, de frente para a câmera."""
    def cx(x, y, z, w, d, h, *mat):
        m.caixa(x, 32 - y - d if costas else y, z, w, d, h, *mat)
    for x in (2, 58):
        cx(x, 4, 0, 4, 25, 17, 'preto')
    cx(0, 2, 17, 64, 29, 3, 'preto')
    cx(0, 1, 18, 64, 1, 1.5, 'tinta_clara')  # fita de LED na borda
    cx(0, 31, 18, 64, 1, 1.5, 'tinta_clara')
    cx(2, 4, 20, 28, 9, .5, 'tinta')  # mousepad
    cx(4, 5, 20.5, 17, 6, 1.5, 'preto')
    cx(5, 6, 22, 15, 4, .4, 'branco')
    cx(24, 7, 20.5, 3, 4, 1.5, 'branco')
    cx(13, 16, 20, 8, 6, 1.5, 'preto')  # monitor
    cx(15.5, 18, 20, 3, 2, 6, 'preto')
    cx(1, 15, 25, 31, 3, 19, 'preto')
    cx(3, 14, 27, 27, 1, 15, 'ceu')  # o jogo na tela
    cx(3, 13.8, 27, 27, 1, 5, 'folha')
    cx(8, 13.6, 27, 4, 1, 9, 'tijolo')
    cx(21, 13.6, 32, 5, 1, 3, 'espuma')
    cx(14, 13.4, 33, 1, 1, 3, 'vermelho')
    cx(13, 13.4, 34, 3, 1, 1, 'vermelho')
    cx(10, 18, 31, 13, .6, 7, 'tinta')  # logo atrás do monitor
    cx(40, 8, 20, 14, 20, 22, 'preto')  # gabinete
    for z in (23, 30):
        cx(43, 7.4, z, 8, .6, 5, 'tinta_clara')
        cx(43, 28, z, 8, .6, 5, 'tinta_clara')
    cx(57, 8, 20, 4, 4, 6, 'vermelho')  # latinha


@item('mesa_lan', 2, 1)
def _(m):
    mesa_lan(m, False)


@item('mesa_lan_costas', 2, 1)
def _(m):
    mesa_lan(m, True)


@item('cadeira_gamer', 1, 1, 4)
def _(m):
    m.cil(16, 15, 0, 9, 2, 'preto', n=5)
    m.cil(16, 15, 2, 2, 7, 'metal')
    m.caixa(7, 6, 9, 18, 18, 4, 'preto')
    m.caixa(7, 21, 12, 18, 5, 25, 'tinta')
    m.caixa(11, 20, 14, 10, 1, 20, 'preto')
    for x in (4, 25):
        m.caixa(x, 9, 13, 3, 11, 5, 'tinta')


@item('pebolim', 2, 1)
def _(m):
    for x in (5, 55):
        m.caixa(x, 8, 0, 4, 18, 14, 'madeira_esc')
    m.caixa(3, 4, 14, 58, 26, 8, 'madeira')
    m.caixa(6, 7, 22, 52, 20, .4, 'verde')
    for i in range(5):
        x = 12 + i * 10
        m.caixa(x, 0, 24, 1.5, 32, 1.5, 'metal')
        for y in (9, 16, 23):
            m.caixa(x - 1, y, 21, 3.5, 2.5, 7, 'vermelho' if i % 2 else 'azul')


# ── Cinema ───────────────────────────────────────────────────────────────────
@item('cadeira_cinema', 1, 1, 4)
def _(m):
    m.caixa(5, 6, 0, 22, 18, 11, 'vermelho')
    m.caixa(4, 21, 0, 24, 7, 27, 'vermelho')
    for x in (1, 27):
        m.caixa(x, 5, 0, 4, 22, 16, 'preto')


@item('pipoqueira', 1, 1)
def _(m):
    m.caixa(4, 6, 4, 24, 20, 16, 'vermelho')
    m.caixa(4, 6, 20, 24, 20, 20, 'ceu')
    for i in range(14):
        m.bola(7 + (i * 5) % 19, 5, 22 + (i * 7) % 9, 2.2, 1, 2.2, 'creme', 8)
    m.caixa(3, 5, 40, 26, 22, 5, 'vermelho')
    m.caixa(8, 4, 41, 16, 1, 3, 'luz')
    for x in (5, 14, 23):
        m.caixa(x, 5, 4, 4, 1, 16, 'branco')
    for x in (8, 24):
        m.bola(x, 8, 3, 3, 2, 3, 'preto', 10)


# ── Quintal ──────────────────────────────────────────────────────────────────
@item('churrasqueira', 2, 1)
def _(m):
    m.caixa(2, 4, 0, 60, 26, 22, 'tijolo', 'pedra')
    m.caixa(10, 3, 3, 18, 1, 13, 'preto')
    m.caixa(36, 3, 3, 18, 1, 13, 'preto')
    m.caixa(6, 7, 22, 36, 19, .6, 'preto')
    m.caixa(8, 9, 22.5, 32, 15, .5, 'brasa')
    for i in range(6):
        m.caixa(9 + i * 6, 7, 24, 1, 19, 1, 'metal')
    for x, y in ((12, 11), (24, 12), (18, 19), (32, 18)):
        m.caixa(x, y, 25, 8, 4, 2, 'carne')
    m.caixa(46, 14, 22, 14, 15, 36, 'tijolo')
    m.caixa(44, 12, 56, 18, 18, 4, 'pedra')


@item('piscina', 5, 4, plano=1)
def _(m):
    m.caixa(0, 0, 0, 160, 128, 1, 'pedra')
    m.caixa(7, 7, 1, 146, 114, .2, 'azulejo_azul')
    m.caixa(9, 7, 1.2, 142, 108, .2, 'agua')
    for i in range(16):
        x, y = 14 + (i * 47) % 122, 14 + (i * 31) % 92
        m.caixa(x, y, 1.5, 8 + (i % 3) * 3, 1, .2, 'espuma')
        m.caixa(x + 3, y + 1, 1.5, 4, 1, .2, 'espuma')


@item('boia', 1, 1)
def _(m):
    for i in range(18):
        a = i * 2 * math.pi / 18
        m.bola(16 + 9 * math.cos(a), 16 + 8 * math.sin(a), 3, 4, 4, 3, 'rosa' if i % 6 < 3 else 'branco', 8)


@item('rede', 3, 1)
def _(m):
    for x in (3, 89):
        m.caixa(x, 13, 0, 4, 4, 34, 'madeira_esc')
        m.caixa(x - 2, 8, 0, 8, 14, 3, 'madeira_esc')

    def z(t):
        return 29 - 20 * math.sin(t * math.pi)

    def d(t):
        return 3 + 11 * math.sin(t * math.pi)

    for i in range(18):
        a, b = i / 18, (i + 1) / 18
        xa, xb = 7 + a * 82, 7 + b * 82
        m.add([(xa, 15 - d(a), z(a)), (xb, 15 - d(b), z(b)), (xb, 15 + d(b), z(b) + 2), (xa, 15 + d(a), z(a) + 2)],
              [(0, 1, 2, 3)], 'tinta' if i % 4 < 2 else 'creme')


@item('mesa_bar', 1, 1)
def _(m):
    m.cil(16, 15, 0, 8, 2, 'ouro')
    m.cil(16, 15, 2, 2, 14, 'ouro')
    m.cil(16, 15, 16, 14, 2.5, 'ouro')
    m.cil(11, 16, 18.5, 2.2, 9, 'cafe', n=10)
    m.cil(11, 16, 27, 1.2, 4, 'cafe', n=8)
    m.cil(20, 13, 18.5, 2.5, 5, 'luz', 'branco', n=10)


@item('cadeira_bar', 1, 1, 4)
def _(m):
    for x in (7, 22):
        for y in (7, 22):
            m.caixa(x, y, 0, 3, 3, 10, 'ouro')
    m.caixa(6, 6, 10, 20, 19, 2.5, 'ouro')
    m.caixa(6, 23, 12, 20, 3, 18, 'ouro')
    m.caixa(10, 22.5, 18, 12, .8, 7, 'vermelho')


@item('cooler', 1, 1)
def _(m):
    m.caixa(4, 7, 0, 24, 17, 12, 'azul')
    m.caixa(3, 6, 12, 26, 19, 4, 'branco')
    m.caixa(13, 5, 10, 6, 1, 4, 'branco')


@item('caixa_som', 1, 1)
def _(m):
    m.caixa(5, 8, 0, 22, 17, 40, 'preto')
    m.bola(16, 8, 12, 8, 1, 8, 'cinza', 18)
    m.bola(16, 7, 12, 4, 1, 4, 'preto', 12)
    m.bola(16, 8, 29, 5.5, 1, 5.5, 'cinza', 14)
    m.bola(16, 7, 29, 2.5, 1, 2.5, 'ouro', 10)
    m.caixa(8, 7, 37, 3, 1, 1.5, 'neon')


@item('arvore', 2, 1)
def _(m):
    m.cil(32, 14, 0, 7, 34, 'madeira_esc', r2=5)
    for x, y, z, r in ((32, 14, 58, 23), (15, 14, 47, 15), (49, 14, 47, 15), (24, 10, 70, 14), (42, 12, 68, 13), (32, 8, 45, 15)):
        m.bola(x, y, z, r, r * .7, r * .85, 'folha', 14)
    for x, y, z in ((20, -2, 52), (41, -3, 56), (30, -4, 66), (49, 2, 45), (12, 2, 45)):
        m.bola(x, y, z, 3, 2, 3, 'laranja', 10)


@item('arbusto', 1, 1)
def _(m):
    for x, y, z, r in ((16, 15, 9, 11), (8, 13, 7, 7), (24, 13, 7, 7)):
        m.bola(x, y, z, r, r * .8, r * .9, 'folha', 12)
    for x, y, z in ((10, 4, 12), (19, 3, 9), (24, 5, 13), (15, 5, 17)):
        m.bola(x, y, z, 2, 1.5, 2, 'rosa', 8)


@item('varal', 3, 1)
def _(m):
    for x in (4, 89):
        m.caixa(x, 14, 0, 3, 3, 46, 'metal')
        m.caixa(x - 3, 10, 0, 9, 11, 2, 'metal')
    m.caixa(5, 15, 44, 86, 1, 1, 'cinza')
    for x, w, h, c in ((12, 15, 18, 'vermelho'), (31, 12, 20, 'azul'), (47, 16, 16, 'branco'), (67, 7, 10, 'ouro'), (76, 7, 10, 'ouro')):
        m.caixa(x, 14, 44 - h, w, 2, h, c)
        if h > 12:
            m.caixa(x - 3, 14, 38, w + 6, 2, 6, c)


@item('cerca', 1, 1)
def _(m):
    m.caixa(0, 14, 7, 32, 2, 4, 'branco')
    m.caixa(0, 14, 17, 32, 2, 4, 'branco')
    for i in range(3):
        x = 2 + i * 10.6
        m.caixa(x, 12, 0, 7, 2, 23, 'branco')
        m.caixa(x + 2, 12, 23, 3, 2, 3, 'branco')


@item('cerca_v', 1, 1)
def _(m):
    for i in range(3):
        m.caixa(14, 2 + i * 10.6, 0, 3, 5, 24, 'branco')
    m.caixa(15, 0, 14, 1.5, 32, 4, 'branco')


# ── Quarto ───────────────────────────────────────────────────────────────────
def cama(m, w):
    L = w * T
    m.caixa(3, 2, 0, L - 6, 60, 8, 'madeira_esc')
    m.caixa(4, 3, 8, L - 8, 58, 6, 'branco')
    m.caixa(3, 2, 8, L - 6, 41, 7.5, 'tinta')
    m.caixa(3, 38, 8.5, L - 6, 6, 8, 'creme')
    for i in range(w):
        m.caixa(7 + i * 30, 47, 14, 20 if w > 1 else 18, 11, 4, 'branco')
    m.caixa(2, 60, 0, L - 4, 4, 28, 'madeira')
    m.caixa(2, 0, 0, L - 4, 3, 13, 'madeira')


item('cama', 1, 2)(lambda m: cama(m, 1))
item('cama_casal', 2, 2)(lambda m: cama(m, 2))


@item('escrivaninha', 2, 1)
def _(m):
    m.caixa(3, 5, 0, 18, 24, 17, 'madeira_esc')
    m.caixa(57, 5, 0, 4, 24, 17, 'madeira_esc')
    for z in (3, 10):
        m.caixa(5, 4, z, 14, 1, 5, 'madeira')
        m.caixa(10, 3, z + 2, 4, 1, 1.5, 'ouro')
    m.caixa(1, 3, 17, 62, 27, 3, 'madeira')
    monitor(m, 22, 20, 20, 26)
    m.caixa(25, 8, 20, 20, 7, 1.5, 'cinza')
    m.caixa(7, 12, 20, 10, 12, 4, 'vermelho')
    m.caixa(8, 13, 24, 10, 11, 3, 'azul')
    m.cil(55, 14, 20, 3, 6, 'branco', 'cafe', n=10)


@item('guarda_roupa', 2, 1)
def _(m):
    m.caixa(2, 7, 0, 60, 22, 58, 'madeira_esc', 'madeira')
    for i in range(2):
        m.caixa(5 + i * 28, 6, 16, 26, 1, 38, 'madeira')
        m.caixa(28 + i * 5, 5, 32, 2, 1, 6, 'ouro')
    m.caixa(5, 6, 4, 54, 1, 9, 'madeira')
    m.caixa(29, 5, 8, 6, 1, 2, 'ouro')


@item('criado_mudo', 1, 1)
def _(m):
    m.caixa(4, 8, 0, 24, 20, 17, 'madeira_esc', 'madeira')
    m.caixa(7, 7, 5, 18, 1, 8, 'madeira')
    m.caixa(14, 6, 8, 4, 1, 2, 'ouro')
    m.cil(16, 18, 17, 4, 2, 'metal')
    m.cil(16, 18, 19, 1, 5, 'metal')
    m.cil(16, 18, 23, 7, 9, 'luz', r2=4)


@item('violao', 1, 1)
def _(m):
    m.caixa(8, 12, 0, 3, 8, 12, 'preto')
    m.caixa(21, 12, 0, 3, 8, 12, 'preto')
    m.bola(16, 14, 12, 9, 3, 9, 'laranja', 16)
    m.bola(16, 14, 23, 7, 3, 7, 'laranja', 16)
    m.bola(16, 11, 19, 3, 1, 3, 'preto', 10)
    m.caixa(14.5, 12, 24, 3, 2, 24, 'madeira_esc')
    m.caixa(13.5, 12, 46, 5, 2, 6, 'madeira_esc')


@item('tv_pequena', 1, 1)
def _(m):
    m.caixa(3, 8, 0, 26, 19, 14, 'madeira_esc', 'madeira')
    m.caixa(4, 12, 14, 24, 13, 20, 'cinza')
    m.caixa(6, 11, 17, 16, 1, 14, 'tela')
    m.caixa(24, 11, 26, 2, 1, 2, 'vermelho')
    m.caixa(24, 11, 21, 2, 1, 2, 'preto')


@item('teclado', 2, 1)
def _(m):
    for x in (8, 52):
        m.caixa(x, 10, 0, 4, 14, 16, 'preto')
    m.caixa(3, 8, 16, 58, 18, 4, 'preto')
    m.caixa(5, 8, 20, 54, 9, .5, 'branco')
    for i in range(13):
        if i % 7 not in (2, 6):
            m.caixa(8 + i * 4, 12, 20.3, 2, 5, 1, 'preto')


@item('halteres', 1, 1)
def _(m):
    m.caixa(2, 8, 0, 28, 16, 3, 'preto')
    for i, y in enumerate((11, 19)):
        m.caixa(8, y, 6 + i * 2, 16, 3, 3, 'metal')
        for x in (3, 22):
            m.caixa(x, y - 2, 3 + i * 2, 7, 7, 9, ('vermelho', 'azul')[i])


@item('cachorro', 1, 1)
def _(m):
    m.cil(16, 15, 0, 14, 4, 'azul', 'creme')
    m.bola(17, 15, 8, 9, 6, 5, 'caramelo', 14)
    m.bola(9, 11, 11, 5.5, 4.5, 5, 'caramelo', 14)
    m.bola(8, 7, 9, 2.5, 2, 2, 'creme', 8)
    m.caixa(7, 4.5, 10, 2, 1, 1.5, 'preto')
    for x in (5, 11):
        m.caixa(x, 6.5, 13, 1.5, 1, 1.5, 'preto')
        m.bola(x + (2 if x > 8 else -1), 12, 15, 2, 1.5, 3, 'madeira_esc', 8)
    m.bola(26, 16, 9, 3, 2, 2, 'caramelo', 8)


# ── Portas, paredes e pisos ──────────────────────────────────────────────────
def batente(m, w):
    for x in (0, w * T - 4):
        m.caixa(x, -1, 0, 4, 6, 50, 'madeira_esc')
    m.caixa(0, -1, 46, w * T, 6, 6, 'madeira_esc')


item('porta_aberta', 1, 0, semsombra=1)(lambda m: batente(m, 1))
item('portal', 3, 0, semsombra=1)(lambda m: batente(m, 3))


@item('porta_fechada', 1, 0, semsombra=1)
def _(m):
    batente(m, 1)
    m.caixa(4, 1, 0, 24, 3, 46, 'madeira')
    for z in (5, 26):
        m.caixa(8, 0, z, 16, 1, 15, 'madeira_esc')
        m.caixa(9, -.5, z + 1, 14, 1, 12, 'madeira')
    m.bola(24, -1, 23, 2, 1, 2, 'ouro', 8)


def parede(nome):
    """Pedaço de parede de 1 ladrilho: 54 de altura e 10 de topo."""
    def deco(fn):
        def g(m):
            m.caixa(0, 0, 0, 32, 10, 54, 'topo')
            fn(m)
        item(nome, 1, 0, chao=1)(g)
        return fn
    return deco


@parede('par_lisa')
def _(m):
    m.caixa(0, -.2, 0, 32, .2, 54, 'tinta')
    m.caixa(0, -1, 0, 32, 1, 6, 'branco')
    m.caixa(0, -1, 50, 32, 1, 2, 'branco')


@parede('par_listras')
def _(m):
    for i in range(4):
        m.caixa(i * 8, -.2, 18, 4, .2, 36, 'tinta')
        m.caixa(i * 8 + 4, -.2, 18, 4, .2, 36, 'tinta_clara')
    m.caixa(0, -1, 0, 32, 1, 18, 'branco')
    for i in range(2):
        m.caixa(2 + i * 16, -1.5, 5, 12, .5, 10, 'creme')
    m.caixa(0, -2, 17, 32, 1, 2, 'branco')
    m.caixa(0, -1, 50, 32, 1, 2, 'branco')


@parede('par_azulejo')
def _(m):
    m.caixa(0, -.2, 0, 32, .2, 54, 'cinza')
    for a in range(6):
        for b in range(4):
            m.caixa(b * 8, -1, a * 9, 7, 1, 8, 'ciano_claro' if a == 3 else 'branco')


@parede('par_tijolo')
def _(m):
    m.caixa(0, -.2, 0, 32, .2, 54, 'reboco')
    for a in range(9):
        for b in range(-1, 3):
            x = b * 16 + (a % 2) * 8
            x0, x1 = max(0, x), min(32, x + 15)
            if x1 > x0:
                m.caixa(x0, -1, a * 6, x1 - x0, 1, 5, 'tijolo_esc' if (a * 3 + b) % 5 == 0 else 'tijolo')


@parede('par_escura')
def _(m):
    m.caixa(0, -.2, 0, 32, .2, 54, 'vinho')
    for i in range(4):
        m.caixa(i * 8, -1.2, 0, 4, 1, 54, 'vinho_esc')
    m.caixa(0, -2, 0, 32, 1, 4, 'preto')


def piso(nome):
    return item(nome, 2, 2, plano=1, chao=1)


@piso('pis_madeira')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'piso_junta')
    for a in range(8):
        corte = (a * 23) % 56 + 4
        for x0, x1, k in ((0, corte - 1, 0), (corte, 64, 1)):
            m.caixa(x0, a * 8, .1, x1 - x0, 7, .1, ('piso_a', 'piso_b', 'piso_c')[(a * 2 + k) % 3])


@piso('pis_taco')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'taco_junta')
    for i in range(4):
        for j in range(4):
            for k in range(2):
                c = ('taco_a', 'taco_b')[(i + j + k) % 2]
                if (i + j) % 2:
                    m.caixa(i * 16, j * 16 + k * 8, .1, 15, 7, .1, c)
                else:
                    m.caixa(i * 16 + k * 8, j * 16, .1, 7, 15, .1, c)


def ladrilhos(a, b):
    def fn(m):
        m.caixa(0, 0, -.2, 64, 64, .2, 'cinza')
        for i in range(4):
            for j in range(4):
                m.caixa(i * 16, j * 16, .1, 15, 15, .1, a if (i + j) % 2 else b)
    return fn


piso('pis_xadrez')(ladrilhos('lad_a', 'lad_b'))
piso('pis_azulejo')(ladrilhos('ciano_claro', 'branco'))


@piso('pis_carpete')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'carpete')
    sorte = random.Random(2)
    for i in range(40):
        m.caixa(sorte.randrange(63), sorte.randrange(63), .1, 1, 1, .1, 'carpete_b')
    for i in range(2):
        for j in range(2):
            m.cil(16 + i * 32, 16 + j * 32, 0, 5, .2, 'carpete_b', n=4)


@piso('pis_jogos')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'jogos')
    cores = ('neon', 'ciano', 'roxo', 'ouro')
    sorte = random.Random(9)
    for i in range(12):
        x, y = 4 + i % 4 * 16 + sorte.randrange(9), 4 + i // 4 * 20 + sorte.randrange(12)
        m.caixa(x, y, .1, 3 if i % 2 else 1, 1 if i % 2 else 3, .1, cores[i % 4])


@piso('pis_grama')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'grama')
    sorte = random.Random(4)
    for i in range(30):
        x, y = sorte.randrange(61), sorte.randrange(60)
        c = 'grama_b' if i % 3 else 'grama_c'
        m.caixa(x, y, .1, 1, 3, .1, c)
        m.caixa(x + 2, y, .1, 1, 2, .1, c)
    for x, y, c in ((12, 44, 'branco'), (50, 18, 'ouro')):
        m.caixa(x, y, .2, 1, 3, .1, c)
        m.caixa(x - 1, y + 1, .2, 3, 1, .1, c)


@piso('pis_pedra')
def _(m):
    m.caixa(0, 0, -.2, 64, 64, .2, 'cinza')
    for a in range(4):
        for k in range(-1, 3):
            x = k * 32 + (a % 2) * 16
            for x0, w, c in ((x, 19, 'pedra'), (x + 20, 11, 'pedra_b')):
                i, f = max(0, x0), min(64, x0 + w)
                if f > i:
                    m.caixa(i, a * 16, .1, f - i, 15, .1, c)
