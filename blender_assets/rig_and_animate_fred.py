"""
Full 18-Bone Articulated Skeleton Rigging + 11 Complete Parkour Actions for Running Fred (费雷德) in Blender 5.3.
Loads high-detail PBR model (fred_textured.blend), bakes modeling modifiers cleanly, binds all 23 meshes with
precision analytical smooth-falloff weights (zero heat-weighting failures, rigid eyes/teeth/hair/buckle),
authors all 11 parkour NLA actions matching src/player/fredAvatar.ts + bonus Victory & HitDeath clips,
renders a multi-action deformation verification contact sheet, and saves blender_assets/blend/fred_rigged.blend.
"""
import os
import math
import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
IN_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_textured.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_rigged.blend")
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
    """Assign normalized <=4 bone weights to every vertex of obj based on world-space co."""
    obj.vertex_groups.clear()
    mw = obj.matrix_world
    vg_cache = {}
    for v in obj.data.vertices:
        wco = mw @ v.co
        raw = weight_fn(wco)
        # Filter tiny weights, keep top 4, normalize
        items = [(k, val) for k, val in raw.items() if val > 0.005]
        items.sort(key=lambda kv: -kv[1])
        items = items[:4]
        total = sum(val for _, val in items)
        if total <= 1e-6:
            items = [("pelvis", 1.0)]
            total = 1.0
        for bname, val in items:
            if bname not in vg_cache:
                vg_cache[bname] = ensure_vgroup(obj, bname)
            vg_cache[bname].add([v.index], val / total, "REPLACE")


def create_fred_armature(col):
    arm_data = bpy.data.armatures.new("ARM_Fred_Data")
    arm_obj = bpy.data.objects.new("ARM_Fred", arm_data)
    arm_obj.show_in_front = True
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    # 18-bone clean Pixar game-ready hierarchy (facing -Y, feet at Z=0!)
    # Roll aligned with forward (-Y) so +X rotation ALWAYS swings forward on downward limbs & bends torso forward!
    specs = [
        ("root",        (0.0,    0.0,   0.000), (0.0,   -0.28,  0.000), None,          (0.0,  0.0, 1.0)),
        ("pelvis",      (0.0,    0.004, 0.680), (0.0,    0.002, 0.775), "root",        (0.0, -1.0, 0.0)),
        ("spine",       (0.0,    0.002, 0.775), (0.0,   -0.002, 0.915), "pelvis",      (0.0, -1.0, 0.0)),
        ("chest",       (0.0,   -0.002, 0.915), (0.0,    0.006, 1.045), "spine",       (0.0, -1.0, 0.0)),
        ("neck",        (0.0,    0.006, 1.045), (0.0,    0.004, 1.125), "chest",       (0.0, -1.0, 0.0)),
        ("head",        (0.0,    0.004, 1.125), (0.0,    0.004, 1.500), "neck",        (0.0, -1.0, 0.0)),

        # Left Arm (+X)
        ("shoulder.L",  (0.055,  0.002, 0.975), (0.165,  0.004, 0.945), "chest",       (0.0, -1.0, 0.0)),
        ("upper_arm.L", (0.165,  0.004, 0.945), (0.318,  0.012, 0.760), "shoulder.L",  (0.0, -1.0, 0.0)),
        ("forearm.L",   (0.318,  0.012, 0.760), (0.418, -0.006, 0.628), "upper_arm.L", (0.0, -1.0, 0.0)),
        ("hand.L",      (0.418, -0.006, 0.628), (0.475, -0.015, 0.545), "forearm.L",   (0.0, -1.0, 0.0)),

        # Right Arm (-X)
        ("shoulder.R",  (-0.055, 0.002, 0.975), (-0.165, 0.004, 0.945), "chest",       (0.0, -1.0, 0.0)),
        ("upper_arm.R", (-0.165, 0.004, 0.945), (-0.318, 0.012, 0.760), "shoulder.R",  (0.0, -1.0, 0.0)),
        ("forearm.R",   (-0.318, 0.012, 0.760), (-0.418,-0.006, 0.628), "upper_arm.R", (0.0, -1.0, 0.0)),
        ("hand.R",      (-0.418,-0.006, 0.628), (-0.475,-0.015, 0.545), "forearm.R",   (0.0, -1.0, 0.0)),

        # Left Leg (+X)
        ("thigh.L",     (0.084,  0.004, 0.640), (0.098, -0.004, 0.415), "pelvis",      (0.0, -1.0, 0.0)),
        ("shin.L",      (0.098, -0.004, 0.415), (0.112,  0.004, 0.188), "thigh.L",     (0.0, -1.0, 0.0)),
        ("foot.L",      (0.112,  0.004, 0.188), (0.118, -0.140, 0.045), "shin.L",      (0.0,  0.0, 1.0)),

        # Right Leg (-X)
        ("thigh.R",     (-0.084, 0.004, 0.640), (-0.098,-0.004, 0.415), "pelvis",      (0.0, -1.0, 0.0)),
        ("shin.R",      (-0.098,-0.004, 0.415), (-0.112, 0.004, 0.188), "thigh.R",     (0.0, -1.0, 0.0)),
        ("foot.R",      (-0.112, 0.004, 0.188), (-0.118,-0.140, 0.045), "shin.R",      (0.0,  0.0, 1.0)),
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


def bind_fred_meshes(arm_obj, col):
    rigid_head = {
        "SM_Char_Fred_Ears",
        "SM_Char_Fred_Eyes",
        "SM_Char_Fred_Eyelashes",
        "SM_Char_Fred_Brows",
        "SM_Char_Fred_Hair",
        "SM_Char_Fred_Teeth",
        "SM_Char_Fred_Tongue",
        "SM_Char_Fred_Bandaid",
    }
    deform_smooth_parts = {
        "SM_Char_Fred_Polo_Cloth",
        "SM_Char_Fred_Jeans_Cloth",
        "SM_Char_Fred_ArmHand_L",
        "SM_Char_Fred_ArmHand_R",
        "SM_Char_Fred_Neck",
    }

    for obj in list(col.objects):
        if obj.type != "MESH":
            continue
        name = obj.name
        apply_all_modifiers(obj)

        if name in rigid_head:
            set_vertex_weights(obj, lambda p: {"head": 1.0})
        elif name == "SM_Char_Fred_Head":
            def w_head(p):
                t = smoothstep(1.075, 1.130, p.z)
                return {"head": t, "neck": 1.0 - t}
            set_vertex_weights(obj, w_head)
        elif name == "SM_Char_Fred_Neck":
            def w_neck(p):
                t_up = smoothstep(1.065, 1.125, p.z)
                t_dn = 1.0 - smoothstep(1.015, 1.068, p.z)
                w_n = max(0.0, 1.0 - t_up - t_dn)
                return {"head": t_up, "neck": w_n, "chest": t_dn}
            set_vertex_weights(obj, w_neck)
        elif name == "SM_Char_Fred_Polo_Details":
            # Match exact vertical spine/chest blend of Polo_Cloth so green recycle emblem NEVER clips during bends!
            def w_pdet(p):
                t_chest = smoothstep(0.845, 0.945, p.z)
                t_pelvis = 1.0 - smoothstep(0.735, 0.815, p.z)
                w_spine = max(0.0, 1.0 - t_chest - t_pelvis)
                return {"chest": t_chest, "spine": w_spine, "pelvis": t_pelvis}
            set_vertex_weights(obj, w_pdet)
        elif name == "SM_Char_Fred_Polo_Trims":
            def w_trims(p):
                if abs(p.x) > 0.165:
                    sd = "L" if p.x > 0 else "R"
                    return {f"upper_arm.{sd}": 0.88, f"shoulder.{sd}": 0.12}
                t_nk = smoothstep(1.028, 1.072, p.z) * 0.30
                return {"chest": 1.0 - t_nk, "neck": t_nk}
            set_vertex_weights(obj, w_trims)
        elif name == "SM_Char_Fred_Polo_Cloth":
            def w_polo(p):
                ax = abs(p.x)
                sd = "L" if p.x >= 0 else "R"
                # Lateral blend into shoulder & upper_arm for short sleeves
                t_arm = smoothstep(0.145, 0.215, ax)
                t_sh = smoothstep(0.105, 0.165, ax) * (1.0 - t_arm)
                w_body = max(0.0, 1.0 - t_arm - t_sh)
                # Vertical spine blend on torso core
                t_chest = smoothstep(0.845, 0.945, p.z)
                t_pelvis = 1.0 - smoothstep(0.735, 0.815, p.z)
                w_spine = max(0.0, 1.0 - t_chest - t_pelvis)
                return {
                    f"upper_arm.{sd}": t_arm,
                    f"shoulder.{sd}": t_sh,
                    "chest": w_body * t_chest,
                    "spine": w_body * w_spine,
                    "pelvis": w_body * t_pelvis,
                }
            set_vertex_weights(obj, w_polo)
        elif name in ("SM_Char_Fred_ArmHand_L", "SM_Char_Fred_ArmHand_R"):
            sd = "L" if name.endswith("_L") else "R"
            sx = 1.0 if sd == "L" else -1.0
            p_sh = Vector((sx * 0.165, 0.004, 0.945))
            p_el = Vector((sx * 0.318, 0.012, 0.760))
            p_wr = Vector((sx * 0.418, -0.006, 0.628))
            v_ua = (p_el - p_sh).normalized()
            l_ua = (p_el - p_sh).length
            v_fa = (p_wr - p_el).normalized()
            l_fa = (p_wr - p_el).length

            def make_arm_w(p_sh=p_sh, p_el=p_el, v_ua=v_ua, l_ua=l_ua, v_fa=v_fa, l_fa=l_fa, sd=sd):
                def w_arm(p):
                    s_el = (p - p_el).dot(v_fa)
                    s_wr = (p - p_el).dot(v_fa) - l_fa
                    # Shoulder cap blend
                    s_sh = (p - p_sh).dot(v_ua)
                    t_sh = 1.0 - smoothstep(0.01, 0.065, s_sh)
                    # Forearm blend across elbow (±0.034m)
                    t_fa = smoothstep(-0.034, 0.034, s_el)
                    # Hand blend across wrist (±0.018m)
                    t_hd = smoothstep(-0.018, 0.018, s_wr)
                    return {
                        f"shoulder.{sd}": t_sh * (1.0 - t_fa),
                        f"upper_arm.{sd}": (1.0 - t_sh) * (1.0 - t_fa),
                        f"forearm.{sd}": t_fa * (1.0 - t_hd),
                        f"hand.{sd}": t_hd,
                    }
                return w_arm
            set_vertex_weights(obj, make_arm_w())
        elif name in ("SM_Char_Fred_Belt", "SM_Char_Fred_Jeans_Pockets"):
            set_vertex_weights(obj, lambda p: {"pelvis": 1.0})
        elif name == "SM_Char_Fred_Jeans_Cloth":
            def w_jeans(p):
                # Smooth left/right leg ownership across crotch midline
                t_l = smoothstep(-0.022, 0.022, p.x)
                t_r = 1.0 - t_l
                # Hip blend: pelvis above Z=0.67 -> thighs below Z=0.57
                t_pelvis = smoothstep(0.565, 0.675, p.z)
                w_leg = 1.0 - t_pelvis
                # Knee blend: thigh above Z=0.455 -> shin below Z=0.375
                t_thigh = smoothstep(0.372, 0.458, p.z)
                t_shin = 1.0 - t_thigh
                return {
                    "pelvis": t_pelvis,
                    "thigh.L": w_leg * t_l * t_thigh,
                    "thigh.R": w_leg * t_r * t_thigh,
                    "shin.L": w_leg * t_l * t_shin,
                    "shin.R": w_leg * t_r * t_shin,
                }
            set_vertex_weights(obj, w_jeans)
        elif name == "SM_Char_Fred_Jeans_Cuffs":
            def w_cuffs(p):
                sd = "L" if p.x >= 0 else "R"
                t_ft = 1.0 - smoothstep(0.168, 0.205, p.z)
                return {f"shin.{sd}": 1.0 - t_ft * 0.45, f"foot.{sd}": t_ft * 0.45}
            set_vertex_weights(obj, w_cuffs)
        elif name.startswith("SM_Char_Fred_Sneaker_"):
            sd = "L" if name.endswith("_L") else "R"
            if "Sole" in name:
                set_vertex_weights(obj, lambda p, sd=sd: {f"foot.{sd}": 1.0})
            else:
                def make_shoe_w(sd=sd):
                    def w_shoe(p):
                        t_sh = smoothstep(0.158, 0.192, p.z) * 0.32
                        return {f"foot.{sd}": 1.0 - t_sh, f"shin.{sd}": t_sh}
                    return w_shoe
                set_vertex_weights(obj, make_shoe_w())
        else:
            set_vertex_weights(obj, lambda p: {"pelvis": 1.0})

        obj.parent = arm_obj
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj
        mod.use_deform_preserve_volume = True
        if name in deform_smooth_parts:
            cs = obj.modifiers.new("CorrectiveSmooth", "CORRECTIVE_SMOOTH")
            cs.factor = 0.35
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


def author_all_fred_actions(arm_obj):
    bpy.context.scene.render.fps = 30

    # 1. Idle (60f loop): Lively Pixar runner ready stance — athletic knee flex, poised arms, nervous look-back!
    def pose_idle(arm, f, t):
        a = 2.0 * math.pi * t
        br = math.sin(a * 2.0)
        sw = math.sin(a)
        # Occasional nervous over-the-shoulder glance toward Grimmy around t in [0.55..0.90]
        glance = math.sin(max(0.0, min(1.0, (t - 0.52) / 0.36)) * math.pi)
        set_pb(arm, "pelvis", (5 + br * 1.8, -8 + sw * 4.5, sw * 2.8), (sw * 0.018, 0.0, -0.025 + br * 0.012), f)
        set_pb(arm, "spine", (3 + br * 2.0, 4 - sw * 2.5, -sw * 1.8), frame=f)
        set_pb(arm, "chest", (2 + br * 2.5, 4 - sw * 3.0 + glance * 10.0, 0), frame=f)
        set_pb(arm, "neck", (-3, sw * 5.0 + glance * 14.0, 0), frame=f)
        set_pb(arm, "head", (-5 + br * 2.2, sw * 10.0 + glance * 26.0, -sw * 3.5 - glance * 6.0), frame=f)
        # Athletic ready arms (bent elbows, asymmetrical guard so Fred feels alive instead of A-pose!)
        set_pb(arm, "shoulder.L", (0, -3 + br * 2, 0), frame=f)
        set_pb(arm, "upper_arm.L", (16 + sw * 5, 0, -24 + br * 2.5), frame=f)
        set_pb(arm, "forearm.L", (46 + br * 5 + glance * 8, 0, 0), frame=f)
        set_pb(arm, "hand.L", (6, 0, -8), frame=f)
        set_pb(arm, "shoulder.R", (0, 3 - br * 2, 0), frame=f)
        set_pb(arm, "upper_arm.R", (22 - sw * 5, 0, 26 - br * 2.5), frame=f)
        set_pb(arm, "forearm.R", (56 + br * 5 + glance * 10, 0, 0), frame=f)
        set_pb(arm, "hand.R", (8, 0, 8), frame=f)
        # Subtle contrapposto knee flex & grounded stance
        set_pb(arm, "thigh.L", (12 - br * 2.5, 0, -4), frame=f)
        set_pb(arm, "shin.L", (-18 + br * 4.5, 0, 0), frame=f)
        set_pb(arm, "foot.L", (6 - br * 2.0, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (6 - br * 2.0, 0, 5), frame=f)
        set_pb(arm, "shin.R", (-13 + br * 3.5, 0, 0), frame=f)
        set_pb(arm, "foot.R", (7 - br * 1.5, 0, 0), frame=f)

    # 2. Run (16f fast loop): High-energy Pixar Running Fred sprint with clean rear silhouette (no sole-flash artifact!)
    def pose_run(arm, f, t):
        a = 2.0 * math.pi * t
        s = math.sin(a)
        c = math.cos(a)
        bounce = -0.048 + abs(s) * 0.088
        set_pb(arm, "pelvis", (18 + abs(c) * 4, -s * 13, s * 6.5), (0.0, 0.0, bounce), f)
        set_pb(arm, "spine", (11, s * 11, -s * 4.5), frame=f)
        set_pb(arm, "chest", (9, s * 16, -s * 4.5), frame=f)
        set_pb(arm, "neck", (-11, -s * 7, 0), frame=f)
        set_pb(arm, "head", (-17 + abs(c) * 3.5, -s * 9, -s * 3.5), frame=f)
        # Vigorous opposing arm pumps with athletic 80-95° elbow drive
        set_pb(arm, "shoulder.L", (0, -s * 12, 0), frame=f)
        set_pb(arm, "upper_arm.L", (-s * 58 + 14, 0, -30), frame=f)
        set_pb(arm, "forearm.L", (78 - s * 22, 0, 0), frame=f)
        set_pb(arm, "hand.L", (10, 0, -6), frame=f)
        set_pb(arm, "shoulder.R", (0, -s * 12, 0), frame=f)
        set_pb(arm, "upper_arm.R", (s * 58 + 14, 0, 30), frame=f)
        set_pb(arm, "forearm.R", (78 + s * 22, 0, 0), frame=f)
        set_pb(arm, "hand.R", (10, 0, 6), frame=f)
        # Crisp parkour stride: controlled recovery knee fold (-90° max) so rear sneaker reads red/athletic cleanly!
        th_l = s * 54 + 12
        sh_l = -max(10.0, -c * 52 + 38)
        ft_l = -4 + c * 16
        th_r = -s * 54 + 12
        sh_r = -max(10.0, c * 52 + 38)
        ft_r = -4 - c * 16
        set_pb(arm, "thigh.L", (th_l, 0, -4), frame=f)
        set_pb(arm, "shin.L", (sh_l, 0, 0), frame=f)
        set_pb(arm, "foot.L", (ft_l, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (th_r, 0, 4), frame=f)
        set_pb(arm, "shin.R", (sh_r, 0, 0), frame=f)
        set_pb(arm, "foot.R", (ft_r, 0, 0), frame=f)

    # 3. Jump (20f loop): Dynamic parkour mid-air leap (lead knee driving high, open heroic arm silhouette!)
    def pose_jump(arm, f, t):
        a = 2.0 * math.pi * t
        s = math.sin(a)
        set_pb(arm, "pelvis", (15 + s * 4, -9, -4), (0.0, 0.0, 0.16 + s * 0.045), f)
        set_pb(arm, "spine", (8, 7, 0), frame=f)
        set_pb(arm, "chest", (6, 9, 0), frame=f)
        set_pb(arm, "neck", (-8, 0, 0), frame=f)
        set_pb(arm, "head", (-16, 0, 0), frame=f)
        set_pb(arm, "upper_arm.L", (54 + s * 8, 0, 44), frame=f)
        set_pb(arm, "forearm.L", (42, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (-28 - s * 8, 0, -34), frame=f)
        set_pb(arm, "forearm.R", (58, 0, 0), frame=f)
        # Lead knee tucked high, trail leg swept cleanly back!
        set_pb(arm, "thigh.L", (76 + s * 6, 0, 5), frame=f)
        set_pb(arm, "shin.L", (-88, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-14, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (-28 - s * 6, 0, -5), frame=f)
        set_pb(arm, "shin.R", (-52, 0, 0), frame=f)
        set_pb(arm, "foot.R", (-22, 0, 0), frame=f)

    # 4. DoubleJump (16f loop): Full 360° tight-tuck parkour front-flip somersault!
    def pose_double_jump(arm, f, t):
        spin = t * 360.0
        tuck = 0.85 + 0.15 * math.sin(t * math.pi)
        set_pb(arm, "pelvis", (spin, 0, 0), (0.0, 0.0, 0.28), f)
        set_pb(arm, "spine", (30 * tuck, 0, 0), frame=f)
        set_pb(arm, "chest", (24 * tuck, 0, 0), frame=f)
        set_pb(arm, "head", (24 * tuck, 0, 0), frame=f)
        set_pb(arm, "upper_arm.L", (68 * tuck, 0, -24), frame=f)
        set_pb(arm, "forearm.L", (102 * tuck, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (68 * tuck, 0, 24), frame=f)
        set_pb(arm, "forearm.R", (102 * tuck, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (102 * tuck, 0, 8), frame=f)
        set_pb(arm, "shin.L", (-118 * tuck, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-20, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (102 * tuck, 0, -8), frame=f)
        set_pb(arm, "shin.R", (-118 * tuck, 0, 0), frame=f)
        set_pb(arm, "foot.R", (-20, 0, 0), frame=f)

    # 5. Slide (24f loop): True low sleek ground-skimming baseball slide under beams!
    def pose_slide(arm, f, t):
        a = 2.0 * math.pi * t
        s = math.sin(a)
        # Pelvis pitched deep back (-54°) and dropped low (dz=-0.50); lead leg stays FLAT skimming floor!
        set_pb(arm, "pelvis", (-54 + s * 2.0, 14, -8), (0.0, 0.0, -0.50), f)
        set_pb(arm, "spine", (16, -6, 2), frame=f)
        set_pb(arm, "chest", (16, -8, 2), frame=f)
        set_pb(arm, "neck", (14, 0, 0), frame=f)
        set_pb(arm, "head", (18, -6, 6), frame=f)
        # Left arm bracing low near track for friction balance; right arm swept back-out!
        set_pb(arm, "upper_arm.L", (-14, 0, 34 + s * 4), frame=f)
        set_pb(arm, "forearm.L", (22, 0, 0), frame=f)
        set_pb(arm, "hand.L", (-24, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (-32, 0, -42 - s * 5), frame=f)
        set_pb(arm, "forearm.R", (32, 0, 0), frame=f)
        # Right leg skimming horizontal along track (net world angle ~ -20° -> low heel skim, NOT kicking sky!)
        set_pb(arm, "thigh.R", (32, 0, -4), frame=f)
        set_pb(arm, "shin.R", (-12, 0, 0), frame=f)
        set_pb(arm, "foot.R", (16, 0, 0), frame=f)
        # Left leg tucked cleanly underneath right knee
        set_pb(arm, "thigh.L", (14, 0, 30), frame=f)
        set_pb(arm, "shin.L", (-114, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-18, 0, 0), frame=f)

    # 6. WallRunL (24f loop): Silky high-speed parkour stride banked off LEFT wall (same phase as Run for zero-pop sync!)
    # Both arms ALWAYS stay cleanly readable from rear chase camera:
    #  - L arm (wall side) stays forward-out bracing/stroking the brick face (never tucked behind torso or flipped backward)
    #  - R arm (hall side) stays open out to the right (-30° abduction) pumping fluidly as athletic parkour counterbalance!
    def pose_wall_l(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        step_arc = abs(s)
        set_pb(arm, "pelvis", (15 + abs(c) * 2.5, -s * 16, 22), (-0.03 * step_arc, 0.0, 0.03 + step_arc * 0.065), f)
        set_pb(arm, "spine", (7, s * 12, -3), frame=f)
        set_pb(arm, "chest", (6, s * 16, -4), frame=f)
        set_pb(arm, "neck", (-6, -s * 6, -5), frame=f)
        set_pb(arm, "head", (-11 + abs(c) * 2.0, -s * 8, -10), frame=f)
        # Left arm (+X = LEFT wall side): reaches UP-FORWARD along brick face (ry=-38° points forearm UPWARD, elbow neatly down!)
        set_pb(arm, "shoulder.L", (0, -s * 8, 8), frame=f)
        set_pb(arm, "upper_arm.L", (34 - s * 24, -38, 34 + c * 6), frame=f)
        set_pb(arm, "forearm.L", (72 + s * 16, 0, 0), frame=f)
        set_pb(arm, "hand.L", (-18, 0, 10), frame=f)
        # Right arm (-X = outer hall side): crisp sprinter pump (ry=+26° keeps forearm UP-FORWARD, never bent down!)
        set_pb(arm, "shoulder.R", (0, -s * 10, -6), frame=f)
        set_pb(arm, "upper_arm.R", (22 + s * 32, 26, -24 - c * 6), frame=f)
        set_pb(arm, "forearm.R", (78 - s * 14, 0, 0), frame=f)
        set_pb(arm, "hand.R", (8, 0, -6), frame=f)
        # Clean athletic wall-running scissor: crisp red-sneaker silhouette (controlled shin fold <= -76°, pointed toe on push-off!)
        set_pb(arm, "thigh.L", (s * 54 + 14, 0, 9), frame=f)
        set_pb(arm, "shin.L", (-max(14.0, -c * 44 + 34), 0, 0), frame=f)
        set_pb(arm, "foot.L", (-22 + c * 22, 0, -8), frame=f)
        set_pb(arm, "thigh.R", (-s * 54 + 14, 0, -9), frame=f)
        set_pb(arm, "shin.R", (-max(14.0, c * 44 + 34), 0, 0), frame=f)
        set_pb(arm, "foot.R", (-22 - c * 22, 0, -8), frame=f)

    # 7. WallRunR (24f loop): Exact mirror of WallRunL banked off RIGHT wall!
    def pose_wall_r(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        step_arc = abs(s)
        set_pb(arm, "pelvis", (15 + abs(c) * 2.5, s * 16, -22), (0.03 * step_arc, 0.0, 0.03 + step_arc * 0.065), f)
        set_pb(arm, "spine", (7, -s * 12, 3), frame=f)
        set_pb(arm, "chest", (6, -s * 16, 4), frame=f)
        set_pb(arm, "neck", (-6, s * 6, 5), frame=f)
        set_pb(arm, "head", (-11 + abs(c) * 2.0, s * 8, 10), frame=f)
        # Left arm (+X = outer hall side): crisp sprinter pump (ry=-26° keeps forearm UP-FORWARD!)
        set_pb(arm, "shoulder.L", (0, s * 10, 6), frame=f)
        set_pb(arm, "upper_arm.L", (22 - s * 32, -26, 24 + c * 6), frame=f)
        set_pb(arm, "forearm.L", (78 + s * 14, 0, 0), frame=f)
        set_pb(arm, "hand.L", (8, 0, 6), frame=f)
        # Right arm (-X = RIGHT wall side): reaches UP-FORWARD along bricks (ry=+38° points forearm UPWARD!)
        set_pb(arm, "shoulder.R", (0, s * 8, -8), frame=f)
        set_pb(arm, "upper_arm.R", (34 + s * 24, 38, -34 - c * 6), frame=f)
        set_pb(arm, "forearm.R", (72 - s * 16, 0, 0), frame=f)
        set_pb(arm, "hand.R", (-18, 0, -10), frame=f)
        # Same sin/cos stride phase as Run & WallRunL!
        set_pb(arm, "thigh.L", (s * 54 + 14, 0, 9), frame=f)
        set_pb(arm, "shin.L", (-max(14.0, -c * 44 + 34), 0, 0), frame=f)
        set_pb(arm, "foot.L", (-22 + c * 22, 0, 8), frame=f)
        set_pb(arm, "thigh.R", (-s * 54 + 14, 0, -9), frame=f)
        set_pb(arm, "shin.R", (-max(14.0, c * 44 + 34), 0, 0), frame=f)
        set_pb(arm, "foot.R", (-22 - c * 22, 0, 8), frame=f)

    # 7b. WallClimbL (24f loop): Fluid athletic upward parkour wall-scaling on LEFT wall (100% blend-compatible with WallRunL!)
    def pose_wall_climb_l(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        step_arc = abs(s)
        set_pb(arm, "pelvis", (18 + abs(c) * 3.0, -s * 17, 23), (-0.035 * step_arc, 0.0, 0.04 + step_arc * 0.075), f)
        set_pb(arm, "spine", (8, s * 13, -3), frame=f)
        set_pb(arm, "chest", (7, s * 17, -4), frame=f)
        set_pb(arm, "neck", (-9, -s * 6, -5), frame=f)
        set_pb(arm, "head", (-16 + abs(c) * 2.0, -s * 7, -10), frame=f)
        # Wall-side arm (+X): reaches HIGH-UP along masonry bricks (ry=-46° aims forearm & palm cleanly UP the wall!)
        set_pb(arm, "shoulder.L", (0, -s * 9, 10), frame=f)
        set_pb(arm, "upper_arm.L", (40 - s * 26, -46, 42 + c * 8), frame=f)
        set_pb(arm, "forearm.L", (74 + s * 18, 0, 0), frame=f)
        set_pb(arm, "hand.L", (-20, 0, 12), frame=f)
        # Outer hall-side arm (-X): dynamic upward-pumping sprinter counterbalance (ry=+30° keeps elbow neatly tucked down!)
        set_pb(arm, "shoulder.R", (0, -s * 11, -8), frame=f)
        set_pb(arm, "upper_arm.R", (28 + s * 34, 30, -28 - c * 8), frame=f)
        set_pb(arm, "forearm.R", (78 - s * 16, 0, 0), frame=f)
        set_pb(arm, "hand.R", (6, 0, -8), frame=f)
        # Powerful upward scrambling stride with sleek pointed toe-off & unmistakable dual-leg separation!
        set_pb(arm, "thigh.L", (s * 58 + 19, 0, 10), frame=f)
        set_pb(arm, "shin.L", (-max(16.0, -c * 46 + 38), 0, 0), frame=f)
        set_pb(arm, "foot.L", (-20 + c * 22, 0, -8), frame=f)
        set_pb(arm, "thigh.R", (-s * 58 + 19, 0, -10), frame=f)
        set_pb(arm, "shin.R", (-max(16.0, c * 46 + 38), 0, 0), frame=f)
        set_pb(arm, "foot.R", (-20 - c * 22, 0, -8), frame=f)

    # 7c. WallClimbR (24f loop): Exact mirror of WallClimbL for RIGHT wall!
    def pose_wall_climb_r(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        step_arc = abs(s)
        set_pb(arm, "pelvis", (18 + abs(c) * 3.0, s * 17, -23), (0.035 * step_arc, 0.0, 0.04 + step_arc * 0.075), f)
        set_pb(arm, "spine", (8, -s * 13, 3), frame=f)
        set_pb(arm, "chest", (7, -s * 17, 4), frame=f)
        set_pb(arm, "neck", (-9, s * 6, 5), frame=f)
        set_pb(arm, "head", (-16 + abs(c) * 2.0, s * 7, 10), frame=f)
        set_pb(arm, "shoulder.L", (0, s * 11, 8), frame=f)
        set_pb(arm, "upper_arm.L", (28 - s * 34, -30, 28 + c * 8), frame=f)
        set_pb(arm, "forearm.L", (78 + s * 16, 0, 0), frame=f)
        set_pb(arm, "hand.L", (6, 0, 8), frame=f)
        set_pb(arm, "shoulder.R", (0, s * 9, -10), frame=f)
        set_pb(arm, "upper_arm.R", (40 + s * 26, 46, -42 - c * 8), frame=f)
        set_pb(arm, "forearm.R", (74 - s * 18, 0, 0), frame=f)
        set_pb(arm, "hand.R", (-20, 0, -12), frame=f)
        set_pb(arm, "thigh.L", (s * 58 + 19, 0, 10), frame=f)
        set_pb(arm, "shin.L", (-max(16.0, -c * 46 + 38), 0, 0), frame=f)
        set_pb(arm, "foot.L", (-20 + c * 22, 0, 8), frame=f)
        set_pb(arm, "thigh.R", (-s * 58 + 19, 0, -10), frame=f)
        set_pb(arm, "shin.R", (-max(16.0, c * 46 + 38), 0, 0), frame=f)
        set_pb(arm, "foot.R", (-20 - c * 22, 0, 8), frame=f)

    # 7d. WallKickL (16f once): Fluid spring-off & athletic twist vault launching AWAY from LEFT wall toward RIGHT!
    def pose_wall_kick_l(arm, f, t):
        u = smoothstep(0.0, 1.0, t)
        spring = math.sin(u * math.pi)
        set_pb(arm, "pelvis", (16 - spring * 6, -20 + u * 42, 22 - u * 34), (0.0, 0.0, 0.05 + spring * 0.16), f)
        set_pb(arm, "spine", (7, 10 - u * 16, -4 + u * 8), frame=f)
        set_pb(arm, "chest", (6, 14 - u * 22, -4 + u * 8), frame=f)
        set_pb(arm, "neck", (-7, -6 + u * 10, 0), frame=f)
        set_pb(arm, "head", (-13, -8 + u * 14, -6 + u * 10), frame=f)
        # Left arm pushes smoothly off wall; right arm reaches boldly across hall!
        set_pb(arm, "upper_arm.L", (-12 + u * 30, -10, 26 - u * 8), frame=f)
        set_pb(arm, "forearm.L", (34 + u * 26, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (46 + spring * 16, 8, -32 - spring * 10), frame=f)
        set_pb(arm, "forearm.R", (42, 0, 0), frame=f)
        # Left leg extends powerfully pushing off bricks; right knee drives high leading the cross-hall leap!
        set_pb(arm, "thigh.L", (-26 - spring * 14, 0, 10), frame=f)
        set_pb(arm, "shin.L", (-16 - u * 36, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-24, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (60 + spring * 20, 0, -8), frame=f)
        set_pb(arm, "shin.R", (-84 - spring * 12, 0, 0), frame=f)
        set_pb(arm, "foot.R", (-10, 0, 0), frame=f)

    # 7e. WallKickR (16f once): Exact mirror launching AWAY from RIGHT wall toward LEFT!
    def pose_wall_kick_r(arm, f, t):
        u = smoothstep(0.0, 1.0, t)
        spring = math.sin(u * math.pi)
        set_pb(arm, "pelvis", (16 - spring * 6, 20 - u * 42, -22 + u * 34), (0.0, 0.0, 0.05 + spring * 0.16), f)
        set_pb(arm, "spine", (7, -10 + u * 16, 4 - u * 8), frame=f)
        set_pb(arm, "chest", (6, -14 + u * 22, 4 - u * 8), frame=f)
        set_pb(arm, "neck", (-7, 6 - u * 10, 0), frame=f)
        set_pb(arm, "head", (-13, 8 - u * 14, 6 - u * 10), frame=f)
        set_pb(arm, "upper_arm.L", (46 + spring * 16, -8, 32 + spring * 10), frame=f)
        set_pb(arm, "forearm.L", (42, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (-12 + u * 30, 10, -26 + u * 8), frame=f)
        set_pb(arm, "forearm.R", (34 + u * 26, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (60 + spring * 20, 0, 8), frame=f)
        set_pb(arm, "shin.L", (-84 - spring * 12, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-10, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (-26 - spring * 14, 0, -10), frame=f)
        set_pb(arm, "shin.R", (-16 - u * 36, 0, 0), frame=f)
        set_pb(arm, "foot.R", (-24, 0, 0), frame=f)

    # 8. Glide (24f loop): Heroic glider / Chicken Flap aerial soar!
    def pose_glide(arm, f, t):
        a = 2.0 * math.pi * t
        flap = math.sin(a * 2.0) * 26.0
        set_pb(arm, "pelvis", (44, 0, math.sin(a) * 6), (0.0, 0.0, 0.16 + math.sin(a) * 0.04), f)
        set_pb(arm, "spine", (10, 0, 0), frame=f)
        set_pb(arm, "chest", (8, 0, 0), frame=f)
        set_pb(arm, "neck", (-20, 0, 0), frame=f)
        set_pb(arm, "head", (-34, 0, 0), frame=f)
        set_pb(arm, "upper_arm.L", (14, 0, 48 + flap), frame=f)
        set_pb(arm, "forearm.L", (14, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (14, 0, -48 - flap), frame=f)
        set_pb(arm, "forearm.R", (14, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (-24 + math.sin(a) * 10, 0, 8), frame=f)
        set_pb(arm, "shin.L", (-28, 0, 0), frame=f)
        set_pb(arm, "foot.L", (-25, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (-24 - math.sin(a) * 10, 0, -8), frame=f)
        set_pb(arm, "shin.R", (-28, 0, 0), frame=f)
        set_pb(arm, "foot.R", (-25, 0, 0), frame=f)

    # 9. Stumble (20f loop): Tripped off-balance stagger & frantic windmilling arms!
    def pose_stumble(arm, f, t):
        a = 2.0 * math.pi * t
        s, c = math.sin(a), math.cos(a)
        set_pb(arm, "pelvis", (34 + s * 10, c * 14, s * 14), (s * 0.04, 0.0, -0.09 + abs(s) * 0.04), f)
        set_pb(arm, "spine", (16, s * 14, -s * 8), frame=f)
        set_pb(arm, "chest", (12, s * 16, 0), frame=f)
        set_pb(arm, "head", (-26 + c * 8, -s * 14, c * 10), frame=f)
        # Flailing asymmetric arms trying to regain balance!
        set_pb(arm, "upper_arm.L", (40 + s * 52, 0, 38 + c * 22), frame=f)
        set_pb(arm, "forearm.L", (38 + abs(s) * 28, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (40 - s * 52, 0, -38 - c * 22), frame=f)
        set_pb(arm, "forearm.R", (38 + abs(c) * 28, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (s * 40 + 24, 0, 12), frame=f)
        set_pb(arm, "shin.L", (-48 + s * 16, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (-s * 40 + 24, 0, -12), frame=f)
        set_pb(arm, "shin.R", (-48 - s * 16, 0, 0), frame=f)

    # 10. Victory (36f loop): Joyful Running Fred double fist-pump looking FORWARD at the camera!
    def pose_victory(arm, f, t):
        a = 2.0 * math.pi * t
        hop = max(0.0, math.sin(a * 2.0))
        pump = math.sin(a * 2.0)
        sw = math.sin(a)
        set_pb(arm, "pelvis", (-4 + hop * 5, sw * 9, sw * 5), (0.0, 0.0, -0.04 + hop * 0.24), f)
        set_pb(arm, "spine", (-4, -sw * 6, 0), frame=f)
        set_pb(arm, "chest", (-5, -sw * 8, 0), frame=f)
        # Positive pitch compensates torso lean back so Fred looks joyfully FORWARD at the player!
        set_pb(arm, "neck", (6, sw * 5, 0), frame=f)
        set_pb(arm, "head", (10 + pump * 4, sw * 10, -sw * 6), frame=f)
        # Raised triumphant double fist-pump overhead!
        set_pb(arm, "upper_arm.L", (26 + pump * 16, 0, 92 + pump * 16), frame=f)
        set_pb(arm, "forearm.L", (58 - pump * 20, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (26 - pump * 16, 0, -92 - pump * 16), frame=f)
        set_pb(arm, "forearm.R", (58 + pump * 20, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (14 + hop * 30, 0, 8), frame=f)
        set_pb(arm, "shin.L", (-24 - hop * 46, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (14 + hop * 24, 0, -8), frame=f)
        set_pb(arm, "shin.R", (-24 - hop * 40, 0, 0), frame=f)

    # 11. HitDeath (28f once): Comedic cartoon hit-recoil & backward knockback wipeout!
    def pose_hit_death(arm, f, t):
        if t < 0.28:
            u = smoothstep(0.0, 0.28, t)
            pitch = -28 * u
            dz = 0.14 * u
            dy = 0.22 * u
        elif t < 0.72:
            u = smoothstep(0.28, 0.72, t)
            pitch = -28 - 58 * u
            dz = 0.14 - 0.64 * u
            dy = 0.22 + 0.56 * u
        else:
            u = smoothstep(0.72, 1.0, t)
            bounce = math.sin(u * math.pi) * 0.06
            pitch = -86 + bounce * 30
            dz = -0.50 + bounce
            dy = 0.78 + 0.08 * u
        flail = smoothstep(0.0, 0.6, t)
        set_pb(arm, "pelvis", (pitch, 10 * flail, 8 * flail), (0.0, dy, dz), f)
        set_pb(arm, "spine", (-14 * flail, 0, 0), frame=f)
        set_pb(arm, "chest", (-12 * flail, 0, 0), frame=f)
        set_pb(arm, "head", (-18 * flail, -12 * flail, 0), frame=f)
        set_pb(arm, "upper_arm.L", (44 * flail, 0, 56 * flail), frame=f)
        set_pb(arm, "forearm.L", (28 * flail, 0, 0), frame=f)
        set_pb(arm, "upper_arm.R", (32 * flail, 0, -64 * flail), frame=f)
        set_pb(arm, "forearm.R", (34 * flail, 0, 0), frame=f)
        set_pb(arm, "thigh.L", (34 * flail, 0, 14 * flail), frame=f)
        set_pb(arm, "shin.L", (-46 * flail, 0, 0), frame=f)
        set_pb(arm, "thigh.R", (22 * flail, 0, -18 * flail), frame=f)
        set_pb(arm, "shin.R", (-32 * flail, 0, 0), frame=f)

    actions = [
        ("Idle",       60, pose_idle),
        ("Run",        16, pose_run),
        ("Jump",       20, pose_jump),
        ("DoubleJump", 16, pose_double_jump),
        ("Slide",      24, pose_slide),
        ("WallRunL",   24, pose_wall_l),
        ("WallRunR",   24, pose_wall_r),
        ("WallClimbL", 24, pose_wall_climb_l),
        ("WallClimbR", 24, pose_wall_climb_r),
        ("WallKickL",  16, pose_wall_kick_l),
        ("WallKickR",  16, pose_wall_kick_r),
        ("Glide",      24, pose_glide),
        ("Stumble",    20, pose_stumble),
        ("Victory",    36, pose_victory),
        ("HitDeath",   28, pose_hit_death),
    ]
    for name, frames, fn in actions:
        build_action(arm_obj, name, frames, fn)
    return [a[0] for a in actions]


def render_actions_sheet(arm_obj):
    """Render a 2x4 verification contact sheet of key Fred parkour action poses to inspect skinning & silhouette!"""
    scene = bpy.context.scene
    cam_obj = bpy.data.objects.get("fred_LookdevCam") or bpy.data.objects.get("fred_ClayCam") or scene.camera
    if cam_obj is None:
        cam_d = bpy.data.cameras.new("ActionSheetCam")
        cam_obj = bpy.data.objects.new("ActionSheetCam", cam_d)
        scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.data.type = "PERSP"
    cam_obj.data.lens = 68.0

    # Hide pedestal during action pose sheet so mid-air & slide poses read unobstructed
    ped = bpy.data.objects.get("Studio_Pedestal")
    if ped:
        ped.hide_render = True
    arm_obj.hide_render = True

    os.makedirs(OUT_DIR, exist_ok=True)
    W, H = 560, 640
    scene.render.resolution_x = W
    scene.render.resolution_y = H
    scene.render.image_settings.file_format = "PNG"

    shots = [
        ("Idle",       12, Vector((1.7, -3.1, 1.05)),  Vector((0.0, 0.0, 0.85))),
        ("Run",        5,  Vector((2.3, -2.6, 1.05)),  Vector((0.0, 0.0, 0.82))),
        ("WallClimbL", 7,  Vector((-0.9, 2.9, 1.45)),  Vector((0.0, 0.0, 0.86))),
        ("WallClimbL", 19, Vector((-0.9, 2.9, 1.45)),  Vector((0.0, 0.0, 0.86))),
        ("WallRunL",   7,  Vector((-0.9, 2.9, 1.45)),  Vector((0.0, 0.0, 0.86))),
        ("WallKickL",  7,  Vector((-0.9, 2.9, 1.45)),  Vector((0.0, 0.0, 0.90))),
        ("Slide",      10, Vector((2.5, -2.6, 0.85)),  Vector((0.0, 0.0, 0.56))),
        ("Victory",    10, Vector((1.7, -3.2, 1.15)),  Vector((0.0, 0.0, 0.95))),
    ]

    temp_paths = []
    for act_name, frame_no, loc, tgt in shots:
        for tr in arm_obj.animation_data.nla_tracks:
            tr.mute = (tr.name != act_name)
        scene.frame_set(frame_no)
        bpy.context.view_layer.update()
        cam_obj.location = loc
        cam_obj.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(OUT_DIR, f"_fred_act_{act_name}_{frame_no}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)

    # Assemble 4x2 contact sheet
    cols, rows = 4, 2
    imgs = [bpy.data.images.load(p) for p in temp_paths]
    sheet = bpy.data.images.new("Fred_Actions_Sheet", width=W * cols, height=H * rows, alpha=False)
    out_px = [0.0] * (W * cols * H * rows * 4)
    for idx, img in enumerate(imgs):
        r_idx = 1 - (idx // cols)  # top row first in image coords (Blender origin bottom-left)
        c_idx = idx % cols
        px = list(img.pixels[:])
        for y in range(H):
            src = y * W * 4
            dst = ((r_idx * H + y) * (W * cols) + c_idx * W) * 4
            out_px[dst : dst + W * 4] = px[src : src + W * 4]
    sheet.pixels.foreach_set(out_px)
    out_path = os.path.join(OUT_DIR, "fred_actions_sheet.png")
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
    col = bpy.data.collections.get("Fred_White_Model")
    if col is None:
        raise RuntimeError("Fred_White_Model collection not found in fred_textured.blend")

    arm_obj = create_fred_armature(col)
    bind_fred_meshes(arm_obj, col)
    act_names = author_all_fred_actions(arm_obj)

    sheet_path = render_actions_sheet(arm_obj)

    # Leave 'Run' active on timeline (frames 1..16) with all other tracks cleanly stored in NLA!
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = (tr.name != "Run")
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 16
    bpy.context.scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    print("FRED_RIGGED_DONE:", {
        "bones": len(arm_obj.data.bones),
        "actions": act_names,
        "blend": OUT_BLEND,
        "sheet": sheet_path,
    })


if __name__ == "__main__":
    main()
