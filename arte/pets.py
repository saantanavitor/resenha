# Pets que seguem o dono (4 direções, 2 passos) e o que sai da geladeira. A lista de pets está
# em Casa.AVATAR.pet e a de comidas em Casa.COMIDAS (app/renderer/casa.js).
from moveis import item


def patas(m, f, xs, ys, r, h, cor):
    for i, x in enumerate(xs):
        for j, y in enumerate(ys):
            passo = 1.6 if f and (i + j) % 2 == f % 2 else 0
            m.cil(x, y, passo, r, h, cor, n=8)


def olhos(m, y, z, dx, cor='preto'):
    for lado in (-1, 1):
        m.caixa(16 + lado * dx - .9, y, z, 1.8, 1.2, 2, cor)


def cachorro(m, f):
    patas(m, f, (12, 20), (12, 22), 1.9, 6, 'tinta')
    m.bola(16, 17, 8.5, 5.8, 8, 4.8, 'tinta', 16)
    m.bola(16, 9, 14, 5.6, 5, 5, 'tinta', 16)
    m.bola(16, 4.5, 12.2, 2.8, 2.6, 2.2, 'tinta_clara', 10)
    m.caixa(15, 1.6, 12.8, 2, 1.2, 1.6, 'preto')
    olhos(m, 4, 15, 3)
    for lado in (-1, 1):
        m.bola(16 + lado * 5.4, 9.5, 14, 1.5, 2.4, 4, 'madeira_esc', 8)
    m.cil(16, 11.5, 9.6, 4.6, 1.6, 'vermelho')
    for i in range(4):
        m.bola(16 + (f * 2 - 1) * i * .6, 24 + i, 11 + i * 1.6, 1.4, 1.4, 1.6, 'tinta', 8)


def gato(m, f):
    patas(m, f, (13, 19), (12, 21), 1.5, 5, 'tinta')
    m.bola(16, 17, 7.5, 4.6, 7.4, 4, 'tinta', 16)
    m.bola(16, 9, 12.5, 5.2, 4.6, 4.6, 'tinta', 16)
    m.bola(16, 4.8, 11, 2, 1, 1.4, 'tinta_clara', 8)
    olhos(m, 4, 12.6, 2.5, 'ouro')
    for x in (12.4, 19.6):
        m.cil(x, 9, 15.5, 2, 4.2, 'tinta', r2=.2, n=4)
    for i in range(7):
        m.bola(16 + (f * 2 - 1) * (i / 3) ** 2 * .7, 24 + i * .3, 9 + i * 1.9, 1.2, 1.2, 1.6, 'tinta', 8)


def coelho(m, f):
    z = 2 if f else 0
    patas(m, 0, (12.5, 19.5), (12, 20), 1.9, 4, 'tinta')
    m.bola(16, 17, 6.5 + z, 5.4, 6.4, 5, 'tinta', 16)
    m.bola(16, 10, 12 + z, 4.8, 4.4, 4.4, 'tinta', 16)
    m.bola(16, 6, 10.6 + z, 1.4, .9, 1, 'rosa', 8)
    olhos(m, 5, 12.6 + z, 2.4)
    for x in (13.4, 18.6):
        m.bola(x, 11, 20 + z, 1.5, 1.2, 5.5, 'tinta', 8)
        m.bola(x, 10, 20 + z, .8, .6, 4, 'rosa', 8)
    m.bola(16, 24, 7 + z, 2.4, 2.2, 2.4, 'branco', 8)


def capivara(m, f):
    patas(m, f, (11.5, 20.5), (11, 23), 2.1, 6, 'madeira_esc')
    m.bola(16, 17, 10, 7.4, 10, 6.6, 'tinta', 18)
    m.caixa(11.6, 2, 11.5, 8.8, 9, 8, 'tinta')
    m.caixa(12.2, 1.2, 11.5, 7.6, 1.2, 4.4, 'madeira_esc')
    m.caixa(13.3, .6, 14, 1.4, 1, 1.2, 'preto')
    m.caixa(17.3, .6, 14, 1.4, 1, 1.2, 'preto')
    olhos(m, 1.3, 17, 3.1)
    for x in (11.8, 20.2):
        m.bola(x, 9.5, 20, 1.4, 1.2, 1.6, 'madeira_esc', 8)


def pato(m, f):
    for lado in (-1, 1):
        passo = 1.6 if f and lado > 0 else 0
        m.caixa(16 + lado * 2.6 - 1.4, 13, passo, 2.8, 4, 1, 'laranja')
        m.caixa(16 + lado * 2.6 - .6, 16, passo, 1.2, 1.2, 4, 'laranja')
    m.bola(16, 17, 7.5, 5.6, 7.4, 4.6, 'tinta', 16)
    for lado in (-1, 1):
        m.bola(16 + lado * 5.2, 18, 8, 1.4, 5, 3, 'tinta_clara', 10)
    m.bola(16, 24, 10, 2.2, 2.4, 1.8, 'tinta', 8)
    m.cil(16, 11.5, 9, 2.4, 5, 'tinta')
    m.bola(16, 11, 16, 4, 4, 4, 'tinta', 14)
    m.caixa(13.6, 4.6, 14, 4.8, 3.4, 1.8, 'laranja')
    olhos(m, 6.8, 16.6, 2.2)


def tartaruga(m, f):
    patas(m, f, (10.5, 21.5), (11, 22), 2.2, 4, 'folha')
    m.bola(16, 17, 5, 8, 8.6, 7.4, 'tinta', 18, corte=lambda x, y, z: z > -.15)
    for x, y in ((16, 17), (12, 14), (20, 14), (12, 21), (20, 21)):
        m.bola(x, y, 10 if x == 16 else 8.4, 2, 2, 2.4, 'tinta_clara', 6)
    m.cil(16, 17, 3.2, 8.8, 1.6, 'creme')
    m.bola(16, 6, 8, 3.6, 4, 3.8, 'folha', 12)
    olhos(m, 2, 9, 2)


for fn in (cachorro, gato, coelho, capivara, pato, tartaruga):
    for passo in (0, 1):
        item(f'pet_{fn.__name__}{passo}', 1, 1, giros=4, semsombra=1)(lambda m, fn=fn, passo=passo: fn(m, passo))


def mao(nome):
    return item('mao_' + nome, 1, 1, semsombra=1)


@mao('cerveja')
def _(m):
    m.cil(16, 16, 0, 3, 7, 'verde')
    m.cil(16, 16, 2, 3.2, 3, 'creme')
    m.cil(16, 16, 7, 1.4, 4, 'verde')
    m.cil(16, 16, 11, 1.6, 1, 'ouro')


@mao('refri')
def _(m):
    m.cil(16, 16, 0, 3.2, 8, 'vermelho', 'metal')
    m.caixa(13, 12.6, 3, 6, .6, 2, 'branco')


@mao('agua')
def _(m):
    m.cil(16, 16, 0, 2.8, 8, 'agua')
    m.cil(16, 16, 3, 3, 2.5, 'branco')
    m.cil(16, 16, 8, 1.3, 2.5, 'azul')


@mao('suco')
def _(m):
    m.cil(16, 16, 0, 2.6, 8, 'laranja', 'ouro', r2=3.4)
    m.cil(18, 16, 7, .7, 5, 'rosa')


@mao('energetico')
def _(m):
    m.cil(16, 16, 0, 2.6, 10, 'azul', 'metal')
    m.caixa(13.4, 13, 3, 5, .6, 4, 'ouro')


@mao('cafe')
def _(m):
    m.cil(16, 16, 0, 3.4, 6, 'branco', 'cafe')
    m.caixa(19, 15, 1.5, 2.4, 1.6, 3, 'branco')


@mao('sanduiche')
def _(m):
    m.bola(16, 16, 5, 5.4, 4, 3, 'caramelo', 14, corte=lambda x, y, z: z > 0)
    m.caixa(11, 12.4, 3.6, 10, 7, 1.2, 'folha')
    m.caixa(11, 12.4, 2.4, 10, 7, 1.2, 'carne')
    m.caixa(11, 12.4, 0, 10, 7, 2.4, 'caramelo')


@mao('pizza')
def _(m):
    m.cil(16, 16, 0, 6, 1.4, 'caramelo', 'ouro', n=3)
    m.caixa(11, 13, 0, 2, 7, 2.6, 'madeira')
    for x, y in ((14.6, 14.6), (14.6, 18), (18, 16)):
        m.cil(x, y, 1.4, 1.1, .8, 'vermelho')


@mao('sorvete')
def _(m):
    m.cil(16, 16, 0, .6, 6, 'caramelo', r2=3)
    m.bola(16, 16, 8, 3.4, 3.2, 3.2, 'rosa', 12)
    m.bola(16, 16, 11.4, 1, 1, 1, 'vermelho', 8)


@mao('banana')
def _(m):
    for i in range(7):
        m.bola(11.5 + i * 1.5, 16, 2.5 + ((i - 3) / 1.6) ** 2 * .9, 1.6, 1.6, 1.7, 'ouro', 8)
    m.bola(21.6, 16, 7.6, .9, .9, 1.2, 'madeira_esc', 6)
