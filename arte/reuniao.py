# Sala de reuniões: a mesa comprida e o quadro branco. Importado por render.py.
from moveis import T, item


@item('mesa_reuniao', 6, 2)
def _(m):
    w = 6 * T
    for x in (26, w - 50):
        m.caixa(x, 18, 0, 24, 28, 17, 'preto')
    # Tampo inteiriço de pontas arredondadas
    m.caixa(12, 3, 17, w - 24, 58, 4, 'madeira_esc', 'madeira')
    m.caixa(3, 12, 17, 9, 40, 4, 'madeira_esc', 'madeira')
    m.caixa(w - 12, 12, 17, 9, 40, 4, 'madeira_esc', 'madeira')
    m.caixa(18, 28, 21, w - 36, 8, .4, 'madeira_esc')
    # Telefone de conferência no meio
    m.cil(w / 2, 32, 21.4, 7, 2, 'preto', n=6)
    m.cil(w / 2, 32, 23.4, 2, .6, 'verde')
    for x in (16, 80, 144):  # notebooks de quem senta embaixo
        m.caixa(x + 5, 8, 21, 22, 11, 1.2, 'metal', 'cinza')
        m.caixa(x + 5, 19, 21, 22, 1.5, 12, 'preto')
        m.caixa(x + 7, 18.6, 23, 18, .5, 9, 'tela')
    for x in (30, 94, 158):  # papéis e canecas de quem senta em cima
        m.caixa(x - 8, 44, 21, 13, 11, .4, 'branco')
        for i in range(3):
            m.caixa(x - 6, 47 + i * 2.6, 21.4, 9, .8, .1, 'cinza')
        m.cil(x + 13, 48, 21, 2.8, 5, 'vermelho', 'cafe', n=12)


@item('quadro_branco', 3, 0, parede=1)
def _(m):
    m.caixa(5, -2, 13, 86, 2, 38, 'metal')
    m.caixa(8, -2.6, 16, 80, .8, 32, 'branco')
    for i, (h, c) in enumerate(((8, 'azul'), (14, 'azul'), (11, 'azul'), (20, 'verde'))):
        m.caixa(14 + i * 8, -3.2, 20, 5, .6, h, c)
    m.caixa(12, -3.2, 18.5, 34, .6, 1.2, 'preto')
    for i, (lw, c) in enumerate(((26, 'vermelho'), (20, 'preto'), (24, 'preto'), (14, 'preto'))):
        m.caixa(54, -3.2, 40 - i * 6, lw, .6, 1.6, c)
    m.caixa(30, -5, 11.5, 36, 4, 1.5, 'cinza')
    for x, c in ((36, 'vermelho'), (44, 'azul'), (52, 'preto')):
        m.caixa(x, -5, 13, 6, 1.4, 1.4, c)
