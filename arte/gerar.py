# Gera os sprites do Resenha: renderiza no Blender e transforma em pixel art.
#
#   python arte/gerar.py            (precisa do Blender e de: pip install pillow numpy)
#
# Saída: app/renderer/sprites.js (imagens embutidas; canvas não lê pixels de file://).
# Os arquivos intermediários e as cenas .blend ficam em arte/saida/ (fora do git).
import base64
import colorsys
import glob
import io
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image

import acessorios

AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, 'saida')
DESTINO = os.path.join(AQUI, '..', 'app', 'renderer', 'sprites.js')

PALETA = {
    'madeira': '#b9763f', 'madeira_esc': '#7d4a2c', 'branco': '#efe9df', 'creme': '#ecd9b0', 'cinza': '#9c9aa6',
    'pedra': '#b9b2ab', 'pedra_b': '#a39c98', 'metal': '#a9b4c4', 'preto': '#37323f', 'ouro': '#f2bb3f',
    'vermelho': '#d5493f', 'azul': '#3f73c4', 'verde': '#4c9e54', 'roxo': '#8a56b8', 'laranja': '#e98538', 'ciano': '#43bcc9',
    'ciano_claro': '#a8dcdc', 'rosa': '#ee85a5', 'folha': '#4fa04a', 'barro': '#c96a40', 'terra': '#5b3b2d', 'cafe': '#5a3426',
    'ceu': '#92d4ef', 'agua': '#47b3dd', 'espuma': '#c9f1fa', 'azulejo_azul': '#8fd6ea', 'luz': '#ffe08a', 'neon': '#ff5fa8',
    'tela': '#27324e', 'palha': '#d9ab63', 'carne': '#9c4632', 'brasa': '#ff7a33', 'feltro': '#2f8a5f', 'caramelo': '#d9964a',
    'tijolo': '#bd5f48', 'tijolo_esc': '#a34e3e', 'reboco': '#d9b99c', 'vinho': '#5e2a41', 'vinho_esc': '#4d2138', 'topo': '#4a3444',
    'piso_a': '#c98d55', 'piso_b': '#c2854e', 'piso_c': '#d0965d', 'piso_junta': '#a56c3f',
    'taco_a': '#b8784a', 'taco_b': '#ad6d42', 'taco_junta': '#935936', 'lad_a': '#f0e6d2', 'lad_b': '#d98c6a',
    'carpete': '#4a3a63', 'carpete_b': '#57467a', 'jogos': '#2f2b4a', 'grama': '#7dbb5b', 'grama_b': '#6dab4f', 'grama_c': '#92cb6c',
}
ACESO = {'luz', 'neon', 'tela', 'brasa', 'espuma'}  # não recebem sombra
# Cores trocadas pelo app: cada uma vira uma chave (vermelho = material, verde = tom 0..4, azul = 1).
CHAVES = ['tinta', 'tinta_clara', 'k_pele', 'k_cabelo', 'k_blusa', 'k_calca', 'k_sapato', 'k_extra', 'k_olho', 'k_boca', 'k_pele2', 'k_roupa', 'k_roupa2', 'k_saia']
SOMBRA = (30, 18, 48, 78)


def rampa(cor):
    """5 tons, do contorno ao brilho: escuros puxam para o roxo, claros para o amarelo."""
    r, g, b = (int(cor[i:i + 2], 16) / 255 for i in (1, 3, 5))
    tons = []
    for f, alvo, q in ((.36, (.16, .07, .24), .30), (.66, (.24, .10, .34), .16), (.86, (.4, .2, .4), .05), (1, (1, 1, 1), 0), (1.1, (1, .97, .8), .16)):
        tons.append(tuple(int(round(255 * min(1, c * f * (1 - q) + a * q))) for c, a in zip((r, g, b), alvo)))
    return tons


def ler(nome):
    return np.array(Image.open(os.path.join(SAIDA, nome)).convert('RGBA')).astype(int)


def passes(nome, mats):
    ids, luz = ler(nome + '_id.png'), ler(nome + '_luz.png')[..., 0] / 255
    mat = np.where(ids[..., 3] > 127, ids[..., 0] // 16 + (ids[..., 1] // 16) * 16, -1)
    assert mat.max() < len(mats), 'material desconhecido: cores do passe id foram alteradas'
    tom = np.select([luz < .08, luz < .52, luz < .78, luz < .96], [1, 2, 3, 3], 4)
    # Brilho de 1 px na quina entre o tampo (claro) e a frente (escura) do mesmo material.
    quina = np.zeros_like(tom, bool)
    quina[:-1] = (tom[:-1] == 3) & (tom[1:] == 2) & (mat[:-1] == mat[1:])
    tom[quina] = 4
    for i, m in enumerate(mats):
        if m in ACESO:
            tom[mat == i] = 3
        if m in ('k_olho', 'k_boca'):
            tom[mat == i] = 3
    return mat, tom, luz


def pintar(mat, tom, mats):
    img = np.zeros((*mat.shape, 4), np.uint8)
    for i, m in enumerate(mats):
        sel = mat == i
        if m in CHAVES:
            img[sel] = np.stack([np.full(sel.sum(), 10 + CHAVES.index(m)), tom[sel] * 10, np.ones(sel.sum()), np.full(sel.sum(), 255)], -1)
        else:
            img[sel] = np.array([(*c, 255) for c in rampa(PALETA[m])], np.uint8)[tom[sel]]
    return img


def vizinho(a, dy, dx, vazio):
    b = np.full_like(a, vazio)
    h, w = a.shape[:2]
    b[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)] = a[max(0, -dy):h + min(0, -dy), max(0, -dx):w + min(0, -dx)]
    return b


def itens(meta):
    mats = meta['mats_itens']
    mat, tom, luz = passes('itens', mats)
    img = pintar(mat, tom, mats)
    for nome, s in meta['itens'].items():
        y, x, h, w = s['y'], s['x'], s['h'], s['w']
        corte = (slice(y, y + h), slice(x, x + w))
        m, t = mat[corte].copy(), np.zeros((h, w), int)
        if s.get('chao'):
            if s.get('plano'):  # piso: cor chapada
                img[corte] = pintar(m, np.full((h, w), 3), mats)
            continue
        rec = img[corte]
        cheio = m >= 0
        if not s.get('semsombra') and not s.get('plano') and not s.get('parede'):
            rec[~cheio & (luz[corte] < .08)] = SOMBRA
        if not s.get('plano'):
            # Contorno: 1 px por fora, no tom mais escuro do material encostado.
            for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                v = vizinho(m, dy, dx, -1)
                borda = ~cheio & (v >= 0) & (t == 0)
                if borda.any():
                    rec[borda] = pintar(np.where(borda, v, -1), np.zeros_like(v), mats)[borda]
                    t[borda] = 1
    # Recorta cada sprite ao que sobrou e remonta a folha, mais enxuta.
    recortes = []
    for nome, s in meta['itens'].items():
        rec = img[s['y']:s['y'] + s['h'], s['x']:s['x'] + s['w']]
        ys, xs = np.where(rec[..., 3] > 0)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        recortes.append((int(y1 - y0), int(x1 - x0), nome, rec[y0:y1, x0:x1], s, int(s['ox'] + x0), int(s['oy'] + y0)))
    recortes.sort(key=lambda r: (-r[0], r[2]))
    larg, x, y, alt, sprites, pos = 1024, 0, 0, 0, {}, []
    for h, w, nome, rec, s, ox, oy in recortes:
        if x + w > larg:
            x, y, alt = 0, y + alt + 1, 0
        pos.append((x, y, rec))
        info = dict(x=x, y=y, w=w, h=h, ox=ox, oy=oy, tw=s['tw'], th=s['th'])
        telas = np.argwhere((rec[..., :3] == rampa(PALETA['tela'])[3]).all(-1))
        if len(telas) > 60:  # onde fica a tela, para o app desenhar vídeo nela
            (ty0, tx0), (ty1, tx1) = telas.min(0), telas.max(0) + 1
            info['tela'] = [int(tx0), int(ty0), int(tx1 - tx0), int(ty1 - ty0)]
        sprites[nome] = info
        x += w + 1
        alt = max(alt, h)
    folha = np.zeros((y + alt, larg, 4), np.uint8)
    for x, y, rec in pos:
        folha[y:y + rec.shape[0], x:x + rec.shape[1]] = rec
    return Image.fromarray(folha), dict(sorted(sprites.items()))


def pessoas(meta):
    mats = meta['mats_gente']
    mat, tom, _ = passes('gente', mats)
    ch = meta['cel'][1]
    do_corpo = {'k_pele', 'k_blusa', 'k_calca', 'k_sapato', 'k_olho', 'k_boca'}
    # Em cada camada fica só o que não é corpo.
    tira = np.isin(mat, [i for i, m in enumerate(mats) if m in do_corpo])
    tira[:ch] = False
    img = pintar(np.where(tira, -1, mat), tom, mats)
    acessorios.aplicar(img, meta['camadas'], meta['poses'], CHAVES)
    return Image.fromarray(img)


def dados(img):
    b = io.BytesIO()
    img.save(b, 'PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode()


def achar_blender():
    achados = sorted(glob.glob(r'C:\Program Files\Blender Foundation\Blender *\blender.exe'))
    return os.environ.get('BLENDER') or (achados[-1] if achados else 'blender')


if __name__ == '__main__':
    if '--sem-render' not in sys.argv:
        subprocess.run([achar_blender(), '-b', '--factory-startup', '--python-exit-code', '1',
                        '-P', os.path.join(AQUI, 'render.py'), '--', SAIDA], check=True, stdout=subprocess.DEVNULL)
    with open(os.path.join(SAIDA, 'meta.json'), encoding='utf-8') as f:
        meta = json.load(f)
    folha, sprites = itens(meta)
    gente = pessoas(meta)
    folha.save(os.path.join(SAIDA, 'itens.png'))
    gente.save(os.path.join(SAIDA, 'gente.png'))
    js = dict(itens=sprites, gente=dict(cel=meta['cel'], camadas=meta['camadas'], poses=meta['poses'],
                                        cabelos=meta['cabelos'], acessorios=meta['acessorios']),
              chaves=CHAVES, imgItens=dados(folha), imgGente=dados(gente))
    with open(DESTINO, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Gerado por arte/gerar.py a partir dos modelos no Blender. Não edite à mão.\n')
        f.write('window.SPRITES = ' + json.dumps(js, separators=(',', ':')) + ';\n')
    print(f'{len(sprites)} sprites, folha {folha.size}, {os.path.getsize(DESTINO) // 1024} KB')
