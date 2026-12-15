# Peças da mesa gamer (lan house). Cada peça é um sprite separado, para o app combinar e
# pintar cada uma de uma cor: lan_<peça>_f (quem joga está na frente da mesa) e lan_<peça>_c
# (quem joga está atrás, de frente para a câmera). As listas casam com Casa.MESA (casa.js).
from moveis import item


class Lado:
    """Malha com o fundo espelhado quando a mesa é vista por trás."""
    def __init__(self, m, costas):
        self.m, self.costas = m, costas

    def caixa(self, x, y, z, w, d, h, *mat):
        self.m.caixa(x, 32 - y - d if self.costas else y, z, w, d, h, *mat)

    def cil(self, x, y, z, r, h, *mat, **k):
        self.m.cil(x, 32 - y if self.costas else y, z, r, h, *mat, **k)

    def bola(self, x, y, z, rx, ry, rz, mat):
        self.m.bola(x, 32 - y if self.costas else y, z, rx, ry, rz, mat)


def peca(nome, **extra):
    def deco(fn):
        for costas in (False, True):
            item(f'lan_{nome}_{"c" if costas else "f"}', 2, 1, **extra)(lambda m: fn(Lado(m, costas)))
        return fn
    return deco


SOLTA = dict(semsombra=1)
LUZ = dict(plano=1)  # sem contorno: são só as luzes


# ── Mesas ────────────────────────────────────────────────────────────────────
@peca('tampo0')
def _(m):  # simples
    for x in (2, 58):
        for y in (4, 25):
            m.caixa(x, y, 0, 4, 4, 17, 'tinta')
    m.caixa(0, 2, 17, 64, 29, 3, 'tinta')


@peca('tampo1')
def _(m):  # com gavetas
    m.caixa(2, 4, 0, 4, 25, 17, 'tinta')
    m.caixa(40, 4, 0, 22, 25, 17, 'tinta')
    for y in (3.4, 28.8):
        for z in (2, 9):
            m.caixa(42, y, z, 18, .8, 5.5, 'tinta_clara')
            m.caixa(49, y - .4, z + 2, 4, 1.6, 1.5, 'ouro')
    m.caixa(0, 2, 17, 64, 29, 3, 'tinta')


@peca('tampo2')
def _(m):  # gamer: pernas de metal e tampo de carbono com borda colorida
    for x in (6, 52):
        m.caixa(x - 3, 3, 0, 12, 27, 2, 'preto')
        m.caixa(x, 12, 2, 5, 9, 15, 'metal')
    m.caixa(0, 2, 16, 64, 29, 4, 'tinta')
    m.caixa(3, 5, 20, 58, 23, .4, 'preto')


@peca('tampo3')
def _(m):  # vidro
    for x in (1, 59):
        m.caixa(x, 3, 0, 4, 27, 2, 'tinta')
        m.caixa(x, 14, 2, 4, 5, 14, 'tinta')
    m.caixa(0, 2, 16, 64, 29, 2, 'tinta')
    m.caixa(0, 2, 18, 64, 29, 2, 'ciano_claro')


@peca('fita', **LUZ)
def _(m):
    m.caixa(1, 1, 17.5, 62, 1, 1.6, 'tinta_clara')
    m.caixa(1, 31, 17.5, 62, 1, 1.6, 'tinta_clara')


@peca('teclado', **SOLTA)
def _(m):
    m.caixa(2, 4, 20, 31, 9, .5, 'tinta')
    m.caixa(4, 5, 20.5, 18, 6, 1.5, 'preto')
    m.caixa(5, 6, 22, 16, 4, .4, 'branco')
    m.caixa(26, 6, 20.5, 4, 5, 2, 'branco')


# ── Gabinetes (a luz RGB é outra peça) ───────────────────────────────────────
def fan(m, x, z, r, y=None):
    """Ventoinha acesa nas duas faces do gabinete."""
    for yy in (y, 32 - y - .6 if y > 10 else 28.2):
        m.caixa(x - r, yy, z - r, 2 * r, .5, 2 * r, 'tinta_clara')
    for yy in (y - .2, 28.6):
        m.caixa(x - r + 1.5, yy, z - r + 1.5, 2 * r - 3, .5, 2 * r - 3, 'preto')


@peca('gab0', **SOLTA)
def _(m):  # torre
    m.caixa(45, 8, 20, 14, 20, 23, 'tinta')
    m.caixa(47, 7.6, 22, 10, .5, 19, 'preto')
    m.caixa(47, 28, 22, 10, .5, 19, 'preto')


@peca('rgb0', **LUZ)
def _(m):
    for z in (27, 36):
        fan(m, 52, z, 3.5, 7.4)


@peca('gab1', **SOLTA)
def _(m):  # lateral de vidro
    m.caixa(44, 8, 20, 17, 20, 23, 'tinta')
    for y in (7.6, 28):
        m.caixa(45.5, y, 22, 14, .5, 19, 'tela')
        m.caixa(47, y - .2, 28, 11, .9, 3, 'cinza')
        m.caixa(47, y - .2, 35, 5, .9, 4, 'metal')


@peca('rgb1', **LUZ)
def _(m):
    for y in (7.2, 28.4):
        m.caixa(45.5, y, 22, 1.3, .5, 19, 'tinta_clara')
        m.caixa(45.5, y, 22, 14, .5, 1.3, 'tinta_clara')
        m.caixa(47, y, 31.5, 11, .5, 1.2, 'tinta_clara')
        m.caixa(54, y, 35, 4, .5, 4, 'tinta')


@peca('gab2', **SOLTA)
def _(m):  # cubo compacto
    m.caixa(44, 9, 20, 17, 17, 15, 'tinta')
    m.caixa(46, 8.6, 21.5, 13, .5, 12, 'preto')
    m.caixa(46, 26, 21.5, 13, .5, 12, 'preto')


@peca('rgb2', **LUZ)
def _(m):
    fan(m, 52.5, 27.5, 5, 8.4)


@peca('gab3', **SOLTA)
def _(m):  # aquário com watercooler
    m.caixa(44, 7, 20, 18, 22, 2, 'tinta')
    m.caixa(45, 8, 22, 16, 20, 20, 'ciano_claro')
    for y in (7.6, 28):
        m.caixa(46.5, y, 23, 13, .5, 18, 'preto')
        m.caixa(56, y - .3, 23, 1.5, .5, 14, 'agua')
        m.caixa(51, y - .3, 36, 6.5, .5, 1.5, 'agua')
    m.caixa(44, 7, 42, 18, 22, 2, 'tinta')


@peca('rgb3', **LUZ)
def _(m):
    for z in (26, 32, 38):
        fan(m, 50, z, 2.6, 7)


# ── Monitores ("tela" vira o jogo animado no app) ────────────────────────────
def monitor(m, x, w, h=18, pe=True, z=24):
    if pe:
        m.caixa(x + w / 2 - 5, 16, 20, 10, 7, 1.5, 'tinta')
        m.caixa(x + w / 2 - 1.5, 18, 20, 3, 2, 7, 'tinta')
    m.caixa(x, 15, z, w, 3, h, 'tinta')


@peca('mon0', **SOLTA)
def _(m):
    monitor(m, 1, 32)
    m.caixa(3, 14.4, 26, 28, .6, 14, 'tela')


@peca('mon1', **SOLTA)
def _(m):  # dois: o de pé mostra o chat
    monitor(m, 0, 30)
    m.caixa(2, 14.4, 26, 26, .6, 14, 'tela')
    monitor(m, 31, 12, 23, z=22)
    m.caixa(32.5, 14.4, 23.5, 9, .6, 20, 'preto')
    for i, (w, cor) in enumerate(((6, 'ciano'), (4, 'branco'), (7, 'rosa'), (5, 'branco'), (6, 'verde'), (3, 'branco'))):
        m.caixa(33.5, 14.2, 25 + i * 3, w, .4, 1.4, cor)


@peca('mon2', **SOLTA)
def _(m):  # ultrawide
    monitor(m, 0, 43, 17)
    m.caixa(1.5, 14.4, 25.5, 40, .6, 14, 'tela')


@peca('mon3', **SOLTA)
def _(m):  # tubo, de relíquia
    m.caixa(9, 14, 20, 16, 12, 2, 'tinta')
    m.caixa(8, 17, 24, 18, 11, 14, 'tinta')
    m.caixa(4, 13, 22, 26, 6, 20, 'tinta')
    m.caixa(7, 12.4, 26, 20, .6, 13, 'tela')
    m.caixa(24, 12.4, 23.2, 2, .6, 1.5, 'verde')


@peca('logo', **LUZ)
def _(m):  # logo acesa atrás do monitor
    m.caixa(13, 18.4, 30, 7, .6, 7, 'tinta')
    m.caixa(15, 18.8, 32, 3, .6, 3, 'preto')


# ── Enfeites em cima do gabinete ─────────────────────────────────────────────
@peca('enf1', **SOLTA)
def _(m):  # boneco de herói
    m.caixa(49, 16, 43, 7, 5, 1, 'preto')
    m.caixa(50, 17, 44, 5, 3, 5, 'azul')
    m.caixa(48.5, 17.5, 45, 8, 2, 2, 'vermelho')
    m.caixa(50.5, 16.5, 49, 4, 4, 4, 'palha')
    m.caixa(50.5, 16.5, 52, 4, 4.4, 1.6, 'cafe')


@peca('enf2', **SOLTA)
def _(m):  # plantinha
    m.cil(52.5, 18, 43, 3, 4, 'barro', r2=3.8)
    m.bola(52.5, 18, 50, 4.5, 4, 4.5, 'folha')
    m.bola(49.5, 17, 49, 2.5, 2.5, 3, 'verde')


@peca('enf3', **SOLTA)
def _(m):  # troféu
    m.caixa(49.5, 15.5, 43, 6, 5, 2, 'preto')
    m.caixa(51.5, 17, 45, 2, 2, 3, 'ouro')
    m.cil(52.5, 18, 48, 2, 5, 'ouro', r2=4)
    for x in (47, 56):
        m.caixa(x, 17.5, 49, 1.5, 1.5, 3, 'ouro')


@peca('enf4', **SOLTA)
def _(m):  # pato de borracha
    m.bola(53, 18, 46, 5, 4, 3.4, 'ouro')
    m.bola(50, 17, 51, 3, 3, 3, 'ouro')
    m.caixa(45.6, 16, 50, 2.4, 2.6, 1.4, 'laranja')
    m.caixa(49, 14, 51.4, 1.4, .8, 1.4, 'preto')


@peca('enf5', **SOLTA)
def _(m):  # gato preto sentado
    m.bola(52.5, 18, 47, 4, 4, 4.5, 'preto')
    m.bola(52.5, 16.5, 53, 3.4, 3.2, 3, 'preto')
    for x in (49.5, 54):
        m.caixa(x, 16, 55, 1.8, 1.8, 2.6, 'preto')
    for x in (50.4, 53.4):
        m.caixa(x, 12.8, 53, 1.3, .6, 1.3, 'ouro')


# ── Cadeiras que só existem na lan house ─────────────────────────────────────
@item('escritorio', 1, 1, 4)
def _(m):
    m.cil(16, 15, 0, 9, 2, 'metal', n=5)
    m.cil(16, 15, 2, 2, 8, 'preto')
    m.caixa(7, 7, 10, 18, 16, 3, 'tinta')
    m.caixa(14, 22, 12, 4, 2, 8, 'preto')
    m.caixa(8, 21, 19, 16, 3, 13, 'tinta')
    m.caixa(10, 20.5, 21, 12, .6, 9, 'preto')


@item('trono', 1, 1, 4)
def _(m):
    m.caixa(5, 6, 0, 22, 20, 11, 'ouro')
    m.caixa(7, 5.5, 11, 18, 17, 3, 'tinta')
    m.caixa(5, 22, 11, 22, 4, 29, 'ouro')
    for y in (21.4, 26):
        m.caixa(8, y, 15, 16, .6, 22, 'tinta')
    for x in (4, 24):
        m.caixa(x, 7, 11, 4, 16, 7, 'ouro')
    for x in (4, 14, 24):
        m.caixa(x, 22, 40, 4, 4, 4, 'ouro')
        m.caixa(x + 1, 21.5, 41, 2, 5, 2, 'vermelho')
