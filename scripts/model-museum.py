"""Generate architectural shells in Blender with named runtime exhibit anchors."""

import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import bpy
from mathutils import Vector


root = Path(__file__).resolve().parents[1]
architecture = json.loads((root / 'src/museum/architecture.json').read_text())
output = root / '.museum-tools/raw'
output.mkdir(parents=True, exist_ok=True)
parts = defaultdict(list)
materials = {}
afternoon_sun = (-22, 31, 14)


def linear(channel):
    value = channel / 255
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def material(name, color, roughness=0.8, metal=0, texture=None, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    rgb = (*[linear(channel) for channel in bytes.fromhex(color)], 1)
    shader.inputs['Base Color'].default_value = rgb
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    if glow:
        shader.inputs['Emission Color'].default_value = rgb
        shader.inputs['Emission Strength'].default_value = glow
    if texture:
        image = mat.node_tree.nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(root / f'.museum-tools/textures/{texture}.png'), check_existing=True)
        mat.node_tree.links.new(image.outputs['Color'], shader.inputs['Base Color'])
    materials[name] = mat


def face(name, vertices, uv=None):
    if uv is None:
        a, b, c = vertices[:3]
        d = [b[i] - a[i] for i in range(3)]
        e = [c[i] - a[i] for i in range(3)]
        normal = [d[(i+1) % 3] * e[(i+2) % 3] - d[(i+2) % 3] * e[(i+1) % 3] for i in range(3)]
        axis = max(range(3), key=lambda i: abs(normal[i]))
        u, v = [i for i in range(3) if i != axis]
        scale = 0.24 if name in ('Pavers', 'Limestone Paving') else 0.32
        uv = [(point[u] * scale, point[v] * scale) for point in vertices]
    parts[name].append((vertices, uv))


def solid(name, sections):
    near, far = sections
    face(name, near[::-1])
    face(name, far)
    for i in range(len(near)):
        j = (i + 1) % len(near)
        face(name, [near[i], near[j], far[j], far[i]])


def box(name, x, y, z, width, height, depth):
    x0, x1 = x - width / 2, x + width / 2
    y0, y1 = y - height / 2, y + height / 2
    near = [(x0, y0, z-depth/2), (x1, y0, z-depth/2), (x1, y1, z-depth/2), (x0, y1, z-depth/2)]
    solid(name, [near, [(a, b, z+depth/2) for a, b, _ in near]])


def shape(name, coordinates, z, depth, lateral=False):
    sections = [[(x, y, z+offset) for x, y in coordinates] for offset in (-depth/2, depth/2)]
    if lateral:
        sections = [[(z, y, -x) for x, y, z in section] for section in sections]
    solid(name, sections)


def build_meshes(shared_edges=False):
    for name, faces in parts.items():
        vertices, polygons = [], []
        indices = {}
        for polygon, _ in faces:
            # glTF Y-up coordinates become Blender Z-up and negative Y depth.
            corners = []
            for x, y, z in polygon:
                point = (x, -z, y)
                index = indices.setdefault(tuple(round(axis, 6) for axis in point), len(vertices)) if shared_edges else len(vertices)
                if index == len(vertices):
                    vertices.append(point)
                corners.append(index)
            polygons.append(corners)
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], polygons)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(materials[name])
        uv_map = mesh.uv_layers.new(name='UVMap')
        for polygon, (_, coords) in zip(mesh.polygons, faces):
            for loop, uv in zip(polygon.loop_indices, coords):
                uv_map.data[loop].uv = uv
        if shared_edges:
            mesh.validate(clean_customdata=False)


def anchor(name, x, y, z, yaw):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.location = (x, -z, y)
    obj.rotation_euler[2] = yaw
    bpy.context.collection.objects.link(obj)


def doric_shaft(x, z, radius):
    # Twenty shallow channels cut into a gently tapered, stone shaft.
    segments = 80
    rings = []
    for y, scale, flute in [(0.10,1,0), (0.20,1,0.065), (1.1,0.98,0.065),
                            (4.54,0.83,0.065), (4.64,0.83,0), (4.69,0.88,0),
                            (4.75,0.88,0), (4.86,1.12,0), (4.91,1.12,0)]:
        ring = []
        for i in range(segments):
            theta = -2*math.pi*i/segments
            r = radius*scale*(1-flute*math.sin(math.pi*(i%4)/4))
            ring.append((x+r*math.cos(theta),y,z+r*math.sin(theta)))
        rings.append(ring)
    for lower, upper in zip(rings,rings[1:]):
        for i in range(segments):
            j = (i+1)%segments
            face('Doric Shaft', [lower[i],lower[j],upper[j],upper[i]])
    box('Trim', x, 4.99, z, radius*2.45, 0.17, radius*2.45)


def courtyard():
    t = architecture['temple']
    h, door, back, front = (t[k] for k in ('halfWidth','doorHalfWidth','backZ','doorZ'))
    col = t['columnZ']
    edge = col+0.77
    middle = (edge+back)/2
    length = edge-back
    box('Pavers', 0,-0.16,6, 93,0.32,62)
    # A shallow sloping apron meets the portico at the top of its low stone plinth.
    box('Limestone', 0,0.035,middle, 2*h+0.38,0.07,length+0.22)
    apron = edge+0.11
    face('Limestone', [(-1.6,0.004,apron+1.40),(1.6,0.004,apron+1.40),
                       (1.6,0.070,apron),(-1.6,0.070,apron)])
    for x in t['columnX']:
        doric_shaft(x,col,t['columnRadius'])
    for side in (-1,1):
        box('Limestone',side*(h-0.22),2.57,(front+back)/2,0.44,5.04,front-back)
        box('Limestone',side*(h+door)/2,2.57,front-0.21,h-door,5.04,0.42)
        box('Trim',side*(door+0.13),t['doorHeight']/2,front+0.04,0.26,t['doorHeight'],0.22)
    box('Limestone',0,(5.09+t['doorHeight'])/2,front-0.21,door*2,5.09-t['doorHeight'],0.42)
    box('Trim',0,t['doorHeight']+0.15,front+0.07,door*2+0.62,0.30,0.29)
    box('Limestone',0,2.55,back,2*h,5.1,0.42)
    box('Trim',0,5.29,middle,2*h+0.30,0.48,length)
    box('Tympanum',0,5.73,middle,2*h+0.21,0.42,length-0.06)
    for i in range(-6,7):
        for groove in (-1,0,1):
            box('Triglyph',i*0.85+groove*0.080,5.73,edge+0.006,0.060,0.34,0.088)
    box('Trim',0,6.02,middle,2*h+0.69,0.19,length+0.29)
    shape('Tympanum',[(-h-0.20,6.11),(h+0.20,6.11),(0,7.63)],middle,length)
    for side in (-1,1):
        x = side*(h+0.44)
        outline = [(0,7.64),(x,6.08),(x,6.24),(0,7.81)]
        shape('Trim',outline[::side],middle,length+0.37)
    # Quiet precinct walls provide an enclosing horizon behind the sanctuary.
    for x, z, width, depth in [(0,-18.5,80,1.0),(-35,9,1,56),(35,9,1,56)]:
        box('Limestone',x,1.58,z,width,3.16,depth)
        box('Trim',x,3.20,z,width+0.18,0.13,depth+0.18)
    for x in range(-36,37,6):
        box('Trim',x,1.55,-17.94,0.45,3.1,0.20)


def wing_portal(side, h, z, spec, height):
    half = spec['halfWidth']
    head = spec['springHeight']+spec['rise']
    box('Limestone',side*(h+0.19),(head+height)/2,z,0.38,height-head,half*2)
    box('Trim',side*(h+0.16),head+0.13,z,0.63,0.26,half*2+0.45)
    for edge in (-1,1):
        box('Trim',side*(h+0.15),head/2,z+edge*(half+0.095),0.62,head,0.19)


def coffered_ceiling(center, half, near, far, height, bays):
    length = near-far
    box('Coffer', center,height+0.15,(near+far)/2,2*half,0.3,length)
    for i in range(5):
        x = center+half*(i/2-1)
        box('Vault',x,height-0.13,(near+far)/2,0.22,0.26,length)
    for i in range(bays+1):
        box('Vault',center,height-0.13,near-length*i/bays,2*half,0.26,0.24)


def gallery():
    hall, garden = architecture['hall'], architecture['garden']
    h, front, end, back = [hall[k] for k in ('halfWidth','frontZ','alcoveZ','backZ')]
    spring, alcove = hall['springHeight'], hall['alcoveHalfWidth']
    near, far, crown = [garden[k] for k in ('frontZ','backZ','crownHeight')]
    box('Limestone Paving',0,-0.11,(front+back)/2,2*h,0.22,front-back)
    for side in (-1,1):
        box('Floor Inlay',side*(h-0.65),0.006,(front+end)/2,0.10,0.010,front-end)
    wing_exhibits = set()
    for wing in hall['wings']:
        side, outer, start, stop = [wing[k] for k in ('side','outerX','nearZ','farZ')]
        center, width = side*(outer+h)/2,outer-h
        middle = (start+stop)/2
        box('Limestone Paving',center,-0.11,middle,width,0.22,start-stop)
        coffered_ceiling(center,width/2,start,stop,4.4,5)
        box('Warm Plaster',side*(outer+0.16),2.2,middle,0.32,4.4,start-stop+0.6)
        for z, sign in ((start,1),(stop,-1)):
            box('Warm Plaster',center,2.2,z+sign*0.16,width,4.4,0.32)
        for exhibit in wing['exhibits']:
            wing_exhibits.add(exhibit['anchor'])
            anchor(exhibit['anchor'],side*(outer-0.18),2.12,exhibit['z'],-side*math.pi/2)
        openings = [(z,hall['wingDoor']) for z in wing['doorZ']]
        if side>0:
            openings.append((hall['salon']['z'],hall['salon']))
        tops = [front, *(z-spec['halfWidth'] for z,spec in openings)]
        bottoms = [*(z+spec['halfWidth'] for z,spec in openings),end]
        for a,b in zip(tops,bottoms):
            m,length = (a+b)/2,a-b
            box('Warm Plaster',side*(h+0.19),spring/2,m,0.38,spring,length)
            for y,height,mat in [(0.35,0.70,'Limestone'),(0.73,0.07,'Trim'),(spring-0.16,0.32,'Trim')]:
                box(mat,side*h,y,m,0.19,height,length)
        for z,spec in openings:
            wing_portal(side,h,z,spec,spring)
        for z in [front,near,(near+far)/2,far,end]:
            box('Limestone',side*(h-0.055),spring/2,z,0.19,spring,0.45)
            box('Trim',side*(h-0.07),spring-0.14,z,0.29,0.28,0.59)
        box('Warm Plaster',side*(h+alcove)/2,spring/2,end,h-alcove,spring,0.40)
        box('Alcove Stone',side*(alcove+0.15),2.1,(end+back)/2,0.30,4.2,end-back)
    box('Warm Plaster',0,spring/2,front+0.15,2*h,spring,0.3)
    box('Alcove Stone',0,2.10,back-0.15,alcove*2+0.6,4.2,0.30)
    box('Limestone',0,(spring+3.62)/2,end,2*alcove,spring-3.62,0.4)
    box('Trim',0,3.77,end+0.11,2*alcove+0.55,0.30,0.52)
    coffered_ceiling(0,alcove,end,back,4.18,3)
    coffered_ceiling(0,h,front,near,spring,4)
    coffered_ceiling(0,h,far,end,spring,2)
    # Tall rectangular clerestories admit sun from all four sides of the atrium.
    mid,length = (near+far)/2,near-far
    box('Canopy Glass',0,crown+0.018,mid,2*h+0.05,0.036,length+0.05)
    for side in (-1,1):
        box('Canopy Glass',side*h,(spring+crown)/2,mid,0.04,crown-spring,length)
    for z in (near,far):
        box('Canopy Glass',0,(spring+crown)/2,z,h*2,crown-spring,0.04)
    for i in range(7):
        x = h*(i/3-1)
        box('Canopy Bronze',x,crown-0.075,mid,0.10,0.15,length)
        for z in (near,far):
            box('Canopy Bronze',x,(spring+crown)/2,z,0.105,crown-spring,0.11)
    for i in range(9):
        z = near-i*length/8
        box('Canopy Bronze',0,crown-0.13,z,2*h,0.23,0.13)
        for side in (-1,1):
            box('Canopy Bronze',side*h,(spring+crown)/2,z,0.15,crown-spring,0.13)
    for bay,line in enumerate(hall['bayLines'][:-1]):
        for i,(side,offset) in enumerate([(-1,2.28),(1,2.28),(-1,5.62),(1,5.62)]):
            name = f'EXHIBIT_{bay*4+i+1:02}'
            if name not in wing_exhibits:
                anchor(name,side*(h-0.18),2.24,line-offset,-side*math.pi/2)
    anchor('EXHIBIT_FINALE',0,2.3,back+0.29,0)


def set_world(color, strength):
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new('Room lighting')
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value = (*color, 1)
    background.inputs['Strength'].default_value = strength


def aimed_light(name, kind, position, target, color, power, size):
    data = bpy.data.lights.new(name, kind)
    data.color, data.energy = color, power
    if kind == 'AREA':
        data.shape, data.size = 'DISK', size
    elif kind == 'SUN':
        data.angle = math.radians(size)
    elif kind == 'SPOT':
        data.spot_size, data.spot_blend, data.shadow_soft_size = size, 0.8, 0.21
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.location = (position[0], -position[2], position[1])
    focus = Vector((target[0], -target[2], target[1]))
    obj.rotation_euler = (focus-obj.location).to_track_quat('-Z', 'Y').to_euler()
    return obj


def bake_gallery():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.cycles.sample_clamp_indirect = 1.5
    scene.cycles.max_bounces = 5
    set_world((0.47, 0.56, 0.74), 0.27)
    # Bake the shadows of the bronze grid into the paving.
    glass = bpy.data.objects['Canopy Glass']
    glass.hide_render = True
    warm, daylight = (1, 0.86, 0.71), (0.88, 0.91, 1)
    lights = [
        aimed_light('Afternoon sun', 'SUN', afternoon_sun, (0, 0, 0), (1, 0.88, 0.72), 2.0, 0.72),
        aimed_light('Entry ceiling spill', 'AREA', (0, 4.97, 1), (0, 0, 1), daylight, 190, 3.1),
    ]
    for z in (2, -20):
        lights.append(aimed_light('Reflected hall light', 'AREA', (0, 4.65, z), (0, 7.9, z), warm, 89, 2.9))
    lights.append(aimed_light('Entry spill', 'AREA', (0, 4.8, 6.8), (0, 1.4, 1), warm, 96, 2.35))
    finale_z = -bpy.data.objects['EXHIBIT_FINALE'].location.y
    lights.append(aimed_light('Alcove ceiling spill', 'AREA', (0, 3.78, finale_z+1.7), (0, 0, finale_z+0.4), warm, 52, 1.15))
    lights.append(aimed_light('Finale surround spill', 'AREA', (0, 3.9, finale_z+2.6), (0, 2.25, finale_z), (1, 0.69, 0.44), 113, 1.28))
    lights.append(aimed_light('Alcove lintel spill', 'AREA', (0, 4.7, -20.9), (0, 2.6, -23), warm, 106, 1.42))
    hall = architecture['hall']
    for wing in hall['wings']:
        side = wing['side']
        center = side * (hall['halfWidth'] + wing['outerX']) / 2
        tint = warm if side < 0 else (1, 0.86, 0.7)
        for z in wing['doorZ']:
            lights.append(aimed_light('Side gallery spill', 'AREA', (center, 3.46, z), (center, 0.85, z-0.4), tint, 82, 1.36))
        for exhibit in wing['exhibits']:
            z = exhibit['z']
            lights.append(aimed_light('Reflected side gallery light', 'AREA', (center, 2.83, z), (side*wing['outerX'], 3.6, z), tint, 27, 0.92))
    salon_z = hall['salon']['z']
    lights.append(aimed_light('New Wing threshold spill', 'AREA', (hall['halfWidth']+0.65, 2.95, salon_z), (hall['halfWidth']-1.4, 0.3, salon_z), warm, 115, 1.05))
    lights.append(aimed_light('New Wing lintel spill', 'AREA', (hall['halfWidth']-1.8, 3.95, salon_z+0.1), (hall['halfWidth']-0.05, 2.65, salon_z), warm, 91, 0.94))
    # Picture lights stay with the runtime exhibits so empty anchors do not cast a spill.

    receivers = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and obj != glass]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in receivers:
        channel = obj.data.uv_layers.new(name='BakedLight', do_init=False)
        obj.data.uv_layers.active = channel
        for polygon in obj.data.polygons:
            polygon.select = True
        obj.select_set(True)
    bpy.context.view_layer.objects.active = receivers[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(65), island_margin=0.0)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=0.0025)
    bpy.ops.object.mode_set(mode='OBJECT')

    atlas = bpy.data.images.new('Gallery bounce', width=1536, height=1536, alpha=False, float_buffer=True)
    targets = []
    for obj in receivers:
        nodes = obj.active_material.node_tree.nodes
        target = nodes.new('ShaderNodeTexImage')
        target.image = atlas
        nodes.active = target
        targets.append((obj, nodes, target))
    # Keep albedo in the primary UV set and bake illumination alone on the secondary set.
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    bpy.ops.object.bake(type='DIFFUSE', uv_layer='BakedLight', margin=5, margin_type='EXTEND')
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    atlas.save_render(str(output / 'gallery-light.png'), scene=scene)
    for obj, nodes, target in targets:
        nodes.remove(target)
        obj.data.uv_layers.active_index = 0
    for lamp in lights:
        bpy.data.objects.remove(lamp, do_unlink=True)
    glass.hide_render = False


def export(name, builder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts.clear()
    materials.clear()
    material('Pavers', '958c7c', 0.91, texture='pavers')
    interior = name == 'gallery'
    material('Limestone', 'b8aa97', 0.84, texture='gallery-stone' if interior else 'limestone')
    material('Trim', 'e5d4b6' if interior else 'd3bd9d', 0.78)

    if interior:
        material('Canopy Glass', 'c8d9df', 0.24, glow=0.15)
        materials['Canopy Glass'].node_tree.nodes.get('Principled BSDF').inputs['Alpha'].default_value = 0.20
        material('Canopy Bronze', '71634d', 0.48, 0.36)
        material('Warm Plaster', 'e1d9c9', 0.90, texture='plaster')
        material('Limestone Paving', 'c6bcaa', 0.81, texture='stone-paving')
        material('Vault', 'c5baa6', 0.85)
        material('Coffer', 'e2d9c7', 0.88)
        material('Floor Inlay', '988e79', 0.80)
        material('Alcove Stone', 'cbb497', 0.81)
    else:
        material('Doric Shaft', 'ddd2be', 0.86)
        material('Tympanum', 'c7baa5', 0.86)
        material('Triglyph', 'cfbfa8', 0.83)
    builder()
    build_meshes(shared_edges=interior)
    if interior:
        bake_gallery()
    bpy.ops.export_scene.gltf(filepath=str(output / f'{name}.glb'), export_format='GLB', export_yup=True)


builders = {'courtyard': courtyard, 'gallery': gallery}
requested = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else builders
for room in requested:
    export(room, builders[room])
