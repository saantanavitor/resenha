# Personagens do Resenha. Cada camada (corpo, cabelo, acessório) é uma linha da folha, com
# 4 direções x 5 poses. O corpo entra junto em todas para esconder o que ficaria atrás dele;
# o pixelizar.py guarda só os pixels da camada, e o app monta e pinta o avatar na hora.
# Materiais "k_*" são as cores que cada pessoa escolhe.
import math
from moveis import Malha

POSES = ['parado', 'anda1', 'anda2', 'senta', 'acena']
CABELOS = ['careca', 'curto', 'topete', 'longo', 'cacheado', 'coque', 'moicano', 'bone', 'touca', 'tranca']
ACESSORIOS = ['oculos', 'escuros', 'headset', 'barba', 'chapeu', 'mochila']
CAMADAS = ['corpo'] + CABELOS[1:] + ACESSORIOS
CEL_W, CEL_H, PE = 48, 64, 12  # célula e altura do pé dentro dela


# Na vista inclinada, o que está na frente do rosto (y negativo) desce na tela; por isso
# olhos, franja, óculos e abas ficam mais altos do que num modelo comum.
def corpo(m, pose, d=0):
    sentado = pose == 'senta'
    z = -3 if sentado else 0
    passo = {'anda1': 3, 'anda2': -3}.get(pose, 0)
    for lado in (-1, 1):
        p = passo * lado
        x = lado * 3 - 2
        sobe = 1.5 if p > 0 else 0
        if sentado:
            m.caixa(x, -7, 4, 4, 9, 4, 'k_calca')
            m.caixa(x, -8, 1, 4, 3, 5, 'k_sapato')
        else:
            m.caixa(x, -2 + p, 2 + sobe, 4, 4, 7, 'k_calca')
            m.caixa(x, -3 + p, sobe, 4, 5, 2.5, 'k_sapato')
        bx = lado * 7.5 - 1.5
        if pose == 'acena' and lado == 1:
            m.caixa(bx + 1, -1.5, 15, 3, 3, 8, 'k_blusa')
            m.caixa(bx + 1.5, -1.5, 23, 3, 3, 4, 'k_pele')
        else:
            q = -p * .8 - (2 if sentado else 0)
            m.caixa(bx, -1.5 + q, 12 + z, 3, 3, 6, 'k_blusa')
            m.caixa(bx, -1.5 + q, 8.5 + z, 3, 3, 3.5, 'k_pele')
    m.caixa(-6, -4, 8 + z, 12, 8, 9, 'k_blusa')
    m.caixa(-6, -4.2, 8 + z, 12, 8.4, 1.5, 'k_calca')
    # Cabeça
    m.bola(0, 0, 25 + z, 9.5, 7.5, 6.5, 'k_pele', 28)
    for lado in (-1, 1):
        m.bola(lado * 9.3, 0, 25.5 + z, 1.6, 1.6, 2, 'k_pele', 8)
        if d == 2 or (d == 1 and lado < 0) or (d == 3 and lado > 0):
            continue  # de costas, ou o olho do outro lado do perfil
        m.caixa(lado * 3.5 - 1, -7, 26.5 + z, 2, 2.2, 3, 'k_olho')
        m.caixa(lado * 5.5 - 1.2, -6.6, 24.6 + z, 2.4, 1.5, 1.2, 'k_boca')


def testa(c0):
    """Recorte de cabelo/chapéu: cobre a cabeça e sobe na frente para mostrar o rosto."""
    return lambda x, y, c: c > c0 + .7 * max(0, -y) or (y > .05 and c > -.6) or (abs(x) > .88 and c > -.2)


def cabelo(m, tipo, pose, d=0):
    z = 25 + (-3 if pose == 'senta' else 0)
    k = 'k_cabelo'
    if tipo in ('curto', 'topete', 'longo', 'coque', 'tranca'):
        m.bola(0, .6, z + .6, 10.4, 8.4, 7.4, k, 32, testa(.35))
        if d != 2:
            m.bola(-4, -5, z + 6, 4.5, 2.5, 2, k, 12)
            m.bola(3.5, -5, z + 6.6, 4.5, 2.5, 2, k, 12)
    if tipo == 'topete':
        m.bola(1, -2, z + 8, 7, 4, 4, k, 14)
        m.bola(4, -3, z + 10.5, 4, 3, 3, k, 10)
    if tipo == 'longo':
        m.caixa(-10, -1, z - 12, 4, 6, 16, k)
        m.caixa(6, -1, z - 12, 4, 6, 16, k)
        m.caixa(-8, 3, z - 13, 16, 4, 16, k)
    if tipo == 'coque':
        m.bola(0, 2, z + 9, 4.8, 4, 4.5, k, 14)
    if tipo == 'tranca':
        for i in range(4):
            m.bola(0, 8, z - 3 - i * 4, 3 - i * .3, 2.5, 2.6, k, 10)
        for x in (-9, 9):
            for i in range(3):
                m.bola(x, -2, z - 3 - i * 3.5, 2.2, 2, 2.2, k, 8)
    if tipo == 'cacheado':
        m.bola(0, 1.5, z + 2, 12, 9, 9, k, 24, testa(.3))
        for i in range(9):
            a = math.pi * i / 8
            m.bola(math.cos(a) * 11, 0, z + math.sin(a) * 10, 3.4, 3, 3.4, k, 10)
        for i in range(5):
            m.bola(-7 + i * 3.5, -4, z + 6.5 + (i % 2), 2.5, 2, 2.5, k, 8)
    if tipo == 'moicano':
        for i in range(6):
            m.bola(0, -4 + i * 2, z + 5.5 + 2 * math.sin((i + 1) / 7 * math.pi), 2.6, 2.2, 4, k, 10)
    if tipo in ('bone', 'touca'):
        m.bola(0, .6, z + .5, 10.2, 8.2, 7.2, k, 28,
               lambda x, y, c: (y > .05 and -.55 < c < .4) or (abs(x) > .86 and -.2 < c < .4))
    if tipo == 'bone':
        m.bola(0, .6, z + 1.2, 10.6, 8.6, 7.8, 'k_extra', 28, lambda x, y, c: c > .15 + .7 * max(0, -y))
        if d % 2:
            m.caixa(-2.5, -12.5, z + 7, 5, 7, 1.6, 'k_extra')
        elif d == 0:
            m.caixa(-7.5, -10.5, z + 8.6, 15, 6, 1.6, 'k_extra')
    if tipo == 'touca':
        m.bola(0, .6, z + 1.2, 10.6, 8.6, 8.6, 'k_extra', 28, lambda x, y, c: c > .2 + .7 * max(0, -y))
        m.bola(0, 1, z + 11, 3.2, 3, 3.2, 'branco', 12)
        for i in range(9):  # barra dobrada, na altura da testa
            a = math.pi * (1 + i / 8)
            m.bola(math.cos(a) * 10, math.sin(a) * 5, z + 3 - math.sin(a) * 3.5, 2.6, 2, 2, 'k_extra', 8)


def acessorio(m, tipo, pose, d=0):
    desce = -3 if pose == 'senta' else 0
    z = 25 + desce
    if d == 2 and tipo in ('oculos', 'escuros', 'barba'):
        return
    if tipo == 'oculos':
        for x in (-6, 1.2):
            m.caixa(x, -8.2, z + .8, 5, .5, 5.5, 'preto')
            m.caixa(x + 1, -8.6, z + 1.9, 3, .5, 3.4, 'ceu')
        m.caixa(-1, -8.2, z + 4, 2.4, .5, 1, 'preto')
    if tipo == 'escuros':
        for x in (-6.5, .8):
            m.caixa(x, -8.4, z + 1.4, 5.7, .6, 4.6, 'preto')
        m.caixa(-1, -8.4, z + 4.4, 2, .6, 1.4, 'preto')
        m.caixa(-5, -9, z + 4.4, 2, .5, 1, 'ceu')
    if tipo == 'headset':
        for i in range(13):
            a = math.pi * i / 12
            m.bola(math.cos(a) * 10.5, 0, z + 1 + math.sin(a) * 10.5, 1.6, 1.8, 1.6, 'preto', 8)
        for x in (-10.5, 10.5):
            m.bola(x, 0, z + 1, 2.6, 3.2, 4, 'k_extra', 12)
        if d != 2:
            m.caixa(-9, -8.6, z, 5.5, 1.2, 1.2, 'preto')
    if tipo == 'barba':
        m.bola(0, -.5, z - .5, 9.8, 7.8, 7, 'k_cabelo', 28, lambda x, y, c: c < .05 and y < .25)
        m.caixa(-1.5, -8.6, z - .6, 3, .5, 1, 'k_boca')
    if tipo == 'chapeu':
        m.cil(0, 2, z + 8, 12.5, 1.2, 'palha', n=28)
        m.cil(0, 2, z + 9, 8, 6, 'palha', r2=6.5)
        m.cil(0, 2, z + 9.2, 8.3, 2, 'k_extra', 'palha')
    if tipo == 'mochila':
        m.caixa(-5.5, 4, 8 + desce, 11, 5, 11, 'k_extra')
        m.caixa(-3.5, 9, 9 + desce, 7, 1.5, 5, 'k_extra')
        for x in (-5.5, 3.5):
            m.caixa(x, -4.6, 10 + desce, 2, 1, 7.4, 'k_extra')


def folha():
    tudo = Malha()
    for linha, cam in enumerate(CAMADAS):
        for d in range(4):
            for p, pose in enumerate(POSES):
                m = Malha()
                corpo(m, pose, d)
                if cam in CABELOS:
                    cabelo(m, cam, pose, d)
                if cam in ACESSORIOS:
                    acessorio(m, cam, pose, d)
                if d % 2:  # de perfil, a largura vira profundidade e desceria demais na tela
                    # e o que sai na frente do rosto (aba, franja, óculos) desce para a altura dos olhos.
                    m.v = [(x * .55, y, z + min(0, y + 3) * .6) if z > 18 else (x * .55, y * 1.25, z) for x, y, z in m.v]
                for _ in range(d):  # 0 baixo, 1 esquerda, 2 cima, 3 direita
                    m.v = [(y, -x, z) for x, y, z in m.v]
                tudo.juntar(m, (d * len(POSES) + p) * CEL_W + CEL_W / 2, (len(CAMADAS) - 1 - linha) * CEL_H + PE)
    return tudo, 4 * len(POSES) * CEL_W, len(CAMADAS) * CEL_H
