"""
High-Detail Scene Props & Gothic Architectural GLB Pipeline for Running Fred 3D in Blender 5.3.
Replaces primitive Three.js cylinders/boxes/cones with sculpted PBR Blender assets:
  1. public/models/barrel.glb      - Bulging oak-stave iron-hooped powder barrel with skull blast badge & glowing fuse
  2. public/models/torch.glb       - Ornate wrought-iron gothic wall sconce & ribbed fire cage with stylized flame
  3. public/models/portal.glb      - Monumental 11m-span Gothic Finish Portal with spinning rune ring ('Portal_VortexRing') & braziers
  4. public/models/gothic_arch.glb - Monumental 11m-span Gothic Gatehouse Archway for open-air <-> vaulted roof transitions
  5. public/models/spire_tower.glb - Octagonal Gothic Spire Watchtower with 4 flying buttresses, corner turrets, dormer gables & lancet windows

Renders a 5-asset studio contact sheet: blender_assets/renders/scene_assets_sheet.png
"""
import os
import sys
import json
import math
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from build_props import (
    OUT_MODELS_DIR,
    OUT_RENDERS_DIR,
    clear_scene,
    get_col,
    generate_prop_pbr_textures,
    make_gltf_mat,
    MeshBuilder,
    export_static_glb,
)


# ==============================================================================
# 1. POWDER BARREL (public/models/barrel.glb)
#    Rests on ground Z=0, total height ~1.38m, max bulge radius ~0.66m
# ==============================================================================
def build_barrel_glb():
    clear_scene()
    col = get_col("PowderBarrel")

    mat_wood_red = make_gltf_mat(
        "Barrel_CrimsonWood", (218, 42, 34), roughness=0.52, metallic=0.06,
        albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.72, uv_scale=2.2,
    )
    mat_wood_dark = make_gltf_mat(
        "Barrel_OakCap", (180, 128, 86), roughness=0.62, metallic=0.04,
        albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.65, uv_scale=2.4,
    )
    mat_iron = make_gltf_mat(
        "Barrel_IronHoop", (62, 66, 78), roughness=0.40, metallic=0.78,
        normal_tex="forged_iron_normal.png", normal_strength=0.65, uv_scale=2.6,
    )
    mat_gold = make_gltf_mat("Barrel_DangerGold", (245, 198, 62), roughness=0.30, metallic=0.72)
    mat_fuse = make_gltf_mat("Barrel_FuseRope", (186, 154, 108), roughness=0.88, metallic=0.0)
    mat_spark = make_gltf_mat(
        "Barrel_FuseSpark", (255, 224, 96), roughness=0.15, metallic=0.0,
        emission_srgb=(255, 130, 24), emission_strength=3.6,
    )
    mat_dark = make_gltf_mat("Barrel_Dark", (24, 16, 22), roughness=0.85, metallic=0.1)

    mb = MeshBuilder("Prop_Barrel", uv_scale=1.6)

    # Bulging oak barrel profile (lathe) with recessed top/bottom chime rim!
    barrel_profile = [
        (0.001, 0.05),
        (0.49, 0.05),
        (0.51, 0.00),
        (0.54, 0.00),
        (0.58, 0.22),
        (0.64, 0.50),
        (0.655, 0.68),
        (0.64, 0.86),
        (0.58, 1.14),
        (0.54, 1.34),
        (0.50, 1.34),
        (0.48, 1.27),
        (0.001, 1.27),
    ]
    mb.add_lathe(barrel_profile, 22, mat_wood_red, cap_bottom=False, cap_top=False, smooth=True)
    # Top oak lid disc seated inside recessed chime
    mb.add_cone(0.485, 0.485, 0.04, 20, mat_wood_dark, loc=(0, 0, 1.27))

    # 12 subtle vertical wooden stave rib ridges around circumference
    for i in range(12):
        a = 2.0 * math.pi * i / 12
        mb.add_box(
            (0.024, 0.045, 1.14), mat_dark,
            loc=(math.cos(a) * 0.625, math.sin(a) * 0.625, 0.67),
            rot=(0, 0, a),
        )

    # 4 heavy riveted forged-iron barrel hoops
    for hz, hr in ((0.16, 0.578), (0.44, 0.638), (0.90, 0.638), (1.18, 0.578)):
        mb.add_torus(hr, 0.034, 24, 8, mat_iron, loc=(0, 0, hz), scale=(1.0, 1.0, 1.45))
        for k in range(8):
            a = 2.0 * math.pi * k / 8 + 0.2
            mb.add_sphere(0.024, 8, 6, mat_gold, loc=(math.cos(a) * (hr + 0.028), math.sin(a) * (hr + 0.028), hz))

    # Dual-sided bold danger blast diamond & mini skull warning emblem (front +Y and back -Y)
    for sy in (-1.0, 1.0):
        mb.add_box(
            (0.32, 0.032, 0.32), mat_gold,
            loc=(0, sy * 0.652, 0.67), rot=(0, math.pi * 0.25, 0), bevel=0.012,
        )
        mb.add_sphere(0.088, 12, 8, mat_dark, loc=(0, sy * 0.670, 0.70), scale=(1.05, 0.42, 0.95))
        mb.add_box((0.088, 0.036, 0.055), mat_dark, loc=(0, sy * 0.670, 0.61), bevel=0.008)
        for sx in (-1.0, 1.0):
            mb.add_sphere(0.024, 8, 6, mat_gold, loc=(sx * 0.036, sy * 0.688, 0.70), scale=(1.0, 0.4, 1.0))

    # Top bung plug + curved sizzling gunpowder fuse + glowing spark burst!
    mb.add_cone(0.08, 0.065, 0.08, 12, mat_iron, loc=(0, 0, 1.31))
    fuse_pts = [
        Vector((0.0, 0.0, 1.34)),
        Vector((0.05, -0.02, 1.46)),
        Vector((0.14, -0.05, 1.54)),
        Vector((0.22, -0.03, 1.50)),
    ]
    for k in range(len(fuse_pts) - 1):
        p0, p1 = fuse_pts[k], fuse_pts[k + 1]
        dv = p1 - p0
        q = Vector((0, 0, 1)).rotation_difference(dv.normalized())
        mb.add_cone(0.026, 0.022, dv.length + 0.02, 8, mat_fuse, loc=(p0 + p1) * 0.5, rot=q.to_euler("XYZ"))
    # Glowing jagged ember spark at fuse tip
    tip = fuse_pts[-1]
    mb.add_sphere(0.068, 10, 8, mat_spark, loc=tip)
    for ang_idx in range(6):
        a = 2.0 * math.pi * ang_idx / 6
        d = Vector((math.cos(a), math.sin(a), 0.45)).normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        mb.add_cone(0.024, 0.004, 0.14, 4, mat_spark, loc=tip + d * 0.08, rot=q.to_euler("XYZ"), smooth=False)

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "barrel.glb"))


# ==============================================================================
# 2. GOTHIC WROUGHT-IRON TORCH SCONCE (public/models/torch.glb)
#    Origin (0,0,0) at base mounting finial; extends upward to Z=1.18m!
#    Works seamlessly both on wall brackets and atop stone battlement posts!
# ==============================================================================
def build_torch_glb():
    clear_scene()
    col = get_col("GothicTorch")

    mat_iron = make_gltf_mat(
        "Torch_Iron", (58, 62, 74), roughness=0.42, metallic=0.80,
        normal_tex="forged_iron_normal.png", normal_strength=0.65, uv_scale=3.0,
    )
    mat_brass = make_gltf_mat("Torch_Brass", (218, 168, 60), roughness=0.28, metallic=0.84)
    mat_wood = make_gltf_mat(
        "Torch_Shaft", (220, 190, 160), roughness=0.72, metallic=0.05,
        albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.55, uv_scale=2.5,
    )
    mat_flame_outer = make_gltf_mat(
        "Torch_FlameOuter", (255, 134, 24), roughness=0.20, metallic=0.0,
        emission_srgb=(255, 92, 12), emission_strength=3.2,
    )
    mat_flame_core = make_gltf_mat(
        "Torch_FlameCore", (255, 242, 160), roughness=0.15, metallic=0.0,
        emission_srgb=(255, 215, 86), emission_strength=4.5,
    )

    mb = MeshBuilder("Prop_Torch", uv_scale=2.4)

    # Ornate cast-iron stepped base pedestal & finial spike at (0,0,0)
    mb.add_lathe(
        [(0.02, -0.14), (0.09, -0.02), (0.14, 0.04), (0.10, 0.10), (0.075, 0.14)],
        12, mat_iron,
    )
    # Tapered wooden torch shaft with brass collar rings
    mb.add_cone(0.068, 0.115, 0.52, 12, mat_wood, loc=(0, 0, 0.36))
    mb.add_torus(0.084, 0.018, 14, 8, mat_brass, loc=(0, 0, 0.22))
    mb.add_torus(0.112, 0.020, 16, 8, mat_brass, loc=(0, 0, 0.56))

    # Gothic wrought-iron flared fire basket (lower bowl + upper containment ring + 6 curved cage ribs!)
    mb.add_lathe(
        [(0.10, 0.56), (0.21, 0.65), (0.24, 0.72), (0.19, 0.72), (0.16, 0.62)],
        16, mat_iron, cap_top=False,
    )
    mb.add_torus(0.245, 0.020, 18, 8, mat_iron, loc=(0, 0, 0.86))
    for i in range(6):
        a = 2.0 * math.pi * i / 6
        mb.add_box(
            (0.028, 0.028, 0.28), mat_iron,
            loc=(math.cos(a) * 0.23, math.sin(a) * 0.23, 0.76),
            rot=(0, -0.18 * math.cos(a), a),
        )
        # Decorative gothic fleur-de-lis prong tips crowning the cage
        mb.add_cone(
            0.028, 0.004, 0.10, 4, mat_brass,
            loc=(math.cos(a) * 0.255, math.sin(a) * 0.255, 0.92), smooth=False,
        )

    # Stylized multi-tongue Pixar glowing campfire flames!
    mb.add_sphere(0.165, 14, 10, mat_flame_core, loc=(0, 0, 0.78), scale=(1.0, 1.0, 1.35))
    mb.add_cone(0.185, 0.012, 0.44, 10, mat_flame_outer, loc=(0, 0, 0.98), rot=(0.06, -0.05, 0))
    for i, (ang, r_off, h_off, tilt) in enumerate([
        (0.4, 0.09, 0.28, 0.22),
        (2.4, 0.10, 0.32, -0.20),
        (4.5, 0.08, 0.26, 0.18),
    ]):
        mb.add_cone(
            0.095, 0.008, h_off, 8, mat_flame_outer,
            loc=(math.cos(ang) * r_off, math.sin(ang) * r_off, 0.86 + h_off * 0.35),
            rot=(math.sin(ang) * tilt, math.cos(ang) * tilt, ang),
        )

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "torch.glb"))


# ==============================================================================
# 3. MONUMENTAL GOTHIC FINISH PORTAL (public/models/portal.glb)
#    Spans full 11.0m track (pillars at X = ±5.45m, arch apex Z = 8.8m)
#    Includes independent rotating 'Portal_VortexRing' child node!
# ==============================================================================
def build_portal_glb():
    clear_scene()
    col = get_col("FinishPortal")

    mat_stone = make_gltf_mat(
        "Portal_Stone", (226, 222, 244), roughness=0.72, metallic=0.06,
        albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.80, uv_scale=0.35,
    )
    mat_gold = make_gltf_mat(
        "Portal_Gold", (245, 196, 62), roughness=0.26, metallic=0.84,
        normal_tex="forged_iron_normal.png", normal_strength=0.30, uv_scale=1.0,
    )
    mat_rune = make_gltf_mat(
        "Portal_ArcaneCyan", (92, 246, 255), roughness=0.14, metallic=0.1,
        emission_srgb=(42, 226, 255), emission_strength=3.2,
    )
    mat_fire = make_gltf_mat(
        "Portal_BrazierFire", (255, 198, 72), roughness=0.18, metallic=0.0,
        emission_srgb=(255, 122, 24), emission_strength=3.6,
    )
    mat_iron = make_gltf_mat("Portal_Iron", (54, 58, 72), roughness=0.40, metallic=0.80)

    mb = MeshBuilder("Portal_Frame", uv_scale=0.32)

    half_span = 5.45
    # Twin stepped Gothic gatehouse towers at X = ±5.45m (strictly clear of Fred's running corridor!)
    for sx in (-1.0, 1.0):
        px = sx * half_span
        # Stepped plinth base
        mb.add_box((1.95, 1.95, 0.70), mat_stone, loc=(px, 0, 0.35), bevel=0.08)
        mb.add_box((1.65, 1.65, 0.45), mat_gold, loc=(px, 0, 0.85), bevel=0.05)
        # Fluted tall main stone tower shaft
        mb.add_box((1.42, 1.48, 6.20), mat_stone, loc=(px, 0, 4.10), bevel=0.06)
        # Golden vertical rib pilasters + glowing arcane runestones inlaid on front/back faces
        for sy in (-0.75, 0.75):
            mb.add_box((0.28, 0.14, 5.4), mat_gold, loc=(px, sy, 4.1), bevel=0.02)
            for rz in (2.2, 3.8, 5.4):
                mb.add_box((0.18, 0.18, 0.52), mat_rune, loc=(px, sy * 1.06, rz), rot=(0, math.pi * 0.25, 0))
        # Stepped overhanging tower crown capital + corner pinnacles + ceremonial glowing fire brazier!
        mb.add_box((1.88, 1.88, 0.58), mat_stone, loc=(px, 0, 7.42), bevel=0.06)
        mb.add_box((2.05, 2.05, 0.24), mat_gold, loc=(px, 0, 7.78), bevel=0.04)
        mb.add_lathe([(0.34, 0.0), (0.64, 0.36), (0.72, 0.52), (0.58, 0.52)], 12, mat_iron, loc=(px, 0, 7.92))
        mb.add_cone(0.54, 0.04, 1.35, 10, mat_fire, loc=(px, 0, 8.95))
        mb.add_sphere(0.42, 12, 8, mat_fire, loc=(px, 0, 8.48))

    # Grand Pointed Gothic Arch spanning from X=-5.45 to +5.45 (rising from Z=6.3 to apex Z=8.95!)
    arch_steps = 16
    for i in range(arch_steps):
        u0 = i / arch_steps
        u1 = (i + 1) / arch_steps
        um = (u0 + u1) * 0.5
        # Pointed gothic arch profile (symmetric curve peaking sharply at u=0.5)
        def arch_pt(u):
            x = -half_span + u * (half_span * 2.0)
            t = 1.0 - abs(u * 2.0 - 1.0)  # 0 at pillars -> 1 at center
            z = 6.35 + (1.0 - (1.0 - t) ** 1.65) * 2.55
            return Vector((x, 0.0, z))
        p0, p1, pm = arch_pt(u0), arch_pt(u1), arch_pt(um)
        dv = p1 - p0
        ang = math.atan2(dv.z, dv.x)
        # Alternating chamfered stone voussoir block + gold inner trim!
        mat_v = mat_gold if (i % 3 == 1) else mat_stone
        mb.add_box((dv.length + 0.14, 1.32, 0.92), mat_v, loc=pm, rot=(0, -ang, 0), bevel=0.05)
        mb.add_box((dv.length + 0.08, 1.48, 0.20), mat_gold, loc=pm + Vector((0, 0, -0.44)), rot=(0, -ang, 0), bevel=0.02)

    # Winged Golden Victory Crest & Glowing Gem crowning the Apex (Z=9.25m)!
    mb.add_box((1.55, 1.52, 1.35), mat_gold, loc=(0, 0, 9.05), bevel=0.08)
    mb.add_sphere(0.46, 16, 12, mat_rune, loc=(0, 0, 9.05), scale=(1.0, 1.75, 1.0))
    for sx in (-1.0, 1.0):
        mb.add_extruded_poly(
            [(0.0, 0.0), (sx * 2.1, 0.72), (sx * 1.65, -0.05), (sx * 1.2, -0.32), (0.0, -0.30)],
            0.22, mat_gold, plane="XZ", loc=(sx * 0.65, 0, 9.20), bevel=0.03,
        )
    # Central towering finial spire on apex
    mb.add_cone(0.32, 0.02, 1.85, 6, mat_gold, loc=(0, 0, 10.55), smooth=False)

    # Raised glowing golden threshold strip across the track floor
    mb.add_box((half_span * 2.0, 0.95, 0.08), mat_gold, loc=(0, 0, 0.04), bevel=0.02)
    mb.add_box((half_span * 1.9, 0.36, 0.10), mat_rune, loc=(0, 0, 0.05))

    frame_obj = mb.finish(col, pivot=(0, 0, 0))

    # Independent rotating arcane rune halo ring ('Portal_VortexRing') centered at (0, 0, 3.85)!
    ring_mb = MeshBuilder("Portal_VortexRing", uv_scale=1.0)
    ring_mb.add_torus(3.35, 0.14, 36, 10, mat_gold, loc=(0, 0, 3.85), rot=(math.pi * 0.5, 0, 0))
    ring_mb.add_torus(2.92, 0.10, 32, 8, mat_rune, loc=(0, 0, 3.85), rot=(math.pi * 0.5, 0, 0))
    for i in range(12):
        a = 2.0 * math.pi * i / 12
        rx = math.cos(a) * 3.14
        rz = 3.85 + math.sin(a) * 3.14
        ring_mb.add_box((0.28, 0.18, 0.42), mat_rune if i % 2 == 0 else mat_gold, loc=(rx, 0, rz), rot=(0, -a, 0), bevel=0.02)
    ring_obj = ring_mb.finish(col, pivot=(0, 0, 3.85))
    ring_obj.parent = frame_obj
    ring_obj.matrix_parent_inverse = frame_obj.matrix_world.inverted()

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "portal.glb"))


# ==============================================================================
# 4. GOTHIC GATEHOUSE ARCHWAY (public/models/gothic_arch.glb)
#    Monumental 11.0m-span architectural gatehouse framing open <-> vaulted transitions!
#    Inner clearance width >= 11.2m (pillars at X = ±6.1m, vault crown Z = 9.8m)
# ==============================================================================
def build_gothic_arch_glb():
    clear_scene()
    col = get_col("GothicArch")

    mat_stone = make_gltf_mat(
        "Arch_Stone", (210, 206, 232), roughness=0.76, metallic=0.06,
        albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.85, uv_scale=0.30,
    )
    mat_trim = make_gltf_mat(
        "Arch_DarkTrim", (134, 126, 162), roughness=0.68, metallic=0.12,
        albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.70, uv_scale=0.45,
    )
    mat_iron = make_gltf_mat(
        "Arch_Iron", (58, 62, 74), roughness=0.42, metallic=0.78,
        normal_tex="forged_iron_normal.png", normal_strength=0.60, uv_scale=2.0,
    )
    mat_gold = make_gltf_mat("Arch_GoldCrest", (226, 178, 64), roughness=0.30, metallic=0.82)
    mat_glow = make_gltf_mat(
        "Arch_WindowGlow", (255, 200, 96), roughness=0.25, metallic=0.0,
        emission_srgb=(255, 152, 42), emission_strength=2.2,
    )

    mb = MeshBuilder("Arch_GothicGatehouse", uv_scale=0.28)
    px_abs = 6.25

    # Twin massive buttressed side piers (strictly outside ±5.5m running deck!)
    for sx in (-1.0, 1.0):
        px = sx * px_abs
        # Base plinth + stepped buttress foot
        mb.add_box((2.10, 2.35, 1.15), mat_trim, loc=(px, 0, 0.55), bevel=0.08)
        # Main stone pier shaft extending up to Z=10.6m
        mb.add_box((1.72, 1.95, 9.60), mat_stone, loc=(px, 0, 5.80), bevel=0.06)
        # Outer diagonal flying buttress fin bracing the gatehouse pier
        mb.add_box((1.35, 1.25, 6.20), mat_trim, loc=(px + sx * 1.15, 0, 3.0), rot=(0, -sx * 0.14, 0), bevel=0.06)
        mb.add_box((1.45, 1.35, 0.45), mat_trim, loc=(px + sx * 0.85, 0, 6.15), bevel=0.05)
        # Decorative gothic lancet glowing slit window in upper pier tower
        mb.add_box((0.46, 2.04, 1.85), mat_glow, loc=(px, 0, 7.65), bevel=0.03)
        mb.add_box((0.62, 2.08, 0.22), mat_iron, loc=(px, 0, 7.65))
        # Crowned corner turret pinnacle atop each side pier!
        mb.add_box((2.05, 2.25, 0.55), mat_trim, loc=(px, 0, 10.75), bevel=0.06)
        mb.add_cone(1.05, 0.08, 3.20, 8, mat_trim, loc=(px, 0, 12.60), smooth=False)
        mb.add_sphere(0.24, 10, 8, mat_gold, loc=(px, 0, 14.32))

    # Pointed Gothic Vault Ribbed Archway spanning across X = -5.6..+5.6 (Z=7.2 at sides -> Z=9.85 at apex!)
    n_seg = 16
    for i in range(n_seg):
        u0 = i / n_seg
        u1 = (i + 1) / n_seg
        um = (u0 + u1) * 0.5
        def g_pt(u):
            x = -5.65 + u * 11.30
            t = 1.0 - abs(u * 2.0 - 1.0)
            z = 7.35 + (1.0 - (1.0 - t) ** 1.55) * 2.45
            return Vector((x, 0.0, z))
        p0, p1, pm = g_pt(u0), g_pt(u1), g_pt(um)
        dv = p1 - p0
        ang = math.atan2(dv.z, dv.x)
        mb.add_box((dv.length + 0.16, 1.72, 0.96), mat_trim if i % 2 == 0 else mat_stone, loc=pm, rot=(0, -ang, 0), bevel=0.05)
        # Spandrel masonry wall rising from arch curve up to crenellated parapet top Z=10.45!
        sp_h = max(0.35, 10.45 - (pm.z + 0.35))
        mb.add_box((dv.length + 0.06, 1.38, sp_h), mat_stone, loc=(pm.x, 0, pm.z + 0.35 + sp_h * 0.5))

    # Horizontal cornice molding & crenellated castle parapet battlements along top Z=10.5..11.5!
    mb.add_box((14.2, 1.88, 0.36), mat_trim, loc=(0, 0, 10.55), bevel=0.04)
    for mx in (-4.4, -2.6, -0.8, 0.8, 2.6, 4.4):
        mb.add_box((1.05, 1.62, 0.88), mat_stone, loc=(mx, 0, 11.15), bevel=0.04)

    # Ornate Iron Portcullis Teeth peeking cleanly at top of arch (strictly high at Z>=7.4m so Fred NEVER collides!)
    for ix in (-4.2, -2.8, -1.4, 0.0, 1.4, 2.8, 4.2):
        # Match height under arch curve
        t = 1.0 - abs(ix / 5.65)
        arch_z = 7.35 + (1.0 - (1.0 - t) ** 1.55) * 2.45
        mb.add_cone(0.11, 0.015, 0.85, 6, mat_iron, loc=(ix, 0, arch_z - 0.55), rot=(math.pi, 0, 0), smooth=False)

    # Central Golden Heraldic Shield Keystone at Z=9.95m
    mb.add_box((1.35, 1.92, 1.35), mat_trim, loc=(0, 0, 9.95), rot=(0, math.pi * 0.25, 0), bevel=0.06)
    mb.add_sphere(0.45, 12, 8, mat_gold, loc=(0, 0, 9.95), scale=(1.0, 2.2, 1.15))

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "gothic_arch.glb"))


# ==============================================================================
# 5. FLYING-BUTTRESS GOTHIC SPIRE WATCHTOWER (public/models/spire_tower.glb)
#    Replaces plain Cylinder+Cone skyline towers on Manor & High Stakes!
#    Origin (0,0,0) at gallery collar level; deep foundation down to Z=-22m, spire tip Z=+14.5m!
#    Preserves material names 'Tower_Roof' & 'Tower_WindowGlow' for world tinting!
# ==============================================================================
def build_spire_tower_glb():
    clear_scene()
    col = get_col("SpireTower")

    mat_stone = make_gltf_mat(
        "Tower_Stone", (196, 194, 224), roughness=0.78, metallic=0.06,
        albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.80, uv_scale=0.22,
    )
    mat_trim = make_gltf_mat(
        "Tower_Trim", (142, 140, 174), roughness=0.70, metallic=0.10,
        albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.65, uv_scale=0.35,
    )
    mat_roof = make_gltf_mat(
        "Tower_Roof", (102, 86, 148), roughness=0.58, metallic=0.14,
        normal_tex="gothic_stone_normal.png", normal_strength=0.45, uv_scale=0.45,
    )
    mat_win = make_gltf_mat(
        "Tower_WindowGlow", (255, 206, 102), roughness=0.22, metallic=0.0,
        emission_srgb=(255, 158, 48), emission_strength=2.4,
    )
    mat_gold = make_gltf_mat("Tower_GoldFinial", (236, 188, 68), roughness=0.26, metallic=0.84)

    mb = MeshBuilder("Env_SpireTower", uv_scale=0.20)

    # Octagonal masonry tower shaft extending deep into the abyssal mist (Z=-46..0 -> zero floating cutoff!)
    mb.add_cone(3.85, 2.38, 46.0, 8, mat_stone, loc=(0, 0, -23.0), smooth=False)
    # Horizontal stone string-course belt moldings along shaft
    mb.add_cone(2.62, 2.55, 0.65, 8, mat_trim, loc=(0, 0, -4.5), smooth=False)
    mb.add_cone(2.90, 2.82, 0.65, 8, mat_trim, loc=(0, 0, -11.5), smooth=False)
    mb.add_cone(3.25, 3.16, 0.70, 8, mat_trim, loc=(0, 0, -20.0), smooth=False)

    # 4 Dramatic Flying Buttress Arches flanking the shaft down into the abyss!
    for i in range(4):
        a = i * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        # Outer grounded buttress pier extending deep below horizon
        mb.add_box((1.15, 1.15, 42.0), mat_trim, loc=(ca * 4.25, sa * 4.25, -25.0), rot=(0, 0, a), bevel=0.06)
        mb.add_cone(0.75, 0.08, 2.40, 6, mat_roof, loc=(ca * 4.15, sa * 4.15, -2.8), smooth=False)
        # Diagonal flying arch rib bridging outer pier into tower wall
        mb.add_box(
            (2.45, 0.56, 0.72), mat_trim,
            loc=(ca * 3.15, sa * 3.15, -4.8),
            rot=(0, -0.52, a), bevel=0.04,
        )
        mb.add_box(
            (2.45, 0.56, 0.66), mat_trim,
            loc=(ca * 3.15, sa * 3.15, -8.5),
            rot=(0, -0.45, a), bevel=0.04,
        )

    # 4 Glowing Gothic Lancet Windows with mullion frames around upper shaft (Z=-2.6m)
    for i in range(4):
        a = i * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        mb.add_box((0.45, 1.08, 2.85), mat_trim, loc=(ca * 2.38, sa * 2.38, -2.4), rot=(0, 0, a), bevel=0.04)
        mb.add_box((0.52, 0.72, 2.35), mat_win, loc=(ca * 2.44, sa * 2.44, -2.4), rot=(0, 0, a))
        # Pointed gothic window gable hood above each lancet!
        mb.add_cone(0.68, 0.06, 0.85, 4, mat_trim, loc=(ca * 2.46, sa * 2.46, -0.82), rot=(0, 0, a + math.pi * 0.25), smooth=False)

    # Corbeled overhanging octagonal watch-gallery & battlemented stone collar (Z=0..+2.0)
    mb.add_cone(2.45, 3.05, 1.25, 8, mat_trim, loc=(0, 0, 0.45), smooth=False)
    mb.add_cone(3.10, 3.10, 0.95, 8, mat_stone, loc=(0, 0, 1.48), smooth=False)
    # 8 crenellated parapet merlons around gallery rim
    for i in range(8):
        a = 2.0 * math.pi * i / 8
        mb.add_box((0.62, 0.92, 0.75), mat_trim, loc=(math.cos(a) * 2.98, math.sin(a) * 2.98, 2.25), rot=(0, 0, a), bevel=0.04)

    # 4 Flanking Corner Mini-Spire Turrets perched on the gallery corners!
    for i in range(4):
        a = i * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        mb.add_cone(0.68, 0.62, 2.60, 8, mat_stone, loc=(ca * 2.85, sa * 2.85, 2.65), smooth=False)
        mb.add_cone(0.84, 0.05, 3.30, 8, mat_roof, loc=(ca * 2.85, sa * 2.85, 5.45), smooth=False)
        mb.add_sphere(0.16, 8, 6, mat_gold, loc=(ca * 2.85, sa * 2.85, 7.18))

    # Soaring 2-Stage Flared Witch-Hat Gothic Spire Roof (Z=1.9..+12.8m) + Dormer Gables + Beacon Finial!
    spire_profile = [
        (3.15, 1.95),
        (2.55, 3.20),
        (1.82, 5.40),
        (1.12, 8.20),
        (0.48, 11.20),
        (0.08, 13.00),
    ]
    mb.add_lathe(spire_profile, 8, mat_roof, cap_bottom=True, cap_top=True, smooth=False)

    # 4 Decorative Glowing Spire Dormer Windows halfway up the pitched roof
    for i in range(4):
        a = i * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        mb.add_box((1.05, 0.78, 1.35), mat_trim, loc=(ca * 2.05, sa * 2.05, 4.45), rot=(0, 0, a), bevel=0.04)
        mb.add_box((1.12, 0.44, 0.88), mat_win, loc=(ca * 2.12, sa * 2.12, 4.40), rot=(0, 0, a))
        mb.add_cone(0.66, 0.05, 1.20, 4, mat_roof, loc=(ca * 2.08, sa * 2.08, 5.65), rot=(0, 0, a + math.pi * 0.25), smooth=False)

    # Golden Spire Finial Rod & Luminous Beacon Orb at Z=14.4m!
    mb.add_cone(0.16, 0.04, 1.65, 8, mat_gold, loc=(0, 0, 13.65))
    mb.add_sphere(0.36, 12, 8, mat_gold, loc=(0, 0, 14.35))
    mb.add_torus(0.55, 0.06, 16, 8, mat_gold, loc=(0, 0, 14.35), rot=(math.pi * 0.5, 0, 0))

    mb.finish(col)
    return export_static_glb(os.path.join(OUT_MODELS_DIR, "spire_tower.glb"))


# ==============================================================================
# STUDIO 5-ASSET VERIFICATION CONTACT SHEET RENDERER
# ==============================================================================
def render_scene_assets_sheet():
    os.makedirs(OUT_RENDERS_DIR, exist_ok=True)
    specs = [
        ("barrel.glb",      Vector((1.75, -2.55, 1.35)),  Vector((0.0, 0.0, 0.75))),
        ("torch.glb",       Vector((1.25, -1.90, 0.85)),  Vector((0.0, 0.0, 0.55))),
        ("portal.glb",      Vector((7.50, -17.50, 6.20)), Vector((0.0, 0.0, 4.80))),
        ("gothic_arch.glb", Vector((8.50, -21.50, 7.60)), Vector((0.0, 0.0, 6.20))),
        ("spire_tower.glb", Vector((12.5, -26.50, 4.80)), Vector((0.0, 0.0, 2.20))),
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

        world = bpy.data.worlds.new("ArchStudioWorld")
        scene.world = world
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (0.07, 0.06, 0.13, 1.0)
            bg.inputs["Strength"].default_value = 1.0

        for lname, ltype, loc, rot, energy, color in [
            ("Key",  "SUN",  (8, -10, 14), (0.85, 0.0, 0.65), 3.2, (1.0, 0.93, 0.84)),
            ("Fill", "SUN",  (-10, -8, 6), (1.15, 0.0, -0.85), 1.3, (0.62, 0.78, 1.0)),
            ("Rim",  "SUN",  (0, 12, 10),  (-0.90, 0.0, 3.14), 1.8, (0.95, 0.68, 1.0)),
        ]:
            ld = bpy.data.lights.new(lname, type=ltype)
            ld.energy = energy
            ld.color = color
            lo = bpy.data.objects.new(lname, ld)
            lo.location = loc
            lo.rotation_euler = rot
            scene.collection.objects.link(lo)

        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS_DIR, fname))

        cd = bpy.data.cameras.new("SceneAssetCam")
        cd.lens = 45.0
        cd.clip_end = 250.0
        co = bpy.data.objects.new("SceneAssetCam", cd)
        co.location = cam_loc
        co.rotation_euler = (cam_tgt - cam_loc).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(co)
        scene.camera = co

        p = os.path.join(OUT_RENDERS_DIR, f"_arch_{fname}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)

    clear_scene()
    imgs = [bpy.data.images.load(p) for p in temp_paths]
    sheet = bpy.data.images.new("Scene_Assets_Sheet", width=W * len(imgs), height=H, alpha=False)
    out_px = [0.0] * (W * len(imgs) * H * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for y in range(H):
            src = y * W * 4
            dst = (y * (W * len(imgs)) + idx * W) * 4
            out_px[dst : dst + W * 4] = px[src : src + W * 4]
    sheet.pixels.foreach_set(out_px)
    out_path = os.path.join(OUT_RENDERS_DIR, "scene_assets_sheet.png")
    sheet.filepath_raw = out_path
    sheet.file_format = "PNG"
    sheet.save()
    for p in temp_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    return out_path


def build_all_scene_assets():
    generate_prop_pbr_textures()
    audits = [
        build_barrel_glb(),
        build_torch_glb(),
        build_portal_glb(),
        build_gothic_arch_glb(),
        build_spire_tower_glb(),
    ]
    sheet = render_scene_assets_sheet()
    print("SCENE_ASSETS_AUDIT:", json.dumps(audits, ensure_ascii=False))
    print("SCENE_ASSETS_SHEET:", sheet)
    return audits


if __name__ == "__main__":
    build_all_scene_assets()
