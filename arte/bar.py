# O bar dos fundos do quintal: balcão, prateleira, jukebox, e o que se pede nele.
# Importado por render.py; os sprites entram na mesma folha dos móveis.
from moveis import T, item
from pets import mao

GARRAFAS = ('verde', 'cafe', 'ouro', 'vermelho', 'ciano', 'roxo', 'laranja', 'branco')


def garrafa(m, x, y, z, cor, h=9):
    m.cil(x, y, z, 2.2, h, cor, n=10)
    m.cil(x, y, z + h, 1, 4, cor, n=8)


@item('balcao_bar', 6, 1)
def _(m):
    w = 6 * T
    m.caixa(1, 7, 0, w - 2, 21, 22, 'madeira_esc')
    m.caixa(1, 5, 0, w - 2, 2, 3, 'ouro')  # apoio do pé
    for i in range(6):
        m.caixa(5 + i * T, 6, 5, 22, 1, 14, 'madeira')
    m.caixa(-1, 3, 22, w + 2, 27, 3, 'madeira', 'caramelo')
    # Chopeira de três torneiras
    m.caixa(82, 15, 25, 28, 7, 3, 'metal')
    m.caixa(85, 17, 28, 22, 4, 12, 'ouro')
    for i, c in enumerate(('vermelho', 'verde', 'azul')):
        m.caixa(87 + i * 7, 14, 34, 2, 3, 2, 'metal')
        m.caixa(87 + i * 7, 14, 36, 2, 2, 6, c)
    for x in (24, 34):
        m.cil(x, 13, 25, 3, 7, 'ouro', 'branco', n=12)
    garrafa(m, 150, 20, 25, 'verde')
    garrafa(m, 157, 18, 25, 'vermelho')
    m.cil(172, 14, 25, 5, 3, 'branco', 'ouro', n=14)  # amendoim


@item('prateleira_bar', 5, 0, parede=1)
def _(m):
    w = 5 * T
    m.caixa(3, -3, 10, w - 6, 3, 46, 'madeira_esc')
    for z in (12, 33):
        m.caixa(3, -9, z, w - 6, 9, 3, 'madeira')
        m.caixa(5, -9.5, z + 1, w - 10, .6, 1, 'luz')
        for i in range(18):
            garrafa(m, 10 + i * 8.2, -5, z + 3, GARRAFAS[(i * 5 + z) % 8], 8 + (i * 7 + z) % 4)
    m.caixa(1, -10, 55, w - 2, 10, 3, 'madeira')


@item('neon_bar', 3, 0, parede=1)
def _(m):
    letras = {'B': '110101110101110', 'A': '010101111101101', 'R': '110101110101101'}
    m.caixa(6, -1, 15, 84, 1, 36, 'preto')
    x = 14
    for ch in 'BAR':
        for i, b in enumerate(letras[ch]):
            if b == '1':
                m.caixa(x + (i % 3) * 5, -2.5, 41 - (i // 3) * 5, 5, 1.5, 5, 'neon')
        x += 20
    # Caneca de chope acesa
    m.caixa(74, -2.5, 21, 9, 1.5, 17, 'luz')
    m.caixa(73, -2.5, 38, 11, 1.5, 4, 'espuma')
    for x, z, ww, h in ((83, 34, 4, 2), (85, 25, 2, 11), (83, 25, 4, 2)):
        m.caixa(x, -2.5, z, ww, 1.5, h, 'luz')


@item('jukebox', 1, 1)
def _(m):
    cima = lambda x, y, z: z > 0  # noqa: E731
    m.caixa(2, 8, 0, 28, 20, 33, 'vermelho')
    m.bola(16, 18, 33, 14, 10, 17, 'vermelho', 24, corte=cima)
    m.caixa(1, 7, 0, 30, 22, 3, 'ouro')
    m.bola(16, 8, 33, 13, .8, 15.5, 'luz', 24, corte=cima)
    m.bola(16, 7.4, 33, 10, .8, 12, 'roxo', 24, corte=cima)
    m.bola(16, 6.8, 39, 4.5, .5, 4.5, 'preto', 16)
    m.bola(16, 6.4, 39, 1.6, .5, 1.6, 'ouro', 10)
    for x in (3, 26):
        m.caixa(x, 7, 4, 3, 1, 29, 'neon')
    m.caixa(7, 7, 21, 18, 1, 12, 'tela')
    m.caixa(7, 6.5, 18.5, 18, 1.5, 1.5, 'metal')
    m.caixa(7, 7, 4, 18, 1, 13, 'madeira_esc')
    for i in range(5):
        m.caixa(8 + i * 3.6, 6.5, 5, 1.4, 1, 11, 'ouro')


@item('barril', 1, 1)
def _(m):
    m.cil(16, 16, 0, 9, 13, 'madeira', r2=12)
    m.cil(16, 16, 13, 12, 13, 'madeira', 'madeira_esc', r2=9)
    for z in (4, 20):
        m.cil(16, 16, z, 11.4, 2, 'metal')
    m.caixa(14.5, 3, 12, 3, 3, 2, 'ouro')


@item('pista', 3, 3, semsombra=1)
def _(m):
    m.caixa(1, 1, 0, 94, 94, .2, 'preto')
    cores = ('roxo', 'ciano', 'rosa', 'azul', 'laranja')
    for y in range(6):
        for x in range(6):
            m.caixa(3 + x * 15, 3 + y * 15, .2, 14, 14, .2, cores[(x * 2 + y * 3) % 5])


# ── O que se pede no balcão ──────────────────────────────────────────────────
@mao('chopp')
def _(m):
    m.cil(16, 16, 0, 3.4, 8, 'ouro', 'branco')
    m.cil(16, 16, 7.5, 3.8, 2.5, 'branco')
    for x, z, w, h in ((19, 6, 3, 1.4), (21, 2, 1.4, 5), (19, 1.6, 3, 1.4)):
        m.caixa(x, 15, z, w, 1.6, h, 'metal')


@mao('caipirinha')
def _(m):
    m.cil(16, 16, 0, 3.6, 7, 'espuma', 'verde')
    m.cil(16, 16, 1.5, 3.8, 3, 'verde')
    m.bola(19.6, 15, 7.6, 2.4, 1, 2.4, 'folha', 10)
    m.cil(14.6, 16, 6, .7, 6, 'vermelho')


@mao('cachaca')
def _(m):
    m.cil(16, 16, 0, 2, 5, 'espuma', 'luz', r2=2.8)


@mao('vinho')
def _(m):
    m.cil(16, 16, 0, 2.8, 1, 'metal')
    m.cil(16, 16, 1, .8, 4, 'metal')
    m.bola(16, 16, 8, 3.4, 3.2, 3.6, 'vinho', 12)
    m.cil(16, 16, 10, 2.8, 1.4, 'espuma')


@mao('coxinha')
def _(m):
    m.bola(16, 16, 3.6, 4.4, 4, 3.8, 'caramelo', 14)
    m.cil(16, 16, 5.6, 2.8, 5.4, 'caramelo', r2=.4)


@mao('batata')
def _(m):
    m.cil(16, 16, 0, 2.6, 6, 'vermelho', r2=3.8)
    for i, x in enumerate((12.6, 14.4, 16.2, 18)):
        m.caixa(x, 14 + i % 2 * 2, 5, 1.5, 1.5, 5 + (i * 3) % 4, 'ouro')


@mao('espetinho')
def _(m):
    m.caixa(15.4, 15.6, 0, 1.2, 1, 15, 'palha')
    for i in range(3):
        m.caixa(12.8, 14, 4 + i * 3.4, 6.4, 4, 2.8, 'carne' if i != 1 else 'ouro')
