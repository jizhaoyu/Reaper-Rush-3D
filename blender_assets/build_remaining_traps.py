"""
Remaining 8 High-Detail PBR Trap Assets Pipeline for Running Fred 3D in Blender 5.3.
Eliminates ALL remaining primitive Three.js Box/Cone/Cylinder trap placeholders:
  1. public/models/spikes.glb     - Riveted iron trapdoor plate + animated child 'Spikes_Bed' (12 faceted steel spears)
  2. public/models/crusher.glb    - Gothic carved stone & iron-strapped falling crusher block with underside spikes & skull relief
  3. public/models/low_beam.glb   - 11.5m riveted gothic iron beam with high-contrast hazard fascia & side stone brackets
  4. public/models/flame_vent.glb - Octagonal cast-iron volcanic furnace grate with glowing inner magma core
  5. public/models/boulder.glb    - Jagged volcanic obsidian rolling boulder with glowing magma fissures (centered at 0,0,0)
  6. public/models/stalactite.glb - Layered jagged basalt cavern stalactite pointing downward (centered at 0,0,0)
  7. public/models/crossbow.glb   - Geared medieval siege wall crossbow + detachable animated child 'Crossbow_Bolt'
  8. public/models/crate.glb      - Iron-bound gothic oak supply stumble crate with X-braces & corner rivets

Compact 256px PBR textures keep every GLB crisp and <220 KB!
Renders a 4x2 studio verification contact sheet: blender_assets/renders/remaining_traps_sheet.png
"""
import os
import sys
import json
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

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


def make_common_mats():
    """Shared stylized PBR materials tuned for Three.js RoomEnvironment IBL (metallic 0.72-0.84, roughness 0.24-0.44)."""
    return {
        "iron": make_gltf_mat(
            "Trap_ForgedIron", (66, 72, 86), roughness=0.38, metallic=0.78,
            normal_tex="forged_iron_normal.png", normal_strength=0.65, uv_scale=2.2,
        ),
        "dark_iron": make_gltf_mat(
            "Trap_DarkIron", (42, 46, 58), roughness=0.46, metallic=0.72,
            normal_tex="forged_iron_normal.png", normal_strength=0.70, uv_scale=2.0,
        ),
        "steel": make_gltf_mat(
            "Trap_HonedSteel", (212, 222, 236), roughness=0.24, metallic=0.80,
            normal_tex="brushed_steel_normal.png", normal_strength=0.42, uv_scale=2.2,
        ),
        "brass": make_gltf_mat(
            "Trap_Brass", (226, 178, 66), roughness=0.28, metallic=0.82,
        ),
        "stone": make_gltf_mat(
            "Trap_GothicStone", (175, 168, 205), roughness=0.74, metallic=0.06,
            albedo_tex="gothic_stone_albedo.jpg", normal_tex="gothic_stone_normal.png", normal_strength=0.82, uv_scale=1.6,
        ),
        "wood": make_gltf_mat(
            "Trap_OakWood", (210, 162, 114), roughness=0.64, metallic=0.04,
            albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.70, uv_scale=1.8,
        ),
        "wood_dark": make_gltf_mat(
            "Trap_DarkOak", (142, 98, 66), roughness=0.70, metallic=0.04,
            albedo_tex="wood_planks_albedo.jpg", normal_tex="wood_planks_normal.png", normal_strength=0.68, uv_scale=2.2,
        ),
        "hazard_yellow": make_gltf_mat(
            "Trap_HazardYellow", (255, 204, 34), roughness=0.34, metallic=0.14,
            emission_srgb=(255, 178, 20), emission_strength=0.45,
        ),
        "hazard_black": make_gltf_mat(
            "Trap_HazardBlack", (26, 24, 32), roughness=0.52, metallic=0.22,
        ),
        "magma": make_gltf_mat(
            "Trap_MagmaGlow", (255, 78, 12), roughness=0.22, metallic=0.0,
            emission_srgb=(255, 68, 8), emission_strength=3.0,
        ),
        "crimson": make_gltf_mat(
            "Trap_Crimson", (212, 38, 44), roughness=0.42, metallic=0.12,
        ),
        "bolt_glow": make_gltf_mat(
            "Trap_BoltTipGlow", (255, 224, 92), roughness=0.20, metallic=0.35,
            emission_srgb=(255, 168, 36), emission_strength=2.2,
        ),
        "basalt": make_gltf_mat(
            "Trap_BasaltRock", (74, 62, 74), roughness=0.86, metallic=0.08,
            normal_tex="forged_iron_normal.png", normal_strength=0.95, uv_scale=2.6,
        ),
        "basalt_light": make_gltf_mat(
            "Trap_BasaltRim", (102, 86, 100), roughness=0.80, metallic=0.06,
            normal_tex="forged_iron_normal.png", normal_strength=0.80, uv_scale=2.2,
        ),
    }


# ==============================================================================
# 1. SPIKE TRAP (public/models/spikes.glb)
#    Base grate on Z=0 (2.30 x 2.00m) + separate animated child 'Spikes_Bed'
# ==============================================================================
def build_spikes_glb():
    clear_scene()
    col = get_col("SpikeTrap")
    m = make_common_mats()

    # Static iron base plate with recessed slots & corner bolts
    base_mb = MeshBuilder("Spikes_BasePlate", uv_scale=1.6)
    base_mb.add_box((2.32, 2.04, 0.12), m["dark_iron"], loc=(0, 0, 0.06), bevel=0.025)
    # Perimeter forged-iron bezel frame
    for sy in (-1, 1):
        base_mb.add_box((2.36, 0.14, 0.16), m["iron"], loc=(0, sy * 0.96, 0.08), bevel=0.02)
    for sx in (-1, 1):
        base_mb.add_box((0.14, 2.04, 0.16), m["iron"], loc=(sx * 1.10, 0, 0.08), bevel=0.02)
    # 4 corner brass rivets + recessed iron collar holes around each of the 12 spike sockets
    for sx in (-1.02, 1.02):
        for sy in (-0.88, 0.88):
            base_mb.add_sphere(0.055, 10, 6, m["brass"], loc=(sx, sy, 0.16), scale=(1, 1, 0.65))
    for sx in (-0.78, -0.26, 0.26, 0.78):
        for sy in (-0.62, 0.0, 0.62):
            base_mb.add_torus(0.155, 0.032, 12, 6, m["iron"], loc=(sx, sy, 0.12))
    base_mb.finish(col)

    # Separate animated child mesh: 'Spikes_Bed' (moves vertically in TrackRenderer!)
    bed_mb = MeshBuilder("Spikes_Bed", uv_scale=2.0)
    bed_mb.add_box((2.00, 1.72, 0.07), m["dark_iron"], loc=(0, 0, 0.035))
    for sx in (-0.78, -0.26, 0.26, 0.78):
        for sy in (-0.62, 0.0, 0.62):
            # Stepped iron socket ferrule
            bed_mb.add_cone(0.145, 0.115, 0.18, 6, m["iron"], loc=(sx, sy, 0.12), smooth=False)
            # Razor 4-fluted honed steel spear pyramid
            bed_mb.add_cone(0.118, 0.008, 0.86, 4, m["steel"], loc=(sx, sy, 0.56), rot=(0, 0, math.pi * 0.25), smooth=False)
            # Decorative crimson danger band near base
            bed_mb.add_torus(0.105, 0.018, 8, 6, m["crimson"], loc=(sx, sy, 0.24))
    bed_mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "spikes.glb"))


# ==============================================================================
# 2. FALLING CEILING CRUSHER (public/models/crusher.glb)
#    Centered at (0,0,0): 2.80m wide x 1.48m tall x 2.30m deep
# ==============================================================================
def build_crusher_glb():
    clear_scene()
    col = get_col("CrusherBlock")
    m = make_common_mats()

    mb = MeshBuilder("Prop_Crusher", uv_scale=1.4)
    # Main gothic beveled stone crusher monolith
    mb.add_box((2.74, 2.24, 1.24), m["stone"], loc=(0, 0, 0.08), bevel=0.06)
    # Heavy forged-iron upper cap and underside impact slab
    mb.add_box((2.86, 2.34, 0.20), m["dark_iron"], loc=(0, 0, 0.66), bevel=0.03)
    mb.add_box((2.86, 2.34, 0.22), m["iron"], loc=(0, 0, -0.52), bevel=0.03)

    # 4 heavy corner iron vertical straps with brass rivets
    for sx in (-1.34, 1.34):
        for sy in (-1.09, 1.09):
            mb.add_box((0.22, 0.22, 1.38), m["iron"], loc=(sx, sy, 0.08), bevel=0.02)
            for rz in (-0.30, 0.10, 0.45):
                mb.add_sphere(0.048, 8, 6, m["brass"], loc=(sx + (0.10 if sx > 0 else -0.10), sy, rz))

    # Front (-Y Blender -> +Z Three.js facing player!) bold bronze skull-crest warning plate!
    for sy in (-1.0, 1.0):
        mb.add_box((1.15, 0.08, 0.72), m["dark_iron"], loc=(0, sy * 1.14, 0.08), bevel=0.02)
        mb.add_box((0.98, 0.06, 0.56), m["hazard_yellow"], loc=(0, sy * 1.16, 0.08), bevel=0.015)
        # Gothic skull relief in center of warning badge
        mb.add_sphere(0.20, 12, 8, m["dark_iron"], loc=(0, sy * 1.20, 0.14), scale=(1.05, 0.42, 0.96))
        mb.add_box((0.18, 0.08, 0.11), m["dark_iron"], loc=(0, sy * 1.20, -0.04), bevel=0.01)
        for ex in (-0.075, 0.075):
            mb.add_sphere(0.052, 8, 6, m["hazard_yellow"], loc=(ex, sy * 1.275, 0.16), scale=(1.0, 0.45, 1.0))

    # 9 menacing steel breaker spikes along the crushing underside (pointing -Z)
    for sx in (-0.95, 0.0, 0.95):
        for sy in (-0.72, 0.0, 0.72):
            mb.add_cone(0.17, 0.012, 0.46, 4, m["steel"], loc=(sx, sy, -0.82), rot=(math.pi, 0, math.pi * 0.25), smooth=False)

    # Top forged-iron lift shackle ring
    mb.add_torus(0.26, 0.055, 14, 8, m["iron"], loc=(0, 0, 0.88), rot=(math.pi * 0.5, 0, 0))
    mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "crusher.glb"))


# ==============================================================================
# 3. LOW BEAM BARRIER (public/models/low_beam.glb)
#    Centered at (0,0,0): spans 11.4m across corridor (height 0.72m, depth 0.68m)
# ==============================================================================
def build_low_beam_glb():
    clear_scene()
    col = get_col("LowBeam")
    m = make_common_mats()

    mb = MeshBuilder("Prop_LowBeam", uv_scale=1.6)
    # Heavy gothic oak core beam + riveted upper/lower iron I-beam flanges
    mb.add_box((11.40, 0.54, 0.54), m["wood_dark"], loc=(0, 0, 0.0), bevel=0.025)
    mb.add_box((11.56, 0.70, 0.14), m["iron"], loc=(0, 0, 0.31), bevel=0.02)
    mb.add_box((11.56, 0.70, 0.14), m["iron"], loc=(0, 0, -0.31), bevel=0.02)

    # High-contrast alternating yellow & dark hazard chevron fascia blocks facing player (-Y) & underside!
    seg_count = 14
    seg_w = 10.6 / seg_count
    for i in range(seg_count):
        cx = -5.3 + (i + 0.5) * seg_w
        mat_s = m["hazard_yellow"] if i % 2 == 0 else m["hazard_black"]
        mb.add_box((seg_w * 0.96, 0.08, 0.28), mat_s, loc=(cx, -0.32, -0.14), bevel=0.01)
        mb.add_box((seg_w * 0.96, 0.08, 0.28), mat_s, loc=(cx, 0.32, -0.14), bevel=0.01)

    # Forged-iron reinforcing collar bands & gothic downward spear studs along top
    for cx in (-4.4, -2.2, 0.0, 2.2, 4.4):
        mb.add_box((0.24, 0.76, 0.78), m["dark_iron"], loc=(cx, 0, 0.0), bevel=0.02)
        mb.add_sphere(0.055, 8, 6, m["brass"], loc=(cx, -0.39, 0.24))
        mb.add_sphere(0.055, 8, 6, m["brass"], loc=(cx, -0.39, -0.24))
        mb.add_cone(0.08, 0.01, 0.26, 4, m["steel"], loc=(cx, 0, 0.50), smooth=False)

    # Left & Right masonry mounting anchor brackets (extend down to floor at Y=-1.42 in Three.js -> Z=-1.42 here)
    for sx in (-1.0, 1.0):
        px = sx * 5.72
        mb.add_box((0.46, 0.80, 1.92), m["stone"], loc=(px, 0, -0.50), bevel=0.04)
        mb.add_box((0.56, 0.88, 0.24), m["iron"], loc=(px, 0, 0.42), bevel=0.025)
    mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "low_beam.glb"))


# ==============================================================================
# 4. VOLCANIC FLAME VENT (public/models/flame_vent.glb)
#    Origin (0,0,0) on ground, radius ~0.88m, height ~0.34m
# ==============================================================================
def build_flame_vent_glb():
    clear_scene()
    col = get_col("FlameVent")
    m = make_common_mats()

    mb = MeshBuilder("Prop_FlameVent", uv_scale=2.0)
    # Stepped octagonal cast-iron volcanic furnace chimney collar
    mb.add_lathe(
        [(0.88, 0.0), (0.86, 0.12), (0.76, 0.24), (0.70, 0.34), (0.56, 0.34), (0.52, 0.14), (0.01, 0.14)],
        8, m["dark_iron"], cap_bottom=True, cap_top=False, smooth=False,
    )
    # Glowing molten furnace magma pool inside vent throat!
    mb.add_cone(0.54, 0.50, 0.08, 12, m["magma"], loc=(0, 0, 0.17))

    # Iron blast grate crossbars spanning across the glowing magma pit
    for ang in (0.0, math.pi * 0.5):
        mb.add_box((1.16, 0.085, 0.08), m["iron"], loc=(0, 0, 0.30), rot=(0, 0, ang), bevel=0.012)
        mb.add_box((1.04, 0.065, 0.07), m["iron"], loc=(0.24 * math.sin(ang), 0.24 * math.cos(ang), 0.30), rot=(0, 0, ang), bevel=0.01)
        mb.add_box((1.04, 0.065, 0.07), m["iron"], loc=(-0.24 * math.sin(ang), -0.24 * math.cos(ang), 0.30), rot=(0, 0, ang), bevel=0.01)

    # 8 riveted claw buttresses + brass bolts around outer octagonal rim
    for i in range(8):
        a = 2.0 * math.pi * i / 8
        mb.add_box(
            (0.24, 0.14, 0.34), m["iron"],
            loc=(math.cos(a) * 0.78, math.sin(a) * 0.78, 0.18),
            rot=(0, -0.28, a), bevel=0.018,
        )
        mb.add_sphere(0.042, 8, 6, m["brass"], loc=(math.cos(a) * 0.68, math.sin(a) * 0.68, 0.36))
    mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "flame_vent.glb"))


# ==============================================================================
# 5. VOLCANIC ROLLING BOULDER (public/models/boulder.glb)
#    Centered at (0,0,0), radius ~1.12m (rotates cleanly around X axis in game!)
# ==============================================================================
def build_boulder_glb():
    clear_scene()
    col = get_col("RollingBoulder")
    m = make_common_mats()

    # Create faceted volcanic obsidian boulder using deterministic displaced icosphere!
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.08)
    for v in bm.verts:
        p = v.co.normalized()
        # Deterministic craggy basalt displacement
        ridge = (
            0.10 * math.sin(p.x * 5.2 + p.y * 3.1)
            + 0.08 * math.cos(p.y * 6.4 - p.z * 4.5)
            + 0.07 * math.sin(p.z * 7.0 + p.x * 4.0)
        )
        v.co = p * (1.06 + ridge)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        face.smooth = False
        face.material_index = 0
        for loop in face.loops:
            co = loop.vert.co
            n = face.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            if az >= ax and az >= ay:
                u, v_uv = co.x, co.y
            elif ax >= ay:
                u, v_uv = co.y, co.z
            else:
                u, v_uv = co.x, co.z
            loop[uv_layer].uv = (u * 0.7, v_uv * 0.7)

    # Add inner glowing magma fissure core + glowing volcanic crack bands around 3 great circles!
    mesh_data = bpy.data.meshes.new("Prop_Boulder_Mesh")
    bm.to_mesh(mesh_data)
    bm.free()
    mesh_data.materials.append(m["basalt"])
    rock_obj = bpy.data.objects.new("Prop_Boulder", mesh_data)
    col.objects.link(rock_obj)

    # Secondary crisp volcanic magma fissure veins & dark craggy basalt spikes!
    vein_mb = MeshBuilder("Boulder_MagmaVeins", uv_scale=1.5)
    for rx, ry, rz in ((0.35, 0.25, 0.0), (1.42, 0.65, 0.4), (0.85, -1.15, 0.8)):
        vein_mb.add_torus(1.035, 0.032, 24, 6, m["magma"], loc=(0, 0, 0), rot=(rx, ry, rz))
    # Jagged volcanic rock shards protruding slightly for fierce rolling silhouette
    for i in range(12):
        phi = math.acos(1 - 2 * (i + 0.5) / 12)
        theta = math.pi * (1 + 5 ** 0.5) * i
        d = Vector((math.sin(phi) * math.cos(theta), math.sin(phi) * math.sin(theta), math.cos(phi)))
        q = Vector((0, 0, 1)).rotation_difference(d)
        vein_mb.add_cone(0.26, 0.05, 0.34, 5, m["basalt_light"], loc=d * 1.05, rot=q.to_euler("XYZ"), smooth=False)
    vein_mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "boulder.glb"))


# ==============================================================================
# 6. CAVERN STALACTITE (public/models/stalactite.glb)
#    Centered at (0,0,0): top root collar at Z=+1.18m, razor tip pointing down to Z=-1.24m
# ==============================================================================
def build_stalactite_glb():
    clear_scene()
    col = get_col("CavernStalactite")
    m = make_common_mats()

    mb = MeshBuilder("Prop_Stalactite", uv_scale=1.8)
    # Main sculpted multi-step tapered basalt stalactite (pointing DOWN toward -Z!)
    mb.add_lathe(
        [
            (0.015, -1.24),
            (0.11, -0.82),
            (0.22, -0.45),
            (0.32, -0.10),
            (0.46, 0.34),
            (0.56, 0.78),
            (0.66, 1.18),
        ],
        7, m["basalt"], cap_bottom=False, cap_top=True, smooth=False,
    )
    # 6 clustered secondary mineral drip icicles around upper shaft for rich jagged volcanic silhouette!
    for i in range(6):
        a = 2.0 * math.pi * i / 6 + 0.25
        rad = 0.34 + (i % 2) * 0.10
        h = 1.08 + (i % 3) * 0.28
        mb.add_cone(
            0.20, 0.015, h, 5, m["basalt_light"],
            loc=(math.cos(a) * rad, math.sin(a) * rad, 1.12 - h * 0.46),
            rot=(math.pi, 0, a), smooth=False,
        )
    # Subtle glowing fracture cap right at the very ceiling break line (Z=+1.16)
    mb.add_cone(0.56, 0.48, 0.12, 7, m["magma"], loc=(0, 0, 1.18), smooth=False)
    mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "stalactite.glb"))


# ==============================================================================
# 7. SIEGE WALL CROSSBOW + DETACHABLE BOLT (public/models/crossbow.glb)
#    Turret centered at (0,0,0); separate animated child 'Crossbow_Bolt' aligned along +X!
# ==============================================================================
def build_crossbow_glb():
    clear_scene()
    col = get_col("SiegeCrossbow")
    m = make_common_mats()

    # Main wall-mounted ballista turret body (oriented symmetrically so it reads clearly from either wall!)
    turret_mb = MeshBuilder("Crossbow_Turret", uv_scale=2.2)
    # Heavy bolted iron mounting base & timber stock
    turret_mb.add_box((0.76, 0.72, 0.44), m["dark_iron"], loc=(0, 0, 0.0), bevel=0.03)
    turret_mb.add_box((0.92, 0.26, 0.22), m["wood"], loc=(0, 0, 0.26), bevel=0.02)
    # Steel guide rail groove on top of stock
    turret_mb.add_box((0.96, 0.14, 0.06), m["steel"], loc=(0, 0, 0.39), bevel=0.01)
    # Curved heavy steel bow prod arms extending along ±Y (corridor length axis)
    for sy in (-1.0, 1.0):
        turret_mb.add_box((0.14, 0.62, 0.10), m["iron"], loc=(0.12, sy * 0.34, 0.28), rot=(0, 0, sy * -0.26), bevel=0.018)
        turret_mb.add_box((0.10, 0.48, 0.08), m["steel"], loc=(-0.04, sy * 0.78, 0.28), rot=(0, 0, sy * -0.52), bevel=0.012)
        turret_mb.add_sphere(0.065, 8, 6, m["brass"], loc=(-0.18, sy * 0.98, 0.28))
    # Taut bowstring spanning between bow tips
    turret_mb.add_cone(0.016, 0.016, 1.96, 6, m["brass"], loc=(-0.22, 0, 0.28), rot=(math.pi * 0.5, 0, 0))
    # Geared brass windlass wheels on sides
    for sy in (-0.22, 0.22):
        turret_mb.add_torus(0.16, 0.032, 12, 6, m["brass"], loc=(-0.24, sy, 0.12), rot=(math.pi * 0.5, 0, 0))
    turret_mb.finish(col)

    # Separate animated child mesh: 'Crossbow_Bolt' seated cleanly atop the steel rail (Z=0.45)!
    bolt_mb = MeshBuilder("Crossbow_Bolt", uv_scale=2.4)
    # Tapered oak/iron shaft (1.85m long along X!)
    bolt_mb.add_cone(0.042, 0.042, 1.65, 8, m["wood_dark"], loc=(0, 0, 0.45), rot=(0, math.pi * 0.5, 0))
    # Dual-sided gleaming glowing broadhead tips on BOTH +X and -X ends (reads razor-sharp shooting L->R or R->L!)
    for sx in (-1.0, 1.0):
        bolt_mb.add_cone(0.105, 0.008, 0.34, 4, m["bolt_glow"], loc=(sx * 0.92, 0, 0.45), rot=(0, sx * math.pi * 0.5, 0), smooth=False)
        bolt_mb.add_torus(0.056, 0.018, 8, 6, m["brass"], loc=(sx * 0.74, 0, 0.45), rot=(0, math.pi * 0.5, 0))
    # Crimson stabilizer vanes around middle shaft
    for ang in (0.0, math.pi * 0.5):
        bolt_mb.add_box((0.42, 0.022, 0.22), m["crimson"], loc=(0, 0, 0.45), rot=(ang, 0, 0))
    bolt_mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "crossbow.glb"))


# ==============================================================================
# 8. IRON-BOUND STUMBLE CRATE (public/models/crate.glb)
#    Rests on ground Z=0: 1.34m wide x 0.90m tall x 1.34m deep
# ==============================================================================
def build_crate_glb():
    clear_scene()
    col = get_col("StumbleCrate")
    m = make_common_mats()

    mb = MeshBuilder("Prop_Crate", uv_scale=1.6)
    # Recessed wooden core box
    mb.add_box((1.22, 1.22, 0.80), m["wood_dark"], loc=(0, 0, 0.45), bevel=0.018)

    # Outer oak frame rails on all 12 edges
    for sx in (-0.61, 0.61):
        for sy in (-0.61, 0.61):
            mb.add_box((0.12, 0.12, 0.90), m["wood"], loc=(sx, sy, 0.45), bevel=0.016)
            # Forged-iron L-corner protectors + brass rivets at top & bottom corners!
            for sz in (0.07, 0.83):
                mb.add_box((0.16, 0.16, 0.14), m["iron"], loc=(sx, sy, sz), bevel=0.012)
                mb.add_sphere(0.026, 8, 6, m["brass"], loc=(sx * 1.12, sy * 1.12, sz))
    for sz in (0.07, 0.83):
        for sy in (-0.61, 0.61):
            mb.add_box((1.34, 0.12, 0.12), m["wood"], loc=(0, sy, sz), bevel=0.014)
        for sx in (-0.61, 0.61):
            mb.add_box((0.12, 1.34, 0.12), m["wood"], loc=(sx, 0, sz), bevel=0.014)

    # Diagonal oak X-brace planks on front/back/left/right faces!
    for sy in (-0.625, 0.625):
        mb.add_box((1.38, 0.055, 0.12), m["wood"], loc=(0, sy, 0.45), rot=(0, 0.58, 0), bevel=0.01)
    for sx in (-0.625, 0.625):
        mb.add_box((0.055, 1.38, 0.12), m["wood"], loc=(sx, 0, 0.45), rot=(0.58, 0, 0), bevel=0.01)
    # Top diagonal plank + crimson stamp medallion
    mb.add_box((1.38, 0.14, 0.05), m["wood"], loc=(0, 0, 0.88), rot=(0, 0, 0.78), bevel=0.01)
    mb.add_box((0.30, 0.30, 0.03), m["crimson"], loc=(0, 0, 0.90), rot=(0, 0, 0.78))
    mb.finish(col)

    return export_static_glb(os.path.join(OUT_MODELS_DIR, "crate.glb"))


# ==============================================================================
# STUDIO 4x2 VERIFICATION CONTACT SHEET RENDERER
# ==============================================================================
def render_remaining_traps_sheet():
    os.makedirs(OUT_RENDERS_DIR, exist_ok=True)
    specs = [
        ("spikes.glb",     Vector((2.4, -3.1, 2.0)),  Vector((0.0, 0.0, 0.35))),
        ("crusher.glb",    Vector((3.2, -4.4, 1.6)),  Vector((0.0, 0.0, 0.0))),
        ("low_beam.glb",   Vector((4.8, -11.5, 1.8)), Vector((0.0, 0.0, -0.2))),
        ("flame_vent.glb", Vector((1.7, -2.1, 1.45)), Vector((0.0, 0.0, 0.18))),
        ("boulder.glb",    Vector((2.4, -3.2, 1.1)),  Vector((0.0, 0.0, 0.0))),
        ("stalactite.glb", Vector((2.2, -3.4, 0.5)),  Vector((0.0, 0.0, 0.0))),
        ("crossbow.glb",   Vector((2.4, -3.0, 1.5)),  Vector((0.0, 0.0, 0.18))),
        ("crate.glb",      Vector((2.1, -2.6, 1.6)),  Vector((0.0, 0.0, 0.45))),
    ]
    W, H = 480, 480
    temp_paths = []
    for fname, cam_loc, cam_tgt in specs:
        clear_scene()
        scene = bpy.context.scene
        scene.render.engine = "BLENDER_EEVEE"
        scene.render.resolution_x = W
        scene.render.resolution_y = H
        scene.render.image_settings.file_format = "PNG"
        scene.view_settings.view_transform = "AgX"

        world = bpy.data.worlds.new("TrapStudioWorld")
        scene.world = world
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs["Color"].default_value = (0.07, 0.06, 0.13, 1.0)
            bg.inputs["Strength"].default_value = 1.0

        for lname, ltype, loc, rot, energy, color in [
            ("Key",  "SUN", (8, -10, 14), (0.85, 0.0, 0.65), 3.2, (1.0, 0.94, 0.86)),
            ("Fill", "SUN", (-10, -8, 6), (1.15, 0.0, -0.85), 1.4, (0.64, 0.80, 1.0)),
            ("Rim",  "SUN", (0, 12, 10),  (-0.90, 0.0, 3.14), 1.9, (0.96, 0.70, 1.0)),
        ]:
            ld = bpy.data.lights.new(lname, type=ltype)
            ld.energy = energy
            ld.color = color
            lo = bpy.data.objects.new(lname, ld)
            lo.location = loc
            lo.rotation_euler = rot
            scene.collection.objects.link(lo)

        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS_DIR, fname))

        cd = bpy.data.cameras.new("TrapCam")
        cd.lens = 45.0
        cd.clip_end = 150.0
        co = bpy.data.objects.new("TrapCam", cd)
        co.location = cam_loc
        co.rotation_euler = (cam_tgt - cam_loc).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(co)
        scene.camera = co

        p = os.path.join(OUT_RENDERS_DIR, f"_rtrap_{fname}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)

    # Assemble 4x2 contact sheet
    clear_scene()
    cols, rows = 4, 2
    imgs = [bpy.data.images.load(p) for p in temp_paths]
    sheet = bpy.data.images.new("Remaining_Traps_Sheet", width=W * cols, height=H * rows, alpha=False)
    out_px = [0.0] * (W * cols * H * rows * 4)
    for idx, img in enumerate(imgs):
        r_idx = 1 - (idx // cols)
        c_idx = idx % cols
        px = list(img.pixels[:])
        for y in range(H):
            src = y * W * 4
            dst = ((r_idx * H + y) * (W * cols) + c_idx * W) * 4
            out_px[dst : dst + W * 4] = px[src : src + W * 4]
    sheet.pixels.foreach_set(out_px)
    out_path = os.path.join(OUT_RENDERS_DIR, "remaining_traps_sheet.png")
    sheet.filepath_raw = out_path
    sheet.file_format = "PNG"
    sheet.save()
    for p in temp_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    return out_path


def build_all_remaining_traps():
    generate_prop_pbr_textures()
    audits = [
        build_spikes_glb(),
        build_crusher_glb(),
        build_low_beam_glb(),
        build_flame_vent_glb(),
        build_boulder_glb(),
        build_stalactite_glb(),
        build_crossbow_glb(),
        build_crate_glb(),
    ]
    sheet = render_remaining_traps_sheet()
    print("REMAINING_TRAPS_AUDIT:", json.dumps(audits, ensure_ascii=False))
    print("REMAINING_TRAPS_SHEET:", sheet)
    return audits


if __name__ == "__main__":
    build_all_remaining_traps()
