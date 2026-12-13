"""
Build Running Fred (费雷德) character model, 5 skin accessory sets,
articulated cartoon armature, and 9 parkour AnimationClips in Blender 5.3.
Exports: public/models/fred.glb and blender_assets/blend/fred.blend.

Coordinate convention:
- Standing height ~1.65 m, feet resting on Z = 0
- Character faces -Y in Blender (becomes +Z after glTF Y-up export; rotated PI in Three.js to run along -Z)
- Left = +X, Right = -X
"""
import os
import sys
import math
import bpy
from mathutils import Vector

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
        "skin": make_pbr_mat("Fred_Skin", (0.98, 0.76, 0.58), roughness=0.58),
        "hair": make_pbr_mat("Fred_Hair_Orange", (0.95, 0.41, 0.07), roughness=0.45),
        "eye_white": make_pbr_mat("Fred_Eye_White", (0.98, 0.99, 1.0), roughness=0.18, coat=0.6),
        "eye_green": make_pbr_mat("Fred_Eye_Green", (0.14, 0.74, 0.32), roughness=0.15, coat=0.7),
        "pupil": make_pbr_mat("Fred_Pupil", (0.04, 0.04, 0.05), roughness=0.1),
        "mouth_dark": make_pbr_mat("Fred_Mouth_Dark", (0.38, 0.06, 0.09), roughness=0.65),
        "tongue": make_pbr_mat("Fred_Tongue", (0.92, 0.34, 0.42), roughness=0.5),
        "teeth": make_pbr_mat("Fred_Teeth", (0.97, 0.96, 0.92), roughness=0.25),
        "bandaid": make_pbr_mat("Fred_Bandaid", (0.93, 0.80, 0.60), roughness=0.65),
        "bandaid_pad": make_pbr_mat("Fred_Bandaid_Pad", (0.98, 0.96, 0.91), roughness=0.75),
        "freckle": make_pbr_mat("Fred_Freckle", (0.76, 0.35, 0.14), roughness=0.7),
        "shirt": make_pbr_mat("Fred_Shirt_White", (0.95, 0.96, 0.97), roughness=0.65),
        "recycle": make_pbr_mat("Fred_Recycle_Green", (0.15, 0.68, 0.25), roughness=0.45),
        "jeans": make_pbr_mat("Fred_Jeans_Blue", (0.13, 0.27, 0.56), roughness=0.72),
        "belt": make_pbr_mat("Fred_Belt", (0.28, 0.16, 0.09), roughness=0.55),
        "gold": make_pbr_mat("Fred_Gold", (0.96, 0.75, 0.20), roughness=0.28, metallic=0.88),
        "shoe_red": make_pbr_mat("Fred_Shoe_Red", (0.86, 0.14, 0.16), roughness=0.48),
        "shoe_white": make_pbr_mat("Fred_Shoe_White", (0.96, 0.96, 0.98), roughness=0.52),
        # Skin cosmetics
        "pirate_black": make_pbr_mat("Skin_Pirate_Black", (0.09, 0.08, 0.11), roughness=0.55),
        "pirate_red": make_pbr_mat("Skin_Pirate_Red", (0.78, 0.11, 0.14), roughness=0.55),
        "ninja_dark": make_pbr_mat("Skin_Ninja_Dark", (0.08, 0.09, 0.15), roughness=0.62),
        "ninja_crimson": make_pbr_mat("Skin_Ninja_Crimson", (0.85, 0.10, 0.18), roughness=0.48),
        "steel": make_pbr_mat("Skin_Steel", (0.76, 0.80, 0.86), roughness=0.26, metallic=0.92),
        "punk_neon": make_pbr_mat("Skin_Punk_Neon", (0.92, 0.12, 0.68), roughness=0.35, emission=(0.92, 0.12, 0.68), emission_strength=0.45),
        "punk_leather": make_pbr_mat("Skin_Punk_Leather", (0.10, 0.09, 0.12), roughness=0.36, metallic=0.15),
    }


def build_fred_head(mats, col):
    parts = []
    # Main big cartoon head centered around Z=1.28
    parts.append(add_mesh_obj("h_cranium", bm_sphere(0.255, 24, 18, scale=(1.04, 0.98, 1.06), loc=(0, 0.0, 1.29)), mats["skin"], col))
    # Slight lower cheek fullness
    parts.append(add_mesh_obj("h_jaw", bm_sphere(0.20, 18, 14, scale=(1.10, 0.95, 0.78), loc=(0, -0.02, 1.17)), mats["skin"], col))
    # Ears
    for sx in (-1.0, 1.0):
        parts.append(add_mesh_obj(f"h_ear_{sx}", bm_sphere(0.068, 14, 10, scale=(0.55, 0.85, 1.05), loc=(sx * 0.255, 0.02, 1.26)), mats["skin"], col))
    # Cartoon button nose
    parts.append(add_mesh_obj("h_nose", bm_sphere(0.044, 12, 10, scale=(1.05, 1.25, 0.92), loc=(0.0, -0.255, 1.245)), mats["skin"], col))

    # Big terrified cartoon eyes (emerald green iris + tiny panicked pupil!)
    for sx in (-1.0, 1.0):
        parts.append(add_mesh_obj(f"h_sclera_{sx}", bm_sphere(0.072, 16, 12, scale=(0.95, 0.68, 1.10), loc=(sx * 0.092, -0.215, 1.32)), mats["eye_white"], col))
        parts.append(add_mesh_obj(f"h_iris_{sx}", bm_sphere(0.036, 14, 10, scale=(1.0, 0.55, 1.05), loc=(sx * 0.092, -0.258, 1.32)), mats["eye_green"], col))
        parts.append(add_mesh_obj(f"h_pupil_{sx}", bm_sphere(0.017, 12, 8, scale=(1.0, 0.55, 1.0), loc=(sx * 0.092, -0.276, 1.32)), mats["pupil"], col))
        # High worried horizontal orange eyebrows (rotated around Y so capsule lies horizontally!)
        parts.append(
            add_mesh_obj(
                f"h_brow_{sx}",
                bm_capsule(0.022, 0.088, segs=10, loc=(sx * 0.095, -0.232, 1.425), rot=(0.0, math.pi * 0.5 - sx * 0.28, 0.0)),
                mats["hair"],
                col,
            )
        )
        # Cheek freckles
        for fx, fz in ((0.11, 1.21), (0.145, 1.225), (0.135, 1.195)):
            parts.append(add_mesh_obj(f"h_fr_{sx}_{fx}", bm_sphere(0.009, 8, 6, loc=(sx * fx, -0.222, fz)), mats["freckle"], col))

    # Panicked open mouth + upper teeth + tongue
    parts.append(add_mesh_obj("h_mouth", bm_sphere(0.072, 16, 12, scale=(1.22, 0.55, 0.92), loc=(0.0, -0.226, 1.135)), mats["mouth_dark"], col))
    parts.append(add_mesh_obj("h_teeth", bm_box((0.115, 0.035, 0.028), loc=(0.0, -0.246, 1.175), bevel=0.008), mats["teeth"], col))
    parts.append(add_mesh_obj("h_tongue", bm_sphere(0.042, 12, 8, scale=(1.1, 0.55, 0.6), loc=(0.0, -0.244, 1.10)), mats["tongue"], col))

    # Iconic diagonal band-aid on right cheek (-X)
    parts.append(add_mesh_obj("h_bandaid", bm_box((0.115, 0.018, 0.042), loc=(-0.155, -0.195, 1.205), rot=(0.08, 0.35, -0.58), bevel=0.005), mats["bandaid"], col))
    parts.append(add_mesh_obj("h_bandaid_pad", bm_box((0.045, 0.022, 0.034), loc=(-0.155, -0.197, 1.205), rot=(0.08, 0.35, -0.58), bevel=0.003), mats["bandaid_pad"], col))

    # Orange hair dome + bold signature upright spiky tufts!
    parts.append(add_mesh_obj("h_haircap", bm_sphere(0.272, 20, 14, scale=(1.05, 1.03, 0.84), loc=(0.0, 0.04, 1.40)), mats["hair"], col))
    # Sideburns framing face
    for sx in (-1.0, 1.0):
        parts.append(add_mesh_obj(f"h_side_{sx}", bm_cone(0.062, 0.014, 0.17, 10, loc=(sx * 0.235, -0.05, 1.32), rot=(0.15, sx * 0.25, 0.0)), mats["hair"], col))
    spikes = [
        # (r1, depth, loc, rot)
        (0.105, 0.34, (0.00, -0.08, 1.66), (0.38, 0.04, 0.0)),   # Tall iconic front cowlick tuft!
        (0.086, 0.26, (-0.12, -0.03, 1.61), (0.24, -0.45, 0.0)),
        (0.086, 0.26, (0.12, -0.03, 1.61), (0.24, 0.45, 0.0)),
        (0.090, 0.26, (0.00, 0.10, 1.63), (-0.34, 0.0, 0.0)),
        (0.076, 0.22, (-0.16, 0.10, 1.54), (-0.16, -0.72, 0.0)),
        (0.076, 0.22, (0.16, 0.10, 1.54), (-0.16, 0.72, 0.0)),
        (0.080, 0.23, (0.00, 0.21, 1.48), (-0.85, 0.0, 0.0)),
    ]
    for i, (r1, depth, loc, rot) in enumerate(spikes):
        parts.append(add_mesh_obj(f"h_spike_{i}", bm_cone(r1, 0.012, depth, 10, loc=loc, rot=rot), mats["hair"], col))

    return join_parts(parts, "Fred_Head", col, pivot=(0.0, 0.0, 1.04))


def build_fred_torso(mats, col):
    parts = []
    # Neck
    parts.append(add_mesh_obj("t_neck", bm_capsule(0.065, 0.08, 12, loc=(0.0, 0.0, 1.01)), mats["skin"], col))
    # White polo shirt torso
    parts.append(add_mesh_obj("t_chest", bm_box((0.34, 0.24, 0.36), loc=(0.0, 0.0, 0.81), bevel=0.065), mats["shirt"], col))
    # Shirt collar
    parts.append(add_mesh_obj("t_collar", bm_cone(0.115, 0.095, 0.055, 16, loc=(0.0, 0.0, 0.985)), mats["shirt"], col))
    # Green recycling triangle emblem on chest (-Y front)
    for ang_deg in (0, 120, 240):
        a = math.radians(ang_deg)
        rx = math.sin(a) * 0.048
        rz = 0.835 + math.cos(a) * 0.048
        parts.append(
            add_mesh_obj(
                f"t_rec_{ang_deg}",
                bm_box((0.062, 0.018, 0.018), loc=(rx, -0.122, rz), rot=(0.0, a, 0.0), bevel=0.003),
                mats["recycle"],
                col,
            )
        )
    # Belt + buckle (flush rounded fit around waist)
    parts.append(add_mesh_obj("t_belt", bm_box((0.335, 0.238, 0.052), loc=(0.0, 0.0, 0.625), bevel=0.022), mats["belt"], col))
    parts.append(add_mesh_obj("t_buckle", bm_box((0.076, 0.032, 0.056), loc=(0.0, -0.118, 0.625), bevel=0.008), mats["gold"], col))
    # Pelvis denim hips
    parts.append(add_mesh_obj("t_hips", bm_box((0.33, 0.235, 0.14), loc=(0.0, 0.0, 0.545), bevel=0.045), mats["jeans"], col))

    return join_parts(parts, "Fred_Torso", col, pivot=(0.0, 0.0, 0.60))


def build_fred_arm(side, mats, col):
    sx = 1.0 if side == "L" else -1.0
    parts = []
    # Short sleeve cap
    parts.append(add_mesh_obj(f"a_sleeve_{side}", bm_capsule(0.072, 0.10, 14, loc=(sx * 0.235, 0.0, 0.89), rot=(0.0, sx * 0.22, 0.0)), mats["shirt"], col))
    # Upper + forearm peach tube
    parts.append(add_mesh_obj(f"a_limb_{side}", bm_capsule(0.050, 0.28, 14, loc=(sx * 0.258, -0.01, 0.72), rot=(0.08, sx * 0.08, 0.0)), mats["skin"], col))
    # Cartoon mitten fist
    parts.append(add_mesh_obj(f"a_hand_{side}", bm_sphere(0.062, 14, 10, scale=(0.95, 1.15, 0.95), loc=(sx * 0.268, -0.025, 0.54)), mats["skin"], col))
    return join_parts(parts, f"Fred_Arm{side}", col, pivot=(sx * 0.22, 0.0, 0.93))


def build_fred_leg(side, mats, col):
    sx = 1.0 if side == "L" else -1.0
    parts = []
    # Jeans leg
    parts.append(add_mesh_obj(f"l_jeans_{side}", bm_capsule(0.074, 0.30, 14, loc=(sx * 0.105, 0.0, 0.31)), mats["jeans"], col))
    # Chunky cartoon red-and-white sneaker resting cleanly at Z=0
    parts.append(add_mesh_obj(f"l_sole_{side}", bm_box((0.145, 0.275, 0.046), loc=(sx * 0.105, -0.045, 0.023), bevel=0.012), mats["shoe_white"], col))
    parts.append(add_mesh_obj(f"l_upper_{side}", bm_box((0.135, 0.225, 0.095), loc=(sx * 0.105, -0.032, 0.088), bevel=0.032), mats["shoe_red"], col))
    parts.append(add_mesh_obj(f"l_toecap_{side}", bm_sphere(0.066, 14, 10, scale=(1.02, 1.15, 0.75), loc=(sx * 0.105, -0.142, 0.072)), mats["shoe_white"], col))
    return join_parts(parts, f"Fred_Leg{side}", col, pivot=(sx * 0.105, 0.0, 0.50))


def build_skin_cosmetics(mats, col):
    """Build 4 removable skin cosmetic sets attached to head/torso bones (toggled at runtime)."""
    cosmetics = {}

    # 1. Pirate (head hat + eyepatch)
    p_head = [
        add_mesh_obj("p_brim", bm_box((0.58, 0.44, 0.045), loc=(0.0, 0.01, 1.54), rot=(0.10, 0.0, 0.0), bevel=0.015), mats["pirate_black"], col),
        add_mesh_obj("p_crown", bm_cone(0.22, 0.16, 0.22, 6, loc=(0.0, 0.03, 1.66), rot=(0.10, 0.0, 0.0)), mats["pirate_black"], col),
        add_mesh_obj("p_trim", bm_box((0.46, 0.03, 0.038), loc=(0.0, -0.195, 1.56), rot=(0.10, 0.0, 0.0), bevel=0.008), mats["gold"], col),
        add_mesh_obj("p_skull", bm_sphere(0.055, 12, 10, scale=(1.0, 0.5, 1.1), loc=(0.0, -0.195, 1.66)), mats["shoe_white"], col),
        add_mesh_obj("p_patch", bm_sphere(0.052, 12, 8, scale=(1.05, 0.35, 1.0), loc=(-0.095, -0.268, 1.32)), mats["pirate_black"], col),
        add_mesh_obj("p_strap", bm_box((0.46, 0.018, 0.022), loc=(-0.02, -0.245, 1.355), rot=(0.0, 0.28, 0.0)), mats["pirate_black"], col),
    ]
    cosmetics["Skin_Pirate_Head"] = ("head", join_parts(p_head, "Skin_Pirate_Head", col, pivot=(0.0, 0.0, 1.04)))

    p_torso = [
        add_mesh_obj("p_sash", bm_box((0.37, 0.27, 0.09), loc=(0.0, 0.0, 0.65), rot=(0.0, 0.08, 0.0), bevel=0.02), mats["pirate_red"], col),
    ]
    cosmetics["Skin_Pirate_Torso"] = ("torso", join_parts(p_torso, "Skin_Pirate_Torso", col, pivot=(0.0, 0.0, 0.60)))

    # 2. Ninja (head hood/mask + headband ribbon + back twin katanas)
    n_head = [
        add_mesh_obj("n_band", bm_cone(0.275, 0.275, 0.075, 20, loc=(0.0, 0.01, 1.43)), mats["ninja_crimson"], col),
        add_mesh_obj("n_plate", bm_box((0.15, 0.03, 0.052), loc=(0.0, -0.265, 1.43), bevel=0.008), mats["steel"], col),
        add_mesh_obj("n_mask", bm_sphere(0.235, 18, 12, scale=(1.05, 1.02, 0.62), loc=(0.0, -0.025, 1.15)), mats["ninja_dark"], col),
        add_mesh_obj("n_tail1", bm_box((0.045, 0.28, 0.018), loc=(-0.06, 0.36, 1.39), rot=(-0.25, 0.0, 0.22), bevel=0.004), mats["ninja_crimson"], col),
        add_mesh_obj("n_tail2", bm_box((0.045, 0.24, 0.018), loc=(0.06, 0.34, 1.37), rot=(-0.35, 0.0, -0.24), bevel=0.004), mats["ninja_crimson"], col),
    ]
    cosmetics["Skin_Ninja_Head"] = ("head", join_parts(n_head, "Skin_Ninja_Head", col, pivot=(0.0, 0.0, 1.04)))

    n_torso = [
        add_mesh_obj("n_scab1", bm_box((0.042, 0.042, 0.62), loc=(0.02, 0.165, 0.86), rot=(0.08, 0.58, 0.0), bevel=0.008), mats["ninja_dark"], col),
        add_mesh_obj("n_hilt1", bm_box((0.055, 0.055, 0.14), loc=(-0.19, 0.19, 1.15), rot=(0.08, 0.58, 0.0), bevel=0.008), mats["gold"], col),
        add_mesh_obj("n_scab2", bm_box((0.042, 0.042, 0.62), loc=(-0.02, 0.165, 0.86), rot=(0.08, -0.58, 0.0), bevel=0.008), mats["ninja_dark"], col),
        add_mesh_obj("n_hilt2", bm_box((0.055, 0.055, 0.14), loc=(0.19, 0.19, 1.15), rot=(0.08, -0.58, 0.0), bevel=0.008), mats["gold"], col),
    ]
    cosmetics["Skin_Ninja_Torso"] = ("torso", join_parts(n_torso, "Skin_Ninja_Torso", col, pivot=(0.0, 0.0, 0.60)))

    # 3. Punk (tall neon mohawk + studded leather pauldrons)
    k_head = []
    for idx, (y_off, z_off, pitch) in enumerate([(-0.14, 1.66, 0.45), (-0.04, 1.72, 0.12), (0.08, 1.70, -0.22), (0.19, 1.62, -0.58), (0.26, 1.50, -0.95)]):
        k_head.append(add_mesh_obj(f"pk_mohawk_{idx}", bm_cone(0.058, 0.008, 0.30, 8, loc=(0.0, y_off, z_off), rot=(pitch, 0.0, 0.0)), mats["punk_neon"], col))
    cosmetics["Skin_Punk_Head"] = ("head", join_parts(k_head, "Skin_Punk_Head", col, pivot=(0.0, 0.0, 1.04)))

    k_torso = [
        add_mesh_obj("pk_pad_l", bm_sphere(0.11, 12, 8, scale=(1.1, 0.9, 0.7), loc=(0.22, 0.0, 0.96)), mats["punk_leather"], col),
        add_mesh_obj("pk_pad_r", bm_sphere(0.11, 12, 8, scale=(1.1, 0.9, 0.7), loc=(-0.22, 0.0, 0.96)), mats["punk_leather"], col),
        add_mesh_obj("pk_sp1", bm_cone(0.025, 0.003, 0.10, 8, loc=(0.26, 0.0, 1.04), rot=(0.0, 0.35, 0.0)), mats["steel"], col),
        add_mesh_obj("pk_sp2", bm_cone(0.025, 0.003, 0.10, 8, loc=(-0.26, 0.0, 1.04), rot=(0.0, -0.35, 0.0)), mats["steel"], col),
    ]
    cosmetics["Skin_Punk_Torso"] = ("torso", join_parts(k_torso, "Skin_Punk_Torso", col, pivot=(0.0, 0.0, 0.60)))

    # 4. Knight (steel helmet with visor + red plume + steel pauldrons + crimson cape)
    kn_head = [
        add_mesh_obj("kn_helm", bm_sphere(0.285, 20, 14, scale=(1.04, 1.04, 1.08), loc=(0.0, 0.01, 1.32)), mats["steel"], col),
        add_mesh_obj("kn_visor", bm_box((0.32, 0.14, 0.09), loc=(0.0, -0.24, 1.32), bevel=0.015), mats["pirate_black"], col),
        add_mesh_obj("kn_plume1", bm_sphere(0.075, 12, 10, scale=(0.55, 2.2, 1.2), loc=(0.0, 0.06, 1.66)), mats["pirate_red"], col),
        add_mesh_obj("kn_plume2", bm_cone(0.065, 0.015, 0.24, 10, loc=(0.0, 0.25, 1.56), rot=(-1.05, 0.0, 0.0)), mats["pirate_red"], col),
    ]
    cosmetics["Skin_Knight_Head"] = ("head", join_parts(kn_head, "Skin_Knight_Head", col, pivot=(0.0, 0.0, 1.04)))

    kn_torso = [
        add_mesh_obj("kn_cape", bm_box((0.40, 0.032, 0.58), loc=(0.0, 0.165, 0.68), rot=(0.18, 0.0, 0.0), bevel=0.01), mats["pirate_red"], col),
        add_mesh_obj("kn_pauld_l", bm_sphere(0.115, 14, 10, scale=(1.1, 0.95, 0.72), loc=(0.23, 0.0, 0.96)), mats["steel"], col),
        add_mesh_obj("kn_pauld_r", bm_sphere(0.115, 14, 10, scale=(1.1, 0.95, 0.72), loc=(-0.23, 0.0, 0.96)), mats["steel"], col),
    ]
    cosmetics["Skin_Knight_Torso"] = ("torso", join_parts(kn_torso, "Skin_Knight_Torso", col, pivot=(0.0, 0.0, 0.60)))

    return cosmetics


def create_fred_armature(col):
    arm_data = bpy.data.armatures.new("Fred_Rig_Data")
    arm_obj = bpy.data.objects.new("Fred_Rig", arm_data)
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    # (name, head, tail, parent)
    specs = [
        ("root",   (0.0, 0.0, 0.0),    (0.0, -0.25, 0.0),  None),
        ("pelvis", (0.0, 0.0, 0.56),   (0.0, 0.0, 0.74),   "root"),
        ("torso",  (0.0, 0.0, 0.60),   (0.0, 0.0, 1.02),   "pelvis"),
        ("head",   (0.0, 0.0, 1.04),   (0.0, 0.0, 1.56),   "torso"),
        ("arm.L",  (0.22, 0.0, 0.93),  (0.26, 0.0, 0.55),  "torso"),
        ("arm.R",  (-0.22, 0.0, 0.93), (-0.26, 0.0, 0.55), "torso"),
        ("leg.L",  (0.105, 0.0, 0.50), (0.105, 0.0, 0.05), "pelvis"),
        ("leg.R",  (-0.105, 0.0, 0.50),(-0.105, 0.0, 0.05),"pelvis"),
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


def add_fred_animations(arm_obj):
    bpy.context.scene.render.fps = 30

    # 1. Idle (nervous breathing + glancing left/right for Grimmy!)
    def pose_idle(arm, f, t):
        a = 2.0 * math.pi * t
        set_pose_bone_euler(arm, "pelvis", (0, 0, 0), (0, 0, math.sin(a * 2) * 0.025), f)
        set_pose_bone_euler(arm, "torso", (4 + math.sin(a * 2) * 2.5, math.sin(a) * 6, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-3, math.sin(a) * 22, math.cos(a) * 5), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (10 + math.sin(a * 2) * 6, 0, 10), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (10 - math.sin(a * 2) * 6, 0, -10), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (-4, 0, 3), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-4, 0, -3), (0, 0, 0), f)

    # 2. Run (frantic cartoon sprint!)
    def pose_run(arm, f, t):
        a = 2.0 * math.pi * t
        bob = abs(math.sin(a)) * 0.11
        set_pose_bone_euler(arm, "pelvis", (14, math.sin(a) * 10, math.cos(a) * 5), (0, 0, bob), f)
        set_pose_bone_euler(arm, "torso", (12, -math.sin(a) * 14, -math.cos(a) * 4), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-16 + math.sin(a * 2) * 5, math.sin(a) * 7, math.cos(a) * 4), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (-math.sin(a) * 68, 0, 18), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (math.sin(a) * 68, 0, -18), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (math.sin(a) * 66, 0, 4), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-math.sin(a) * 66, 0, -4), (0, 0, 0), f)

    # 3. Jump
    def pose_jump(arm, f, t):
        s = math.sin(math.pi * t)
        set_pose_bone_euler(arm, "pelvis", (-8 + s * 10, 0, 0), (0, 0, 0.08), f)
        set_pose_bone_euler(arm, "torso", (8, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-12, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (128 + s * 16, 0, 26), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (128 + s * 16, 0, -26), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (52, 0, 8), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-28, 0, -8), (0, 0, 0), f)

    # 4. DoubleJump (full 360 cartoon front somersault!)
    def pose_double_jump(arm, f, t):
        spin = t * 360.0
        set_pose_bone_euler(arm, "pelvis", (spin, 0, 0), (0, 0, 0.14), f)
        set_pose_bone_euler(arm, "torso", (22, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (18, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (75, 0, 15), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (75, 0, -15), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (70, 0, 6), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (62, 0, -6), (0, 0, 0), f)

    # 5. Slide (low baseball slide!)
    def pose_slide(arm, f, t):
        wob = math.sin(2.0 * math.pi * t) * 4.0
        set_pose_bone_euler(arm, "pelvis", (-68, 0, wob), (0, 0, -0.34), f)
        set_pose_bone_euler(arm, "torso", (16, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (42, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (-32, 0, 48), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (-32, 0, -48), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (14, 0, 10), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-18, 0, -12), (0, 0, 0), f)

    # 6. WallRunL (banked off left wall)
    def pose_wall_l(arm, f, t):
        a = 2.0 * math.pi * t
        set_pose_bone_euler(arm, "pelvis", (14, 0, -34), (0, 0, 0.05 + abs(math.sin(a)) * 0.06), f)
        set_pose_bone_euler(arm, "torso", (10, -10, -6), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-10, 8, 22), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (-math.sin(a) * 58, 0, 28), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (math.sin(a) * 58, 0, -46), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (math.sin(a) * 62, 0, 8), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-math.sin(a) * 62, 0, -8), (0, 0, 0), f)

    # 7. WallRunR (banked off right wall)
    def pose_wall_r(arm, f, t):
        a = 2.0 * math.pi * t
        set_pose_bone_euler(arm, "pelvis", (14, 0, 34), (0, 0, 0.05 + abs(math.sin(a)) * 0.06), f)
        set_pose_bone_euler(arm, "torso", (10, 10, 6), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-10, -8, -22), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (-math.sin(a) * 58, 0, 46), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (math.sin(a) * 58, 0, -28), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (math.sin(a) * 62, 0, 8), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-math.sin(a) * 62, 0, -8), (0, 0, 0), f)

    # 8. Glide (frantic Chicken Flap / Hang Gliding!)
    def pose_glide(arm, f, t):
        a = 2.0 * math.pi * t
        flap = math.sin(a * 2.0) * 34.0
        set_pose_bone_euler(arm, "pelvis", (34, 0, math.sin(a) * 5), (0, 0, 0.10), f)
        set_pose_bone_euler(arm, "torso", (14, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-30, 0, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (24, 0, 82 + flap), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (24, 0, -82 - flap), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (-38 + math.sin(a) * 14, 0, 8), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-38 - math.sin(a) * 14, 0, -8), (0, 0, 0), f)

    # 9. Stumble (tripping forward & pinwheeling arms!)
    def pose_stumble(arm, f, t):
        a = 2.0 * math.pi * t
        set_pose_bone_euler(arm, "pelvis", (38 + math.sin(a) * 14, math.cos(a) * 12, math.sin(a) * 16), (0, 0, -0.08), f)
        set_pose_bone_euler(arm, "torso", (18, math.sin(a) * 18, 0), (0, 0, 0), f)
        set_pose_bone_euler(arm, "head", (-24, math.sin(a * 2) * 16, math.cos(a) * 12), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.L", (t * 360.0, 0, 45), (0, 0, 0), f)
        set_pose_bone_euler(arm, "arm.R", (-t * 360.0, 0, -45), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.L", (math.sin(a) * 42, 0, 12), (0, 0, 0), f)
        set_pose_bone_euler(arm, "leg.R", (-math.sin(a) * 42, 0, -12), (0, 0, 0), f)

    build_nla_action(arm_obj, "Idle", 31, pose_idle)
    build_nla_action(arm_obj, "Run", 17, pose_run)
    build_nla_action(arm_obj, "Jump", 13, pose_jump)
    build_nla_action(arm_obj, "DoubleJump", 15, pose_double_jump)
    build_nla_action(arm_obj, "Slide", 13, pose_slide)
    build_nla_action(arm_obj, "WallRunL", 17, pose_wall_l)
    build_nla_action(arm_obj, "WallRunR", 17, pose_wall_r)
    build_nla_action(arm_obj, "Glide", 17, pose_glide)
    build_nla_action(arm_obj, "Stumble", 17, pose_stumble)


def build_and_export_fred():
    clear_scene()
    col = get_or_create_collection("Fred_Character")
    mats = create_materials()

    head_obj = build_fred_head(mats, col)
    torso_obj = build_fred_torso(mats, col)
    arm_l = build_fred_arm("L", mats, col)
    arm_r = build_fred_arm("R", mats, col)
    leg_l = build_fred_leg("L", mats, col)
    leg_r = build_fred_leg("R", mats, col)
    cosmetics = build_skin_cosmetics(mats, col)

    arm_obj = create_fred_armature(col)

    parent_mesh_to_bone(head_obj, arm_obj, "head")
    parent_mesh_to_bone(torso_obj, arm_obj, "torso")
    parent_mesh_to_bone(arm_l, arm_obj, "arm.L")
    parent_mesh_to_bone(arm_r, arm_obj, "arm.R")
    parent_mesh_to_bone(leg_l, arm_obj, "leg.L")
    parent_mesh_to_bone(leg_r, arm_obj, "leg.R")

    for _cname, (bone_name, c_obj) in cosmetics.items():
        parent_mesh_to_bone(c_obj, arm_obj, bone_name)

    add_fred_animations(arm_obj)

    glb_path = os.path.join(PROJECT_DIR, "public", "models", "fred.glb")
    export_glb(glb_path, export_animations=True)

    # Keep only Idle active in the saved .blend so opening it in Blender shows clean stance
    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = (tr.name != "Idle")
    blend_dir = os.path.join(PROJECT_DIR, "blender_assets", "blend")
    os.makedirs(blend_dir, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, "fred.blend"))
    return glb_path


if __name__ == "__main__":
    build_and_export_fred()
