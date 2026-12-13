"""
Build Grimmy (死神 Grim Reaper) antagonist model, scythe, armature,
and 2 AnimationClips (ChaseFloat, ScytheSlash) in Blender 5.3.
Exports: public/models/grimmy.glb and blender_assets/blend/grimmy.blend.
"""
import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from common import (
    clear_scene,
    get_or_create_collection,
    make_pbr_mat,
    add_mesh_obj,
    bm_sphere,
    bm_capsule,
    bm_cone,
    bm_box,
    join_parts,
    parent_mesh_to_bone,
    set_pose_bone_euler,
    build_nla_action,
    export_glb,
)


def create_materials():
    return {
        "cloak": make_pbr_mat("Grimmy_Cloak_Purple", (0.14, 0.06, 0.22), roughness=0.78),
        "cloak_inner": make_pbr_mat("Grimmy_Cloak_Inner", (0.04, 0.02, 0.06), roughness=0.92),
        "trim": make_pbr_mat("Grimmy_Trim_Gold", (0.85, 0.62, 0.18), roughness=0.32, metallic=0.82),
        "bone": make_pbr_mat("Grimmy_Bone", (0.92, 0.90, 0.84), roughness=0.45),
        "socket": make_pbr_mat("Grimmy_Socket", (0.02, 0.02, 0.03), roughness=0.95),
        "eye_glow": make_pbr_mat("Grimmy_Eye_Glow", (0.12, 1.0, 0.68), roughness=0.1, emission=(0.12, 1.0, 0.68), emission_strength=3.2),
        "wood": make_pbr_mat("Grimmy_Shaft_Wood", (0.24, 0.14, 0.08), roughness=0.72),
        "blade": make_pbr_mat("Grimmy_Scythe_Steel", (0.82, 0.86, 0.92), roughness=0.18, metallic=0.96),
        "gem": make_pbr_mat("Grimmy_Soul_Gem", (0.68, 0.16, 1.0), roughness=0.12, emission=(0.68, 0.16, 1.0), emission_strength=2.6),
    }


def build_tattered_cloak(mats, col):
    parts = []
    # Main billowing cloak cone (floating slightly off ground Z=0.18..1.36)
    bm = bmesh.new()
    segs = 18
    rings = 6
    ring_verts = []
    for r_idx in range(rings):
        t = r_idx / (rings - 1)
        z = 0.16 + t * 1.16
        rad_x = 0.44 * (1.0 - t * 0.56)
        rad_y = 0.40 * (1.0 - t * 0.52)
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            # Jagged tattered bottom hem!
            jag = (math.sin(a * 5.0) * 0.09 + math.cos(a * 7.0) * 0.05) * (1.0 - t) ** 1.6
            flare = math.sin(a * 3.0) * 0.04 * (1.0 - t)
            x = (rad_x + flare) * math.cos(a)
            y = (rad_y + flare) * math.sin(a) + (1.0 - t) * 0.12  # trailing back (+Y)
            ring.append(bm.verts.new((x, y, z + jag)))
        ring_verts.append(ring)

    for r_idx in range(rings - 1):
        r0 = ring_verts[r_idx]
        r1 = ring_verts[r_idx + 1]
        for s in range(segs):
            bm.faces.new((r0[s], r0[(s + 1) % segs], r1[(s + 1) % segs], r1[s]))
    # Cap top shoulder collar
    top_center = bm.verts.new((0.0, 0.0, 1.35))
    for s in range(segs):
        bm.faces.new((ring_verts[-1][s], ring_verts[-1][(s + 1) % segs], top_center))

    parts.append(add_mesh_obj("g_cloak_body", bm, mats["cloak"], col))
    # Dark inner shadow cylinder
    parts.append(add_mesh_obj("g_cloak_inner", bm_cone(0.32, 0.14, 1.05, 14, loc=(0.0, 0.04, 0.78)), mats["cloak_inner"], col))
    # Mantle shoulder cape
    parts.append(add_mesh_obj("g_mantle", bm_cone(0.38, 0.21, 0.24, 16, loc=(0.0, 0.02, 1.24)), mats["cloak"], col))
    parts.append(add_mesh_obj("g_trim_collar", bm_cone(0.388, 0.375, 0.035, 16, loc=(0.0, 0.02, 1.13)), mats["trim"], col))

    return join_parts(parts, "Grimmy_Cloak", col, pivot=(0.0, 0.0, 1.05))


def build_grimmy_head(mats, col):
    parts = []
    # Deep pointed gothic hood shell sitting around/behind skull
    parts.append(add_mesh_obj("g_hood_main", bm_sphere(0.31, 20, 14, scale=(1.06, 1.06, 1.12), loc=(0.0, 0.10, 1.57)), mats["cloak"], col))
    parts.append(add_mesh_obj("g_hood_tip", bm_cone(0.19, 0.02, 0.44, 12, loc=(0.0, 0.34, 1.67), rot=(-1.12, 0.0, 0.0)), mats["cloak"], col))
    # Hood brow cowl overhanging forehead + side flaps
    parts.append(add_mesh_obj("g_hood_brow", bm_box((0.46, 0.24, 0.09), loc=(0.0, -0.09, 1.80), rot=(0.24, 0.0, 0.0), bevel=0.03), mats["cloak"], col))
    parts.append(add_mesh_obj("g_hood_trim", bm_box((0.47, 0.04, 0.032), loc=(0.0, -0.20, 1.77), rot=(0.24, 0.0, 0.0), bevel=0.008), mats["trim"], col))
    for sx in (-1.0, 1.0):
        parts.append(add_mesh_obj(f"g_hood_side_{sx}", bm_box((0.08, 0.28, 0.40), loc=(sx * 0.23, -0.04, 1.56), rot=(0.0, -sx * 0.14, 0.0), bevel=0.03), mats["cloak"], col))
    # Dark interior backing behind skull
    parts.append(add_mesh_obj("g_hood_void", bm_sphere(0.24, 16, 12, scale=(0.95, 0.72, 1.02), loc=(0.0, -0.02, 1.56)), mats["cloak_inner"], col))

    # Cartoon menacing ivory skull protruding clearly from hood shadow!
    parts.append(add_mesh_obj("g_skull_cranium", bm_sphere(0.195, 20, 14, scale=(1.02, 0.96, 1.06), loc=(0.0, -0.11, 1.58)), mats["bone"], col))
    parts.append(add_mesh_obj("g_skull_cheek_l", bm_sphere(0.085, 12, 8, loc=(0.115, -0.21, 1.50)), mats["bone"], col))
    parts.append(add_mesh_obj("g_skull_cheek_r", bm_sphere(0.085, 12, 8, loc=(-0.115, -0.21, 1.50)), mats["bone"], col))
    parts.append(add_mesh_obj("g_skull_jaw", bm_box((0.22, 0.17, 0.115), loc=(0.0, -0.15, 1.40), bevel=0.032), mats["bone"], col))
    # Menacing grinning teeth gaps
    for tx in (-0.065, -0.022, 0.022, 0.065):
        parts.append(add_mesh_obj(f"g_tooth_{tx}", bm_box((0.020, 0.026, 0.058), loc=(tx, -0.238, 1.415)), mats["socket"], col))
    # Hollow pitch-black eye sockets + bright glowing cyan-green spectral eyes!
    for sx in (-1.0, 1.0):
        parts.append(add_mesh_obj(f"g_sock_{sx}", bm_sphere(0.060, 14, 10, scale=(1.05, 0.50, 1.12), loc=(sx * 0.075, -0.278, 1.595)), mats["socket"], col))
        parts.append(add_mesh_obj(f"g_eye_{sx}", bm_sphere(0.028, 12, 8, loc=(sx * 0.075, -0.304, 1.595)), mats["eye_glow"], col))
    parts.append(add_mesh_obj("g_nose", bm_cone(0.028, 0.005, 0.055, 3, loc=(0.0, -0.298, 1.52)), mats["socket"], col))

    return join_parts(parts, "Grimmy_Head", col, pivot=(0.0, 0.0, 1.36))


def build_grimmy_arm_and_scythe(mats, col):
    # Left skeletal arm (connected cleanly inside sleeve)
    left_parts = [
        add_mesh_obj("gl_sleeve", bm_cone(0.115, 0.068, 0.36, 12, loc=(0.28, -0.08, 1.15), rot=(0.58, 0.32, 0.0)), mats["cloak"], col),
        add_mesh_obj("gl_bone", bm_capsule(0.028, 0.22, 10, loc=(0.33, -0.24, 1.02), rot=(1.15, 0.14, 0.0)), mats["bone"], col),
        add_mesh_obj("gl_hand", bm_sphere(0.055, 10, 8, loc=(0.35, -0.36, 0.96)), mats["bone"], col),
    ]
    arm_l = join_parts(left_parts, "Grimmy_ArmL", col, pivot=(0.24, 0.0, 1.24))

    # Right arm + HUGE iconic crescent scythe!
    right_parts = [
        add_mesh_obj("gr_sleeve", bm_cone(0.115, 0.068, 0.36, 12, loc=(-0.28, -0.10, 1.15), rot=(0.72, -0.22, 0.0)), mats["cloak"], col),
        add_mesh_obj("gr_bone", bm_capsule(0.028, 0.22, 10, loc=(-0.33, -0.26, 1.03), rot=(1.22, -0.10, 0.0)), mats["bone"], col),
        add_mesh_obj("gr_hand", bm_sphere(0.058, 10, 8, loc=(-0.35, -0.38, 0.99)), mats["bone"], col),
        # Long dark wooden scythe shaft gripped right in right hand
        add_mesh_obj("sc_shaft", bm_capsule(0.032, 2.05, 12, loc=(-0.36, -0.44, 1.04), rot=(0.20, 0.04, 0.0)), mats["wood"], col),
        add_mesh_obj("sc_collar", bm_cone(0.085, 0.065, 0.18, 12, loc=(-0.33, -0.64, 2.02), rot=(0.20, 0.04, 0.0)), mats["trim"], col),
        add_mesh_obj("sc_gem", bm_sphere(0.072, 14, 10, loc=(-0.33, -0.69, 2.04)), mats["gem"], col),
    ]
    # Bold wide crescent scythe blade curving sweeping across!
    blade_pts = [
        (-0.32, -0.64, 2.04, 0.22, 0.030),
        (-0.02, -0.74, 2.18, 0.26, 0.028),
        (0.32,  -0.84, 2.18, 0.24, 0.025),
        (0.62,  -0.94, 2.02, 0.19, 0.020),
        (0.84,  -1.02, 1.76, 0.11, 0.015),
        (0.95,  -1.08, 1.42, 0.015, 0.010),
    ]
    bm_blade = bmesh.new()
    rings = []
    for x, y, z, w, th in blade_pts:
        v0 = bm_blade.verts.new((x, y, z + w * 0.5))
        v1 = bm_blade.verts.new((x, y - th, z))
        v2 = bm_blade.verts.new((x, y, z - w * 0.5))
        v3 = bm_blade.verts.new((x, y + th, z))
        rings.append((v0, v1, v2, v3))
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(4):
            bm_blade.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm_blade.faces.new(rings[0][::-1])
    bm_blade.faces.new(rings[-1])
    right_parts.append(add_mesh_obj("sc_blade", bm_blade, mats["blade"], col, smooth=False))

    arm_r = join_parts(right_parts, "Grimmy_ArmR_Scythe", col, pivot=(-0.24, 0.0, 1.24))
    return arm_l, arm_r


def create_grimmy_armature(col):
    arm_data = bpy.data.armatures.new("Grimmy_Rig_Data")
    arm_obj = bpy.data.objects.new("Grimmy_Rig", arm_data)
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    specs = [
        ("root",   (0.0, 0.0, 0.0),    (0.0, -0.25, 0.0), None),
        ("body",   (0.0, 0.0, 1.05),   (0.0, 0.0, 1.35),  "root"),
        ("head",   (0.0, 0.0, 1.36),   (0.0, 0.0, 1.75),  "body"),
        ("arm.L",  (0.24, 0.0, 1.24),  (0.35, -0.30, 0.98),"body"),
        ("arm.R",  (-0.24, 0.0, 1.24), (-0.35, -0.35, 1.00),"body"),
    ]
    created = {}
    for name, head, tail, parent in specs:
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.align_roll(Vector((0.0, -1.0, 0.0)) if name != "root" else Vector((0.0, 0.0, 1.0)))
        created[name] = b
    for name, _, _, parent in specs:
        if parent:
            created[name].parent = created[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_grimmy_animations(arm_obj):
    bpy.context.scene.render.fps = 30

    def pose_chase(arm, f, t):
        a = 2.0 * math.pi * t
        set_pose_bone_euler(arm, "body", (16 + math.sin(a) * 5, math.sin(a) * 8, math.cos(a) * 6), (0, 0, math.sin(a) * 0.14), f)
        set_pose_bone_euler(arm, "head", (-10 + math.cos(a) * 4, -math.sin(a) * 10, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (24 + math.sin(a) * 18, 0, 12), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (10 + math.cos(a) * 16, math.sin(a) * 12, -10), (0, 0, 0), f)

    def pose_slash(arm, f, t):
        # Wind-up (0..0.35) -> Lethal horizontal cleave (0.35..0.75) -> Follow-through (0.75..1.0)
        if t < 0.35:
            u = t / 0.35
            pitch, yaw = -42 * u, -65 * u
        elif t < 0.75:
            u = (t - 0.35) / 0.40
            pitch, yaw = -42 + 125 * u, -65 + 165 * u
        else:
            u = (t - 0.75) / 0.25
            pitch, yaw = 83 - 30 * u, 100 - 45 * u
        set_pose_bone_euler(arm, "body", (22, yaw * 0.32, 0), (0, 0, 0.12), f)
        set_pose_bone_euler(arm, "head", (-14, -yaw * 0.18, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (36, 0, 24), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (pitch, yaw, -18), (0, 0, 0), f)

    build_nla_action(arm_obj, "ChaseFloat", 25, pose_chase)
    build_nla_action(arm_obj, "ScytheSlash", 17, pose_slash)


def build_and_export_grimmy():
    clear_scene()
    col = get_or_create_collection("Grimmy_Reaper")
    mats = create_materials()

    cloak = build_tattered_cloak(mats, col)
    head = build_grimmy_head(mats, col)
    arm_l, arm_r = build_grimmy_arm_and_scythe(mats, col)
    arm_obj = create_grimmy_armature(col)

    parent_mesh_to_bone(cloak, arm_obj, "body")
    parent_mesh_to_bone(head, arm_obj, "head")
    parent_mesh_to_bone(arm_l, arm_obj, "arm.L")
    parent_mesh_to_bone(arm_r, arm_obj, "arm.R")

    add_grimmy_animations(arm_obj)

    glb_path = os.path.join(PROJECT_DIR, "public", "models", "grimmy.glb")
    export_glb(glb_path, export_animations=True)

    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = (tr.name != "ChaseFloat")
    blend_dir = os.path.join(PROJECT_DIR, "blender_assets", "blend")
    os.makedirs(blend_dir, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, "grimmy.blend"))
    return glb_path


if __name__ == "__main__":
    build_and_export_grimmy()
