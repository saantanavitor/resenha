# Renderiza os cenários e personagens do Resenha no Blender (chamado por gerar.py):
#
#   blender -b --factory-startup --python-exit-code 1 -P arte/render.py -- <pasta de saída>
#
# Para ter a vista 3/4 dos jogos de pixel art, a câmera olha reto de cima e a geometria é
# inclinada (y += z): o chão sai quadrado, sem distorção, e a frente dos objetos aparece
# inteira. Cada folha sai em dois passes sem suavização: "id" (o material de cada pixel) e
# "luz" (sol com sombra). O pixelizar.py junta os dois usando a paleta.
import bpy
import json
import math
import os
import sys
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bar  # noqa: E402,F401 (o bar)
import gente  # noqa: E402
import lan  # noqa: E402,F401 (peças da mesa gamer)
import pets  # noqa: E402,F401 (bichos e comidas)
import cinema  # noqa: E402,F401 (totem do cinema)
import reuniao  # noqa: E402,F401 (sala de reuniões)
import quarto  # noqa: E402,F401 (registra mais móveis)
from moveis import ITENS, Malha, T  # noqa: E402

SAIDA = sys.argv[sys.argv.index('--') + 1]
SOL = Vector((-.4, .3, 1))


def folha_itens(larg=1024):
    """Arruma todos os itens numa folha só e anota onde cada um ficou."""
    caixas = []
    for nome, it in ITENS.items():
        v = it['malha'].v
        xs, ys, zm = [p[0] for p in v], [p[1] + p[2] for p in v], max(p[2] for p in v)
        it['x0'] = math.floor(min(min(xs), 0)) - 2
        it['x1'] = math.ceil(max(max(xs), it['w'] * T) + (zm * .4 if zm > 2 else 0)) + 3
        it['y0'] = math.floor(min(min(ys), 0)) - 2
        it['y1'] = math.ceil(max(max(ys), it['h'] * T)) + 2
        caixas.append((it['y1'] - it['y0'], it['x1'] - it['x0'], nome))
    caixas.sort(reverse=True)
    x = y = alt = 0
    lugar = {}
    for h, w, nome in caixas:
        if x + w > larg:
            x, y, alt = 0, y + alt, 0
        lugar[nome] = (x, y)
        x += w
        alt = max(alt, h)
    total = y + alt
    tudo, sprites = Malha(), {}
    for nome, (px, py) in lugar.items():
        it = ITENS[nome]
        tudo.juntar(it['malha'], px - it['x0'], total - py - it['y1'])
        # ox/oy: canto do recorte em relação ao canto superior esquerdo da base do item.
        sprites[nome] = dict(x=px, y=py, w=it['x1'] - it['x0'], h=it['y1'] - it['y0'], ox=it['x0'], oy=it['h'] * T - it['y1'],
                             tw=it['w'], th=it['h'], **{k: 1 for k in ('plano', 'parede', 'chao', 'semsombra') if it.get(k)})
    return tudo, larg, total, sprites


def material(nome, tipo, cor):
    mt = bpy.data.materials.new(nome)
    mt.use_nodes = True
    nt = mt.node_tree
    nt.nodes.clear()
    no = nt.nodes.new(tipo)
    no.inputs[0].default_value = (*cor, 1)
    nt.links.new(no.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    return mt


def renderizar(nome, malha, larg, alt):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    cena = bpy.context.scene

    def por(nome_ob, dados):
        ob = bpy.data.objects.new(nome_ob, dados)
        cena.collection.objects.link(ob)
        return ob

    mats = sorted(set(malha.m))
    indice = {n: i for i, n in enumerate(mats)}
    me = bpy.data.meshes.new(nome)
    me.from_pydata([(x, y + z, z) for x, y, z in malha.v], [], malha.f)
    for i, n in enumerate(mats):
        me.materials.append(material(n, 'ShaderNodeEmission', ((i % 16 * 16 + 8) / 255, (i // 16 * 16 + 8) / 255, .5)))
    me.polygons.foreach_set('material_index', [indice[n] for n in malha.m])

    branco = material('branco_luz', 'ShaderNodeBsdfDiffuse', (1, 1, 1))
    me2 = me.copy()
    me2.materials.clear()
    me2.materials.append(branco)
    me2.polygons.foreach_set('material_index', [0] * len(me2.polygons))
    chao = bpy.data.meshes.new('chao')
    chao.from_pydata([(-99, -99, -.01), (larg + 99, -99, -.01), (larg + 99, alt + 99, -.01), (-99, alt + 99, -.01)], [], [(0, 1, 2, 3)])
    chao.materials.append(branco)
    passes = {'id': [por(nome, me)], 'luz': [por(nome + '_luz', me2), por('chao', chao)]}

    cam = bpy.data.cameras.new('cam')
    cam.type, cam.ortho_scale, cam.clip_end = 'ORTHO', max(larg, alt), 2000
    cena.camera = por('cam', cam)
    cena.camera.location = (larg / 2, alt / 2, 900)
    sol = bpy.data.lights.new('sol', 'SUN')
    sol.energy, sol.angle = math.pi, 0
    por('sol', sol).rotation_euler = SOL.to_track_quat('Z', 'Y').to_euler()

    r, c = cena.render, cena.cycles
    r.engine = 'CYCLES'
    c.device, c.samples, c.max_bounces = 'CPU', 1, 0
    c.use_denoising = c.use_adaptive_sampling = False
    c.pixel_filter_type, c.filter_width = 'BLACKMAN_HARRIS', .01
    r.resolution_x, r.resolution_y, r.resolution_percentage = larg, alt, 100
    r.film_transparent, r.dither_intensity = True, 0
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'PNG', 'RGBA', '8'
    cena.view_settings.view_transform = 'Raw'
    for passe in passes:
        for p, obs in passes.items():
            for ob in obs:
                ob.hide_render = p != passe
        r.filepath = os.path.join(SAIDA, f'{nome}_{passe}.png')
        bpy.ops.render.render(write_still=True)
    # Cena salva para abrir no Blender e mexer (fora do repositório).
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SAIDA, f'{nome}.blend'))
    return mats


os.makedirs(SAIDA, exist_ok=True)
malha, w, h, sprites = folha_itens()
meta = dict(itens=sprites, mats_itens=renderizar('itens', malha, w, h), cel=[gente.CEL_W, gente.CEL_H, gente.PE],
            mats_gente=renderizar('gente', *gente.folha()), camadas=gente.CAMADAS, poses=gente.POSES,
            cabelos=gente.CABELOS, acessorios=gente.ACESSORIOS)
with open(os.path.join(SAIDA, 'meta.json'), 'w', encoding='utf-8') as f:
    json.dump(meta, f)
print('pronto:', len(sprites), 'sprites')
