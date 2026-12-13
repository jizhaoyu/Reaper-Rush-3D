"""
High-Detail PBR Hero Props & Traps Pipeline for Running Fred 3D in Blender 5.3.
Upgrades all 5 core hero GLBs to Pixar/Gothic PBR fidelity matching fred.glb & grimmy.glb:
  1. public/models/skully.glb   - Deeply sculpted dual-sided gothic skull coin with milled edge & beaded border
  2. public/models/sawblade.glb - 18-tooth curved razor circular saw with cooling slots, riveted hub & brushed steel
  3. public/models/mace.glb     - Interlocking torus iron chain, flanged gothic collar & 20-spike wrecking ball (pivot 0,0,0 -> ball Z=-3.10)
  4. public/models/beartrap.glb - Coiled leaf-spring iron frame, skull trigger pan & articulated JawFront/JawBack toothed jaws
  5. public/models/glider.glb   - Cambered scalloped gothic bat-wing hang glider with brass ferrules, timber spars & trapeze bar

Also generates reusable 512px web PBR textures (hammered iron, brushed steel, carved wood, gothic cloth normal maps)
under blender_assets/textures/props_web/ and renders a studio 5-prop verification contact sheet:
  blender_assets/renders/props_hero_sheet.png
"""
import os
import sys
import json
import math
import struct
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
PROP_TEX_DIR = os.path.join(SCRIPT_DIR, "textures", "props_web")
OUT_MODELS_DIR = os.path.join(PROJECT_DIR, "public", "models")
OUT_RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")


def srgb_to_lin(rgb):
    return tuple((c / 255.0) ** 2.2 for c in rgb)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)


def get_col(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


def _save_np_img(arr_rgb_f32, filepath, file_format="PNG", quality=90):
    h, w, _ = arr_rgb_f32.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr_rgb_f32, 0.0, 1.0)
    img = bpy.data.images.new(name=os.path.basename(filepath), width=w, height=h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = filepath
    img.file_format = file_format
    bpy.context.scene.render.image_settings.quality = quality
    img.save()
    bpy.data.images.remove(img)


def _height_to_normal_rgb(h, strength=2.2):
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    return np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)


def generate_prop_pbr_textures():
    """Synthesize crisp tileable 256px/512px PBR textures for iron, steel, wood, stone, and gothic cloth."""
    os.makedirs(PROP_TEX_DIR, exist_ok=True)
    rng = np.random.default_rng(2026)

    # 1. Forged hammered dark iron normal + albedo variation (256px tileable)
    N = 256
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
    h_iron = np.zeros((N, N), dtype=np.float32)
    # Multi-frequency hammered dimples (periodic sine harmonics)
    for k in range(18):
        fx = float(rng.integers(2, 11))
        fy = float(rng.integers(2, 11))
        ph = float(rng.uniform(0, 2 * math.pi))
        amp = 0.25 / math.sqrt(fx + fy)
        h_iron += amp * np.sin(2 * math.pi * (fx * xx + fy * yy) + ph)
    # Fine forging pitting
    pit = rng.normal(0.0, 0.04, (N, N)).astype(np.float32)
    pit = 0.25 * (pit + np.roll(pit, 1, 0) + np.roll(pit, 1, 1) + np.roll(pit, -1, 0))
    h_iron = (h_iron - h_iron.min()) / max(1e-6, h_iron.max() - h_iron.min()) + pit
    _save_np_img(_height_to_normal_rgb(h_iron, 2.6), os.path.join(PROP_TEX_DIR, "forged_iron_normal.png"), "PNG")

    # 2. Radial/linear brushed steel normal map (256px)
    streaks = rng.normal(0.0, 0.16, (N, 1)).astype(np.float32)
    h_steel = np.repeat(streaks, N, axis=1) + 0.05 * np.sin(2 * math.pi * 12 * yy) + 0.04 * rng.normal(0, 1, (N, N)).astype(np.float32)
    h_steel = 0.5 * (h_steel + np.roll(h_steel, 1, axis=1))
    _save_np_img(_height_to_normal_rgb(h_steel, 1.9), os.path.join(PROP_TEX_DIR, "brushed_steel_normal.png"), "PNG")

    # 3. Gothic carved wood grain albedo + normal (256px)
    warp = 0.08 * np.sin(2 * math.pi * (2 * yy + 1 * xx)) + 0.04 * np.sin(2 * math.pi * (5 * yy - 2 * xx))
    rings = np.sin(2 * math.pi * (14 * (xx + warp))) * 0.5 + 0.5
    fine_grain = np.sin(2 * math.pi * (48 * xx + 2 * yy)) * 0.15
    h_wood = np.clip(rings * 0.72 + fine_grain + 0.15, 0.0, 1.0)
    wood_r = 0.24 + 0.16 * h_wood
    wood_g = 0.13 + 0.10 * h_wood
    wood_b = 0.07 + 0.05 * h_wood
    _save_np_img(np.stack([wood_r, wood_g, wood_b], axis=-1), os.path.join(PROP_TEX_DIR, "wood_planks_albedo.jpg"), "JPEG", 88)
    _save_np_img(_height_to_normal_rgb(h_wood, 2.4), os.path.join(PROP_TEX_DIR, "wood_planks_normal.png"), "PNG")

    # 4. Gothic woven crimson glider / banner cloth normal (256px)
    weave = (np.sin(2 * math.pi * 32 * xx) * np.sin(2 * math.pi * 32 * yy)) * 0.35 + 0.5
    folds = 0.22 * np.sin(2 * math.pi * (3 * xx + 2 * yy)) + 0.12 * np.sin(2 * math.pi * (5 * yy - xx))
    h_cloth = np.clip(weave * 0.45 + folds + 0.3, 0.0, 1.0)
    _save_np_img(_height_to_normal_rgb(h_cloth, 2.0), os.path.join(PROP_TEX_DIR, "gothic_cloth_normal.png"), "PNG")

    # 5. Carved gothic stone masonry albedo + normal (256px) — also used in Step 4 architectural GLBs!
    brick_rows = 6
    brick_cols = 3
    row_i = np.floor(yy * brick_rows)
    u_shift = (xx * brick_cols + (row_i % 2) * 0.5) % 1.0
    v_cell = (yy * brick_rows) % 1.0
    mortar = ((u_shift < 0.045) | (u_shift > 0.955) | (v_cell < 0.07) | (v_cell > 0.93)).astype(np.float32)
    stone_noise = (
        0.18 * np.sin(2 * math.pi * (7 * xx + 5 * yy))
        + 0.12 * np.sin(2 * math.pi * (13 * xx - 9 * yy))
        + 0.08 * rng.normal(0.0, 1.0, (N, N)).astype(np.float32)
    )
    stone_noise = 0.25 * (stone_noise + np.roll(stone_noise, 1, 0) + np.roll(stone_noise, 1, 1) + np.roll(stone_noise, -1, 0))
    h_stone = np.clip((1.0 - mortar * 0.72) * (0.68 + stone_noise * 0.45), 0.0, 1.0)
    # Rich cool gothic purple-slate stone
    st_r = np.clip(0.24 + 0.14 * h_stone, 0.0, 1.0)
    st_g = np.clip(0.21 + 0.13 * h_stone, 0.0, 1.0)
    st_b = np.clip(0.32 + 0.17 * h_stone, 0.0, 1.0)
    _save_np_img(np.stack([st_r, st_g, st_b], axis=-1), os.path.join(PROP_TEX_DIR, "gothic_stone_albedo.jpg"), "JPEG", 88)
    _save_np_img(_height_to_normal_rgb(h_stone, 3.0), os.path.join(PROP_TEX_DIR, "gothic_stone_normal.png"), "PNG")


def load_prop_img(filename, colorspace="sRGB"):
    path = os.path.join(PROP_TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except TypeError:
        pass
    img.pack()
    return img


def make_gltf_mat(
    name,
    base_srgb=(200, 200, 200),
    roughness=0.45,
    metallic=0.0,
    albedo_tex=None,
    normal_tex=None,
    normal_strength=0.6,
    uv_scale=1.0,
    emission_srgb=None,
    emission_strength=0.0,
    double_sided=False,
):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_backface_culling = not double_sided
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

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

    base_lin = (*srgb_to_lin(base_srgb), 1.0)
    if albedo_tex:
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = load_prop_img(albedo_tex, "sRGB")
        nt.links.new(uv_out, tx.inputs["Vector"])
        if base_srgb != (255, 255, 255):
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            mx.inputs["B"].default_value = base_lin
            nt.links.new(tx.outputs["Color"], mx.inputs["A"])
            nt.links.new(mx.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tx.outputs["Color"], bsdf.inputs["Base Color"])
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
        ntx.image = load_prop_img(normal_tex, "Non-Color")
        nt.links.new(uv_out, ntx.inputs["Vector"])
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = normal_strength
        nt.links.new(ntx.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = base_lin
    return mat


def box_project_uvs(bm, scale=1.0):
    """Assign clean cubic tri-planar UVs to every loop in a bmesh so tangent normal maps work cleanly in glTF!"""
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            p = loop.vert.co
            if az >= ax and az >= ay:
                u, v = p.x * scale, p.y * scale
            elif ax >= ay and ax >= az:
                u, v = p.y * scale, p.z * scale
            else:
                u, v = p.x * scale, p.z * scale
            loop[uv_layer].uv = (u, v)


def _xform(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, "XYZ").to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )


class MeshBuilder:
    """Fast multi-material bmesh builder with smooth/flat control, bevels, toruses, extruded profiles & clean UVs."""

    def __init__(self, name, uv_scale=1.2):
        self.name = name
        self.uv_scale = uv_scale
        self.bm = bmesh.new()
        self.mats = []
        self.mat_idx = {}

    def _mi(self, mat):
        if mat.name not in self.mat_idx:
            self.mat_idx[mat.name] = len(self.mats)
            self.mats.append(mat)
        return self.mat_idx[mat.name]

    def _absorb(self, sub_bm, mat, smooth=True):
        mi = self._mi(mat)
        vmap = {v: self.bm.verts.new(v.co) for v in sub_bm.verts}
        for f in sub_bm.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
                nf.smooth = smooth
                nf.material_index = mi
            except ValueError:
                pass
        sub_bm.free()

    def add_box(self, size, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segs=2, smooth=False):
        sub = bmesh.new()
        bmesh.ops.create_cube(sub, size=1.0, matrix=Matrix.Diagonal((*size, 1.0)))
        if bevel > 0.0:
            bmesh.ops.bevel(sub, geom=list(sub.edges), offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_cone(self, r1, r2, depth, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), bevel=0.0, smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
        if bevel > 0.0:
            cap_edges = [e for e in sub.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4]
            if cap_edges:
                bmesh.ops.bevel(sub, geom=cap_edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot, scale), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_sphere(self, radius, u_segs, v_segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True):
        sub = bmesh.new()
        bmesh.ops.create_uvsphere(sub, u_segments=u_segs, v_segments=v_segs, radius=radius)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot, scale), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_torus(self, major_r, minor_r, maj_segs, min_segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), arc=2 * math.pi, smooth=True):
        sub = bmesh.new()
        closed = abs(arc - 2 * math.pi) < 1e-3
        rings = []
        n_steps = maj_segs if closed else maj_segs + 1
        for i in range(n_steps):
            theta = (i / maj_segs) * arc
            ct, st = math.cos(theta), math.sin(theta)
            ring = []
            for j in range(min_segs):
                phi = 2.0 * math.pi * j / min_segs
                r = major_r + minor_r * math.cos(phi)
                v = sub.verts.new((r * ct, r * st, minor_r * math.sin(phi)))
                ring.append(v)
            rings.append(ring)
        for i in range(maj_segs):
            r0 = rings[i]
            r1 = rings[(i + 1) % len(rings)]
            for j in range(min_segs):
                jn = (j + 1) % min_segs
                sub.faces.new([r0[j], r1[j], r1[jn], r0[jn]])
        if not closed:
            sub.faces.new(list(reversed(rings[0])))
            sub.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot, scale), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_lathe(self, profile_rz, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), cap_bottom=True, cap_top=True, smooth=True):
        """Revolve a list of (radius, z) profile points around Z axis."""
        sub = bmesh.new()
        rings = []
        for r, z in profile_rz:
            ring = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                ring.append(sub.verts.new((r * math.cos(a), r * math.sin(a), z)))
            rings.append(ring)
        for k in range(len(rings) - 1):
            r0, r1 = rings[k], rings[k + 1]
            for i in range(segs):
                inext = (i + 1) % segs
                sub.faces.new([r0[i], r0[inext], r1[inext], r1[i]])
        if cap_bottom and profile_rz[0][0] > 1e-4:
            sub.faces.new(list(reversed(rings[0])))
        if cap_top and profile_rz[-1][0] > 1e-4:
            sub.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot, scale), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_extruded_poly(self, pts_2d, thickness, mat, plane="XZ", loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, smooth=False):
        """Extrude a closed 2D polygon symmetrically by ±thickness/2."""
        sub = bmesh.new()
        half = thickness * 0.5
        v_neg = []
        v_pos = []
        for x, y in pts_2d:
            if plane == "XZ":
                v_neg.append(sub.verts.new((x, -half, y)))
                v_pos.append(sub.verts.new((x, half, y)))
            elif plane == "XY":
                v_neg.append(sub.verts.new((x, y, -half)))
                v_pos.append(sub.verts.new((x, y, half)))
            else:
                v_neg.append(sub.verts.new((-half, x, y)))
                v_pos.append(sub.verts.new((half, x, y)))
        n = len(pts_2d)
        sub.faces.new(list(reversed(v_neg)))
        sub.faces.new(v_pos)
        for i in range(n):
            j = (i + 1) % n
            sub.faces.new([v_neg[i], v_neg[j], v_pos[j], v_pos[i]])
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        if bevel > 0.0:
            bmesh.ops.bevel(sub, geom=list(sub.edges), offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
        bmesh.ops.transform(sub, matrix=_xform(loc, rot), verts=sub.verts)
        self._absorb(sub, mat, smooth=smooth)

    def add_grid_surface(self, grid_pts, thickness, mat, smooth=True):
        """Build a solid cambered shell from a 2D array [rows][cols] of Vector points."""
        sub = bmesh.new()
        rows = len(grid_pts)
        cols = len(grid_pts[0])
        top = [[sub.verts.new(p) for p in row] for row in grid_pts]
        # Compute simple vertex offset along local -Z for membrane thickness
        bot = [[sub.verts.new(p + Vector((0, 0, -thickness))) for p in row] for row in grid_pts]
        for r in range(rows - 1):
            for c in range(cols - 1):
                sub.faces.new([top[r][c], top[r][c + 1], top[r + 1][c + 1], top[r + 1][c]])
                sub.faces.new([bot[r][c], bot[r + 1][c], bot[r + 1][c + 1], bot[r][c + 1]])
        # Perimeter walls
        for c in range(cols - 1):
            sub.faces.new([top[0][c], bot[0][c], bot[0][c + 1], top[0][c + 1]])
            sub.faces.new([top[rows - 1][c + 1], bot[rows - 1][c + 1], bot[rows - 1][c], top[rows - 1][c]])
        for r in range(rows - 1):
            sub.faces.new([top[r + 1][0], bot[r + 1][0], bot[r][0], top[r][0]])
            sub.faces.new([top[r][cols - 1], bot[r][cols - 1], bot[r + 1][cols - 1], top[r + 1][cols - 1]])
        bmesh.ops.recalc_face_normals(sub, faces=sub.faces)
        self._absorb(sub, mat, smooth=smooth)

    def finish(self, col, pivot=(0, 0, 0)):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        box_project_uvs(self.bm, self.uv_scale)
        if any(abs(c) > 1e-6 for c in pivot):
            bmesh.ops.transform(self.bm, matrix=Matrix.Translation(-Vector(pivot)), verts=self.bm.verts)
        me = bpy.data.meshes.new(f"{self.name}_Mesh")
        self.bm.to_mesh(me)
        self.bm.free()
        me.validate(verbose=False)
        for m in self.mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(self.name, me)
        obj.location = Vector(pivot)
        col.objects.link(obj)
        return obj


def export_static_glb(filepath):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=False,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=False,
    )
    with open(filepath, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<I4s", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
    tris = sum(
        gltf["accessors"][prim["indices"]]["count"] // 3
        for m in gltf.get("meshes", [])
        for prim in m.get("primitives", [])
        if "indices" in prim
    )
    return {
        "file": os.path.basename(filepath),
        "size_kb": round(os.path.getsize(filepath) / 1024.0, 1),
        "tris": tris,
        "materials": [m.get("name", "") for m in gltf.get("materials", [])],
        "nodes": [n.get("name", "") for n in gltf.get("nodes", [])],
    }


# ==============================================================================
# 1. SKULLY COIN (public/models/skully.glb)
#    Preserves material name 'Skully_Metal' so TrackRenderer tints Gold/Silver!
# ==============================================================================
def build_skully_glb():
    clear_scene()
    col = get_col("Skully")
    mat_metal = make_gltf_mat(
        "Skully_Metal", (230, 236, 246), roughness=0.22, metallic=0.92,
        normal_tex="brushed_steel_normal.png", normal_strength=0.25, uv_scale=2.2,
    )
    mat_dark = make_gltf_mat("Skully_Socket", (20, 14, 30), roughness=0.80, metallic=0.18)
    mat_eye_glow = make_gltf_mat(
        "Skully_EyeGlint", (255, 224, 130), roughness=0.18, metallic=0.4,
        emission_srgb=(255, 198, 72), emission_strength=0.85,
    )

    mb = MeshBuilder("Skully_Coin", uv_scale=2.4)
    # Recessed thick gothic coin blank facing -Y/+Y
    mb.add_cone(0.305, 0.305, 0.068, 32, mat_metal, rot=(math.pi * 0.5, 0, 0), bevel=0.008)
    # Raised double-stepped coin rims front & back
    for sy in (-1.0, 1.0):
        mb.add_torus(0.312, 0.030, 32, 10, mat_metal, loc=(0, sy * 0.036, 0), rot=(math.pi * 0.5, 0, 0))
        mb.add_torus(0.272, 0.012, 28, 8, mat_metal, loc=(0, sy * 0.038, 0), rot=(math.pi * 0.5, 0, 0))
        # 16 gothic coin edge pearls around inner track
        for i in range(16):
            a = 2.0 * math.pi * i / 16
            mb.add_sphere(0.015, 8, 6, mat_metal, loc=(math.cos(a) * 0.252, sy * 0.044, math.sin(a) * 0.252), scale=(1.0, 0.65, 1.0))

    # Milled edge reeds around outer circumference (24 ridges)
    for i in range(24):
        a = 2.0 * math.pi * i / 24
        mb.add_box(
            (0.014, 0.088, 0.014), mat_metal,
            loc=(math.cos(a) * 0.336, 0, math.sin(a) * 0.336),
            rot=(0, -a, 0),
        )

    # High-relief Pixar stylized grinning skull on BOTH faces!
    for sy in (-1.0, 1.0):
        # Cranium dome + sculpted brow ridge + zygomatic cheekbones
        mb.add_sphere(0.155, 20, 14, mat_metal, loc=(0, sy * 0.042, 0.055), scale=(1.06, 0.44, 0.98))
        mb.add_box((0.22, 0.042, 0.045), mat_metal, loc=(0, sy * 0.072, 0.088), bevel=0.016, smooth=True)
        for sx in (-1.0, 1.0):
            mb.add_sphere(0.062, 12, 8, mat_metal, loc=(sx * 0.105, sy * 0.056, -0.008), scale=(1.0, 0.55, 0.85))
            # Recessed dark obsidian eye sockets + tiny glint rim
            mb.add_sphere(0.048, 12, 10, mat_dark, loc=(sx * 0.064, sy * 0.086, 0.042), scale=(1.02, 0.52, 1.12))
            mb.add_sphere(0.014, 8, 6, mat_eye_glow, loc=(sx * 0.058, sy * 0.104, 0.048), scale=(1.0, 0.4, 1.0))
        # Upper maxilla & sculpted grinning mandible
        mb.add_box((0.155, 0.058, 0.095), mat_metal, loc=(0, sy * 0.052, -0.092), bevel=0.022, smooth=True)
        # Heart-shaped inverted nasal cavity
        mb.add_cone(0.026, 0.005, 0.048, 4, mat_dark, loc=(0, sy * 0.094, -0.022), rot=(0, 0, math.pi * 0.25), smooth=False)
        # Crisp recessed dental grooves + bone teeth bar
        mb.add_box((0.125, 0.022, 0.016), mat_dark, loc=(0, sy * 0.082, -0.096))
        for tx in (-0.042, -0.014, 0.014, 0.042):
            mb.add_box((0.013, 0.024, 0.052), mat_dark, loc=(tx, sy * 0.082, -0.096))

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "skully.glb"))


# ==============================================================================
# 2. CIRCULAR SAWBLADE (public/models/sawblade.glb)
#    Lies in XZ plane (thickness Y), pivots at (0,0,0), rotates around Z in Three.js!
# ==============================================================================
def build_sawblade_glb():
    clear_scene()
    col = get_col("Sawblade")
    mat_steel = make_gltf_mat(
        "Saw_Steel", (218, 226, 238), roughness=0.28, metallic=0.78,
        normal_tex="brushed_steel_normal.png", normal_strength=0.55, uv_scale=2.0,
    )
    mat_edge = make_gltf_mat(
        "Saw_RazorEdge", (236, 242, 250), roughness=0.24, metallic=0.74,
        normal_tex="brushed_steel_normal.png", normal_strength=0.30, uv_scale=3.0,
    )
    mat_crimson = make_gltf_mat(
        "Saw_Crimson", (196, 26, 28), roughness=0.38, metallic=0.22,
        normal_tex="forged_iron_normal.png", normal_strength=0.35, uv_scale=2.4,
    )
    mat_iron = make_gltf_mat(
        "Saw_Iron", (66, 72, 86), roughness=0.42, metallic=0.76,
        normal_tex="forged_iron_normal.png", normal_strength=0.55, uv_scale=3.0,
    )
    mat_brass = make_gltf_mat("Saw_BrassBolt", (224, 176, 64), roughness=0.28, metallic=0.82)

    mb = MeshBuilder("Trap_Sawblade", uv_scale=1.6)
    # Main tapered brushed steel blade disc with beveled rim
    mb.add_cone(0.75, 0.75, 0.052, 40, mat_steel, rot=(math.pi * 0.5, 0, 0), bevel=0.008)
    # Recessed gothic crimson danger ring + dark iron trim rings
    mb.add_torus(0.49, 0.058, 32, 10, mat_crimson, rot=(math.pi * 0.5, 0, 0), scale=(1.0, 1.0, 0.48))
    mb.add_torus(0.58, 0.016, 32, 8, mat_iron, rot=(math.pi * 0.5, 0, 0), scale=(1.0, 1.0, 1.6))
    mb.add_torus(0.39, 0.016, 28, 8, mat_iron, rot=(math.pi * 0.5, 0, 0), scale=(1.0, 1.0, 1.6))

    # 6 curved industrial expansion vents / recessed dark grooves on blade face
    for i in range(6):
        a = 2.0 * math.pi * i / 6
        mb.add_box(
            (0.18, 0.062, 0.045), mat_iron,
            loc=(math.cos(a) * 0.50, 0, math.sin(a) * 0.50),
            rot=(0, -a + 0.32, 0), bevel=0.008,
        )

    # Heavy forged cast-iron stepped center hub + axle spindle + 6 brass hex bolts
    mb.add_cone(0.28, 0.24, 0.125, 20, mat_iron, rot=(math.pi * 0.5, 0, 0), bevel=0.012)
    mb.add_cone(0.16, 0.16, 0.175, 6, mat_iron, rot=(math.pi * 0.5, 0, 0), bevel=0.010, smooth=False)
    mb.add_cone(0.08, 0.08, 0.22, 14, mat_steel, rot=(math.pi * 0.5, 0, 0), bevel=0.008)
    for i in range(6):
        a = 2.0 * math.pi * i / 6 + math.pi / 6
        mb.add_cone(
            0.036, 0.032, 0.165, 6, mat_brass,
            loc=(math.cos(a) * 0.20, 0, math.sin(a) * 0.20),
            rot=(math.pi * 0.5, 0, 0), smooth=False,
        )

    # 18 aggressive swept-hook beveled razor teeth!
    n_teeth = 18
    tooth_poly = [
        (-0.095, -0.02),
        (0.082, -0.02),
        (0.122, 0.115),
        (0.048, 0.255),  # swept sharp hook tip
        (-0.018, 0.210),
        (-0.068, 0.095),
    ]
    for i in range(n_teeth):
        a = 2.0 * math.pi * i / n_teeth
        tx = math.cos(a) * 0.715
        tz = math.sin(a) * 0.715
        mb.add_extruded_poly(
            tooth_poly, 0.044, mat_edge, plane="XZ",
            loc=(tx, 0, tz), rot=(0, -(a - math.pi * 0.5), 0), bevel=0.009, smooth=True,
        )

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "sawblade.glb"))


# ==============================================================================
# 3. SPIKED WRECKING MACE (public/models/mace.glb)
#    Ceiling pivot at (0,0,0), interlocking torus chain down -Z, ball at Z=-3.10!
# ==============================================================================
def build_mace_glb():
    clear_scene()
    col = get_col("SpikedMace")
    mat_iron = make_gltf_mat(
        "Mace_Iron", (64, 68, 82), roughness=0.40, metallic=0.78,
        normal_tex="forged_iron_normal.png", normal_strength=0.75, uv_scale=2.2,
    )
    mat_spike = make_gltf_mat(
        "Mace_Spike_Steel", (232, 238, 248), roughness=0.24, metallic=0.76,
        normal_tex="brushed_steel_normal.png", normal_strength=0.40, uv_scale=3.0,
    )
    mat_band = make_gltf_mat(
        "Mace_Blood_Trim", (178, 28, 30), roughness=0.40, metallic=0.28,
        normal_tex="forged_iron_normal.png", normal_strength=0.45, uv_scale=2.5,
    )
    mat_brass = make_gltf_mat("Mace_Brass", (220, 170, 62), roughness=0.28, metallic=0.82)

    mb = MeshBuilder("Trap_Mace", uv_scale=1.5)
    # Ornate gothic bolted ceiling mount + heavy iron shackle loop at pivot (0,0,0)
    mb.add_box((0.54, 0.54, 0.16), mat_iron, loc=(0, 0, -0.02), bevel=0.025)
    for sx in (-0.19, 0.19):
        for sy in (-0.19, 0.19):
            mb.add_cone(0.038, 0.034, 0.07, 6, mat_brass, loc=(sx, sy, -0.11), smooth=False)
    mb.add_torus(0.11, 0.036, 16, 8, mat_iron, loc=(0, 0, -0.14), rot=(math.pi * 0.5, 0, 0))

    # 11 true interlocking oval torus chain links descending cleanly from Z=-0.26 to Z=-2.48!
    for i in range(11):
        z = -0.26 - i * 0.215
        rz = (math.pi * 0.5) if (i % 2 == 1) else 0.0
        mb.add_torus(
            0.105, 0.034, 18, 8, mat_iron,
            loc=(0, 0, z), rot=(math.pi * 0.5, 0, rz), scale=(0.82, 1.38, 1.0),
        )

    # Flanged gothic iron crown cap & heavy bolt collar connecting chain to sphere
    ball_z = -3.10
    mb.add_torus(0.115, 0.038, 16, 8, mat_iron, loc=(0, 0, ball_z + 0.62), rot=(math.pi * 0.5, 0, 0))
    mb.add_lathe(
        [(0.34, 0.0), (0.31, 0.07), (0.22, 0.12), (0.16, 0.18), (0.14, 0.22)],
        16, mat_iron, loc=(0, 0, ball_z + 0.42),
    )

    # Heavy hammered cast-iron wrecking ball (r=0.55m) + reinforced equatorial war band & meridian straps!
    mb.add_sphere(0.55, 24, 16, mat_iron, loc=(0, 0, ball_z))
    mb.add_torus(0.545, 0.052, 24, 8, mat_band, loc=(0, 0, ball_z), scale=(1.0, 1.0, 1.35))
    for ang in (0.0, math.pi * 0.5):
        mb.add_torus(0.542, 0.028, 24, 8, mat_brass, loc=(0, 0, ball_z), rot=(math.pi * 0.5, 0, ang))

    # 20 menacing faceted steel spikes with bolted hexagonal collar bases!
    spike_dirs = []
    for phi_deg, n_ring, phase in ((-54, 6, 0.35), (0, 8, 0.0), (54, 5, 0.2)):
        for k in range(n_ring):
            theta = 2.0 * math.pi * k / n_ring + phase
            phi = math.radians(phi_deg)
            d = Vector((math.cos(phi) * math.cos(theta), math.cos(phi) * math.sin(theta), math.sin(phi))).normalized()
            spike_dirs.append(d)
    spike_dirs.append(Vector((0.0, 0.0, -1.0)))

    for d in spike_dirs:
        quat = Vector((0, 0, 1)).rotation_difference(d)
        eul = quat.to_euler("XYZ")
        # Hex collar seated flush on sphere surface
        mb.add_cone(0.125, 0.105, 0.085, 6, mat_iron, loc=Vector((0, 0, ball_z)) + d * 0.535, rot=eul, smooth=False)
        # Razor 4-sided pyramidal steel spike
        mb.add_cone(0.095, 0.006, 0.37, 4, mat_spike, loc=Vector((0, 0, ball_z)) + d * 0.72, rot=eul, smooth=False)

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "mace.glb"))


# ==============================================================================
# 4. BEAR TRAP (public/models/beartrap.glb)
#    Preserves independent child nodes 'JawFront' & 'JawBack' pivoted at (0,0,0.08)!
# ==============================================================================
def build_beartrap_glb():
    clear_scene()
    col = get_col("BearTrap")
    mat_iron = make_gltf_mat(
        "Trap_DarkIron", (66, 70, 82), roughness=0.44, metallic=0.76,
        normal_tex="forged_iron_normal.png", normal_strength=0.72, uv_scale=2.5,
    )
    mat_steel = make_gltf_mat(
        "Trap_Teeth", (234, 240, 248), roughness=0.24, metallic=0.76,
        normal_tex="brushed_steel_normal.png", normal_strength=0.45, uv_scale=3.0,
    )
    mat_plate = make_gltf_mat(
        "Trap_WarningRed", (204, 38, 28), roughness=0.38, metallic=0.26,
        normal_tex="forged_iron_normal.png", normal_strength=0.40, uv_scale=2.5,
    )
    mat_brass = make_gltf_mat("Trap_BrassPin", (224, 176, 64), roughness=0.28, metallic=0.82)

    # 1. Forged iron cross-frame, dual coiled leaf springs, hinge pins & skull trigger pan
    base = MeshBuilder("BearTrap_Base", uv_scale=2.0)
    # Main cross-beam + perpendicular stabilizer bar
    base.add_box((1.16, 0.16, 0.055), mat_iron, loc=(0, 0, 0.028), bevel=0.010)
    base.add_box((0.18, 0.96, 0.042), mat_iron, loc=(0, 0, 0.022), bevel=0.008)
    # Twin gothic U-shaped leaf-spring arms protruding at X=±0.62!
    for sx in (-1.0, 1.0):
        base.add_box((0.28, 0.11, 0.028), mat_iron, loc=(sx * 0.62, 0, 0.052), rot=(0, -sx * 0.16, 0), bevel=0.006)
        base.add_box((0.28, 0.11, 0.028), mat_iron, loc=(sx * 0.62, 0, 0.125), rot=(0, sx * 0.16, 0), bevel=0.006)
        base.add_torus(0.052, 0.018, 14, 8, mat_iron, loc=(sx * 0.76, 0, 0.088), rot=(math.pi * 0.5, 0, 0))
        # Hinge pillar & brass axle pin at X=±0.50
        base.add_box((0.11, 0.14, 0.13), mat_iron, loc=(sx * 0.50, 0, 0.075), bevel=0.012)
        base.add_cone(0.036, 0.036, 0.19, 10, mat_brass, loc=(sx * 0.50, 0, 0.085), rot=(math.pi * 0.5, 0, 0))
        # Anchor ring & short chain link on one side
        if sx < 0:
            base.add_torus(0.075, 0.020, 14, 8, mat_iron, loc=(-0.86, 0.0, 0.065), rot=(0.3, 0, 0))

    # Central crimson pressure pan with bevel rim + mini embossed warning cross/skull
    base.add_cone(0.26, 0.24, 0.052, 20, mat_plate, loc=(0, 0, 0.068), bevel=0.008)
    base.add_torus(0.245, 0.014, 20, 8, mat_iron, loc=(0, 0, 0.092))
    base.add_sphere(0.068, 12, 8, mat_brass, loc=(0, -0.02, 0.098), scale=(1.0, 1.0, 0.35))
    base.add_box((0.085, 0.055, 0.024), mat_brass, loc=(0, 0.052, 0.098), bevel=0.006)
    base_obj = base.finish(col, pivot=(0, 0, 0))

    # 2. Articulated toothed semi-circular jaws ('JawFront' & 'JawBack' pivoted cleanly at (0,0,0.08)!)
    for side, sy in (("JawFront", -1.0), ("JawBack", 1.0)):
        jaw = MeshBuilder(side, uv_scale=2.2)
        # Continuous curved forged iron semi-circular jaw arc!
        jaw.add_torus(
            0.49, 0.036, 22, 8, mat_iron,
            loc=(0, 0, 0.085),
            rot=(0, 0, math.pi if sy < 0 else 0.0),
            arc=math.pi,
            scale=(1.0, 1.0, 0.85),
        )
        # Reinforcing riveted brackets along the jaw arc + 9 razor staggered serrated teeth!
        n_teeth = 9
        for i in range(n_teeth):
            u = (i + 0.5) / n_teeth
            ang = 0.14 * math.pi + u * (0.72 * math.pi)
            x = math.cos(ang) * 0.49
            y = sy * math.sin(ang) * 0.49
            # Staggered heights for extra vicious silhouette
            th = 0.185 if i % 2 == 0 else 0.145
            jaw.add_cone(
                0.040, 0.004, th, 4, mat_steel,
                loc=(x, y, 0.105 + th * 0.46),
                rot=(sy * -0.16, 0, ang), smooth=False,
            )
            if i % 2 == 0:
                jaw.add_sphere(0.022, 8, 6, mat_brass, loc=(x * 1.04, y * 1.04, 0.085))
        jaw_obj = jaw.finish(col, pivot=(0, 0, 0.08))
        jaw_obj.parent = base_obj
        # Keep jaw_obj local transform exact relative to parent at (0,0,0)
        jaw_obj.matrix_parent_inverse = base_obj.matrix_world.inverted()

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "beartrap.glb"))


# ==============================================================================
# 5. GOTHIC BAT-WING HANG GLIDER (public/models/glider.glb)
#    Nose pointing -Y, swept back toward +Y, wingspan ~2.9m, pivot (0,0,0)
# ==============================================================================
def build_glider_glb():
    clear_scene()
    col = get_col("GliderWings")
    mat_fabric = make_gltf_mat(
        "Glider_Crimson", (196, 26, 34), roughness=0.60, metallic=0.04,
        normal_tex="gothic_cloth_normal.png", normal_strength=0.62, uv_scale=2.2, double_sided=True,
    )
    mat_trim = make_gltf_mat("Glider_DarkTrim", (58, 14, 24), roughness=0.58, metallic=0.10)
    mat_gold = make_gltf_mat("Glider_Gold", (236, 184, 54), roughness=0.24, metallic=0.90)
    mat_wood = make_gltf_mat(
        "Glider_Timber", (255, 255, 255), roughness=0.62, metallic=0.05,
        albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.65, uv_scale=2.0,
    )
    mat_iron = make_gltf_mat("Glider_Iron", (52, 56, 66), roughness=0.38, metallic=0.88)

    mb = MeshBuilder("Prop_Glider", uv_scale=1.4)

    # Central carved walnut keel spine + brass collars + gothic gold spearhead nose finial
    mb.add_cone(0.042, 0.036, 1.25, 12, mat_wood, loc=(0, 0.05, 0.04), rot=(math.pi * 0.5, 0, 0))
    mb.add_cone(0.058, 0.052, 0.14, 12, mat_gold, loc=(0, -0.44, 0.04), rot=(math.pi * 0.5, 0, 0))
    mb.add_cone(0.088, 0.006, 0.34, 6, mat_gold, loc=(0, -0.68, 0.04), rot=(math.pi * 0.5, 0, 0), smooth=False)
    # Tail stabilizer fin
    mb.add_extruded_poly([(0.0, 0.0), (0.36, 0.08), (0.28, -0.02), (0.0, -0.05)], 0.022, mat_fabric, plane="YZ", loc=(0, 0.58, 0.10))
    mb.add_cone(0.048, 0.008, 0.20, 6, mat_gold, loc=(0, 0.72, 0.04), rot=(-math.pi * 0.5, 0, 0), smooth=False)

    # Hanging wooden & iron control trapeze A-frame beneath spine (gives authentic hang-glider silhouette!)
    for sx in (-1.0, 1.0):
        p_top = Vector((0, -0.18, 0.02))
        p_bot = Vector((sx * 0.38, -0.12, -0.42))
        dv = p_bot - p_top
        q = Vector((0, 0, 1)).rotation_difference(dv.normalized())
        mb.add_cone(0.018, 0.018, dv.length, 8, mat_iron, loc=(p_top + p_bot) * 0.5, rot=q.to_euler("XYZ"))
    mb.add_cone(0.022, 0.022, 0.80, 10, mat_gold, loc=(0, -0.12, -0.42), rot=(0, math.pi * 0.5, 0))

    # Sculpted curved cambered gothic bat wings (Left & Right) with 3 scalloped bat-membrane bays!
    for sx in (-1.0, 1.0):
        # Curved leading-edge timber spar (3 segments for organic gull-wing dihedral!)
        spar_pts = [
            Vector((sx * 0.04, -0.44, 0.05)),
            Vector((sx * 0.56, -0.26, 0.13)),
            Vector((sx * 1.12,  0.02, 0.18)),
            Vector((sx * 1.56,  0.34, 0.14)),
        ]
        for k in range(len(spar_pts) - 1):
            p0, p1 = spar_pts[k], spar_pts[k + 1]
            dv = p1 - p0
            q = Vector((0, 0, 1)).rotation_difference(dv.normalized())
            r0 = 0.036 - k * 0.006
            r1 = 0.030 - k * 0.006
            mb.add_cone(r0, r1, dv.length + 0.04, 10, mat_wood, loc=(p0 + p1) * 0.5, rot=q.to_euler("XYZ"))
            mb.add_sphere(r0 * 1.35, 10, 8, mat_gold, loc=p1)

        # Gold gothic wingtip claw talon!
        tip_dir = (spar_pts[-1] - spar_pts[-2]).normalized()
        tip_q = Vector((0, 0, 1)).rotation_difference(tip_dir)
        mb.add_cone(0.048, 0.006, 0.28, 6, mat_gold, loc=spar_pts[-1] + tip_dir * 0.14, rot=tip_q.to_euler("XYZ"), smooth=False)

        # 4 curved bat-wing ribs radiating backward from the leading spar joints
        rib_tips = [
            Vector((sx * 0.24, 0.54, 0.02)),
            Vector((sx * 0.78, 0.62, 0.08)),
            Vector((sx * 1.24, 0.64, 0.12)),
            spar_pts[-1],
        ]
        for k in range(3):
            p0 = spar_pts[k + 1]
            p1 = rib_tips[k]
            dv = p1 - p0
            q = Vector((0, 0, 1)).rotation_difference(dv.normalized())
            mb.add_cone(0.020, 0.012, dv.length, 8, mat_gold, loc=(p0 + p1) * 0.5, rot=q.to_euler("XYZ"))
            mb.add_sphere(0.022, 8, 6, mat_gold, loc=p1)

        # Smooth cambered scalloped wing membrane grid (u across span 0..1, v chord 0..1)
        u_steps = 15
        v_steps = 6
        grid = []
        for iu in range(u_steps + 1):
            u = iu / u_steps
            # Piece-wise interpolate leading edge along spar_pts
            seg_f = u * 3.0
            si = min(2, int(seg_f))
            sf = seg_f - si
            lead = spar_pts[si].lerp(spar_pts[si + 1], sf)
            # Trailing edge with 3 iconic gothic bat-wing scallops!
            bay_u = (u * 3.0) % 1.0
            scallop = math.sin(bay_u * math.pi) * 0.19
            trail_x = sx * (0.04 + u * 1.52)
            trail_y = 0.56 + 0.10 * math.sin(u * math.pi) - scallop
            trail_z = 0.02 + 0.11 * math.sin(u * math.pi * 0.85)
            trail = Vector((trail_x, trail_y, trail_z))
            row = []
            for iv in range(v_steps + 1):
                v = iv / v_steps
                pt = lead.lerp(trail, v)
                # Airfoil camber arch (+Z puff in mid-chord)
                pt.z += math.sin(v * math.pi) * 0.075 * (1.0 - 0.35 * u)
                row.append(pt)
            grid.append(row)
        mb.add_grid_surface(grid, 0.018, mat_fabric, smooth=True)

        # Dark crimson stitched reinforcement trim along trailing edge
        for iu in range(u_steps):
            p0 = grid[iu][-1]
            p1 = grid[iu + 1][-1]
            dv = p1 - p0
            if dv.length > 1e-4:
                q = Vector((0, 0, 1)).rotation_difference(dv.normalized())
                mb.add_cone(0.015, 0.015, dv.length + 0.01, 6, mat_trim, loc=(p0 + p1) * 0.5, rot=q.to_euler("XYZ"))

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "glider.glb"))


# ==============================================================================
# STUDIO 5-PROP VERIFICATION CONTACT SHEET RENDERER
# ==============================================================================
def render_props_contact_sheet():
    os.makedirs(OUT_RENDERS_DIR, exist_ok=True)
    specs = [
        ("skully.glb",   Vector((0.65, -1.05, 0.35)),  Vector((0.0, 0.0, 0.0))),
        ("sawblade.glb", Vector((1.25, -2.35, 0.55)),  Vector((0.0, 0.0, 0.0))),
        ("mace.glb",     Vector((2.10, -4.40, -1.10)), Vector((0.0, 0.0, -1.75))),
        ("beartrap.glb", Vector((1.25, -1.65, 1.25)),  Vector((0.0, 0.0, 0.08))),
        ("glider.glb",   Vector((2.40, -3.10, 1.95)),  Vector((0.0, 0.05, 0.02))),
    ]
    W, H = 512, 512
    temp_paths = []
    for fname, cam_loc, cam_tgt in specs:
        clear_scene()
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_EEVEE"
        scene.render.resolution_x = W
        scene.render.resolution_y = H
        scene.render.image_settings.file_format = "PNG"
        scene.view_settings.view_transform = "AgX"

        # Clean studio world lighting
        world = bpy.data.worlds.new("PropStudioWorld")
        scene.world = world
        nt = world.node_tree
        bg = nt.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (0.09, 0.08, 0.14, 1.0)
            bg.inputs["Strength"].default_value = 1.0

        # 3-point studio rim + key + fill lighting
        for lname, ltype, loc, rot, energy, color in [
            ("Key",  "AREA", (3.2, -3.5, 4.2), (0.85, 0.0, 0.72), 240, (1.0, 0.94, 0.86)),
            ("Fill", "AREA", (-3.5, -2.4, 2.2), (1.1, 0.0, -0.95), 95, (0.65, 0.80, 1.0)),
            ("Rim",  "AREA", (0.2, 3.8, 3.0), (-0.95, 0.0, 3.14), 160, (1.0, 0.72, 0.42)),
        ]:
            ld = bpy.data.lights.new(lname, type=ltype)
            ld.energy = energy
            ld.color = color
            if ltype == "AREA":
                ld.size = 3.5
            lo = bpy.data.objects.new(lname, ld)
            lo.location = loc
            lo.rotation_euler = rot
            scene.collection.objects.link(lo)

        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS_DIR, fname))

        cd = bpy.data.cameras.new("PropCam")
        cd.lens = 52.0
        co = bpy.data.objects.new("PropCam", cd)
        co.location = cam_loc
        co.rotation_euler = (cam_tgt - cam_loc).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(co)
        scene.camera = co

        p = os.path.join(OUT_RENDERS_DIR, f"_prop_{fname}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)

    # Stitch 5x1 horizontal contact sheet
    clear_scene()
    imgs = [bpy.data.images.load(p) for p in temp_paths]
    sheet = bpy.data.images.new("Props_Hero_Sheet", width=W * len(imgs), height=H, alpha=False)
    out_px = [0.0] * (W * len(imgs) * H * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for y in range(H):
            src = y * W * 4
            dst = (y * (W * len(imgs)) + idx * W) * 4
            out_px[dst : dst + W * 4] = px[src : src + W * 4]
    sheet.pixels.foreach_set(out_px)
    out_path = os.path.join(OUT_RENDERS_DIR, "props_hero_sheet.png")
    sheet.filepath_raw = out_path
    sheet.file_format = "PNG"
    sheet.save()
    for p in temp_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    return out_path


def build_all_props():
    generate_prop_pbr_textures()
    audits = [
        build_skully_glb(),
        build_sawblade_glb(),
        build_mace_glb(),
        build_beartrap_glb(),
        build_glider_glb(),
    ]
    sheet = render_props_contact_sheet()
    print("HERO_PROPS_AUDIT:", json.dumps(audits, ensure_ascii=False))
    print("HERO_PROPS_SHEET:", sheet)
    return audits


if __name__ == "__main__":
    build_all_props()
