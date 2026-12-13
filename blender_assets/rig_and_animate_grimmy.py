"""
Full 16-Bone Articulated Skeleton Rigging + 5 Complete Reaper Actions for Grimmy (死神) in Blender 5.3.
Loads high-detail PBR model (grimmy_textured.blend), bakes modeling modifiers cleanly, binds all 17 meshes with
precision analytical smooth-falloff weights (articulated skull + chattering jaw + trailing S-hood tail +
2-stage billowing tattered cloak + swinging rope tassels + articulated two-joint arms & rigid crescent scythe!),
authors all 5 Reaper NLA actions matching src/entities/grimmyVisual.ts (ChaseFloat, ScytheSlash) + bonus
IdleHover, Lunge & TauntLaugh, renders a multi-action deformation contact sheet, and saves grimmy_rigged.blend.
"""
import os
import math
import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
IN_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_textured.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_rigged.blend")
OUT_DIR = os.path.join(SCRIPT_DIR, "renders")


def smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def apply_all_modifiers(obj):
    if obj.type != "MESH" or not obj.modifiers:
        return
    bpy.context.view_layer.objects.active = obj
    for mod_name in [m.name for m in obj.modifiers]:
        try:
            bpy.ops.object.modifier_apply(modifier=mod_name)
        except RuntimeError:
            obj.modifiers.remove(obj.modifiers[mod_name])


def ensure_vgroup(obj, name):
    vg = obj.vertex_groups.get(name)
    if vg is None:
        vg = obj.vertex_groups.new(name=name)
    return vg


def set_vertex_weights(obj, weight_fn):
    obj.vertex_groups.clear()
    mw = obj.matrix_world
    vg_cache = {}
    for v in obj.data.vertices:
        wco = mw @ v.co
        raw = weight_fn(wco)
        items = [(k, val) for k, val in raw.items() if val > 0.005]
        items.sort(key=lambda kv: -kv[1])
        items = items[:4]
        total = sum(val for _, val in items)
        if total <= 1e-6:
            items = [("body", 1.0)]
            total = 1.0
        for bname, val in items:
            if bname not in vg_cache:
                vg_cache[bname] = ensure_vgroup(obj, bname)
            vg_cache[bname].add([v.index], val / total, "REPLACE")


def create_grimmy_armature(col):
    arm_data = bpy.data.armatures.new("ARM_Grimmy_Data")
    arm_obj = bpy.data.objects.new("ARM_Grimmy", arm_data)
    arm_obj.show_in_front = True
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    # 16-bone Reaper Hierarchy (facing -Y!):
    # Includes articulated skull + jaw + S-hood tail + 2-stage flowing cloak + swinging rope tassels + full scythe arm!
    specs = [
        ("root",        (0.0,    0.0,    0.000), (0.0,   -0.30,  0.000), None,          (0.0,  0.0, 1.0)),
        ("body",        (0.0,    0.006,  0.960), (0.0,    0.006, 1.180), "root",        (0.0, -1.0, 0.0)),
        ("chest",       (0.0,    0.006,  1.180), (0.0,    0.002, 1.345), "body",        (0.0, -1.0, 0.0)),
        ("head",        (0.0,   -0.025,  1.345), (0.0,   -0.025, 1.655), "chest",       (0.0, -1.0, 0.0)),
        ("jaw",         (0.0,   -0.085,  1.405), (0.0,   -0.175, 1.345), "head",        (0.0,  0.0, 1.0)),
        ("hood_tail",   (0.0,    0.155,  1.525), (0.0,    0.465, 1.435), "head",        (0.0,  0.0, 1.0)),

        # Left Arm (+X: hanging splayed skeletal hand)
        ("upper_arm.L", (0.145,  0.015,  1.185), (0.276,  0.015, 0.985), "chest",       (0.0, -1.0, 0.0)),
        ("forearm.L",   (0.276,  0.015,  0.985), (0.352,  0.004, 0.835), "upper_arm.L", (0.0, -1.0, 0.0)),
        ("hand.L",      (0.352,  0.004,  0.835), (0.390, -0.012, 0.670), "forearm.L",   (0.0, -1.0, 0.0)),

        # Right Arm (-X: gripping gothic crescent scythe!)
        ("upper_arm.R", (-0.145, 0.015,  1.185), (-0.275,-0.095, 1.015), "chest",       (0.0, -1.0, 0.0)),
        ("forearm.R",   (-0.275,-0.095,  1.015), (-0.395,-0.340, 1.045), "upper_arm.R", (0.0, -1.0, 0.0)),
        ("hand.R",      (-0.395,-0.340,  1.045), (-0.435,-0.355, 1.155), "forearm.R",   (0.0, -1.0, 0.0)),
        ("scythe",      (-0.395,-0.340,  1.045), (-0.480,-0.360, 1.745), "hand.R",      (0.0, -1.0, 0.0)),

        # 2-Stage Billowing Tattered Cloak + Swinging Waist Rope Tassels!
        ("cloak_mid",   (0.0,    0.025,  0.945), (0.0,    0.095, 0.540), "body",        (0.0, -1.0, 0.0)),
        ("cloak_hem",   (0.0,    0.095,  0.540), (0.0,    0.265, 0.195), "cloak_mid",   (0.0, -1.0, 0.0)),
        ("rope_tail",   (0.056, -0.134,  0.950), (0.068, -0.134, 0.680), "body",        (0.0, -1.0, 0.0)),
    ]

    created = {}
    for name, head, tail, parent, roll_vec in specs:
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.align_roll(Vector(roll_vec))
        created[name] = b
    for name, _, _, parent, _ in specs:
        if parent:
            created[name].parent = created[parent]

    bpy.ops.object.mode_set(mode="OBJECT")
    arm_data.display_type = "STICK"
    return arm_obj


def bind_grimmy_meshes(arm_obj, col):
    scythe_parts = {
        "SM_Char_Grimmy_Scythe_Shaft",
        "SM_Char_Grimmy_Scythe_Socket",
        "SM_Char_Grimmy_SoulGem",
        "SM_Char_Grimmy_Scythe_Blade",
    }
    smooth_parts = {
        "SM_Char_Grimmy_Hood",
        "SM_Char_Grimmy_Cloak_Skirt",
        "SM_Char_Grimmy_Sleeves",
        "SM_Char_Grimmy_Robe_Torso",
        "SM_Char_Grimmy_RopeBelt",
    }

    for obj in list(col.objects):
        if obj.type != "MESH":
            continue
        name = obj.name
        apply_all_modifiers(obj)

        if name in scythe_parts:
            set_vertex_weights(obj, lambda p: {"scythe": 1.0})
        elif name == "SM_Char_Grimmy_Skull":
            def w_skull(p):
                # Smooth anatomically hinged lower mandible (hinged at temporomandibular joint, ZERO cheek tear!)
                t_z = 1.0 - smoothstep(1.368, 1.418, p.z)
                t_y = smoothstep(-0.072, -0.118, p.y)
                t_jaw = t_z * t_y
                return {"jaw": t_jaw, "head": 1.0 - t_jaw}
            set_vertex_weights(obj, w_skull)
        elif name == "SM_Char_Grimmy_Teeth":
            def w_teeth(p):
                # Upper dental row stays 100% rigid on head; lower dental row moves 100% rigid with jaw!
                if p.z < 1.381:
                    return {"jaw": 1.0}
                return {"head": 1.0}
            set_vertex_weights(obj, w_teeth)
        elif name == "SM_Char_Grimmy_Eyes":
            def w_eyes(p):
                if p.z > 1.39:
                    return {"head": 1.0}
                t_h = smoothstep(1.26, 1.34, p.z)
                return {"head": t_h, "chest": 1.0 - t_h}
            set_vertex_weights(obj, w_eyes)
        elif name == "SM_Char_Grimmy_Hood":
            def w_hood(p):
                # S-curved rear hood tail (Y > 0.14) waves organically via hood_tail; collar base blends into chest
                t_tail = smoothstep(0.135, 0.255, p.y)
                t_ch = (1.0 - smoothstep(1.285, 1.365, p.z)) * (1.0 - t_tail)
                w_hd = max(0.0, 1.0 - t_tail - t_ch)
                return {"hood_tail": t_tail, "head": w_hd, "chest": t_ch}
            set_vertex_weights(obj, w_hood)
        elif name == "SM_Char_Grimmy_Hood_Trim":
            def w_htrim(p):
                t_ch = 1.0 - smoothstep(1.285, 1.355, p.z)
                return {"head": 1.0 - t_ch * 0.45, "chest": t_ch * 0.45}
            set_vertex_weights(obj, w_htrim)
        elif name in ("SM_Char_Grimmy_Mantle_Upper", "SM_Char_Grimmy_Mantle_Lower", "SM_Char_Grimmy_Mantle_Trim"):
            def w_mantle(p):
                # Subtle outer wingtip follow with upper arms so cloak cape reacts gracefully during scythe swing!
                ax = abs(p.x)
                sd = "L" if p.x >= 0 else "R"
                t_arm = smoothstep(0.17, 0.31, ax) * 0.36
                return {"chest": 1.0 - t_arm, f"upper_arm.{sd}": t_arm}
            set_vertex_weights(obj, w_mantle)
        elif name == "SM_Char_Grimmy_Robe_Torso":
            def w_torso(p):
                t_ch = smoothstep(1.03, 1.18, p.z)
                return {"chest": t_ch, "body": 1.0 - t_ch}
            set_vertex_weights(obj, w_torso)
        elif name == "SM_Char_Grimmy_Cloak_Skirt":
            def w_cloak(p):
                # Smooth 3-tier billowing cloth cascade: body (waist) -> cloak_mid -> cloak_hem!
                t_body = smoothstep(0.84, 0.96, p.z)
                t_hem = 1.0 - smoothstep(0.42, 0.64, p.z)
                w_mid = max(0.0, 1.0 - t_body - t_hem)
                return {"body": t_body, "cloak_mid": w_mid, "cloak_hem": t_hem}
            set_vertex_weights(obj, w_cloak)
        elif name == "SM_Char_Grimmy_RopeBelt":
            def w_rope(p):
                # Waist wrap stays locked to body; hanging twin cords + tassels swing via rope_tail!
                t_tail = (1.0 - smoothstep(0.885, 0.935, p.z)) * smoothstep(-0.08, -0.11, p.y)
                return {"rope_tail": t_tail, "body": 1.0 - t_tail}
            set_vertex_weights(obj, w_rope)
        elif name == "SM_Char_Grimmy_Sleeves":
            def w_sleeves(p):
                if p.x >= 0.0:
                    # Left bell sleeve (+X)
                    t_ch = 1.0 - smoothstep(0.135, 0.210, p.x)
                    t_fa = smoothstep(0.245, 0.315, p.x)
                    w_ua = max(0.0, 1.0 - t_ch - t_fa)
                    return {"chest": t_ch, "upper_arm.L": w_ua, "forearm.L": t_fa}
                else:
                    # Right bell sleeve (-X reaching forward -Y toward scythe grip!)
                    t_ch = 1.0 - smoothstep(0.135, 0.205, -p.x)
                    t_fa = smoothstep(-0.055, -0.145, p.y)
                    w_ua = max(0.0, 1.0 - t_ch - t_fa)
                    return {"chest": t_ch, "upper_arm.R": w_ua, "forearm.R": t_fa}
            set_vertex_weights(obj, w_sleeves)
        elif name == "SM_Char_Grimmy_SkeletonHands":
            def w_hands(p):
                if p.x >= 0.0:
                    # Left skeletal forearm & splayed hand (+X)
                    t_hd = 1.0 - smoothstep(0.815, 0.855, p.z)
                    t_ua = smoothstep(0.955, 1.005, p.z)
                    w_fa = max(0.0, 1.0 - t_hd - t_ua)
                    return {"upper_arm.L": t_ua, "forearm.L": w_fa, "hand.L": t_hd}
                else:
                    # Right skeletal forearm & scythe-gripping hand (-X)
                    # Hand & curled fingers move 100% locked with hand.R (parent of scythe) so grip NEVER slips!
                    t_hd = smoothstep(-0.245, -0.290, p.y)
                    t_ua = 1.0 - smoothstep(-0.095, -0.155, p.y)
                    w_fa = max(0.0, 1.0 - t_hd - t_ua)
                    return {"upper_arm.R": t_ua, "forearm.R": w_fa, "hand.R": t_hd}
            set_vertex_weights(obj, w_hands)
        else:
            set_vertex_weights(obj, lambda p: {"body": 1.0})

        obj.parent = arm_obj
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj
        mod.use_deform_preserve_volume = True
        if name in smooth_parts:
            cs = obj.modifiers.new("CorrectiveSmooth", "CORRECTIVE_SMOOTH")
            cs.factor = 0.32
            cs.iterations = 2
            cs.smooth_type = "LENGTH_WEIGHTED"


def world_delta_to_local(arm_obj, bone_name, world_vec):
    mat3 = arm_obj.data.bones[bone_name].matrix_local.to_3x3()
    return mat3.inverted() @ Vector(world_vec)


def set_pb(arm_obj, bone_name, rot_deg=(0.0, 0.0, 0.0), world_loc=None, frame=1):
    pb = arm_obj.pose.bones[bone_name]
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    if world_loc is not None:
        pb.location = world_delta_to_local(arm_obj, bone_name, world_loc)
        pb.keyframe_insert(data_path="location", frame=frame)


def build_action(arm_obj, name, frames, pose_fn):
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    act = bpy.data.actions.new(name=name)
    act.use_fake_user = True
    arm_obj.animation_data.action = act

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.scale = Vector((1.0, 1.0, 1.0))

    for f in range(1, frames + 1):
        t = (f - 1) / max(1, frames - 1)
        pose_fn(arm_obj, f, t)

    bpy.ops.object.mode_set(mode="OBJECT")
    tr = arm_obj.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 1, act)
    st.name = name
    st.frame_end = frames
    arm_obj.animation_data.action = None
    return act


def author_all_grimmy_actions(arm_obj):
    bpy.context.scene.render.fps = 30

    # 1. ChaseFloat (32f loop): Menacing hovering pursuit glide with billowing cloak & scythe ready!
    def pose_chase(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        set_pb(arm, "body", (16 + s * 4.5, s * 6.0, c * 5.0), (c * 0.025, 0.0, s * 0.13), f)
        set_pb(arm, "chest", (6 + c * 3.0, -s * 4.0, 0), frame=f)
        set_pb(arm, "head", (-14 + c * 3.5, -s * 6.0, -c * 4.0), frame=f)
        set_pb(arm, "jaw", (-4 - abs(s) * 6.0, 0, 0), frame=f)
        set_pb(arm, "hood_tail", (-10 + math.sin(a - 0.9) * 14, math.cos(a - 0.8) * 10, 0), frame=f)
        # Left claw hand reaching forward menacingly!
        set_pb(arm, "upper_arm.L", (28 + s * 14, 0, 10 + c * 5), frame=f)
        set_pb(arm, "forearm.L", (34 + c * 10, 0, 0), frame=f)
        set_pb(arm, "hand.L", (14 + s * 12, 0, 0), frame=f)
        # Right scythe arm poised forward-side ready to strike!
        set_pb(arm, "upper_arm.R", (12 + c * 12, s * 8, -8), frame=f)
        set_pb(arm, "forearm.R", (14 - s * 10, 0, 0), frame=f)
        set_pb(arm, "scythe", (8 + c * 8, 0, -6), frame=f)
        # 2-stage trailing cloak wave & swinging rope tassels!
        set_pb(arm, "cloak_mid", (-16 + math.sin(a - 0.6) * 8, 0, math.cos(a - 0.5) * 6), frame=f)
        set_pb(arm, "cloak_hem", (-18 + math.sin(a - 1.3) * 14, 0, math.cos(a - 1.1) * 10), frame=f)
        set_pb(arm, "rope_tail", (-14 + math.sin(a - 0.8) * 12, 0, math.cos(a - 0.7) * 8), frame=f)

    # 2. ScytheSlash (24f once): Wide open diagonal-horizontal reaping cleave (skull unobstructed & dramatic arc!)
    def pose_slash(arm, f, t):
        if t < 0.34:
            u = smoothstep(0.0, 0.34, t)
            body_yaw = -42 * u
            body_pitch = -6 * u
            arm_x = -12 * u
            arm_z = -78 * u
            fa_x = 18 * u
            sc_x = 14 * u
            sc_y = -28 * u
            sc_z = -38 * u
            jaw_open = -10 * u
            dz = 0.16 * u
        elif t < 0.72:
            u = smoothstep(0.34, 0.72, t)
            body_yaw = -42 + 96 * u
            body_pitch = -6 + 32 * u
            arm_x = -12 + 78 * u
            arm_z = -78 + 102 * u
            fa_x = 18 + 24 * u
            sc_x = 14 + 56 * u
            sc_y = -28 + 72 * u
            sc_z = -38 + 86 * u
            jaw_open = -10 - 8 * math.sin(u * math.pi)
            dz = 0.16 - 0.12 * u
        else:
            u = smoothstep(0.72, 1.0, t)
            body_yaw = 54 - 32 * u
            body_pitch = 26 - 12 * u
            arm_x = 66 - 24 * u
            arm_z = 24 - 18 * u
            fa_x = 42 - 14 * u
            sc_x = 70 - 28 * u
            sc_y = 44 - 24 * u
            sc_z = 48 - 22 * u
            jaw_open = -10 * (1.0 - u)
            dz = 0.04 + 0.05 * u
        set_pb(arm, "body", (body_pitch, body_yaw * 0.58, 0), (0.0, -0.08 * smoothstep(0.32, 0.72, t), dz), f)
        set_pb(arm, "chest", (6, body_yaw * 0.44, 0), frame=f)
        set_pb(arm, "head", (-10 - body_pitch * 0.35, -body_yaw * 0.50, 0), frame=f)
        set_pb(arm, "jaw", (jaw_open, 0, 0), frame=f)
        set_pb(arm, "hood_tail", (-16, -body_yaw * 0.55, 0), frame=f)
        set_pb(arm, "upper_arm.L", (34 + body_yaw * 0.25, 0, 26), frame=f)
        set_pb(arm, "forearm.L", (36, 0, 0), frame=f)
        set_pb(arm, "hand.L", (16, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (arm_x, body_yaw * 0.22, arm_z), frame=f)
        set_pb(arm, "forearm.R", (fa_x, 0, 0), frame=f)
        set_pb(arm, "scythe", (sc_x, sc_y, sc_z), frame=f)
        set_pb(arm, "cloak_mid", (-14 - body_pitch * 0.4, -body_yaw * 0.35, 0), frame=f)
        set_pb(arm, "cloak_hem", (-20 - body_pitch * 0.5, -body_yaw * 0.50, 0), frame=f)
        set_pb(arm, "rope_tail", (-14, -body_yaw * 0.4, 0), frame=f)

    # 3. IdleHover (48f loop): Sinister floating menu idle with searching skull, beckoning claw & scythe sway
    def pose_idle(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        beckon = math.sin(a * 2.0)
        set_pb(arm, "body", (5 + s * 2.8, c * 5.0, s * 2.8), (0.0, 0.0, s * 0.11), f)
        set_pb(arm, "chest", (3 + c * 2.2, 0, 0), frame=f)
        set_pb(arm, "head", (-4 + s * 3.5, c * 16.0, -s * 4.5), frame=f)
        set_pb(arm, "jaw", (-3 - max(0.0, beckon) * 6.5, 0, 0), frame=f)
        set_pb(arm, "hood_tail", (-7 + math.sin(a - 0.7) * 11, c * 9, 0), frame=f)
        set_pb(arm, "upper_arm.L", (18 + s * 8, 0, 8 + c * 5), frame=f)
        set_pb(arm, "forearm.L", (26 + c * 8, 0, 0), frame=f)
        set_pb(arm, "hand.L", (12 + beckon * 16, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (6 + c * 6, 0, -6 - s * 4), frame=f)
        set_pb(arm, "forearm.R", (8 - s * 5, 0, 0), frame=f)
        set_pb(arm, "scythe", (6 + s * 6, c * 5, -4), frame=f)
        set_pb(arm, "cloak_mid", (-7 + math.sin(a - 0.6) * 7, 0, c * 5), frame=f)
        set_pb(arm, "cloak_hem", (-10 + math.sin(a - 1.3) * 12, 0, c * 8), frame=f)
        set_pb(arm, "rope_tail", (-5 + math.sin(a - 0.8) * 8, 0, c * 6), frame=f)

    # 4. Lunge (20f loop): Explosive predatory surge forward with crescent scythe raised HIGH-OUT ready to drop!
    def pose_lunge(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        set_pb(arm, "body", (26 + s * 5, -18 + c * 5, 0), (0.0, -0.10, 0.10 + s * 0.07), f)
        set_pb(arm, "chest", (10, -10, 0), frame=f)
        set_pb(arm, "head", (-22 + c * 4, 16, 0), frame=f)
        set_pb(arm, "jaw", (-10 - abs(s) * 5, 0, 0), frame=f)
        set_pb(arm, "hood_tail", (-18 + s * 10, 0, 0), frame=f)
        set_pb(arm, "upper_arm.L", (56 + s * 10, 0, 16), frame=f)
        set_pb(arm, "forearm.L", (24, 0, 0), frame=f)
        set_pb(arm, "hand.L", (20, 0, 0), frame=f)
        # Scythe hoisted HIGH and WIDE to Grimmy's right with crescent blade towering above his shoulder!
        set_pb(arm, "upper_arm.R", (22 + c * 8, -14, -64), frame=f)
        set_pb(arm, "forearm.R", (28, 0, 0), frame=f)
        set_pb(arm, "scythe", (18 + s * 8, -18, 22), frame=f)
        set_pb(arm, "cloak_mid", (-24 + s * 8, 0, 0), frame=f)
        set_pb(arm, "cloak_hem", (-28 + c * 10, 0, 0), frame=f)
        set_pb(arm, "rope_tail", (-22 + s * 10, 0, 0), frame=f)

    # 5. TauntLaugh (32f loop): Sinister chattering reaper cackle (tight jaw bob + beckoning finger!)
    def pose_laugh(arm, f, t):
        a = 2.0 * math.pi * t
        cackle = math.sin(a * 4.0)
        sw = math.sin(a)
        set_pb(arm, "body", (-6 + cackle * 3.0, sw * 8, sw * 4), (0.0, 0.0, 0.06 + abs(cackle) * 0.05), f)
        set_pb(arm, "chest", (-4 + cackle * 3.5, 0, 0), frame=f)
        set_pb(arm, "head", (-12 + cackle * 6.5, sw * 10, 0), frame=f)
        set_pb(arm, "jaw", (-6 - abs(cackle) * 9.0, 0, 0), frame=f)
        set_pb(arm, "hood_tail", (-8 - cackle * 10, sw * 10, 0), frame=f)
        set_pb(arm, "upper_arm.L", (46 + cackle * 6, 0, 12), frame=f)
        set_pb(arm, "forearm.L", (16, 0, 0), frame=f)
        set_pb(arm, "hand.L", (10 + cackle * 12, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (16 + cackle * 6, 0, -28 - abs(sw) * 10), frame=f)
        set_pb(arm, "forearm.R", (20, 0, 0), frame=f)
        set_pb(arm, "scythe", (10 + cackle * 8, 0, -8), frame=f)
        set_pb(arm, "cloak_mid", (-6 + sw * 8, 0, 0), frame=f)
        set_pb(arm, "cloak_hem", (-8 + math.sin(a - 0.8) * 12, 0, 0), frame=f)
        set_pb(arm, "rope_tail", (-6 + cackle * 6, 0, 0), frame=f)

    actions = [
        ("ChaseFloat",  32, pose_chase),
        ("ScytheSlash", 24, pose_slash),
        ("IdleHover",   48, pose_idle),
        ("Lunge",       20, pose_lunge),
        ("TauntLaugh",  32, pose_laugh),
    ]
    for name, frames, fn in actions:
        build_action(arm_obj, name, frames, fn)
    return [a[0] for a in actions]


def render_actions_sheet(arm_obj):
    scene = bpy.context.scene
    cam_obj = bpy.data.objects.get("grimmy_LookdevCam") or bpy.data.objects.get("grimmy_ClayCam") or scene.camera
    if cam_obj is None:
        cam_d = bpy.data.cameras.new("GrimmyActionCam")
        cam_obj = bpy.data.objects.new("GrimmyActionCam", cam_d)
        scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.data.type = "PERSP"
    cam_obj.data.lens = 64.0

    ped = bpy.data.objects.get("Studio_Pedestal")
    if ped:
        ped.hide_render = True
    arm_obj.hide_render = True

    os.makedirs(OUT_DIR, exist_ok=True)
    W, H = 560, 680
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    scene.render.image_settings.file_format = "PNG"

    shots = [
        ("IdleHover",   12, Vector((1.6, -3.9, 1.25)),  Vector((-0.08, 0.0, 1.05))),
        ("ChaseFloat",  9,  Vector((2.4, -3.5, 1.25)),  Vector((-0.05, 0.0, 1.05))),
        ("ScytheSlash", 15, Vector((1.9, -4.1, 1.32)),  Vector((-0.05, -0.05, 1.08))),
        ("Lunge",       6,  Vector((2.7, -3.3, 1.28)),  Vector((-0.05, -0.05, 1.05))),
        ("TauntLaugh",  7,  Vector((1.5, -3.8, 1.30)),  Vector((-0.05, 0.0, 1.12))),
    ]

    temp_paths = []
    for act_name, frame_no, loc, tgt in shots:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = (tr.name != act_name)
        scene.frame_set(frame_no)
        bpy.context.view_layer.update()
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(OUT_DIR, f"_grimmy_act_{act_name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)

    imgs = [bpy.data.images.load(p) for p in temp_paths]
    sheet = bpy.data.images.new("Grimmy_Actions_Sheet", width=W * len(imgs), height=H, alpha=False)
    out_px = [0.0] * (W * len(imgs) * H * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for y in range(H):
            src = y * W * 4
            dst = (y * (W * len(imgs)) + idx * W) * 4
            out_px[dst : dst + W * 4] = px[src : src + W * 4]
    sheet.pixels.foreach_set(out_px)
    out_path = os.path.join(OUT_DIR, "grimmy_actions_sheet.png")
    sheet.filepath_raw = out_path
    sheet.file_format = "PNG"
    sheet.save()

    for p in temp_paths:
        try:
            os.remove(p)
        except OSError:
            pass
    if ped:
        ped.hide_render = False
    return out_path


def main():
    bpy.ops.wm.open_mainfile(filepath=IN_BLEND)
    col = bpy.data.collections.get("Grimmy_White_Model")
    if col is None:
        raise RuntimeError("Grimmy_White_Model collection not found in grimmy_textured.blend")

    arm_obj = create_grimmy_armature(col)
    bind_grimmy_meshes(arm_obj, col)
    act_names = author_all_grimmy_actions(arm_obj)

    sheet_path = render_actions_sheet(arm_obj)

    # Leave 'ChaseFloat' active on timeline (frames 1..32) with all 5 actions cleanly stored in NLA!
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = (tr.name != "ChaseFloat")
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 32
    bpy.context.scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    print("GRIMMY_RIGGED_DONE:", {
        "bones": len(arm_obj.data.bones),
        "actions": act_names,
        "blend": OUT_BLEND,
        "sheet": sheet_path,
    })


if __name__ == "__main__":
    main()
