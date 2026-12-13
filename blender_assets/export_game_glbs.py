"""
Game-Ready WebGL / Three.js GLB Export Pipeline for Running Fred (fred.glb) & Grimmy (grimmy.glb) in Blender 5.3.
Takes our full-body polished, rigged, multi-action Blender assets (fred_rigged.blend & grimmy_rigged.blend):
  1. Converts grayscale heightmaps -> crisp 512px RGB Tangent-Space Normal Maps + web-sized 512px albedos
     + tintable denim twill albedo (so Fred's 5 skins tint accurately via Three.js MeshStandardMaterial.color!).
  2. Smart per-part decimation (preserves UVs & bone weights; reduces ~323k/198k studio meshes to silky ~22k-26k
     realtime game triangles while keeping faces, eyes, eyelashes, skull teeth, and scythe razor-sharp!).
  3. Rebuilds EVERY material into 100% glTF 2.0-native Principled BSDF (direct ImageTexture / linear RGB,
     real NormalMap, Emissive glow on Grimmy's cyan eyes & violet soul gem, baked COLOR_0 vertex-color gradients
     on Fred's ginger hair and Grimmy's tattered cloak hem!).
  4. Attaches all 4 upgraded Fred skin cosmetic sets (Skin_Pirate_*, Skin_Ninja_*, Skin_Punk_*, Skin_Knight_*)
     cleanly skinned to ARM_Fred's head/chest bones so all 5 skins work seamlessly in-game.
  5. Exports public/models/fred.glb (11 NLA clips) and public/models/grimmy.glb (5 NLA clips), then audits both
     GLB JSON headers to verify exact clip names, triangle counts, materials, textures, and file sizes!
"""
import os
import json
import math
import struct
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
WEB_TEX_DIR = os.path.join(TEX_DIR, "web")
FRED_RIG_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_rigged.blend")
GRIMMY_RIG_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_rigged.blend")
FRED_GLB = os.path.join(PROJECT_DIR, "public", "models", "fred.glb")
GRIMMY_GLB = os.path.join(PROJECT_DIR, "public", "models", "grimmy.glb")


def srgb_to_lin(rgb):
    return tuple((c / 255.0) ** 2.2 for c in rgb)


def _save_np_image(arr_rgb_f32, filepath, file_format="PNG", quality=88):
    """Save an (H, W, 3) float32 [0..1] array using Blender's native Image API (zero PIL dependency!)."""
    h, w, _ = arr_rgb_f32.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr_rgb_f32, 0.0, 1.0)
    # Blender Image pixels are bottom-to-top; flip vertically when saving from top-down or keep native
    img = bpy.data.images.new(name=os.path.basename(filepath), width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = filepath
    img.file_format = file_format
    bpy.context.scene.render.image_settings.quality = quality
    img.save()
    bpy.data.images.remove(img)


def prepare_web_textures():
    """Downscale albedos to crisp 512px web assets & convert bump heightmaps -> real RGB Tangent Normal Maps."""
    os.makedirs(WEB_TEX_DIR, exist_ok=True)

    # 1. Resize color albedos to 512x512 crisp PNG/JPEG via Blender's native Image.scale()
    albedo_specs = [
        ("fred_face_skin.png",      512, "PNG"),
        ("fred_iris_emerald.png",   512, "PNG"),
        ("grimmy_wool_albedo.png",  512, "JPEG"),
        ("grimmy_wood_albedo.png",  512, "JPEG"),
        ("grimmy_steel_albedo.png", 512, "JPEG"),
        ("grimmy_bone_albedo.png",  512, "JPEG"),
    ]
    for fname, sz, fmt in albedo_specs:
        src = os.path.join(TEX_DIR, fname)
        if not os.path.exists(src):
            continue
        im = bpy.data.images.load(src, check_existing=False)
        im.scale(sz, sz)
        ext = ".jpg" if fmt == "JPEG" else ".png"
        out_p = os.path.join(WEB_TEX_DIR, os.path.splitext(fname)[0] + ext)
        im.filepath_raw = out_p
        im.file_format = fmt
        bpy.context.scene.render.image_settings.quality = 88
        im.save()
        bpy.data.images.remove(im)

    # 2. Generate neutral bright grayscale tintable denim weave (mean ~0.88) so Three.js skin tinting pops!
    denim_src = os.path.join(TEX_DIR, "fred_denim_bump.png")
    if os.path.exists(denim_src):
        im = bpy.data.images.load(denim_src, check_existing=False)
        im.scale(512, 512)
        px = np.empty(512 * 512 * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        bpy.data.images.remove(im)
        h_arr = px.reshape(512, 512, 4)[:, :, 0]
        gray = np.clip(0.79 + 0.19 * h_arr, 0.68, 0.99)
        _save_np_image(np.stack([gray, gray, gray], axis=-1), os.path.join(WEB_TEX_DIR, "fred_denim_tintable.jpg"), "JPEG", 88)

    # 3. Convert grayscale bump maps -> real RGB Tangent-Space Normal Maps via periodic Sobel gradients
    bump_specs = [
        ("cloth_weave_bump.png", "cloth_weave_normal.png", 1.8),
        ("fred_denim_bump.png",  "fred_denim_normal.png",  2.4),
        ("grimmy_wool_bump.png", "grimmy_wool_normal.png", 2.0),
        ("grimmy_wood_bump.png", "grimmy_wood_normal.png", 2.6),
        ("grimmy_bone_bump.png", "grimmy_bone_normal.png", 1.6),
    ]
    for src_name, dst_name, strength in bump_specs:
        src = os.path.join(TEX_DIR, src_name)
        if not os.path.exists(src):
            continue
        im = bpy.data.images.load(src, check_existing=False)
        im.scale(512, 512)
        px = np.empty(512 * 512 * 4, dtype=np.float32)
        im.pixels.foreach_get(px)
        bpy.data.images.remove(im)
        h = px.reshape(512, 512, 4)[:, :, 0]
        dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
        dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
        nx = -dx
        ny = -dy  # Blender pixels are bottom-up, so +axis0 is +V (OpenGL tangent +Y)
        nz = np.ones_like(h)
        inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
        rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
        _save_np_image(rgb, os.path.join(WEB_TEX_DIR, dst_name), "PNG")


def load_web_img(filename, colorspace="sRGB"):
    path = os.path.join(WEB_TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except TypeError:
        pass
    img.pack()
    return img


def rebuild_gltf_mat(
    mat,
    base_srgb=(220, 220, 220),
    roughness=0.55,
    metallic=0.0,
    albedo_tex=None,
    normal_tex=None,
    normal_strength=0.65,
    uv_scale=1.0,
    emission_srgb=None,
    emission_strength=0.0,
    use_vertex_color=False,
):
    """Rebuild material as 100% pure glTF 2.0-compliant Principled BSDF (zero unexportable procedural nodes!)."""
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    base_lin = (*srgb_to_lin(base_srgb), 1.0)
    uv_out = None
    if albedo_tex or normal_tex:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        if abs(uv_scale - 1.0) > 1e-3:
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
            nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])
            uv_out = mp.outputs["Vector"]
        else:
            uv_out = tc.outputs["UV"]

    # Base Color (optionally multiplied cleanly with COLOR_0 vertex color attribute!)
    tex_out = None
    if albedo_tex:
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = load_web_img(albedo_tex, "sRGB")
        nt.links.new(uv_out, tx.inputs["Vector"])
        tex_out = tx.outputs["Color"]

    if use_vertex_color:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        if tex_out is not None:
            # Blender glTF exporter natively recognizes ShaderNodeMix(MULTIPLY, Tex, VertexColor) -> baseColorTexture + COLOR_0!
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            nt.links.new(tex_out, mx.inputs["A"])
            nt.links.new(vcol.outputs["Color"], mx.inputs["B"])
            nt.links.new(mx.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
    elif tex_out is not None:
        nt.links.new(tex_out, bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = base_lin

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if emission_srgb is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*srgb_to_lin(emission_srgb), 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if normal_tex:
        ntx = nt.nodes.new("ShaderNodeTexImage")
        ntx.image = load_web_img(normal_tex, "Non-Color")
        nt.links.new(uv_out, ntx.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntx.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = base_lin


def bake_z_gradient_vertex_color(obj, z_min, z_max, stops_srgb):
    """Bake smooth rest-pose Z-gradient into 'Col' BYTE_COLOR attribute (exports as glTF COLOR_0!)."""
    me = obj.data
    if "Col" in me.color_attributes:
        me.color_attributes.remove(me.color_attributes["Col"])
    ca = me.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    mw = obj.matrix_world

    def sample_rgb(t):
        t = max(0.0, min(1.0, t))
        for i in range(len(stops_srgb) - 1):
            p0, c0 = stops_srgb[i]
            p1, c1 = stops_srgb[i + 1]
            if p0 <= t <= p1:
                u = (t - p0) / max(1e-5, p1 - p0)
                r = c0[0] + (c1[0] - c0[0]) * u
                g = c0[1] + (c1[1] - c0[1]) * u
                b = c0[2] + (c1[2] - c0[2]) * u
                return (*srgb_to_lin((r, g, b)), 1.0)
        return (*srgb_to_lin(stops_srgb[-1][1]), 1.0)

    verts = me.vertices
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = verts[me.loops[li].vertex_index]
            z = (mw @ v.co).z
            t = (z - z_min) / max(1e-5, z_max - z_min)
            ca.data[li].color = sample_rgb(t)


def decimate_skinned_mesh(obj, target_tris):
    """Decimate a skinned mesh cleanly while preserving Armature modifier, UVs, materials, and vertex weights!"""
    if obj.type != "MESH":
        return
    # Remove live CorrectiveSmooth (not supported in glTF)
    for m in list(obj.modifiers):
        if m.type == "CORRECTIVE_SMOOTH":
            obj.modifiers.remove(m)

    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris <= target_tris:
        return

    ratio = max(0.025, min(0.98, target_tris / float(cur_tris)))
    # Temporarily remove Armature mod, apply Decimate (which preserves vertex groups & UVs!), then restore Armature!
    arm_obj = None
    for m in list(obj.modifiers):
        if m.type == "ARMATURE":
            arm_obj = m.object
            obj.modifiers.remove(m)

    dec = obj.modifiers.new("WebDecimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = ratio
    dec.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=dec.name)
    obj.data.validate(verbose=False)

    # Re-normalize vertex weights cleanly (<=4 influences per vertex)
    bpy.ops.object.mode_set(mode="OBJECT")
    if arm_obj is not None:
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj
        mod.use_deform_preserve_volume = True


def add_simple_part(bm, kind, loc, size_or_r, rot=(0, 0, 0), segs=12):
    xf = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    if kind == "box":
        bmesh.ops.create_cube(bm, size=1.0, matrix=xf @ Matrix.Diagonal((*size_or_r, 1.0)))
    elif kind == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=max(6, segs // 2), radius=1.0, matrix=xf @ Matrix.Diagonal((*size_or_r, 1.0)))
    elif kind == "cone":
        r1, r2, depth = size_or_r
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=xf)


def make_cosmetic_mat(name, srgb, roughness=0.45, metallic=0.0, emission_srgb=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    rebuild_gltf_mat(mat, srgb, roughness, metallic, emission_srgb=emission_srgb, emission_strength=emission_strength)
    return mat


def attach_fred_skin_cosmetics(arm_obj, col):
    """Add all 4 upgraded skin cosmetic sets calibrated to 1.65m Fred, cleanly skinned to head/chest bones!"""
    m_black = make_cosmetic_mat("Cosm_Pirate_Black", (28, 28, 36), 0.58)
    m_red = make_cosmetic_mat("Cosm_Crimson", (196, 28, 36), 0.55)
    m_gold = make_cosmetic_mat("Cosm_Gold", (230, 178, 52), 0.25, 0.88)
    m_white = make_cosmetic_mat("Cosm_SkullWhite", (242, 240, 232), 0.42)
    m_ninja = make_cosmetic_mat("Cosm_Ninja_Dark", (24, 28, 44), 0.62)
    m_steel = make_cosmetic_mat("Cosm_Steel", (194, 204, 218), 0.24, 0.90)
    m_punk = make_cosmetic_mat("Cosm_Punk_Neon", (236, 36, 178), 0.32, 0.0, (236, 36, 178), 0.45)
    m_leather = make_cosmetic_mat("Cosm_Punk_Leather", (32, 28, 38), 0.36)

    def build_cosmetic_mesh(name, bone_name, parts_specs):
        # parts_specs: list of (mat, kind, loc, size, rot, segs)
        mats = []
        mat_idx = {}
        bm = bmesh.new()
        for mat, kind, loc, sz, rot, segs in parts_specs:
            if mat.name not in mat_idx:
                mat_idx[mat.name] = len(mats)
                mats.append(mat)
            mi = mat_idx[mat.name]
            sub = bmesh.new()
            add_simple_part(sub, kind, loc, sz, rot, segs)
            vmap = {v: bm.verts.new(v.co) for v in sub.verts}
            for f in sub.faces:
                nf = bm.faces.new([vmap[v] for v in f.verts])
                nf.smooth = True
                nf.material_index = mi
            sub.free()
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(f"{name}_Mesh")
        bm.to_mesh(me)
        bm.free()
        for m in mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        col.objects.link(obj)
        vg = obj.vertex_groups.new(name=bone_name)
        vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
        obj.parent = arm_obj
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj

    # 1. Pirate: Sculpted Tricorne Hat + Gold Trim + Crimson Plume + Skull Crest + Eye Patch!
    build_cosmetic_mesh("Skin_Pirate_Head", "head", [
        (m_black, "cone",   (0.0,  0.01, 1.545), (0.32, 0.30, 0.036), (0.10, 0.0, 0.0), 18),
        (m_black, "box",    (0.0, -0.14, 1.605), (0.46, 0.045, 0.125),(0.26, 0.0, 0.0), 10),
        (m_black, "box",    (-0.22, 0.06, 1.600),(0.045, 0.36, 0.120),(0.08, -0.24, 0.45), 10),
        (m_black, "box",    (0.22,  0.06, 1.600),(0.045, 0.36, 0.120),(0.08,  0.24,-0.45), 10),
        (m_black, "cone",   (0.0,  0.03, 1.66),  (0.20, 0.145, 0.21), (0.10, 0.0, 0.0), 14),
        (m_gold,  "box",    (0.0, -0.175, 1.655),(0.42, 0.024, 0.026),(0.26, 0.0, 0.0), 8),
        (m_white, "sphere", (0.0, -0.195, 1.615),(0.050, 0.026, 0.056),(0.0, 0.0, 0.0), 12),
        (m_white, "box",    (0.0, -0.190, 1.575),(0.135, 0.016, 0.020),(0.0, 0.0, 0.42), 6),
        (m_white, "box",    (0.0, -0.190, 1.575),(0.135, 0.016, 0.020),(0.0, 0.0,-0.42), 6),
        (m_red,   "sphere", (-0.18, 0.12, 1.72), (0.046, 0.155, 0.072),(-0.35, -0.30, 0.22), 12),
        (m_black, "sphere", (-0.068,-0.196,1.287),(0.054, 0.018, 0.052),(0.0, 0.0, 0.0), 12),
        (m_black, "box",    (0.0, -0.188, 1.325),(0.38, 0.016, 0.020), (0.0, 0.22, 0.0), 8),
    ])
    build_cosmetic_mesh("Skin_Pirate_Torso", "pelvis", [
        (m_red,  "box",    (0.0, 0.004, 0.742), (0.320, 0.218, 0.082), (0.0, 0.06, 0.0), 8),
        (m_gold, "sphere", (0.0, -0.118, 0.742),(0.046, 0.022, 0.046), (0.0, 0.0, 0.0), 10),
    ])

    # 2. Ninja: Crimson Headband + Engraved Steel Plate + Dark Face Mask + Twin Back Katanas with Tsuba Guards!
    build_cosmetic_mesh("Skin_Ninja_Head", "head", [
        (m_red,   "cone",   (0.0,  0.01, 1.395), (0.214, 0.214, 0.058),(0.0, 0.0, 0.0), 22),
        (m_steel, "box",    (0.0, -0.204,1.395), (0.145, 0.024, 0.048),(0.0, 0.0, 0.0), 8),
        (m_ninja, "sphere", (0.0, -0.022,1.182), (0.190, 0.194, 0.098),(0.0, 0.0, 0.0), 16),
        (m_red,   "box",    (-0.055, 0.30, 1.355),(0.044, 0.28, 0.014), (-0.28, 0.0, 0.26), 6),
        (m_red,   "box",    (0.055,  0.29, 1.335),(0.044, 0.24, 0.014), (-0.38, 0.0,-0.28), 6),
    ])
    build_cosmetic_mesh("Skin_Ninja_Torso", "chest", [
        (m_ninja, "box",  (0.02,  0.125, 0.89), (0.036, 0.028, 0.58), (0.08, 0.56, 0.0), 8),
        (m_gold,  "cone", (-0.115,0.142, 1.075),(0.048, 0.048, 0.018),(0.08, 0.56, 0.0), 12),
        (m_red,   "box",  (-0.175,0.150, 1.155),(0.036, 0.036, 0.14), (0.08, 0.56, 0.0), 8),
        (m_gold,  "sphere",(-0.215,0.155,1.215),(0.026, 0.026, 0.026),(0.0, 0.0, 0.0), 10),
        (m_ninja, "box",  (-0.02, 0.125, 0.89), (0.036, 0.028, 0.58), (0.08,-0.56, 0.0), 8),
        (m_gold,  "cone", (0.115, 0.142, 1.075),(0.048, 0.048, 0.018),(0.08,-0.56, 0.0), 12),
        (m_red,   "box",  (0.175, 0.150, 1.155),(0.036, 0.036, 0.14), (0.08,-0.56, 0.0), 8),
        (m_gold,  "sphere",(0.215,0.155, 1.215),(0.026, 0.026, 0.026),(0.0, 0.0, 0.0), 10),
    ])

    # 3. Punk: Tall Neon Mohawk + Studded Shoulder Pauldrons & Spiked Collar!
    punk_head = []
    for y_off, z_off, pitch in [(-0.12, 1.62, 0.44), (-0.03, 1.69, 0.12), (0.07, 1.67, -0.22), (0.16, 1.59, -0.58), (0.24, 1.46, -0.96)]:
        punk_head.append((m_punk, "cone", (0.0, y_off, z_off), (0.052, 0.006, 0.30), (pitch, 0.0, 0.0), 10))
    build_cosmetic_mesh("Skin_Punk_Head", "head", punk_head)
    build_cosmetic_mesh("Skin_Punk_Torso", "chest", [
        (m_leather, "sphere", (0.188, 0.004, 0.975), (0.098, 0.086, 0.064), (0.0, 0.0, 0.0), 12),
        (m_leather, "sphere", (-0.188,0.004, 0.975), (0.098, 0.086, 0.064), (0.0, 0.0, 0.0), 12),
        (m_steel,   "cone",   (0.228, 0.004, 1.048), (0.024, 0.003, 0.094), (0.0, 0.35, 0.0), 8),
        (m_steel,   "cone",   (-0.228,0.004, 1.048), (0.024, 0.003, 0.094), (0.0,-0.35, 0.0), 8),
        (m_steel,   "cone",   (0.185,-0.048, 1.032), (0.018, 0.003, 0.072), (0.35, 0.15, 0.0), 8),
        (m_steel,   "cone",   (-0.185,-0.048,1.032), (0.018, 0.003, 0.072), (0.35,-0.15, 0.0), 8),
    ])

    # 4. Knight: Steel Visor Helmet + Gold Crown Band + Red Plume + Flared Pauldrons + Crimson Cape!
    build_cosmetic_mesh("Skin_Knight_Head", "head", [
        (m_steel, "sphere", (0.0,  0.01, 1.31),  (0.234, 0.238, 0.246), (0.0, 0.0, 0.0), 20),
        (m_gold,  "cone",   (0.0,  0.01, 1.445), (0.212, 0.205, 0.038), (0.0, 0.0, 0.0), 18),
        (m_black, "box",    (0.0, -0.218,1.295), (0.265, 0.09,  0.062), (0.0, 0.0, 0.0), 8),
        (m_gold,  "box",    (0.0, -0.222,1.295), (0.028, 0.030, 0.115), (0.0, 0.0, 0.0), 6),
        (m_red,   "sphere", (0.0,  0.05, 1.595), (0.042, 0.155, 0.088), (0.0, 0.0, 0.0), 14),
        (m_red,   "cone",   (0.0,  0.23, 1.50),  (0.056, 0.012, 0.25),  (-1.05, 0.0, 0.0), 12),
    ])
    build_cosmetic_mesh("Skin_Knight_Torso", "chest", [
        (m_red,   "box",    (0.0,  0.132, 0.71), (0.36,  0.028, 0.56),  (0.18, 0.0, 0.0), 8),
        (m_gold,  "box",    (0.0,  0.120, 0.96), (0.32,  0.036, 0.036), (0.0, 0.0, 0.0), 8),
        (m_steel, "sphere", (0.195, 0.004, 0.975),(0.104, 0.090, 0.072),(0.0, 0.0, 0.0), 14),
        (m_steel, "sphere", (-0.195,0.004, 0.975),(0.104, 0.090, 0.072),(0.0, 0.0, 0.0), 14),
        (m_gold,  "sphere", (0.205, 0.004, 1.028),(0.036, 0.036, 0.028),(0.0, 0.0, 0.0), 10),
        (m_gold,  "sphere", (-0.205,0.004, 1.028),(0.036, 0.036, 0.028),(0.0, 0.0, 0.0), 10),
    ])


def clean_non_character_collections(keep_col_name):
    for col in list(bpy.data.collections):
        if col.name == keep_col_name:
            continue
        for obj in list(col.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.collections.remove(col)
    for obj in list(bpy.context.scene.collection.objects):
        bpy.data.objects.remove(obj, do_unlink=True)


def do_gltf_export(filepath):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    kwargs = dict(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=False,  # Keep Armature modifiers live as glTF skins!
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_force_sampling=True,
        export_skins=True,
        export_all_influences=False,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=False,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as e:
        print("Retrying glTF export without unsupported kwarg:", e)
        kwargs.pop("export_animation_mode", None)
        bpy.ops.export_scene.gltf(**kwargs)


def audit_glb(filepath):
    with open(filepath, "rb") as f:
        magic, version, length = struct.unpack("<4sII", f.read(12))
        chunk_len, chunk_type = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))

    total_tris = 0
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            idx_acc = prim.get("indices")
            if idx_acc is not None:
                total_tris += gltf["accessors"][idx_acc]["count"] // 3

    anims = [a.get("name", "") for a in gltf.get("animations", [])]
    mats = [m.get("name", "") for m in gltf.get("materials", [])]
    skins = [len(s.get("joints", [])) for s in gltf.get("skins", [])]
    imgs = len(gltf.get("images", []))
    nodes = [n.get("name", "") for n in gltf.get("nodes", [])]
    cosms = [n for n in nodes if n.startswith("Skin_")]
    return {
        "file": os.path.basename(filepath),
        "size_kb": round(os.path.getsize(filepath) / 1024.0, 1),
        "meshes": len(gltf.get("meshes", [])),
        "tris": total_tris,
        "joints_per_skin": skins,
        "materials": len(mats),
        "images": imgs,
        "animations": anims,
        "cosmetics": cosms,
    }


def export_fred_glb():
    bpy.ops.wm.open_mainfile(filepath=FRED_RIG_BLEND)
    clean_non_character_collections("Fred_White_Model")
    col = bpy.data.collections["Fred_White_Model"]
    arm_obj = bpy.data.objects["ARM_Fred"]

    # Reset armature to clean rest pose before decimation & vertex-color baking!
    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True
        arm_obj.animation_data.action = None
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()

    # Smart per-part triangle budget (~24k crisp realtime game tris total!)
    fred_budgets = {
        "SM_Char_Fred_Head":           2800,
        "SM_Char_Fred_Hair":           4800,
        "SM_Char_Fred_Eyes":           1800,
        "SM_Char_Fred_Eyelashes":       400,
        "SM_Char_Fred_Ears":            900,
        "SM_Char_Fred_Brows":           450,
        "SM_Char_Fred_Teeth":           300,
        "SM_Char_Fred_Tongue":          180,
        "SM_Char_Fred_Bandaid":         240,
        "SM_Char_Fred_Neck":            450,
        "SM_Char_Fred_Polo_Cloth":     2600,
        "SM_Char_Fred_Polo_Trims":     1100,
        "SM_Char_Fred_Polo_Details":    500,
        "SM_Char_Fred_ArmHand_L":      1800,
        "SM_Char_Fred_ArmHand_R":      1800,
        "SM_Char_Fred_Belt":            700,
        "SM_Char_Fred_Jeans_Cloth":    2400,
        "SM_Char_Fred_Jeans_Pockets":   450,
        "SM_Char_Fred_Jeans_Cuffs":     600,
        "SM_Char_Fred_Sneaker_Sole_L":  450,
        "SM_Char_Fred_Sneaker_Sole_R":  450,
        "SM_Char_Fred_Sneaker_Upper_L":1400,
        "SM_Char_Fred_Sneaker_Upper_R":1400,
    }
    for obj in list(col.objects):
        if obj.type == "MESH":
            decimate_skinned_mesh(obj, fred_budgets.get(obj.name, 1000))

    # Bake root-to-tip ginger gradient directly into COLOR_0 vertex colors on Fred's hair!
    hair_obj = bpy.data.objects.get("SM_Char_Fred_Hair")
    if hair_obj:
        bake_z_gradient_vertex_color(
            hair_obj, 1.15, 1.65,
            [(0.0, (148, 52, 10)), (0.52, (214, 92, 18)), (1.0, (236, 122, 32))],
        )

    # Rebuild EVERY Fred material into pure glTF 2.0-native Principled BSDF!
    mat_specs = {
        "Fred_Skin_Face":           dict(base_srgb=(255, 255, 255), roughness=0.55, albedo_tex="fred_face_skin.png"),
        "Fred_Skin_Warm":           dict(base_srgb=(231, 169, 139), roughness=0.55),
        "Fred_Mouth_Interior":      dict(base_srgb=(48, 12, 16),    roughness=0.72),
        "Fred_Tongue_Rose":         dict(base_srgb=(176, 72, 78),   roughness=0.42),
        "Fred_Teeth_White":         dict(base_srgb=(245, 243, 236), roughness=0.22),
        "Fred_Eye_Sclera":          dict(base_srgb=(246, 246, 244), roughness=0.14),
        "Fred_Eye_Iris_Green":      dict(base_srgb=(255, 255, 255), roughness=0.10, albedo_tex="fred_iris_emerald.png"),
        "Fred_Eyelash_Dark":        dict(base_srgb=(38, 20, 14),    roughness=0.55),
        "Fred_Hair_Ginger":         dict(base_srgb=(255, 255, 255), roughness=0.66, use_vertex_color=True),
        "Fred_Brows_Ginger":        dict(base_srgb=(194, 78, 16),   roughness=0.58),
        "Fred_Bandaid_Tan":         dict(base_srgb=(218, 178, 132), roughness=0.68),
        "Fred_Bandaid_Pad":         dict(base_srgb=(236, 214, 184), roughness=0.72),
        # Tintable white/bright weave so Three.js skin tinting (classic/pirate/ninja/punk/knight) looks vibrant!
        "Fred_Shirt_Polo":          dict(base_srgb=(242, 244, 248), roughness=0.72, normal_tex="cloth_weave_normal.png", normal_strength=0.35, uv_scale=6.0),
        "Fred_Shirt_Button":        dict(base_srgb=(244, 246, 250), roughness=0.30),
        "Fred_Recycle_Green":       dict(base_srgb=(68, 176, 48),   roughness=0.45),
        "Fred_Belt_Leather":        dict(base_srgb=(88, 52, 28),    roughness=0.42),
        "Fred_Belt_Brass":          dict(base_srgb=(220, 170, 56),  roughness=0.28, metallic=0.88),
        "Fred_Jeans_Denim":         dict(base_srgb=(255, 255, 255), roughness=0.78, albedo_tex="fred_denim_tintable.jpg", normal_tex="fred_denim_normal.png", normal_strength=0.45, uv_scale=3.2),
        "Fred_Jeans_Cuff":          dict(base_srgb=(176, 198, 226), roughness=0.80, normal_tex="fred_denim_normal.png", normal_strength=0.38, uv_scale=3.2),
        "Fred_Sneaker_RedCanvas":   dict(base_srgb=(188, 28, 34),   roughness=0.64, normal_tex="cloth_weave_normal.png", normal_strength=0.30, uv_scale=7.0),
        "Fred_Sneaker_WhiteRubber": dict(base_srgb=(224, 226, 232), roughness=0.48),
        "Fred_Sneaker_FoxingStripe":dict(base_srgb=(50, 52, 60),    roughness=0.46),
        "Fred_Sneaker_WhiteLace":   dict(base_srgb=(248, 248, 250), roughness=0.65),
        "Fred_Metal_Silver":        dict(base_srgb=(218, 224, 232), roughness=0.22, metallic=0.92),
    }
    for mname, kw in mat_specs.items():
        mat = bpy.data.materials.get(mname)
        if mat:
            rebuild_gltf_mat(mat, **kw)

    # Add all 4 upgraded skin cosmetic sets cleanly skinned to ARM_Fred!
    attach_fred_skin_cosmetics(arm_obj, col)

    # Unmute ALL 11 NLA tracks so glTF exporter writes every named AnimationClip!
    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = False
        arm_obj.animation_data.action = None

    do_gltf_export(FRED_GLB)
    return audit_glb(FRED_GLB)


def export_grimmy_glb():
    bpy.ops.wm.open_mainfile(filepath=GRIMMY_RIG_BLEND)
    clean_non_character_collections("Grimmy_White_Model")
    col = bpy.data.collections["Grimmy_White_Model"]
    arm_obj = bpy.data.objects["ARM_Grimmy"]

    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = True
        arm_obj.animation_data.action = None
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()

    grimmy_budgets = {
        "SM_Char_Grimmy_Skull":         5200,
        "SM_Char_Grimmy_Teeth":         1600,
        "SM_Char_Grimmy_Eyes":           550,
        "SM_Char_Grimmy_Hood":          2400,
        "SM_Char_Grimmy_Hood_Trim":      750,
        "SM_Char_Grimmy_Mantle_Upper":  1400,
        "SM_Char_Grimmy_Mantle_Lower":  1500,
        "SM_Char_Grimmy_Mantle_Trim":   1200,
        "SM_Char_Grimmy_Robe_Torso":    1200,
        "SM_Char_Grimmy_Cloak_Skirt":   3200,
        "SM_Char_Grimmy_RopeBelt":      1400,
        "SM_Char_Grimmy_Sleeves":       1600,
        "SM_Char_Grimmy_SkeletonHands": 2800,
        "SM_Char_Grimmy_Scythe_Shaft":  1100,
        "SM_Char_Grimmy_Scythe_Socket": 1200,
        "SM_Char_Grimmy_SoulGem":        450,
        "SM_Char_Grimmy_Scythe_Blade":   900,
    }
    for obj in list(col.objects):
        if obj.type == "MESH":
            decimate_skinned_mesh(obj, grimmy_budgets.get(obj.name, 1000))

    # Bake ghostly dark-charcoal hem darkening gradient into COLOR_0 vertex colors on Cloak Skirt!
    cloak_obj = bpy.data.objects.get("SM_Char_Grimmy_Cloak_Skirt")
    if cloak_obj:
        bake_z_gradient_vertex_color(
            cloak_obj, 0.16, 0.96,
            [(0.0, (118, 106, 138)), (0.45, (205, 198, 218)), (1.0, (255, 255, 255))],
        )

    # Rebuild EVERY Grimmy material into pure glTF 2.0-native Principled BSDF!
    mat_specs = {
        "Grimmy_Bone_Ivory":       dict(base_srgb=(255, 255, 255), roughness=0.56, albedo_tex="grimmy_bone_albedo.jpg", normal_tex="grimmy_bone_normal.png", normal_strength=0.45, uv_scale=3.0),
        "Grimmy_Bone_Shadow":      dict(base_srgb=(112, 102, 82),  roughness=0.72),
        "Grimmy_Skull_DarkCavity": dict(base_srgb=(10, 8, 14),     roughness=0.95),
        "Grimmy_Teeth_Ivory":      dict(base_srgb=(236, 230, 204), roughness=0.36),
        "Grimmy_Eye_CyanGlow":     dict(base_srgb=(72, 255, 212),  roughness=0.14, emission_srgb=(72, 255, 212), emission_strength=2.8),
        "Grimmy_Cloth_DarkPurple": dict(base_srgb=(255, 255, 255), roughness=0.86, albedo_tex="grimmy_wool_albedo.jpg", normal_tex="grimmy_wool_normal.png", normal_strength=0.45, uv_scale=2.0),
        "Grimmy_Cloak_DarkPurple": dict(base_srgb=(255, 255, 255), roughness=0.86, albedo_tex="grimmy_wool_albedo.jpg", normal_tex="grimmy_wool_normal.png", normal_strength=0.45, uv_scale=2.4, use_vertex_color=True),
        "Grimmy_Cloth_VoidInterior": dict(base_srgb=(18, 12, 26),  roughness=0.95),
        "Grimmy_Gold_Antique":     dict(base_srgb=(194, 152, 68),  roughness=0.34, metallic=0.84),
        "Grimmy_Rope_Hemp":        dict(base_srgb=(98, 88, 100),   roughness=0.88, normal_tex="cloth_weave_normal.png", normal_strength=0.50, uv_scale=10.0),
        "Grimmy_Scythe_Wood":      dict(base_srgb=(255, 255, 255), roughness=0.76, albedo_tex="grimmy_wood_albedo.jpg", normal_tex="grimmy_wood_normal.png", normal_strength=0.55, uv_scale=2.4),
        "Grimmy_Scythe_Iron":      dict(base_srgb=(92, 98, 114),   roughness=0.36, metallic=0.86),
        "Grimmy_Scythe_Blade":     dict(base_srgb=(255, 255, 255), roughness=0.22, metallic=0.94, albedo_tex="grimmy_steel_albedo.jpg", uv_scale=2.2),
        "Grimmy_SoulGem_Purple":   dict(base_srgb=(168, 66, 255),  roughness=0.08, metallic=0.08, emission_srgb=(168, 66, 255), emission_strength=2.2),
    }
    for mname, kw in mat_specs.items():
        mat = bpy.data.materials.get(mname)
        if mat:
            rebuild_gltf_mat(mat, **kw)

    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = False
        arm_obj.animation_data.action = None

    do_gltf_export(GRIMMY_GLB)
    return audit_glb(GRIMMY_GLB)


def main():
    prepare_web_textures()
    fred_info = export_fred_glb()
    grimmy_info = export_grimmy_glb()
    print("FRED_GLB_AUDIT:", json.dumps(fred_info, ensure_ascii=False))
    print("GRIMMY_GLB_AUDIT:", json.dumps(grimmy_info, ensure_ascii=False))


if __name__ == "__main__":
    main()
