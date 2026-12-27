# Acessórios das pessoas, desenhados pixel a pixel sobre a cabeça e o corpo que vêm do Blender.
# Nesse tamanho (a cabeça tem 20 pixels) um modelo 3D sai solto ou torto; à mão, encaixa.
#
# Cada desenho é (x, y, linhas): o canto na célula de 48 x 64 e uma letra por pixel. São três
# vistas: frente, perfil (olhando para a esquerda; a direita é o espelho) e costas. Sentada, a
# pessoa fica 3 pixels mais baixa.
#
# Três marcas agem sobre o que já está desenhado embaixo, na hora de montar a pessoa (mundo.js):
#   *  sombra: escurece um tom       x  apaga: o cabelo que não cabe no chapéu
#   +  vidro: tinge de azul, sem esconder o olho
import numpy as np

MARCAS = {'*': 2, 'x': 3, '+': 4}
# letra -> (cor que o app troca, tom 0..4)
CHAVE = {
    'E': ('k_extra', 4), 'e': ('k_extra', 3), 'd': ('k_extra', 2), 'D': ('k_extra', 1),
    'H': ('k_cabelo', 4), 'h': ('k_cabelo', 3), 'n': ('k_cabelo', 2),
    'm': ('k_boca', 3), 'o': ('k_olho', 3), 'Q': ('k_pele', 4), 'p': ('k_pele', 3), 'P': ('k_pele', 2),
}
COR = {
    'k': '#2b2733', 'K': '#5b5668', 'l': '#a9def2', 'w': '#f4efe6', 'W': '#cfc7c4', 'i': '#ee85a5',
    'G': '#ffd769', 'g': '#f2b63a', 'q': '#b9782a', 'r': '#d5493f', 'b': '#4a86dd',
    'Y': '#efca86', 'y': '#d9ab63', 'u': '#b07f45',
}


def espelho(linhas):
    return [t[::-1] for t in linhas]


# ── Óculos ───────────────────────────────────────────────────────────────────
OCULOS = {
    'frente': [(14, 28, ['....kkkk....kkkk....',
                         '.kkK+l++KkkK+l++Kkk.',
                         '...Kl+++K..Kl+++K...',
                         '...K++++K..K++++K...',
                         '...K++++K..K++++K...',
                         '....KKKK....KKKK....'])],
    'perfil': [(17, 27, ['.kkk....',
                         'K+l+Kkkk',
                         'Kl++K...',
                         'K+++K...',
                         'K+++K...',
                         '.KKK....'])],
}
ESCUROS = {
    'frente': [(14, 28, ['...kkkkkkkkkkkkkk...',
                         '.kkkklkkkkkkklkkkkk.',
                         '...klkkkk..klkkkk...',
                         '...kkkkkk..kkkkkk...',
                         '....kkkk....kkkk....'])],
    'perfil': [(17, 27, ['kkkkk...',
                         'kklkkkkk',
                         'klkkk...',
                         'kkkkk...',
                         '.kkk....'])],
}

# ── Fone: o arco acompanha a cabeça e as conchas tampam as orelhas ───────────
CONCHA = ['.dek', 'eEek', 'eEek', 'eEek', 'eeek', 'eeek', 'deek', '.ddk']
ARCO = (13, 13, ['.......KKKKKKKK.......',
                 '....kkKKKKKKKKkkkk....',
                 '...kkkkkkkkkkkkkkkk...',
                 '..kkkk**********kkkk..',
                 '..kkk............kkk..',
                 '.kkk..............kkk.',
                 '.kk................kk.',
                 '.kk................kk.',
                 'kkk................kkk',
                 'kk..................kk',
                 'kk..................kk'])
HEADSET = {
    'frente': [ARCO, (11, 24, CONCHA), (33, 24, espelho(CONCHA)), (13, 32, ['k......', '.kk....', '..kkkKK'])],
    'perfil': [(24, 15, ['KK', 'KK', 'kk', 'kk', 'kk', 'kk', 'kk', 'kk', 'kk', 'kk', 'kk']),
               (21, 26, ['..kkk..', '.keeek.', 'keEEeek', 'keEeeek', 'keeeeek', 'keeeedk', '.keddk.', '..kkk..']),
               (17, 32, ['....k', '...k.', 'KKk..'])],
    'costas': [ARCO, (11, 24, CONCHA), (33, 24, espelho(CONCHA))],
}

# ── Barba: costeletas, bigode e queixo ───────────────────────────────────────
BARBA = {
    'frente': [(14, 29, ['.h................h.',
                         '.hh..............hh.',
                         '.hh..............hh.',
                         '.hhh...........hhhh.',
                         '..hhh..hhhhhh..hhh..',
                         '..hhhhhhmmmmhhhhhh..',
                         '...hhHhhhhhhhhhhh...',
                         '....nhhhHhhhhhhn....',
                         '......nnnhhnnn......'])],
    'perfil': [(17, 30, ['.....hh', '.....hh', '....hhh', '.hhhhhh', '.mmhHhh', '.hhhhhn', '..hhnn.'])],
}

# ── Chapéu de palha ──────────────────────────────────────────────────────────
PALHA = ['..........YYYYYYYYYY..........',
         '.........YYYYYYyyyyyy.........',
         '........YYYYYyyyyyyyyu........',
         '........YYYyyyyyyyyyuu........',
         '........YYyyyyyyyyyyuu........',
         '.......YYyyyyyyyyyyyyuu.......',
         '.......YYyyyyyyyyyyyyuu.......',
         '.......EEeeeeeeeeeeeedd.......',
         '.......eeeeeeeeeeeeeedd.......',
         '...YYYYddddddddddddddddYYYY...',
         '.YYYYYYyyyyyyyyyyyyyyyyyyyyyu.',
         'YYYyyyyyyyyyyyyyyyyyyyyyyyyyuu',
         '.uyyyyyyyyyyyyyyyyyyyyyyyyyyu.',
         '...uuuuuuuuuuuuuuuuuuuuuuuu...']
SOMBRA_ABA = (15, 23, ['******************', '.****************.'])
CHAPEU = {
    'frente': [(9, 9, PALHA), SOMBRA_ABA],
    'perfil': [(10, 9, PALHA), (17, 23, ['***************', '***************'])],
    'costas': [(9, 9, PALHA), SOMBRA_ABA],
}

# ── Coroa: aro com o fundo aparecendo entre as pontas ────────────────────────
COROA_F = ['G......GG......G',
           'g..G...GG...G..g',
           'Gg.gg.GggG.gg.gG',
           'GggqggGggGggqggG',
           'GGGGGGGGGGGGGGGG',
           'gggbbggrrggbbggg',
           'gggbbggrrggbbggq',
           'qqggbggrrggbggqq',
           '**qqqqqqqqqqqq**',
           '..************..']
COROA = {
    'frente': [(16, 15, COROA_F)],
    'perfil': [(18, 17, ['G....GG....G',
                         'g.G..GG..G.g',
                         'GggqGggGqggG',
                         'GGGGGGGGGGGG',
                         'ggbbggrrggbb',
                         'ggbbggrrggbq',
                         'qqqqqqqqqqqq',
                         '************'])],
    'costas': [(16, 16, [t.replace('b', 'g').replace('r', 'g') for t in COROA_F])],
}

# ── Cachecol ─────────────────────────────────────────────────────────────────
CACHECOL = {
    'frente': [(14, 34, ['.ee..............ee.',
                         '.Eeee..........eeed.',
                         '.eEeeee......eeeeed.',
                         '.eeEEEEEEEEEEeeeedd.',
                         '..deeeeeeeeeeeeedd..',
                         '...*dddddddeEeed*...',
                         '..........*eEeed....',
                         '..........*eEeed....',
                         '..........*wwwwW....',
                         '..........*eEeed....',
                         '..........*e.e.d....'])],
    'perfil': [(18, 34, ['.....eeeeee',
                         'eEeeeeeeeed',
                         'EEEEEeeeeed',
                         '.eeeeeeeedd',
                         '.eEd*****..',
                         '.eEd.......',
                         '.wwW.......',
                         '.eEd.......',
                         '.e.d.......'])],
    'costas': [(14, 34, ['.ee..............ee.',
                         '.eee............eed.',
                         '.eEeeee......eeeedd.',
                         '.eEEEEEEEEEEeeeeedd.',
                         '..eeeeeeeeeeeeeedd..',
                         '...dddddddddddddd...',
                         '....************....'])],
}

# ── Orelhas de gatinho, presas por uma tiara ─────────────────────────────────
ORELHA = ['..e.....', '..Ee....', '.EEee...', '.Eiiee..', '.Eiiiee.', '.eiiiiee', '.eiiiied', '.eeiiid.', '..eeed*.', '...***..']
TIARA = (21, 17, ['EeeeeE', '******'])
GATINHO = {
    'frente': [TIARA, (14, 12, ORELHA), (26, 12, espelho(ORELHA))],
    'perfil': [(21, 13, ['...e...', '..Eee..', '..Eee..', '.EiEee.', '.EiiEed', '.eiiEed', '.eiieed', '.deeedd', '..****.', '...ed..', '...ed..', '...ed..', '...ed..'])],
    'costas': [TIARA, (14, 12, [t.replace('i', 'e') for t in ORELHA]), (26, 12, espelho([t.replace('i', 'd') for t in ORELHA]))],
}

# ── Mochila ──────────────────────────────────────────────────────────────────
MOCHILA = {
    'frente': [(17, 35, ['.Ee........ed.',
                         'Ee*........*ed',
                         'Ee*........*ed',
                         'Ee*........*ed',
                         'gg*........*gg',
                         'Ee*........*ed',
                         'Ee*........*ed',
                         'Ee*........*ed',
                         '.ee........dd.'])],
    'perfil': [(20, 35, ['...eee..........',
                         '..e....*.EEEEe..',
                         '.e.....*Eeeeeed.',
                         '.e.....*Eeeeeed.',
                         '.e.....*eeeeeed.',
                         '.e.....*dddddddd',
                         '.e.....*eeggedEe',
                         '.e.....*eeeeedee',
                         '..e....*eeeeedee',
                         '...eeee*eeeeedee',
                         '.......*eeeeeddd',
                         '.......*eeeeeed.',
                         '........ddddd...'])],
    'costas': [(16, 35, ['....dd....dd....',
                         '..EEEEEEEEEEEE..',
                         '.EEeeeeeeeeeeed.',
                         '*Eeeeeeeeeeeeed*',
                         '*Eeeeeeeeeeeeed*',
                         '*eeeeeeeeeeeeed*',
                         '*ddddddggdddddd*',
                         '*eeeeeeggeeeeed*',
                         '*eedddddddddded*',
                         '*eedEEEEEEEeded*',
                         '*eedeeeeeeeeded*',
                         '*eedddddddddded*',
                         '*eeeeeeeeeeeeed*',
                         '..dddddddddddd..'])],
}

# ── Boné e touca: entram na camada do cabelo ─────────────────────────────────
COPA = ['.......EEEEEEEE.......',
        '.....EEEEeeeeeeed.....',
        '....EEEeeeeeeeeeed....',
        '...EEEeeeeeeeeeeeed...',
        '..EEEeeeeeeeeeeeeedd..',
        '..EEeeeeeeeeeeeeeedd..',
        '.EEeeeeeeeeeeeeeeeedd.',
        '.EEeeeeeeeeeeeeeeeedd.']
COPA_P = ['......EEEEEe......',
          '....EEEeeeeeed....',
          '...EEeeeeeeeeed...',
          '..EEeeeeeeeeeeed..',
          '.EEeeeeeeeeeeeedd.',
          '.EEeeeeeeeeeeeedd.']
BONE = {
    'frente': [(22, 12, ['.dd.']), (13, 13, COPA + ['.eeeeeeeeeeeeeeeeeddd.',
                                                   '.eddddddddddddddddddd.',
                                                   '.ddEEEEEEEEEEEEEEEEdd.',
                                                   '..EEEeeeeeeeeeeeeeed..',
                                                   '..eeeeeeeeeeeeeeeedd..',
                                                   '...dddddddddddddddd...',
                                                   '....**************....']),
               (22, 16, ['wwww', 'wwwW', 'wwwW', '.WW.'])],
    'perfil': [(24, 14, ['dd']), (16, 15, COPA_P + ['.Eeeeeeeeeeeeeeddd', '.eeeeeeeeeeeeeeddd', '.ddddddddddddddddd']),
               (8, 21, ['....EEEEEEE..', '.EEEeeeeeeee.', 'eeeeeeeeeeeed', '.dddddddddd..', '.........****'])],
    'costas': [(22, 12, ['.dd.']), (13, 13, COPA + ['.eeeeeeehhhhhheeeeddd.',
                                                   '.eeeeeehhhhhhhheeeddd.',
                                                   '.eeeeeehhhhhhhheeeddd.',
                                                   '.dddddddddddddddddddd.',
                                                   '..******************..'])],
}
POMPOM = ['.wwww.', 'wwwwwW', 'wwwwwW', 'wwwwWW', '.WWWW.']
BARRA = ['.EEEEEEEEEEEEEEEEEEEE.', 'EedEedEedEedEedEedEedd', 'eedeedeedeedeedeedeedd', 'eedeedeedeedeedeedeedd', '.dddddddddddddddddddd.', '..******************..']
TOUCA_F = [(13, 13, COPA + BARRA), (21, 9, POMPOM)]
TOUCA = {
    'frente': TOUCA_F, 'costas': TOUCA_F,
    'perfil': [(16, 15, COPA_P + ['.EEEEEEEEEEEEEEEE.', 'EedEedEedEedEedEed', 'eedeedeedeedeedeed', 'eedeedeedeedeedeed', '.dddddddddddddddd.', '..***************.']), (22, 11, POMPOM)],
}

DESENHOS = {'oculos': OCULOS, 'escuros': ESCUROS, 'headset': HEADSET, 'barba': BARBA, 'chapeu': CHAPEU, 'mochila': MOCHILA,
            'coroa': COROA, 'cachecol': CACHECOL, 'gatinho': GATINHO, 'bone': BONE, 'touca': TOUCA}
APAGA_ATE = {'chapeu': 21, 'bone': 21, 'touca': 21}  # acima desta linha o cabelo some: só fica o chapéu
VISTAS = ['frente', 'perfil', 'costas', 'perfil']  # na ordem das direções da folha

# O alto da cabeça, redondo (o do modelo é pontudo): aparece no careca e no moicano.
CUCA = {
    'frente': (15, 16, ['.....ppQQQppp.....', '...pppQQQppppPP...', '..pppQQppppppppPP.'[:17] + '.', '.pppQppppppppppPP.', '.ppppppppppppppPP.', 'ppppppppppppppppPP', 'ppppppppppppppppPP', 'ppppppppppppppppPP', 'ppppppppppppppppPP', 'ppppppppppppppppPP']),
    'perfil': (17, 18, ['..ppQQQpppPP....', '.ppQQQpppppPP...', '.pQQQppppppppP..', 'ppQQppppppppppP.', 'ppppppppppppppP.', 'ppppppppppppppPP', 'ppppppppppppppPP']),
    'costas': (15, 17, ['.....ppQQQppp.....', '...pppQQQppppPP...', '..pppQQppppppppP..', '.pppQppppppppppPP.', '.ppppppppppppppPP.', 'ppppppppppppppppPP', 'ppppppppppppppppPP', 'ppppppppppppppppPP', 'ppppppppppppppppPP']),
}
# Rosto: olhos simétricos de frente e um olho de verdade no perfil (o do modelo fica cortado).
ROSTO = {
    'frente': [(16, 26, ['pppppppppppppppp'] * 3 + ['pppooppppppooppp'] * 2 + ['pppooppppppooppp', 'pmmooppppppoommp', 'ppmmppppppppmmpp'])],
    'perfil': [(17, 25, ['ppppp', 'ppppp', 'ppppp', 'ppoop', 'ppoop', 'ppoop', 'ppoop', 'ppppm', '.pppm'])],
}


def celula(pecas, chaves, apaga=-1):
    """Junta as peças numa célula RGBA de 64 x 48."""
    c = np.zeros((64, 48, 4), np.uint8)
    for x0, y0, linhas in pecas:
        assert len({len(t) for t in linhas}) == 1, linhas
        for y, texto in enumerate(linhas, y0):
            for x, letra in enumerate(texto, x0):
                if letra == '.' or (letra in MARCAS and c[y, x, 3]):
                    continue
                if letra in MARCAS:
                    c[y, x] = (0, 0, MARCAS[letra], 255)
                elif letra in CHAVE:
                    nome, tom = CHAVE[letra]
                    c[y, x] = (10 + chaves.index(nome), tom * 10, 1, 255)
                else:
                    c[y, x] = (*bytes.fromhex(COR[letra][1:]), 255)
    topo = c[:apaga + 1]
    topo[topo[..., 3] == 0] = (0, 0, MARCAS['x'], 255)
    return c


def por_cima(baixo, cima):
    """O mesmo que o app faz ao empilhar, para o que já sai pronto na folha (boné, touca e rosto)."""
    marca = (cima[..., 3] > 0) & (cima[..., 0] == 0) & (cima[..., 2] > 1) & (cima[..., 2] < 5)
    cheio = (cima[..., 3] > 0) & ~marca
    baixo[cheio] = cima[cheio]
    baixo[marca & (cima[..., 2] == 3)] = 0
    s = marca & (cima[..., 2] == 2)
    tem = s & (baixo[..., 3] > 0) & (baixo[..., 2] == 1)
    baixo[tem, 1] = np.maximum(10, baixo[tem, 1].astype(int) - 10)
    baixo[s & (baixo[..., 3] == 0)] = cima[s & (baixo[..., 3] == 0)]  # cai na pele, só dá para saber no app


def aplicar(folha, camadas, poses, chaves):
    """Desenha as camadas de DESENHOS (e o rosto) na folha de pessoas."""
    for nome, vistas in [*DESENHOS.items(), ('corpo', {v: [CUCA[v], *ROSTO.get(v, [])] for v in CUCA})]:
        y = camadas.index(nome) * 64
        for d, vista in enumerate(VISTAS):
            if vista not in vistas:
                continue
            c = celula(vistas[vista], chaves, APAGA_ATE.get(nome, -1))
            if d == 3:
                c = c[:, ::-1]
            for p, pose in enumerate(poses):
                x = (d * len(poses) + p) * 48
                quadro = np.roll(c, 3, 0) if pose == 'senta' else c.copy()
                if pose == 'senta':  # o que deu a volta por cima
                    quadro[:3] = quadro[3] if nome in APAGA_ATE else 0
                alvo = folha[y:y + 64, x:x + 48]
                if nome in ('corpo', 'bone', 'touca'):
                    por_cima(alvo, quadro)
                else:
                    alvo[:] = quadro  # com as marcas, que o app resolve na hora
