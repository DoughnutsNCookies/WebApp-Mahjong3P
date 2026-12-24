"""Building blocks for the menu background: tiles, dice, coins, felt, lights, camera. Used by table.py.
Units are centimetres. A tile lies face up: x across, y up the face, z through its thickness (green back below)."""
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

FACES = Path(sys.argv[sys.argv.index('--') + 1])
TW, TH, TD = 2.6, 3.5, 2.05
rng = random.Random(11)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection


# ---------------------------------------------------------------- materials
def nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    return m, t, t.nodes['Principled BSDF']


def put(bsdf, **kw):
    for k, v in kw.items():
        key = k.replace('_', ' ')
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = v


def add(t, kind, **props):
    n = t.nodes.new(kind)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def math_node(t, op, a, b):
    n = add(t, 'ShaderNodeMath', operation=op)
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            t.links.new(v, n.inputs[i])
    return n.outputs[0]


def mix(t, fac, a, b):
    n = add(t, 'ShaderNodeMix', data_type='RGBA')
    t.links.new(fac, n.inputs[0])
    for i, v in ((6, a), (7, b)):
        if isinstance(v, tuple):
            n.inputs[i].default_value = v
        else:
            t.links.new(v, n.inputs[i])
    return n.outputs[2]


_tile = {}


def tile_material(face):
    """Ivory with a jade back, the face engraved and painted. `face` None is a blank tile."""
    if face in _tile:
        return _tile[face]
    m, t, b = nodes(f'tile {face}')
    link = t.links.new
    co = add(t, 'ShaderNodeTexCoord')
    sep = add(t, 'ShaderNodeSeparateXYZ')
    link(co.outputs['Object'], sep.inputs[0])
    x, y, z = sep.outputs
    # A little variation from tile to tile and cloudiness inside, as in old bone and resin tiles.
    info = add(t, 'ShaderNodeObjectInfo')
    cloud = add(t, 'ShaderNodeTexNoise')
    cloud.inputs['Scale'].default_value = 1.3
    cloud.inputs['Detail'].default_value = 5
    link(co.outputs['Object'], cloud.inputs['Vector'])
    tone = math_node(t, 'ADD', math_node(t, 'MULTIPLY', cloud.outputs[0], 0.6), math_node(t, 'MULTIPLY', info.outputs['Random'], 0.4))
    ivory = mix(t, tone, (0.86, 0.79, 0.63, 1), (0.72, 0.62, 0.43, 1))
    jade = mix(t, cloud.outputs[0], (0.004, 0.10, 0.045, 1), (0.012, 0.21, 0.10, 1))
    seam = -TD / 2 + 0.74
    colour = mix(t, math_node(t, 'GREATER_THAN', z, seam), jade, ivory)
    groove = math_node(t, 'SMOOTH_MIN', math_node(t, 'MULTIPLY', math_node(t, 'ABSOLUTE', math_node(t, 'SUBTRACT', z, seam), 0), 25), 1)
    bump = add(t, 'ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.5
    bump.inputs['Distance'].default_value = 0.03
    link(groove, bump.inputs['Height'])
    normal = bump.outputs[0]
    if face:
        # The face image covers the flat part of the top.
        uv = add(t, 'ShaderNodeCombineXYZ')
        link(math_node(t, 'ADD', math_node(t, 'DIVIDE', x, TW * 0.90), 0.5), uv.inputs[0])
        link(math_node(t, 'ADD', math_node(t, 'DIVIDE', y, TH * 0.90), 0.5), uv.inputs[1])
        img = add(t, 'ShaderNodeTexImage', extension='CLIP', image=bpy.data.images.load(str(FACES / f'{face}.png')))
        hgt = add(t, 'ShaderNodeTexImage', extension='EXTEND', image=bpy.data.images.load(str(FACES / f'{face}_h.png')))
        hgt.image.colorspace_settings.name = 'Non-Color'
        for n in (img, hgt):
            link(uv.outputs[0], n.inputs[0])
        top = math_node(t, 'GREATER_THAN', z, TD / 2 - 0.06)
        ink = math_node(t, 'MULTIPLY', img.outputs['Alpha'], top)
        colour = mix(t, ink, colour, img.outputs['Color'])
        cut = add(t, 'ShaderNodeBump')
        cut.inputs['Distance'].default_value = 0.09
        link(top, cut.inputs['Strength'])
        link(hgt.outputs['Color'], cut.inputs['Height'])
        link(normal, cut.inputs['Normal'])
        normal = cut.outputs[0]
    link(colour, b.inputs['Base Color'])
    link(normal, b.inputs['Normal'])
    # Handled for years: polished, with faint smears.
    smear = add(t, 'ShaderNodeTexNoise')
    smear.inputs['Scale'].default_value = 3
    smear.inputs['Detail'].default_value = 8
    link(co.outputs['Object'], smear.inputs['Vector'])
    link(math_node(t, 'ADD', math_node(t, 'MULTIPLY', smear.outputs[0], 0.22), 0.13), b.inputs['Roughness'])
    put(b, Subsurface_Weight=0.18, Subsurface_Radius=(0.5, 0.3, 0.14), Subsurface_Scale=0.5, Coat_Weight=0.25, Coat_Roughness=0.08, IOR=1.5)
    _tile[face] = m
    return m


def simple(name, colour, rough=0.5, metal=0.0, emit=0.0):
    m, t, b = nodes(name)
    put(b, Base_Color=(*colour, 1), Roughness=rough, Metallic=metal)
    if emit:
        put(b, Emission_Color=(*colour, 1), Emission_Strength=emit)
    return m


def felt(colour_a, colour_b):
    m, t, b = nodes('felt')
    co = add(t, 'ShaderNodeTexCoord')
    fine, big = add(t, 'ShaderNodeTexNoise'), add(t, 'ShaderNodeTexNoise')
    fine.inputs['Scale'].default_value, fine.inputs['Detail'].default_value = 14, 10
    big.inputs['Scale'].default_value, big.inputs['Detail'].default_value = 0.12, 4
    for n in (fine, big):
        t.links.new(co.outputs['Object'], n.inputs['Vector'])
    blend = math_node(t, 'ADD', math_node(t, 'MULTIPLY', fine.outputs[0], 0.55), math_node(t, 'MULTIPLY', big.outputs[0], 0.45))
    t.links.new(mix(t, blend, (*colour_a, 1), (*colour_b, 1)), b.inputs['Base Color'])
    bump = add(t, 'ShaderNodeBump')
    bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 0.55, 0.05
    t.links.new(fine.outputs[0], bump.inputs['Height'])
    t.links.new(bump.outputs[0], b.inputs['Normal'])
    put(b, Roughness=0.95, Sheen_Weight=0.5, Sheen_Roughness=0.45, Sheen_Tint=(0.5, 0.9, 0.7, 1))
    return m


# ---------------------------------------------------------------- objects
def box_mesh(name, size, bevel, segments=6):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    md = o.modifiers.new('b', 'BEVEL')
    md.width, md.segments = bevel, segments
    bpy.ops.object.modifier_apply(modifier='b')
    for p in o.data.polygons:
        p.use_smooth = True
    me = o.data
    me.name = name
    bpy.data.objects.remove(o)
    return me


TILE = box_mesh('tile', (TW, TH, TD), 0.24)
TILE.materials.append(tile_material(None))
FLAT_Z = TD / 2


def tile(face, loc, rot=(0, 0, 0)):
    o = bpy.data.objects.new(f'tile {face}', TILE)
    col.objects.link(o)
    o.material_slots[0].link = 'OBJECT'
    o.material_slots[0].material = tile_material(face)
    o.location, o.rotation_euler = loc, rot
    return o


def shape(me, material, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(me.name, me)
    col.objects.link(o)
    o.location, o.rotation_euler = loc, rot
    if not me.materials:
        me.materials.append(material)
    return o


def lathe(name, profile, material, loc, steps=96):
    """Turns a (radius, height) outline into a round object."""
    v, f = [], []
    for i in range(steps):
        a = 2 * math.pi * i / steps
        v += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    n = len(profile)
    for i in range(steps):
        for j in range(n - 1):
            a, b = i * n + j, ((i + 1) % steps) * n + j
            f.append((a, b, b + 1, a + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    for p in me.polygons:
        p.use_smooth = True
    return shape(me, material, loc)


def die(loc, rot):
    me = box_mesh('die', (1.5, 1.5, 1.5), 0.2)
    o = shape(me, simple('die', (0.82, 0.78, 0.70), 0.2), loc, rot)
    red, blk = simple('pip red', (0.55, 0.01, 0.01), 0.3), simple('pip', (0.01, 0.01, 0.012), 0.3)
    k = 0.38
    sides = {1: ('z', 1, [(0, 0)]), 6: ('z', -1, [(-k, -k), (-k, 0), (-k, k), (k, -k), (k, 0), (k, k)]), 2: ('x', 1, [(-k, -k), (k, k)]),
             5: ('x', -1, [(-k, -k), (k, k), (-k, k), (k, -k), (0, 0)]), 3: ('y', 1, [(-k, -k), (0, 0), (k, k)]), 4: ('y', -1, [(-k, -k), (k, k), (-k, k), (k, -k)])}
    for n, (axis, s, pips) in sides.items():
        for u, w in pips:
            p = {'z': (u, w, s * 0.75), 'x': (s * 0.75, u, w), 'y': (u, s * 0.75, w)}[axis]
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.26 if n == 1 else 0.15, segments=24, ring_count=12)
            q = bpy.context.object
            q.scale = tuple(0.16 if a == axis else 1 for a in 'xyz')
            q.location, q.parent = p, o
            q.data.materials.append(red if n in (1, 4) else blk)
            for poly in q.data.polygons:
                poly.use_smooth = True


def coin(loc, rot=(0, 0, 0)):
    gold = simple('gold', (0.75, 0.46, 0.13), 0.28, 1)
    o = lathe('coin', [(0.42, 0.02), (0.42, 0.18), (0.55, 0.22), (0.62, 0.17), (1.12, 0.17), (1.18, 0.23), (1.32, 0.23), (1.36, 0.12), (1.32, 0.0), (0.45, 0.0), (0.42, 0.02)], gold, loc, 72)
    o.rotation_euler = rot


def light(kind, loc, target, energy, colour, size=10.0, size_y=None):
    d = bpy.data.lights.new('l', kind)
    d.energy, d.color = energy, colour
    if kind == 'AREA':
        d.size = size
        if size_y:
            d.shape, d.size_y = 'RECTANGLE', size_y
    elif kind == 'SPOT':
        d.spot_size, d.spot_blend, d.shadow_soft_size = math.radians(size), 0.9, 3
    o = bpy.data.objects.new('l', d)
    col.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def world(colour, strength):
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value, bg.inputs[1].default_value = (*colour, 1), strength


def plane(size, material, z=0.0):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z))
    bpy.context.object.data.materials.append(material)
