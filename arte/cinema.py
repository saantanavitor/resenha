# Cinema: o totem onde se escolhe o filme. Importado por render.py.
from moveis import item


@item('totem_filme', 1, 1)
def _(m):
    m.caixa(6, 9, 0, 20, 14, 3, 'preto')
    m.caixa(12, 13, 3, 8, 6, 15, 'metal')
    m.caixa(3, 11, 17, 26, 6, 34, 'preto')
    m.caixa(5, 10.4, 25, 22, .6, 20, 'neon')
    m.caixa(6.5, 10, 26.5, 19, .4, 17, 'azul')
    for i in range(5):  # triângulo de "play"
        m.caixa(12 + i * 2, 9.6, 29.5 + i * 1.1, 2, .4, 11 - i * 2.2, 'branco')
    m.caixa(5, 10.4, 46.5, 22, .6, 3, 'luz')
    for x, c in ((8, 'vermelho'), (14, 'ouro'), (20, 'verde')):
        m.caixa(x, 10.2, 20, 4, .8, 2.6, c)
