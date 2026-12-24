"""The menu background: a mahjong table seen from low over the felt, rendered in layers by depth.

blender -b -P art/menu/table.py -- <faces folder> <output folder> <wide|tall> <night|day> <width> <samples> [preview]

The camera is level, so moving it sideways or up moves every layer in a simple, exact way (see MenuScene.tsx): a
standing layer slides, and the felt shears about the horizon. Each layer is rendered whole, without the ones in
front, and the felt keeps everything's shadows. layers.json records where the horizon and each layer's foot are."""
import json
import math
import random
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
from kit import FLAT_Z, TD, TH, coin, col, die, felt, light, plane, put, scene, simple, tile, tile_material, world  # noqa: E402

args = sys.argv[sys.argv.index('--') + 2:]
OUT, SHAPE, MODE, W, SAMPLES = Path(args[0]), args[1], args[2], int(args[3]), int(args[4])
PREVIEW = len(args) > 5
TALL, DAY = SHAPE == 'tall', MODE == 'day'
H = round(W * 2.0) if TALL else round(W / 1.6)
OUT.mkdir(parents=True, exist_ok=True)
UP = math.radians(90)  # stands a tile on its bottom edge, face towards the camera
rng = random.Random(4)
deg = math.radians

groups = {}  # layer -> (distance of its foot, objects)
faces = []   # tiles that change with the game: (object, dots face, chess face)


def layer(name, foot):
    """Everything made since the last call belongs to this layer."""
    known = {o for _, objs in groups.values() for o in objs}
    groups[name] = (foot, [o for o in bpy.data.objects if o.type == 'MESH' and o not in known])


def face(dots, chess, loc, rot):
    faces.append((tile(dots, loc, rot), dots, chess))


if DAY:
    world((0.90, 0.84, 0.64), 0.62)
    plane(900, felt((0.030, 0.150, 0.085), (0.065, 0.250, 0.145)))
else:
    world((0.010, 0.014, 0.022), 0.6)
    plane(900, felt((0.004, 0.045, 0.024), (0.012, 0.105, 0.055)))
layer('felt', None)

# Far lights, well out of focus: lanterns at night, soft sun through leaves by day.
for part in ('lights1', 'lights2'):
    for _ in range(46 if TALL else 38):
        r = rng.uniform(190, 330)
        a = rng.uniform(-0.45, 0.45) if TALL else rng.uniform(-0.80, 0.80)
        z = rng.uniform(5, 190 if TALL else 105)
        c = rng.choice([(.20, .42, .10), (.34, .55, .16), (.12, .30, .08), (.55, .62, .22), (1, .93, .74), (1, .86, .58)] if DAY else [(1, .20, .02), (1, .34, .05), (1, .06, .02), (1, .45, .10)])
        bpy.ops.mesh.primitive_uv_sphere_add(radius=rng.uniform(3, 9) if DAY else rng.uniform(.9, 2.2), location=(r * math.sin(a), r * math.cos(a), z), segments=16, ring_count=10)
        bpy.context.object.data.materials.append(simple('light', c, emit=rng.uniform(.5, 1.3) if DAY else rng.uniform(1.5, 5)))
    layer(part, None)

# The wall, two high, curving across the back.
for i in range(38):
    a = deg(-38 + i * 2.05)
    for lvl in range(2):
        tile(None, (74 * math.sin(a) + rng.uniform(-.05, .05), 90 - 74 * math.cos(a) + rng.uniform(-.1, .1), TD / 2 + lvl * TD), (math.pi, 0, a + rng.uniform(-.02, .02)))
layer('wall', 16)

# Tiles thrown earlier, lying about.
SPOTS = [('d3', 'cS', -15, 8), ('W', 'cH', -10.6, 10.2), ('d7', 'cP', 13.5, 9.2), ('N', 'cA', 9.2, 10.6), ('d4', 'cE', 18.4, 8), ('d8', 'cC', -19.4, 9), ('S', 'cS', 3.6, 10.8), ('d2', 'cH', -4.4, 11)]
for dots, chess, x, y in SPOTS:
    face(dots, chess, (x * (.55 if TALL else 1), y, FLAT_Z), (0, 0, rng.uniform(-3, 3)))
layer('thrown', 9.6)

if TALL:
    face('Gd', 'cE', (-4.7, -1.6, TH / 2 + TD), (UP, 0, deg(13)))
    face('d5', 'cA', (-4.8, -1.6, FLAT_Z), (0, 0, deg(97)))
    face('d1', 'cH', (4.8, -1.4, TH / 2), (UP, 0, deg(-12)))
    layer('back', -1.5)
    face('J', 'cG', (-2.75, -7.0, TH / 2), (UP, 0, deg(17)))
    face('Rd', 'cC', (2.75, -6.8, TH / 2), (UP, 0, deg(-19)))
    layer('main', -7.0)
    die((-0.15, -8.4, 0.75), (0, 0, 0.45))
    die((0.55, -10.6, 0.75), (UP, 0, 0.15))
    coin((-2.3, -10.6, 0))
    coin((3.0, -10.2, 0))
    layer('front', -9.6)
    CAM, LENS, SHIFT = (0, -27.5, 5.4), 40, 0.12
else:
    face('Gd', 'cE', (-8.7, -1.4, TH / 2 + TD), (UP, 0, deg(16)))
    face('d5', 'cA', (-8.8, -1.4, FLAT_Z), (0, 0, deg(100)))
    face('d1', 'cH', (8.9, -1.2, TH / 2), (UP, 0, deg(-15)))
    face('E', 'cS', (11.9, -.6, TH / 2), (UP, 0, deg(-10)))
    layer('back', -1.4)
    face('J', 'cG', (-6.3, -7.0, TH / 2), (UP, 0, deg(24)))
    face('Rd', 'cC', (6.3, -6.8, TH / 2), (UP, 0, deg(-26)))
    face('W', 'cP', (-3.05, -7.5, FLAT_Z), (0, 0, deg(24)))
    layer('main', -7.0)
    die((1.9, -8.2, 0.75), (0, 0, 0.5))
    die((3.2, -9.2, 0.75), (UP, 0, 0.2))
    coin((-7.2, -10.7, 0))
    coin((-5.9, -10.1, 0.18), (0.13, -0.05, 0))
    coin((8.0, -10.6, 0))
    layer('front', -9.8)
    CAM, LENS, SHIFT = (0, -22.5, 4.7), 30, 0.0

if DAY:
    light('AREA', (-26, -4, 30), (0, 0, 0), 26000, (1, .88, .70), 9)
    light('AREA', (26, 20, 24), (0, 2, 2), 9000, (.80, .90, 1), 18)
    light('AREA', (-4, -36, 16), (0, -5, 2), 7500, (1, .95, .88), 16)
else:
    light('AREA', (-22, -10, 26), (0, 0, 0), 9500, (1, .70, .42), 9)
    light('AREA', (30, 22, 14), (0, 2, 2), 6000, (.45, .68, 1), 12)
    light('AREA', (-5, -36, 13), (0, -6, 2), 6200, (1, .80, .60), 12)

# A level camera (looking straight along +y), so the horizon is a straight line at eye height.
cd = bpy.data.cameras.new('c')
cd.lens, cd.clip_end, cd.shift_y = LENS, 3000, SHIFT
cd.sensor_fit, cd.sensor_width, cd.sensor_height = ('VERTICAL' if TALL else 'HORIZONTAL'), 36, 36
cd.dof.use_dof = True
cd.dof.focus_distance = -7.6 - CAM[1]
cd.dof.aperture_fstop = (3.0 if TALL else 1.7) / 45  # the scene is in centimetres, the lens thinks metres
cam = bpy.data.objects.new('c', cd)
col.objects.link(cam)
cam.location, cam.rotation_euler = CAM, (UP, 0, 0)
scene.camera = cam

scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'OPTIX'
prefs.get_devices()
for dev in prefs.devices:
    dev.use = dev.type == 'OPTIX'
c = scene.cycles
c.device, c.samples, c.use_denoising, c.denoiser, c.sample_clamp_indirect = 'GPU', SAMPLES, True, 'OPENIMAGEDENOISE', 6
r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage, r.film_transparent, r.use_persistent_data = W, H, 100, True, True
r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGBA'
scene.view_settings.view_transform = 'AgX'
for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
    try:
        scene.view_settings.look = look
        break
    except TypeError:
        pass
bpy.context.view_layer.update()


def row(y, z=0.0):
    """How far down the picture a point on the centre line is, 0 (top) to 1."""
    return 1 - world_to_camera_view(scene, cam, Vector((0, y, z))).y


def shoot(name, visible):
    # The far lights are pictures of light, not cut-outs: the first set is the solid backdrop, the second is on black and
    # is added on top by the page, so it can glow and dim by itself.
    r.film_transparent = name not in ('lights1', 'lights2')
    scene.world.cycles_visibility.camera = name != 'lights2'
    if DAY:  # the backdrop itself is a sunny wall; the table keeps its softer light
        sky = scene.world.node_tree.nodes['Background'].inputs
        far = name.startswith('lights')
        sky[0].default_value, sky[1].default_value = ((1, .87, .60, 1), 1.7) if far else ((.90, .84, .64, 1), .62)
    for _, objs in groups.values():
        for o in objs:
            o.visible_camera = visible is None or o in visible
    r.filepath = str((OUT / f'{SHAPE}-{MODE}-{name}.png').resolve())
    bpy.ops.render.render(write_still=True)
    print('RENDERED', name, flush=True)


def wear(game):
    for o, dots, chess in faces:
        o.material_slots[0].material = tile_material(chess if game == 'chess' else dots)


horizon = row(1e7, CAM[2])
info = {'width': W, 'height': H, 'horizon': horizon,
        'layers': {n: (horizon if foot is None else row(foot)) for n, (foot, _) in groups.items()}}
(OUT / f'{SHAPE}.json').write_text(json.dumps(info))
if PREVIEW:
    for game in ('dots', 'chess'):
        wear(game)
        shoot(f'preview-{game}', {o for n, (_, objs) in groups.items() if not n.startswith('lights') for o in objs})
    shoot('lights1', set(groups['lights1'][1]))
    shoot('lights2', set(groups['lights2'][1]))
else:
    CHANGES = ('thrown', 'back', 'main')
    wear('dots')
    for n, (_, objs) in groups.items():
        shoot(f'dots-{n}' if n in CHANGES else n, set(objs))
    wear('chess')
    for n in CHANGES:
        shoot(f'chess-{n}', set(groups[n][1]))
