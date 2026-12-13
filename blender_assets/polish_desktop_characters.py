"""Desktop character look development, Blender 5.3.

Works from the current runtime GLBs (the old rigged .blend files have fewer
actions). Keeps geometry, skinning, atlas UVs, clip names and cosmetic contracts.
Material detail is stored in portable tangent normal / packed roughness maps;
there are no Blender-only procedural shaders in the exported characters.

blender -b --factory-startup -P polish_desktop_characters.py -- fred
blender -b --factory-startup -P polish_desktop_characters.py -- grimmy
"""
from pathlib import Path
import sys
import os
import json
import struct
import shutil
import math
import copy
import hashlib
import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
BACKUP = ROOT / 'output/backups/2026-12-07-art'
OUTPUT = ROOT / 'output/character-polish'
BLENDS = ROOT / 'blender_assets/blend'


def read_glb(path):
    data = Path(path).read_bytes()
    count = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + count])
    offset = 20 + count + 8
    binary = data[offset:offset + doc['buffers'][0]['byteLength']]
    return doc, binary


def transplant_blender_materials(original, authored, output):
    """Keep animation interpolation/keyframes and geometry bit-for-bit intact.

    Blender re-sampling can subtly change a short stumble/slide even with the
    same clip duration. Only material graphs and their embedded images cross
    back from Blender; runtime skin/animation/mesh data never get re-encoded.
    """
    original_doc, original_bin = read_glb(original)
    authored_doc, authored_bin = read_glb(authored)
    doc = copy.deepcopy(original_doc)
    binary = bytearray(original_bin)

    def image_data(document, buffer, image):
        view = document['bufferViews'][image['bufferView']]
        offset = view.get('byteOffset', 0)
        return buffer[offset:offset + view['byteLength']]

    image_lookup = {
        (image['mimeType'], hashlib.sha256(image_data(doc, binary, image)).hexdigest()): index
        for index, image in enumerate(doc.get('images', []))
    }
    image_mapping = {}
    for index, image in enumerate(authored_doc.get('images', [])):
        pixels = image_data(authored_doc, authored_bin, image)
        key = (image['mimeType'], hashlib.sha256(pixels).hexdigest())
        if key not in image_lookup:
            while len(binary) % 4:
                binary.append(0)
            view_index = len(doc['bufferViews'])
            doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(pixels)})
            binary.extend(pixels)
            image_lookup[key] = len(doc.setdefault('images', []))
            doc['images'].append({'bufferView': view_index, 'mimeType': image['mimeType'],
                                  'name': image.get('name', f'desktop_image_{index}')})
        image_mapping[index] = image_lookup[key]
    sampler_mapping = {}
    for index, sampler in enumerate(authored_doc.get('samplers', [])):
        samplers = doc.setdefault('samplers', [])
        if sampler not in samplers:
            samplers.append(copy.deepcopy(sampler))
        sampler_mapping[index] = samplers.index(sampler)
    texture_mapping = {}
    for index, texture in enumerate(authored_doc.get('textures', [])):
        texture = copy.deepcopy(texture)
        texture['source'] = image_mapping[texture['source']]
        if 'sampler' in texture:
            texture['sampler'] = sampler_mapping[texture['sampler']]
        texture_mapping[index] = len(doc.setdefault('textures', []))
        doc['textures'].append(texture)

    def remap_texture_info(value):
        if not isinstance(value, dict):
            return
        for key, item in value.items():
            if key.endswith('Texture') and isinstance(item, dict) and 'index' in item:
                item['index'] = texture_mapping[item['index']]
            else:
                remap_texture_info(item)

    authored_materials = {m['name']: m for m in authored_doc['materials']}
    for index, material in enumerate(doc['materials']):
        replacement = copy.deepcopy(authored_materials[material['name']])
        remap_texture_info(replacement)
        doc['materials'][index] = replacement
    doc['extensionsUsed'] = sorted(set(doc.get('extensionsUsed', [])) | set(authored_doc.get('extensionsUsed', [])))
    doc['buffers'][0]['byteLength'] = len(binary)
    for key in ('meshes', 'nodes', 'skins', 'animations', 'accessors'):
        if doc.get(key) != original_doc.get(key):
            raise RuntimeError(f'Non-material runtime contract changed: {key}')
    if binary[:len(original_bin)] != original_bin:
        raise RuntimeError('Original geometry/animation buffer changed')
    encoded = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode('utf8')
    encoded += b' ' * (-len(encoded) % 4)
    binary.extend(b'\0' * (-len(binary) % 4))
    total = 12 + 8 + len(encoded) + 8 + len(binary)
    data = (struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(encoded), b'JSON') + encoded
            + struct.pack('<I4s', len(binary), b'BIN\0') + binary)
    Path(output).write_bytes(data)


def glb_info(path):
    data = Path(path).read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + size])
    accessors = doc.get('accessors', [])
    triangles = sum(accessors[p['indices']]['count'] // 3
                    for m in doc.get('meshes', []) for p in m['primitives']
                    if p.get('mode', 4) == 4 and 'indices' in p)
    return {
        'bytes': len(data), 'triangles': triangles,
        'meshes': len(doc.get('meshes', [])),
        'materials': [m.get('name', '') for m in doc.get('materials', [])],
        'clips': [a.get('name', '') for a in doc.get('animations', [])],
        'clip_durations': {a.get('name', ''): max(
            (accessors[s['input']].get('max', [0])[0] for s in a.get('samplers', [])), default=0)
            for a in doc.get('animations', [])},
        'joints': [len(s['joints']) for s in doc.get('skins', [])],
        'cosmetics': sorted(n['name'] for n in doc.get('nodes', []) if n.get('name', '').startswith('Skin_')),
        'normal_maps': sum('normalTexture' in m for m in doc.get('materials', [])),
    }


def image_pixels(image, size):
    source = image.copy()
    source.scale(size, size)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    source.pixels.foreach_get(pixels)
    bpy.data.images.remove(source)
    return pixels.reshape(size, size, 4)[:, :, :3].copy()


def make_image(name, rgb, linear=True):
    h, w, _ = rgb.shape
    image = bpy.data.images.new(name, width=w, height=h, alpha=False)
    image.colorspace_settings.name = 'Non-Color' if linear else 'sRGB'
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0, 1)
    image.pixels.foreach_set(rgba.ravel())
    image.file_format = 'PNG'
    image.pack()
    return image


def smooth_mask(mask, passes=3):
    for _ in range(passes):
        mask = (mask * 4 + np.roll(mask, 1, 0) + np.roll(mask, -1, 0)
                + np.roll(mask, 1, 1) + np.roll(mask, -1, 1)) / 8
    return mask


def portable_surface_maps(character, material):
    tree = material.node_tree
    principled = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    color = next(n.image for n in tree.nodes if n.type == 'TEX_IMAGE'
                 and n.image and 'albedo' in n.image.name.lower())
    size = 768
    rgb = image_pixels(color, size)
    # Image.pixels follows the source image's encoding for byte images. Relative
    # colour differences identify the existing atlas's broad material families.
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    maximum = rgb.max(axis=2)
    minimum = rgb.min(axis=2)
    saturation = maximum - minimum
    lum = r * .2126 + g * .7152 + b * .0722
    if character == 'fred':
        skin = smooth_mask(((r > g * 1.08) & (r < g * 1.65) &
                            (g > b * 1.05) & (lum > .16)).astype(np.float32))
        hair = smooth_mask(((r > g * 1.48) & (g > b * 1.5)).astype(np.float32))
        denim = smooth_mask(((b > r * 1.12) & (b > g * 1.03) & (lum < .48)).astype(np.float32))
        cotton = smooth_mask(((saturation < .16) & (lum > .5)).astype(np.float32))
        canvas = smooth_mask(((r > g * 2) & (r > b * 1.7) & (g < .24)).astype(np.float32))
        cloth = np.clip(cotton + denim + canvas, 0, 1)
        rough = .69 + denim * .12 + cotton * .11 + canvas * .1 - skin * .15 - hair * .12
        metal = np.zeros_like(rough)
        grain_amount = .013 + cloth * .035 + hair * .018 - skin * .005
    else:
        cloth = smooth_mask(((lum < .2) & (b >= g * .95)).astype(np.float32))
        bone = smooth_mask(((r > b * 1.03) & (g > b * 1.02) & (lum > .38)).astype(np.float32))
        steel = smooth_mask(((saturation < .1) & (lum > .38)).astype(np.float32))
        gold = smooth_mask(((r > b * 1.35) & (g > b * 1.15) & (lum > .18) & (lum < .65)).astype(np.float32))
        wood = smooth_mask(((r > g * 1.18) & (g > b * 1.08) & (lum < .25)).astype(np.float32))
        rough = .63 + cloth * .22 + wood * .09 - steel * .27 - gold * .2 - bone * .06
        metal = np.clip(steel * .9 + gold * .86, 0, .94)
        grain_amount = .012 + cloth * .047 + bone * .009 + wood * .02

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    rng = np.random.default_rng(730 if character == 'fred' else 731)
    # Tangent directions are high-frequency, low-amplitude threads. A subtle
    # broad component breaks the plastic smoothness without changing silhouette.
    grain = rng.random((size, size), dtype=np.float32) - .5
    grain = (grain + np.roll(grain, 1, 0) + np.roll(grain, 1, 1)) / 3
    warp = .5 + .5 * np.sin(xx * math.pi * .82) * np.sin(yy * math.pi * .79)
    weave = np.sin(xx * 2.35 + np.sin(yy * .017) * .6) * .55 + np.sin(yy * 2.17) * .45
    height = (weave * .55 + grain * .8) * grain_amount
    # Fold/crease detail from the *local* atlas intensity. Suppress pigment/UV
    # island boundaries so the seam between hair and a white shirt never bevels.
    local = lum.copy()
    for _ in range(4):
        local = (local * 4 + np.roll(local, 1, 0) + np.roll(local, -1, 0)
                 + np.roll(local, 1, 1) + np.roll(local, -1, 1)) / 8
    edge = np.max(np.abs(rgb - np.roll(rgb, 2, 0)), axis=2)
    edge = np.maximum(edge, np.max(np.abs(rgb - np.roll(rgb, 2, 1)), axis=2))
    pigment_safe = smooth_mask((edge < .055).astype(np.float32), 2)
    height += (lum - local) * cloth * pigment_safe * .1
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 2.0
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 2.0
    vectors = np.stack((-dx, -dy, np.ones_like(dx)), axis=2)
    vectors /= np.linalg.norm(vectors, axis=2, keepdims=True)
    normal = make_image(f'{character}_desktop_micro_normal', vectors * .5 + .5)

    # Retain broad metal intent from the existing map if present (especially
    # small buckles) while replacing the uniform lacquer with real fabric/skin.
    old_orm = next((n.image for n in tree.nodes if n.type == 'TEX_IMAGE'
                    and n.image and 'albedo' not in n.image.name.lower()
                    and 'emission' not in n.image.name.lower()), None)
    if old_orm:
        old = image_pixels(old_orm, size)
        metal = np.maximum(metal, old[:, :, 2] * .86)
    rough = np.clip(rough + grain * .06 + (warp - .5) * .025, .27, .92)
    # Three.js glTF uses G=roughness, B=metalness. R stays white; painted atlas
    # shadows are not added again as AO, preventing double-dark eye sockets.
    orm = make_image(f'{character}_desktop_roughness_metallic',
                     np.stack((np.ones_like(rough), rough, metal), axis=2))
    for socket in ('Roughness', 'Metallic', 'Normal'):
        for link in list(principled.inputs[socket].links):
            tree.links.remove(link)
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.label = 'Desktop woven cotton / skin / worn metal surface'
    tex.image = orm
    separate = tree.nodes.new('ShaderNodeSeparateColor')
    separate.mode = 'RGB'
    tree.links.new(tex.outputs['Color'], separate.inputs['Color'])
    tree.links.new(separate.outputs['Green'], principled.inputs['Roughness'])
    tree.links.new(separate.outputs['Blue'], principled.inputs['Metallic'])
    ntex = tree.nodes.new('ShaderNodeTexImage')
    ntex.image = normal
    normal_node = tree.nodes.new('ShaderNodeNormalMap')
    normal_node.inputs['Strength'].default_value = .65
    tree.links.new(ntex.outputs['Color'], normal_node.inputs['Color'])
    tree.links.new(normal_node.outputs['Normal'], principled.inputs['Normal'])
    principled.inputs['Specular IOR Level'].default_value = .38
    for name, roughness in [('Skin_Steel', .34), ('Skin_Gold', .32),
                            ('Skin_DarkSteel', .43), ('Skin_DarkLeather', .65),
                            ('Skin_NinjaCloth', .85), ('Skin_BlackVelvet', .9),
                            ('Skin_Crimson', .77), ('Skin_Ivory', .54)]:
        cosmetic = bpy.data.materials.get(name)
        if cosmetic:
            bsdf = next(n for n in cosmetic.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs['Roughness'].default_value = roughness
            if name in ('Skin_NinjaCloth', 'Skin_BlackVelvet', 'Skin_Crimson', 'Skin_DarkLeather'):
                bsdf.inputs['Metallic'].default_value = 0
    return {'normal_size': [size, size], 'roughness_range': [float(rough.min()), float(rough.max())]}


def bounds(meshes):
    points = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector(tuple(min(p[k] for p in points) for k in range(3)))
    hi = Vector(tuple(max(p[k] for p in points) for k in range(3)))
    return lo, hi


def render_setup(character, meshes):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = 850
    scene.render.resolution_y = 1050
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = 0
    world = scene.world or bpy.data.worlds.new('Desktop_Review_Studio')
    scene.world = world
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (.09, .105, .13, 1)
    bg.inputs[1].default_value = .5
    for obj in meshes:
        if obj.name.startswith('Skin_'):
            obj.hide_render = True
    body = [o for o in meshes if not o.name.startswith('Skin_')]
    lo, hi = bounds(body)
    center = (lo + hi) * .5
    height = hi.z - lo.z
    camera_data = bpy.data.cameras.new('Desktop_Review_Camera')
    camera = bpy.data.objects.new('Desktop_Review_Camera', camera_data)
    scene.collection.objects.link(camera)
    camera_data.type = 'ORTHO'
    camera_data.ortho_scale = height * 1.22
    camera.location = center + Vector((height * .8, -height * 2.7, height * .35))
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = camera
    for name, offset, power, color, size in [
        ('Desktop_Key', (-2.3, -3, 3), 320, (1, .89, .77), 2.8),
        ('Desktop_Fill', (2, -1.5, 1.5), 140, (.72, .84, 1), 3.5),
        ('Desktop_Rim', (1, 2, 2.5), 340, (.83, .9, 1), 2),
    ]:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy = power
        light.shape = 'DISK'
        light.size = size
        light.color = color
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = center + Vector(offset)
        obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()
    return camera, center, height


def render(path):
    bpy.context.scene.render.filepath = str(path)
    result = bpy.ops.render.render(write_still=True)
    if 'FINISHED' not in result:
        raise RuntimeError(f'Render failed: {path}')


def main():
    character = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'fred'
    if character not in ('fred', 'grimmy'):
        raise ValueError('Expected fred or grimmy')
    BACKUP.mkdir(parents=True, exist_ok=True)
    OUTPUT.mkdir(parents=True, exist_ok=True)
    destination = ROOT / f'public/models/{character}.glb'
    original = BACKUP / f'{character}.glb'
    if not original.exists():
        shutil.copy2(destination, original)
    before = glb_info(original)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # All current runtime clips are sampled at 30 Hz. Importing at the factory
    # 24 Hz and re-exporting would round non-integer frame endpoints shorter.
    bpy.context.scene.render.fps = 30
    bpy.ops.import_scene.gltf(filepath=str(original))
    # Importer's custom-bone-shape Icosphere is not part of the game mesh.
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH'
              and o.name.startswith(('SM_', 'Skin_'))]
    arms = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
    for arm in arms:
        arm.data.pose_position = 'REST'
        if arm.animation_data:
            arm.animation_data.action = None
            for track in arm.animation_data.nla_tracks:
                track.mute = True
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    lo, hi = bounds([o for o in meshes if not o.name.startswith('Skin_')])
    geometry = {'dimensions_m': [round(v, 5) for v in (hi - lo)],
                'objects': len(meshes), 'vertices': sum(len(o.data.vertices) for o in meshes),
                'nonfinite_vertices': sum(not all(math.isfinite(v) for v in vert.co) for o in meshes for vert in o.data.vertices),
                'uv_missing': [o.name for o in meshes if not o.data.uv_layers and not o.name.startswith('Skin_')]}
    camera, center, height = render_setup(character, meshes)
    render(OUTPUT / f'{character}_before.png')
    body_mat = bpy.data.materials.get('PBR_Material')
    if body_mat is None:
        raise RuntimeError('Current runtime body atlas material missing')
    maps = portable_surface_maps(character, body_mat)
    render(OUTPUT / f'{character}_desktop_polished.png')
    camera.data.ortho_scale = height * .61
    target = center + Vector((0, 0, height * .22))
    camera.location = target + Vector((height * .35, -height * 2.7, height * .12))
    camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
    render(OUTPUT / f'{character}_desktop_closeup.png')
    for arm in arms:
        arm.data.pose_position = 'POSE'
    for mesh in meshes:
        mesh.select_set(True)
    for arm in arms:
        arm.select_set(True)
    for obj in bpy.context.scene.objects:
        if obj.type not in ('MESH', 'ARMATURE'):
            obj.select_set(False)
    # Packed images make the delivered .blend self-contained.
    camera.data.ortho_scale = height * 1.22
    camera.location = center + Vector((height * .8, -height * 2.7, height * .35))
    camera.rotation_euler = (center - camera.location).to_track_quat('-Z', 'Y').to_euler()
    blend = BLENDS / f'{character}_desktop_polished.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    # The editable file opens with the classic costume visible; the runtime GLB
    # contains all alternatives for FredAvatar's Skin_* visibility switches.
    for mesh in meshes:
        mesh.hide_render = False
    temp = OUTPUT / f'{character}_desktop_candidate.glb'
    result = bpy.ops.export_scene.gltf(
        filepath=str(temp), export_format='GLB', use_selection=True,
        export_animations=True, export_animation_mode='ACTIONS',
        export_anim_single_armature=True, export_skins=True,
        export_image_format='AUTO', export_tangents=True,
        export_cameras=False, export_lights=False,
    )
    if 'FINISHED' not in result:
        raise RuntimeError('GLB export did not finish')
    # Keep authored candidate as review evidence, but copy only its portable
    # shaders/maps into the exact original geometry and animation container.
    material_candidate = OUTPUT / f'{character}_desktop_material_export.glb'
    os.replace(temp, material_candidate)
    transplant_blender_materials(original, material_candidate, temp)
    after = glb_info(temp)
    if set(after['clips']) != set(before['clips']):
        raise RuntimeError(f'Animation contract changed: {after["clips"]}')
    for clip, duration in before['clip_durations'].items():
        if abs(after['clip_durations'].get(clip, -999) - duration) > .0001:
            raise RuntimeError(f'Animation length changed for {clip}')
    if after['joints'] != before['joints'] or after['cosmetics'] != before['cosmetics']:
        raise RuntimeError('Skin/cosmetic contract changed')
    if after['triangles'] != before['triangles']:
        raise RuntimeError('Geometry triangle count changed')
    if set(after['materials']) != set(before['materials']):
        raise RuntimeError('Material contract changed')
    if after['bytes'] > before['bytes'] * 1.7:
        raise RuntimeError(f'Export exceeds download budget: {after["bytes"]}')
    if after['normal_maps'] < 1 or geometry['nonfinite_vertices'] or geometry['uv_missing']:
        raise RuntimeError('Surface/geometry validation failed')
    # Only replace runtime assets after all contracts have been checked.
    replacement = destination.with_suffix('.desktop.tmp')
    shutil.copyfile(temp, replacement)
    os.replace(replacement, destination)
    report = {'blender': bpy.app.version_string, 'character': character,
              'before': before, 'after': after, 'geometry': geometry,
              'maps': maps, 'runtime_geometry_animation_binary_preserved': True,
              'blend': str(blend), 'export': str(destination)}
    (OUTPUT / f'{character}_audit.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf8')
    print('CHARACTER_POLISH_AUDIT', json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    main()
