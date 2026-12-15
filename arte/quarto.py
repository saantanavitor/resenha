# Mais móveis para decorar os quartos. Mesmas medidas e convenções de moveis.py.
import math
from moveis import item


# ── Móveis ───────────────────────────────────────────────────────────────────
@item('beliche', 1, 2)
def _(m):
    for z in (4, 34):
        m.caixa(3, 3, z, 26, 58, 4, 'madeira')
        m.caixa(4, 4, z + 4, 24, 56, 4, 'branco')
        m.caixa(3.5, 3.5, z + 4, 25, 38, 5, 'tinta')
        m.caixa(7, 47, z + 8, 18, 10, 3, 'branco')
    for x in (2, 26):
        for y in (2, 58):
            m.caixa(x, y, 0, 4, 4, 46 if y > 9 else 42, 'madeira_esc')
    m.caixa(2, 58, 0, 28, 4, 46, 'madeira_esc')
    for z in (12, 19, 26):
        m.caixa(10, 1, z, 12, 1.5, 2, 'madeira')
    for x in (9, 21):
        m.caixa(x, 1, 2, 2, 2, 38, 'madeira')


@item('comoda', 2, 1)
def _(m):
    m.caixa(3, 8, 3, 58, 20, 24, 'madeira_esc', 'madeira')
    for x in (4, 56):
        m.caixa(x, 9, 0, 4, 4, 3, 'madeira_esc')
    for i in range(2):
        for j in range(3):
            m.caixa(6 + i * 27, 7, 5 + j * 7.3, 25, 1, 6, 'tinta')
            m.caixa(17 + i * 27, 6, 7.5 + j * 7.3, 3, 1, 1.5, 'ouro')
    m.cil(13, 18, 27, 3, 5, 'ciano', 'terra')
    m.bola(13, 18, 35, 5, 3, 5, 'folha', 10)
    m.caixa(36, 20, 27, 12, 2, 12, 'ouro')
    m.caixa(37.5, 19.5, 28.5, 9, .6, 9, 'ceu')


@item('arara', 2, 1)
def _(m):
    for x in (5, 57):
        m.caixa(x - 1, 8, 0, 4, 16, 2, 'preto')
        m.caixa(x, 15, 2, 2, 2, 46, 'metal')
    m.caixa(5, 15, 46, 54, 2, 2, 'metal')
    for i, c in enumerate(('vermelho', 'tinta', 'preto', 'ouro', 'tinta', 'branco', 'roxo')):
        x = 9 + i * 7
        m.caixa(x + 2, 15, 43, 1, 1, 4, 'metal')
        m.caixa(x, 9, 20 + (i * 5) % 7, 5.5, 13, 23 - (i * 5) % 7, c)


@item('penteadeira', 2, 1)
def _(m):
    for x in (4, 56):
        m.caixa(x, 7, 0, 4, 20, 17, 'branco')
    m.caixa(2, 5, 17, 60, 24, 4, 'branco')
    m.caixa(22, 4, 12, 20, 1, 5, 'rosa')
    m.caixa(30, 3, 14, 4, 1, 1.5, 'ouro')
    m.caixa(15, 22, 21, 34, 3, 30, 'ouro')
    m.caixa(18, 21, 24, 28, 1, 24, 'ceu')
    for i in range(3):
        m.caixa(24 + i * 3, 20.5, 31 + i * 4, 4, .5, 4, 'branco')
    for x, z in ((15, 27), (15, 36), (15, 45), (47, 27), (47, 36), (47, 45)):
        m.bola(x + 1, 20.5, z, 1.7, 1, 1.7, 'luz', 8)
    m.cil(9, 14, 21, 2, 6, 'rosa', 'ouro', n=10)
    m.cil(54, 15, 21, 2.5, 4, 'roxo', 'ouro', n=10)


@item('rack_game', 2, 1)
def _(m):
    m.caixa(2, 8, 0, 60, 20, 12, 'madeira_esc', 'madeira')
    m.caixa(5, 7, 2, 54, 1, 8, 'preto')
    m.caixa(8, 6, 3, 15, 2, 4, 'branco')
    m.caixa(10, 5.5, 5, 6, 1, 1, 'azul')
    for i, c in enumerate(('vermelho', 'azul', 'verde', 'ouro', 'roxo', 'laranja')):
        m.caixa(36 + i * 3, 6, 2.5, 2.4, 2, 7, c)
    m.caixa(26, 18, 12, 12, 6, 2, 'preto')
    m.caixa(6, 19, 14, 52, 4, 33, 'preto')
    m.caixa(8, 18, 16, 48, 1, 29, 'tela')


@item('frigobar', 1, 1)
def _(m):
    m.caixa(4, 8, 0, 24, 21, 26, 'tinta')
    m.caixa(4, 7.4, 18, 24, .8, 1.2, 'preto')
    m.caixa(7, 6, 19.5, 2, 2, 5, 'metal')
    m.caixa(7, 6, 9, 2, 2, 8, 'metal')
    m.caixa(17, 7, 10, 6, .8, 5, 'branco')
    m.cil(10, 20, 26, 2, 8, 'verde', n=10)
    m.cil(10, 20, 34, 1, 3, 'verde', 'ouro', n=8)
    m.caixa(16, 16, 26, 9, 9, 3, 'branco')


@item('maquina_cafe', 1, 1)
def _(m):
    m.caixa(3, 7, 0, 26, 21, 19, 'madeira_esc', 'madeira')
    m.caixa(6, 6, 4, 20, 1, 11, 'madeira')
    m.caixa(8, 14, 19, 15, 11, 18, 'vermelho')
    m.caixa(9, 12.5, 21, 13, 2, 8, 'preto')
    m.caixa(10, 10, 31, 11, 5, 4, 'metal')
    m.cil(15.5, 12, 21, 2.6, 4, 'branco', 'cafe', n=10)
    m.cil(26, 12, 19, 2.2, 4, 'branco', 'cafe', n=10)


@item('aquario', 2, 1)
def _(m):
    m.caixa(3, 8, 0, 58, 20, 15, 'madeira_esc', 'madeira')
    m.caixa(7, 7, 3, 24, 1, 9, 'madeira')
    m.caixa(33, 7, 3, 24, 1, 9, 'madeira')
    m.caixa(4, 10, 15, 56, 16, 24, 'preto')
    m.caixa(6, 9, 17, 52, 1, 20, 'agua')
    m.caixa(6, 8.6, 17, 52, 1, 3, 'ouro')
    for x, h in ((11, 12), (14, 8), (48, 13), (52, 9)):
        m.caixa(x, 8, 19, 2, 1, h, 'verde')
    for x, z, c in ((20, 30, 'laranja'), (33, 24, 'ouro'), (41, 32, 'rosa')):
        m.bola(x, 8, z, 3.4, .8, 2.2, c, 10)
        m.caixa(x + 2.5, 7.8, z - 2, 2.4, .8, 4, c)
        m.caixa(x - 2, 7, z + .3, 1, .5, 1, 'preto')
    for x, z in ((28, 33), (29, 29), (45, 27)):
        m.caixa(x, 8, z, 1.2, .5, 1.2, 'espuma')
    m.caixa(4, 10, 39, 56, 16, 2.5, 'preto')


@item('vitrola', 1, 1)
def _(m):
    for x in (5, 24):
        for y in (9, 24):
            m.caixa(x, y, 0, 3, 3, 8, 'madeira_esc')
    m.caixa(3, 7, 8, 26, 21, 13, 'madeira')
    for i, c in enumerate(('vermelho', 'ouro', 'azul', 'branco', 'roxo', 'verde', 'preto')):
        m.caixa(6 + i * 3, 6, 10, 2, 1, 9, c)
    m.cil(14, 17, 21, 8.5, 1.5, 'preto')
    m.cil(14, 17, 22.5, 3, .5, 'vermelho', n=12)
    m.caixa(23, 12, 21, 2, 12, 3, 'metal')


@item('bateria', 2, 1)
def _(m):
    m.bola(32, 13, 12, 12, 7, 12, 'tinta', 24)
    m.bola(32, 6, 12, 10, 1.4, 10, 'branco', 24)
    m.bola(32, 5, 12, 3.5, 1, 3.5, 'tinta', 12)
    for x in (22, 42):
        m.cil(x, 16, 21, 6, 6, 'tinta', 'branco')
    m.cil(9, 14, 8, 7, 9, 'tinta', 'branco')
    m.cil(9, 14, 0, 2, 8, 'metal', n=8)
    m.cil(54, 14, 2, 8, 14, 'tinta', 'branco')
    for x in (5, 59):
        m.cil(x, 22, 0, 1, 36, 'metal', n=8)
        m.cil(x, 22, 35, 8, 1, 'ouro', r2=7)


@item('telescopio', 1, 1)
def _(m):
    for x, y in ((6, 8), (26, 8), (16, 25)):
        m.add([(x - 1, y, 0), (x + 1, y, 0), (17, 16, 26), (15, 16, 26)], [(0, 1, 2, 3), (3, 2, 1, 0)], 'madeira_esc')
    m.bola(16, 16, 26, 3, 3, 3, 'metal', 10)
    for i in range(9):
        m.bola(8 + i * 2.2, 14, 25 + i * 2.2, 3 + i * .25, 3, 3 + i * .25, 'azul' if i not in (0, 7) else 'ouro', 12)


@item('cavalete', 1, 1)
def _(m):
    for x in (5, 24):
        m.caixa(x, 12, 0, 3, 3, 42, 'madeira')
    m.caixa(14.5, 18, 0, 3, 3, 46, 'madeira_esc')
    m.caixa(3, 9, 13, 26, 5, 2, 'madeira')
    m.caixa(4, 11, 15, 24, 1, 24, 'branco')
    m.caixa(6, 10.6, 17, 20, .5, 20, 'ceu')
    m.caixa(6, 10.3, 17, 20, .5, 6, 'verde')
    m.bola(20, 10, 31, 3, .5, 3, 'ouro', 10)
    m.add([(7, 9.9, 22), (18, 9.9, 22), (12.5, 9.9, 32)], [(0, 1, 2)], 'roxo')
    for i, c in enumerate(('vermelho', 'azul', 'ouro')):
        m.caixa(8 + i * 5, 7, 15, 3, 2, 2, c)


@item('urso', 1, 1)
def _(m):
    for x in (8, 24):
        m.bola(x, 8, 5, 5, 5, 4.5, 'tinta', 12)
        m.bola(x, 3.4, 5, 3, 1, 3, 'creme', 10)
        m.bola(x - (2 if x < 16 else -2), 13, 15, 4, 4, 5, 'tinta', 10)
        m.bola(x, 15, 35, 4, 3, 4, 'tinta', 10)
        m.bola(x, 12.5, 35, 2, 1, 2, 'creme', 8)
    m.bola(16, 14, 12, 10, 8, 10, 'tinta', 18)
    m.bola(16, 7, 11, 6, 2, 6, 'creme', 14)
    m.bola(16, 13, 27, 10, 8, 9, 'tinta', 18)
    m.bola(16, 5.5, 26, 4.5, 2, 3.5, 'creme', 12)
    m.caixa(14.5, 3, 28, 3, 1, 2, 'preto')
    for x in (10.5, 19.5):
        m.caixa(x, 5, 30, 2, 1, 2.4, 'preto')


@item('gato', 1, 1)
def _(m):
    m.bola(16, 15, 3, 13, 10, 3, 'tinta', 18)
    m.bola(17, 14, 7, 8, 6, 5.5, 'cinza', 14)
    m.bola(10, 9, 12, 5.2, 4.2, 4.6, 'cinza', 14)
    for x in (7, 13):
        m.cil(x, 9, 15, 1.8, 4, 'cinza', r2=.2, n=4)
    m.bola(10, 5.2, 10.5, 2.2, 1, 1.5, 'branco', 8)
    for x in (7, 11.6):
        m.caixa(x, 4.6, 12.5, 1.6, .6, 1.6, 'ouro')
    for i in range(6):
        m.bola(25 - i * .6, 10 - i * 1.4, 5, 2, 1.7, 1.8, 'cinza', 8)
    for x in (15, 19, 22):
        m.caixa(x, 8.5, 9, 1.2, 6, 3.5, 'preto')


@item('cacto', 1, 1)
def _(m):
    m.cil(16, 14, 0, 6, 9, 'barro', 'terra', r2=7.5)
    for i in range(7):
        m.bola(16, 14, 12 + i * 4, 4.5, 4, 4, 'folha', 12)
    for lado, z in ((-1, 20), (1, 26)):
        for i in range(3):
            m.bola(16 + lado * (4 + i * 2.2), 14, z, 2.4, 2.4, 2.4, 'folha', 8)
        for i in range(3):
            m.bola(16 + lado * 9, 14, z + 2 + i * 3, 2.4, 2.4, 2.6, 'folha', 8)
    m.bola(16, 13, 41, 3, 2, 2, 'rosa', 8)


@item('lava', 1, 1)
def _(m):
    m.caixa(6, 8, 0, 20, 18, 15, 'madeira_esc', 'madeira')
    m.cil(16, 17, 15, 6, 6, 'metal', r2=4)
    m.cil(16, 17, 21, 4.5, 18, 'roxo', r2=3)
    for x, z, r in ((15, 25, 2.6), (17.5, 31, 2), (15.5, 36, 1.5)):
        m.bola(x, 12.5, z, r, .8, r * 1.2, 'neon', 10)
    m.cil(16, 17, 39, 3.2, 4, 'metal', r2=2)


@item('bicicleta', 2, 1)
def _(m):
    for cx in (14, 50):
        for i in range(24):
            a = 2 * math.pi * i / 24
            m.bola(cx + math.cos(a) * 11, 14, 12 + math.sin(a) * 11, 1.7, 1.5, 1.7, 'preto', 6)
        for i in range(4):
            a = math.pi * i / 4
            for r in range(-9, 10, 2):
                m.caixa(cx + math.cos(a) * r - .4, 14, 12 + math.sin(a) * r, .9, .6, .9, 'metal')

    def tubo(x0, z0, x1, z1, mat):
        n = int(math.hypot(x1 - x0, z1 - z0))
        for i in range(n + 1):
            m.bola(x0 + (x1 - x0) * i / n, 13, z0 + (z1 - z0) * i / n, 1.5, 1.5, 1.5, mat, 6)
    tubo(14, 12, 24, 27, 'tinta')
    tubo(14, 12, 30, 12, 'tinta')
    tubo(30, 12, 23, 30, 'tinta')
    tubo(30, 12, 44, 28, 'tinta')
    tubo(24, 27, 44, 28, 'tinta')
    tubo(50, 12, 43, 34, 'tinta')
    m.caixa(17, 10, 30, 11, 6, 3, 'preto')
    m.caixa(40, 8, 34, 8, 12, 2, 'preto')
    m.bola(30, 12, 12, 3, 1, 3, 'ouro', 10)


@item('skate', 1, 1)
def _(m):
    for x in (5, 23):
        for y in (9, 18):
            m.bola(x + 2, y + 1, 2.4, 2.4, 1.6, 2.4, 'ouro', 10)
    m.caixa(4, 9, 4, 24, 11, 2, 'tinta')
    m.caixa(5, 10, 6, 22, 9, .6, 'preto')
    for x in (1, 28):
        m.caixa(x, 10, 5.5, 3, 9, 2, 'tinta')


@item('barraca', 2, 2)
def _(m):
    a, b, c = (2, 3, 0), (62, 3, 0), (32, 8, 54)
    d, e, f = (4, 58, 0), (60, 58, 0), (32, 56, 50)
    m.add([a, b, c], [(0, 1, 2)], 'tinta')
    m.add([a, d, f, c], [(0, 3, 2, 1)], 'creme')
    m.add([b, e, f, c], [(0, 1, 2, 3)], 'creme')
    m.add([(19, 2.6, 0), (45, 2.6, 0), (32, 6.6, 38)], [(0, 1, 2)], 'preto')
    m.add([(19, 2.2, 0), (24, 2.2, 0), (32, 6.2, 38)], [(0, 1, 2)], 'branco')
    m.add([(40, 2.2, 0), (45, 2.2, 0), (32, 6.2, 38)], [(0, 1, 2)], 'branco')
    m.caixa(24, -2, 0, 16, 6, 2, 'ouro')
    for i, k in enumerate(('luz', 'neon', 'luz', 'ciano', 'luz', 'neon', 'luz')):
        x = 8 + i * 8
        m.bola(x, 4 if i % 6 else 2, 8 + 34 * (1 - abs(x - 32) / 26), 1.8, 1, 1.8, k, 8)


@item('esteira', 1, 2)
def _(m):
    m.caixa(4, 3, 0, 24, 54, 5, 'cinza')
    m.caixa(7, 4, 5, 18, 50, .8, 'preto')
    for y in range(8, 50, 8):
        m.caixa(8, y, 5.6, 16, 1.2, .4, 'cinza')
    for x in (4, 25):
        m.caixa(x, 50, 5, 3, 4, 30, 'metal')
        m.caixa(x, 32, 30, 3, 20, 3, 'preto')
    m.caixa(4, 49, 33, 24, 5, 12, 'preto')
    m.caixa(8, 48, 36, 16, 1, 7, 'ciano')


@item('trofeus', 1, 1)
def _(m):
    m.caixa(3, 9, 0, 26, 18, 44, 'madeira_esc', 'madeira')
    for z in (4, 24):
        m.caixa(5, 8, z, 22, 1, 17, 'vinho')
        for x, k in ((11, 'ouro'), (21, 'metal' if z < 9 else 'ouro')):
            m.caixa(x - 2.5, 6, z, 5, 2, 2.5, 'preto')
            m.cil(x, 7, z + 2.5, 1, 4, k, n=8)
            m.bola(x, 7, z + 9.5, 3.6, 1.6, 4, k, 10)


# ── Tapetes ──────────────────────────────────────────────────────────────────
@item('tapete_felpudo', 3, 2, plano=1)
def _(m):
    for i in range(34):
        a = 2 * math.pi * i / 34
        m.cil(48 + math.cos(a) * 38, 32 + math.sin(a) * 22, 0, 7 + i % 3, .5, 'tinta', n=8)
    for i, x in enumerate((30, 66, 48)):
        m.cil(x, 32, 0, 22, .6 + i * .05, 'tinta')
    for i in range(26):
        m.caixa(16 + (i * 37) % 62, 12 + (i * 23) % 40, 0, 3, 1, .9, 'tinta_clara')


@item('tapete_arco', 3, 2, plano=1)
def _(m):
    for i, c in enumerate(('vermelho', 'laranja', 'ouro', 'verde', 'azul', 'roxo', 'creme')):
        r = 46 - i * 6.2
        an = [math.pi * k / 30 for k in range(31)]
        z = .3 + i * .1
        m.add([(48 + r * math.cos(a), 8 + r * math.sin(a), z) for a in an], [tuple(range(31))], c)


@item('tapete_gato', 2, 2, plano=1)
def _(m):
    m.cil(32, 28, 0, 25, .4, 'tinta', n=32)
    for s in (-1, 1):
        m.add([(32 + s * 24, 34, .4), (32 + s * 6, 50, .4), (32 + s * 22, 61, .4)], [(0, 1, 2) if s > 0 else (0, 2, 1)], 'tinta')
        m.add([(32 + s * 21, 42, .6), (32 + s * 12, 48, .6), (32 + s * 20, 55, .6)], [(0, 1, 2) if s > 0 else (0, 2, 1)], 'rosa')
        m.cil(32 + s * 10, 32, 0, 3.4, .8, 'preto', n=14)
        m.cil(32 + s * 9, 33.4, 0, 1.2, 1, 'branco', n=8)
        for k in (0, 5):
            m.caixa(32 + s * 18 - 5, 21 + k, 0, 10, 1.2, .8, 'preto')
    m.cil(32, 25, 0, 2, .8, 'rosa', n=8)


# ── Parede ───────────────────────────────────────────────────────────────────
@item('cortina', 2, 0, parede=1)
def _(m):
    m.caixa(8, -1, 8, 48, 1, 40, 'ceu')
    m.caixa(8, -1.6, 8, 48, .5, 10, 'verde')
    m.caixa(31, -2, 8, 2, .6, 40, 'branco')
    for i in range(4):
        for x in (2 + i * 4.5, 44 + i * 4.5):
            m.caixa(x, -4 - i % 2, 4, 4.5, 2, 46, 'tinta' if i % 2 else 'tinta_clara')
    m.caixa(0, -6, 49, 64, 2, 2.5, 'ouro')


@item('tv_parede', 2, 0, parede=1)
def _(m):
    m.caixa(3, -3, 14, 58, 3, 35, 'preto')
    m.caixa(5, -4, 16, 54, 1, 31, 'tela')


@item('neon_raio', 1, 0, parede=1)
def _(m):
    m.add([(19, -2, 49), (8, -2, 31), (15, -2, 31)], [(0, 1, 2)], 'luz')
    m.add([(15, -2, 34), (24, -2, 34), (12, -2, 15)], [(0, 2, 1)], 'luz')
    m.caixa(13, -2, 30, 6, .1, 5, 'luz')


@item('neon_coracao', 1, 0, parede=1)
def _(m):
    for i in range(44):
        t = 2 * math.pi * i / 44
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        m.caixa(15 + x * .7, -2, 32 + z * .75, 2.2, 1, 2.2, 'neon')


@item('mapa', 3, 0, parede=1)
def _(m):
    m.caixa(4, -2, 12, 88, 2, 38, 'madeira_esc')
    m.caixa(6, -3, 14, 84, 1, 34, 'ceu')
    for x, z, rx, rz in ((22, 38, 10, 6), (28, 33, 5, 4), (32, 23, 5, 7), (35, 45, 4, 2), (51, 39, 5, 4), (52, 28, 6, 8),
                         (66, 39, 12, 6), (62, 33, 5, 4), (72, 30, 4, 3), (79, 20, 5, 3)):
        m.bola(x, -3.5, z, rx, .5, rz, 'verde', 12)
    m.caixa(33, -4.6, 24, 2, .5, 2, 'vermelho')


@item('vinis', 2, 0, parede=1)
def _(m):
    for x, z, c in ((13, 38, 'vermelho'), (33, 34, 'ouro'), (52, 39, 'ciano'), (20, 19, 'neon'), (45, 18, 'verde')):
        m.bola(x, -1, z, 8, .6, 8, 'preto', 20)
        m.bola(x, -2, z, 3, .5, 3, c, 12)


@item('fotos', 3, 0, parede=1)
def _(m):
    for i in range(24):
        z = 42 - 6 * math.sin(i / 23 * math.pi)
        m.caixa(i * 4, -1, z, 4.2, .4, 1, 'madeira_esc')
    for i, c in enumerate(('ceu', 'rosa', 'verde', 'ouro', 'ciano', 'laranja')):
        z = 26 - 6 * math.sin((i * 15 + 10) / 92 * math.pi) + (i % 2)
        m.caixa(5 + i * 15, -2, z, 11, .6, 14, 'branco')
        m.caixa(6.5 + i * 15, -2.6, z + 4, 8, .5, 8.5, c)
        m.caixa(9.5 + i * 15, -3, z + 12.5, 2, .5, 4, 'madeira')


@item('ar', 2, 0, parede=1)
def _(m):
    m.caixa(5, -7, 34, 54, 7, 16, 'branco')
    m.caixa(8, -7.5, 36, 48, .6, 3, 'cinza')
    m.caixa(50, -7.6, 45, 4, .5, 2, 'verde')


@item('katana', 2, 0, parede=1)
def _(m):
    for x in (14, 47):
        m.caixa(x, -3, 22, 3, 3, 18, 'madeira_esc')
    for z, c in ((35, 'tinta'), (25, 'preto')):
        m.caixa(18, -5, z, 41, 2, 3.4, c)
        m.caixa(16, -6, z - 1, 2, 3, 5.4, 'ouro')
        m.caixa(4, -5, z, 12, 2, 3.4, 'vermelho')


@item('escudo', 1, 0, parede=1)
def _(m):
    m.add([(5, -1, 46), (5, -1, 28), (16, -1, 16), (27, -1, 28), (27, -1, 46)], [(0, 1, 2, 3, 4)], 'ouro')
    m.add([(7, -2, 44), (7, -2, 29), (16, -2, 19), (25, -2, 29), (25, -2, 44)], [(0, 1, 2, 3, 4)], 'tinta')
    m.caixa(13.5, -3, 21, 5, .6, 23, 'branco')
    m.bola(16, -4, 36, 5, .6, 5, 'ouro', 14)
