"""
Reference-Locked Studio White Clay Model (白模 v7 — Sculpted Hair/Face/Collar/Ankle Polish) for Running Fred (费雷德) in Blender 5.3.
Strictly calibrated to pixel-measured orthographic landmarks from blender_assets/reference/fred_turnaround.jpg:
  - Total Height: 1.650 m (sole Z = 0.000, hair peak Z = 1.650)
  - Head + Hair: Z = 1.088 .. 1.650 (cohesive solid hair dome + chunky sculpted Pixar flame locks, zero rear gaps)
  - Neck & Folded Collar: thick sculpted neck seated cleanly into rounded folded polo collar
  - Polo Torso & Shoulders: Z = 0.725 .. 1.055 (shoulder line Z = 0.975, sleek depth 0.196m)
  - A-Pose Arms & 5-Fingered Hands: fingertips at Z = 0.565, span ±0.482m (W/H = 0.59)
  - Snug Belt & Denim Jeans: Z = 0.190 .. 0.755 (zero skinny ankle gap; cuffs seat directly above high-top collar)
  - Chunky High-Top Sneakers: Z = 0.000 .. 0.192 (length 0.260m, width span 0.402m)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
REF_IMAGE_PATH = os.path.join(PROJECT_DIR, "blender_assets", "reference", "fred_turnaround.jpg")


def get_clean_collection(name):
    """Safely reset only our managed collection without calling read_factory_settings in live MCP!"""
    if name in bpy.data.collections:
        col = bpy.data.collections[name]
        for obj in list(col.objects):
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if data and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Light):
                    bpy.data.lights.remove(data)
                elif isinstance(data, bpy.types.Camera):
                    bpy.data.cameras.remove(data)
    else:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def hide_default_cube_if_present():
    """Remove Blender factory-startup Cube/Light/Camera regardless of which collection they live in."""
    for default_name in ("Cube", "Light", "Camera"):
        obj = bpy.data.objects.get(default_name)
        if obj:
            data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if data and data.users == 0:
                if isinstance(data, bpy.types.Mesh):
                    bpy.data.meshes.remove(data)
                elif isinstance(data, bpy.types.Light):
                    bpy.data.lights.remove(data)
                elif isinstance(data, bpy.types.Camera):
                    bpy.data.cameras.remove(data)


def create_clay_material(
    name="Studio_Clay_White",
    base_rgb=(0.79, 0.77, 0.75),
    cavity_rgb=(0.40, 0.39, 0.43),
    roughness=0.45,
):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"

    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.11

    ramp.color_ramp.elements[0].position = 0.18
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.88
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    mix.inputs["A"].default_value = (*cavity_rgb, 1.0)
    mix.inputs["B"].default_value = (*base_rgb, 1.0)

    nt.links.new(ao.outputs["AO"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.38
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.04
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    mat.diffuse_color = (*base_rgb, 1.0)
    return mat


def _catmull_rom(pts, samples_per_seg=4):
    pts = [Vector(p) for p in pts]
    if len(pts) < 2:
        return pts
    if len(pts) == 2:
        return [pts[0].lerp(pts[1], i / samples_per_seg) for i in range(samples_per_seg + 1)]
    ext = [pts[0] + (pts[0] - pts[1])] + pts + [pts[-1] + (pts[-1] - pts[-2])]
    out = []
    for i in range(len(pts) - 1):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        for s in range(samples_per_seg):
            t = s / samples_per_seg
            t2, t3 = t * t, t * t * t
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(p)
    out.append(pts[-1].copy())
    return out


def _parallel_frames(points, hint_up=Vector((0.0, -1.0, 0.0))):
    n_pts = len(points)
    tangents = []
    for i in range(n_pts):
        if i == 0:
            t = points[1] - points[0]
        elif i == n_pts - 1:
            t = points[-1] - points[-2]
        else:
            t = points[i + 1] - points[i - 1]
        t = Vector((0.0, 0.0, 1.0)) if t.length < 1e-6 else t.normalized()
        tangents.append(t)

    t0 = tangents[0]
    n0 = hint_up - t0 * hint_up.dot(t0)
    if n0.length < 1e-4:
        alt = Vector((1.0, 0.0, 0.0)) if abs(t0.x) < 0.8 else Vector((0.0, 0.0, 1.0))
        n0 = alt - t0 * alt.dot(t0)
    n0.normalize()
    b0 = t0.cross(n0).normalized()
    frames = [(t0, n0, b0)]
    prev_t, prev_n = t0, n0
    for i in range(1, n_pts):
        cur_t = tangents[i]
        axis = prev_t.cross(cur_t)
        if axis.length > 1e-6:
            ang = math.acos(max(-1.0, min(1.0, prev_t.dot(cur_t))))
            cur_n = (Matrix.Rotation(ang, 3, axis.normalized()) @ prev_n).normalized()
        else:
            cur_n = prev_n.copy()
        cur_n = (cur_n - cur_t * cur_n.dot(cur_t)).normalized()
        cur_b = cur_t.cross(cur_n).normalized()
        frames.append((cur_t, cur_n, cur_b))
        prev_t, prev_n = cur_t, cur_n
    return frames


def add_lofted_tube(
    bm,
    ctrl_pts,
    radii_n,
    radii_b=None,
    segs=18,
    samples=4,
    cap_start=True,
    cap_end=True,
    hint_up=(0, -1, 0),
):
    pts = _catmull_rom(ctrl_pts, samples)

    def interp_r(vals, t_global):
        if len(vals) == 1:
            return vals[0]
        f = t_global * (len(vals) - 1)
        i0 = min(len(vals) - 2, int(f))
        frac = f - i0
        return vals[i0] + (vals[i0 + 1] - vals[i0]) * frac

    frames = _parallel_frames(pts, Vector(hint_up))
    rings = []
    n_pts = len(pts)

    for i, (pt, (_t, n_vec, b_vec)) in enumerate(zip(pts, frames)):
        u = i / max(1, n_pts - 1)
        rn = max(0.001, interp_r(radii_n, u))
        rb = max(0.001, interp_r(radii_b if radii_b is not None else radii_n, u))
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            pos = pt + n_vec * (math.cos(ang) * rn) + b_vec * (math.sin(ang) * rb)
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start:
        c0 = bm.verts.new(pts[0])
        for s in range(segs):
            bm.faces.new((c0, rings[0][(s + 1) % segs], rings[0][s]))
    if cap_end:
        c1 = bm.verts.new(pts[-1])
        for s in range(segs):
            bm.faces.new((rings[-1][s], rings[-1][(s + 1) % segs], c1))


def add_hair_blade(bm, ctrl_pts, base_w, base_th, segs=12, samples=5, hint_up=(0, 0, 1)):
    pts = _catmull_rom(ctrl_pts, samples)
    frames = _parallel_frames(pts, Vector(hint_up))
    rings = []
    n = len(pts)

    for i, (pt, (_t, n_vec, b_vec)) in enumerate(zip(pts, frames)):
        u = i / max(1, n - 1)
        if u < 0.20:
            taper_w = 0.84 + 0.16 * math.sin((u / 0.20) * math.pi * 0.5)
            taper_t = 0.80 + 0.20 * math.sin((u / 0.20) * math.pi * 0.5)
        else:
            rem = max(0.0, 1.0 - (u - 0.20) / 0.80)
            taper_w = max(0.012, rem ** 0.78)
            taper_t = max(0.010, rem ** 0.90)

        w = base_w * taper_w
        th = base_th * taper_t
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            cx, cy = math.cos(a), math.sin(a)
            dn = math.copysign(abs(cx) ** 0.72, cx) * th
            db = math.copysign(abs(cy) ** 0.88, cy) * w
            pos = pt + n_vec * dn + b_vec * db
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    c0 = bm.verts.new(pts[0])
    for s in range(segs):
        bm.faces.new((c0, rings[0][(s + 1) % segs], rings[0][s]))
    tip = bm.verts.new(pts[-1] + (pts[-1] - pts[-2]).normalized() * 0.010)
    for s in range(segs):
        bm.faces.new((rings[-1][s], rings[-1][(s + 1) % segs], tip))


def finish_object(name, bm, mat, col, subdiv=0, remesh_voxel=0.0, smooth_iters=0, smooth_factor=0.5):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)

    if remesh_voxel > 0.0:
        rm = obj.modifiers.new("VoxelFuse", "REMESH")
        rm.mode = "VOXEL"
        rm.voxel_size = remesh_voxel
        rm.use_smooth_shade = True
        if smooth_iters > 0:
            sm = obj.modifiers.new("OrganicSmooth", "SMOOTH")
            sm.factor = smooth_factor
            sm.iterations = smooth_iters
    elif subdiv > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subdiv
        mod.render_levels = subdiv
    return obj


# ============================================================================
# 1. REFERENCE-LOCKED BIG PIXAR HEAD (Z = 1.088 .. 1.650, Width 0.44m, Depth 0.45m!)
# ============================================================================
def build_sculpted_head(mat, col):
    objs = []

    # Head centered at Z = 1.288 (chin at Z = 1.088, cranium top at Z = 1.495, hair peak Z = 1.650!)
    HC_Z = 1.288
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=84, v_segments=56, radius=1.0)

    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        rx = 0.194
        ry = 0.200
        rz = 0.200

        if nz < 0.0:
            jt = min(1.0, -nz)
            rx *= 1.0 - 0.30 * (jt ** 1.40)
            if ny < 0.0:
                ry *= 1.0 - 0.13 * (jt ** 1.25)
            else:
                ry *= 1.0 - 0.28 * (jt ** 1.25)

        x = nx * rx
        y = ny * ry + 0.008
        z = HC_Z + nz * rz

        if ny < -0.18:
            fw = max(0.0, (-ny - 0.18) / 0.82)

            # Brow ridge
            brow = math.exp(-((z - (HC_Z + 0.062)) / 0.025) ** 2) * math.exp(-((abs(x) - 0.068) / 0.068) ** 2)
            y -= 0.015 * brow * fw

            # Generous recessed eye sockets
            for sx in (-1.0, 1.0):
                d_eye = math.hypot((x - sx * 0.066) / 0.060, (z - (HC_Z - 0.002)) / 0.052)
                if d_eye < 1.38:
                    y += 0.044 * math.exp(-(d_eye ** 2) * 1.45) * fw

            # Youthful fuller rounded Pixar cheeks
            for sx in (-1.0, 1.0):
                d_chk = math.hypot((x - sx * 0.104) / 0.066, (z - (HC_Z - 0.064)) / 0.050)
                if d_chk < 1.50:
                    g = math.exp(-(d_chk ** 2) * 1.25)
                    y -= 0.022 * g * fw
                    x += sx * 0.011 * g * fw

            # Seamless rounded upturned Pixar button nose (cute soft tip, zero cone spike!)
            d_root = math.hypot(x / 0.028, (z - (HC_Z + 0.008)) / 0.024)
            if d_root < 1.35:
                y += 0.008 * math.exp(-(d_root ** 2) * 2.0) * fw
            d_tip = math.hypot(x / 0.036, (z - (HC_Z - 0.044)) / 0.030)
            if d_tip < 1.95:
                nb = math.exp(-(d_tip ** 2) * 1.40)
                y -= 0.045 * nb * fw
                z += 0.004 * nb * fw
            d_slope = math.hypot(x / 0.026, (z - (HC_Z - 0.022)) / 0.028)
            if d_slope < 1.70:
                y -= 0.022 * math.exp(-(d_slope ** 2) * 1.65) * fw
            for sx in (-1.0, 1.0):
                d_ala = math.hypot((x - sx * 0.026) / 0.018, (z - (HC_Z - 0.052)) / 0.015)
                if d_ala < 1.60:
                    y -= 0.018 * math.exp(-(d_ala ** 2) * 1.85) * fw

            # Expressive worried open Pixar mouth (smooth curved arch + fuller sculpted lips!)
            arch_z = (HC_Z - 0.112) - (x / 0.056) ** 2 * 0.022
            d_mcav = math.hypot(x / 0.052, (z - arch_z) / 0.019)
            if d_mcav < 1.45:
                y += 0.046 * math.exp(-(d_mcav ** 2) * 2.1) * fw
            d_ulip = math.hypot(x / 0.058, (z - (arch_z + 0.018)) / 0.012)
            if d_ulip < 1.65:
                y -= 0.017 * math.exp(-(d_ulip ** 2) * 1.95) * fw
            d_llip = math.hypot(x / 0.052, (z - (arch_z - 0.019)) / 0.013)
            if d_llip < 1.65:
                y -= 0.016 * math.exp(-(d_llip ** 2) * 1.85) * fw
            d_chin = math.hypot(x / 0.050, (z - (HC_Z - 0.160)) / 0.026)
            if d_chin < 1.50:
                y -= 0.013 * math.exp(-(d_chin ** 2) * 1.75) * fw

        v.co = Vector((x, y, z))

    objs.append(finish_object("SM_Char_Fred_Head", bm, mat, col, subdiv=1))

    # Cupped Ears with Outer Helix Rim + Inner Antihelix/Tragus Sculpted Detail!
    bm_ears = bmesh.new()
    for sx in (-1.0, 1.0):
        ear_bm = bmesh.new()
        bmesh.ops.create_uvsphere(ear_bm, u_segments=24, v_segments=16, radius=1.0)
        for v in ear_bm.verts:
            ex, ey, ez = v.co.x, v.co.y, v.co.z
            bowl = 0.0
            if ey < 0.0:
                r_in = math.hypot(ex * 1.05, ez * 0.88)
                if r_in < 0.76:
                    bowl = 0.54 * (1.0 - (r_in / 0.76) ** 2)
                # Subtle inner antihelix Y-ridge inside ear bowl for sculpted realism
                d_anti = math.hypot((ex - sx * 0.08) / 0.30, (ez - 0.14) / 0.42)
                if d_anti < 0.95:
                    bowl -= 0.18 * math.exp(-(d_anti ** 2) * 2.2)
            v.co = Vector((ex * 0.048, (ey + bowl) * 0.023, ez * 0.061))
        xform = Matrix.Translation((sx * 0.198, 0.016, HC_Z - 0.032)) @ Euler((0.0, -sx * 0.10, -sx * 0.42), "XYZ").to_matrix().to_4x4()
        bmesh.ops.transform(ear_bm, matrix=xform, verts=ear_bm.verts)
        vmap = {v: bm_ears.verts.new(v.co) for v in ear_bm.verts}
        for f in ear_bm.faces:
            bm_ears.faces.new([vmap[v] for v in f.verts])
        ear_bm.free()

        helix_pts = []
        for i in range(9):
            a = math.radians(-115 + i * (235 / 8))
            helix_pts.append(xform @ Vector((math.cos(a) * 0.038, -0.010, math.sin(a) * 0.050)))
        add_lofted_tube(bm_ears, helix_pts, [0.008, 0.011, 0.010, 0.008], segs=10, samples=2)
        # Small sculpted tragus bump near front ear canal opening
        bmesh.ops.create_uvsphere(
            bm_ears,
            u_segments=10,
            v_segments=8,
            radius=0.010,
            matrix=xform @ Matrix.Translation((-sx * 0.018, -0.009, -0.006)) @ Matrix.Diagonal((0.7, 0.8, 1.1, 1.0)),
        )
    objs.append(finish_object("SM_Char_Fred_Ears", bm_ears, mat, col, subdiv=1))

    # Curved Upper Teeth Strip + Soft Recessed Inner Tongue sitting cleanly inside open mouth
    bm_teeth = bmesh.new()
    teeth_pts = [
        (-0.036, -0.156, HC_Z - 0.112),
        (-0.016, -0.166, HC_Z - 0.104),
        (0.016, -0.166, HC_Z - 0.104),
        (0.036, -0.156, HC_Z - 0.112),
    ]
    add_lofted_tube(bm_teeth, teeth_pts, [0.0055, 0.0068, 0.0068, 0.0055], [0.0065, 0.0080, 0.0080, 0.0065], segs=12, samples=2, hint_up=(0, -1, 0))
    objs.append(finish_object("SM_Char_Fred_Teeth", bm_teeth, mat, col, subdiv=1))

    # Subtle recessed rosy tongue nested cleanly INSIDE lower mouth cavity (never poking past lip!)
    bm_tongue = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm_tongue,
        u_segments=16,
        v_segments=12,
        radius=1.0,
        matrix=Matrix.Translation((0.0, -0.132, HC_Z - 0.124)) @ Euler((0.15, 0.0, 0.0), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.026, 0.018, 0.0085, 1.0)),
    )
    objs.append(finish_object("SM_Char_Fred_Tongue", bm_tongue, mat, col, subdiv=1))

    # Big Expressive Cartoon Eyes (Razor-smooth convex spheres — ZERO pupil reflection dent!) + Natural Eyelids
    bm_eyes = bmesh.new()
    bm_lashes = bmesh.new()
    for sx in (-1.0, 1.0):
        ex, ey, ez = sx * 0.066, -0.145, HC_Z - 0.001
        eb = bmesh.new()
        bmesh.ops.create_uvsphere(eb, u_segments=36, v_segments=24, radius=0.047)
        for v in eb.verts:
            v.co = Vector((ex + v.co.x, ey + v.co.y * 0.90, ez + v.co.z * 1.02))
        vmap = {v: bm_eyes.verts.new(v.co) for v in eb.verts}
        for f in eb.faces:
            bm_eyes.faces.new([vmap[v] for v in f.verts])
        eb.free()

        # Fuller sculpted upper eyelid hood resting gently at top of iris (Pixar expressive warmth!)
        lid_u = [
            (ex - sx * 0.048, ey - 0.006, ez - 0.002),
            (ex - sx * 0.024, ey - 0.039, ez + 0.034),
            (ex + sx * 0.022, ey - 0.040, ez + 0.036),
            (ex + sx * 0.049, ey - 0.005, ez + 0.002),
        ]
        add_lofted_tube(bm_eyes, lid_u, [0.007, 0.013, 0.013, 0.007], [0.006, 0.010, 0.010, 0.006], segs=12, samples=3)
        # Soft flush lower eyelid rim embedded cleanly against cheek (subtle, no heavy eye bag!)
        lid_l = [
            (ex - sx * 0.044, ey - 0.006, ez - 0.010),
            (ex, ey - 0.031, ez - 0.037),
            (ex + sx * 0.044, ey - 0.004, ez - 0.008),
        ]
        add_lofted_tube(bm_eyes, lid_l, [0.0045, 0.0065, 0.0045], [0.004, 0.0055, 0.004], segs=10, samples=3)

        # Crisp Pixar dark upper eyelash rim hugging directly beneath upper eyelid!
        lash_pts = [
            (ex - sx * 0.046, ey - 0.010, ez - 0.003),
            (ex - sx * 0.023, ey - 0.042, ez + 0.028),
            (ex + sx * 0.021, ey - 0.043, ez + 0.029),
            (ex + sx * 0.048, ey - 0.010, ez + 0.001),
        ]
        add_lofted_tube(bm_lashes, lash_pts, [0.0032, 0.0052, 0.0054, 0.0038], [0.0032, 0.0048, 0.0048, 0.0036], segs=10, samples=3)
    objs.append(finish_object("SM_Char_Fred_Eyes", bm_eyes, mat, col, subdiv=1))
    objs.append(finish_object("SM_Char_Fred_Eyelashes", bm_lashes, mat, col, subdiv=1))

    # Bold Chunky Expressive Worried Cartoon Eyebrows (matching fred_turnaround.jpg!)
    bm_brows = bmesh.new()
    for sx in (-1.0, 1.0):
        pts = [
            (sx * 0.018, -0.184, HC_Z + 0.068),
            (sx * 0.056, -0.188, HC_Z + 0.080),
            (sx * 0.098, -0.176, HC_Z + 0.075),
            (sx * 0.134, -0.148, HC_Z + 0.058),
        ]
        # Rectangular-rounded chunky Pixar brow profile (taller Z, soft beveled Y)
        add_lofted_tube(bm_brows, pts, [0.018, 0.022, 0.020, 0.009], [0.013, 0.016, 0.014, 0.007], segs=14, samples=3, hint_up=(0, 0, 1))
    objs.append(finish_object("SM_Char_Fred_Brows", bm_brows, mat, col, subdiv=1))

    # Wafer-thin Cheek Band-Aid hugging cheek curvature tightly
    bm_ba = bmesh.new()
    ba_pts = [
        (-0.141, -0.118, HC_Z - 0.061),
        (-0.123, -0.146, HC_Z - 0.078),
        (-0.102, -0.163, HC_Z - 0.095),
        (-0.085, -0.169, HC_Z - 0.111),
    ]
    add_lofted_tube(bm_ba, ba_pts, [0.0022, 0.0024, 0.0024, 0.0022], [0.015, 0.016, 0.016, 0.015], segs=12, samples=3, hint_up=(-0.6, -0.8, 0.0))
    pad_pts = [(-0.120, -0.148, HC_Z - 0.080), (-0.104, -0.164, HC_Z - 0.094)]
    add_lofted_tube(bm_ba, pad_pts, [0.0033, 0.0033], [0.012, 0.012], segs=10, samples=2, hint_up=(-0.6, -0.8, 0.0))
    objs.append(finish_object("SM_Char_Fred_Bandaid", bm_ba, mat, col, subdiv=1))

    # --- PIXAR COHESIVE SCULPTED FLAME-WAVE HAIR (v8: Richly Shingled Back/Side Tiers + Crisp Ridges!) ---
    bm_hair = bmesh.new()
    dz = HC_Z - 1.308  # -0.020

    # Slightly slimmer inner skull dome so shingled back & crown locks stand boldly proud!
    cap_bm = bmesh.new()
    bmesh.ops.create_uvsphere(cap_bm, u_segments=40, v_segments=26, radius=1.0)
    for v in cap_bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        x = nx * 0.200
        y = ny * 0.198 + 0.020
        z = (1.340 + dz) + nz * 0.170
        # Clean high forehead recess so hairline wraps cleanly above eyebrows
        if ny < -0.05 and nz < 0.36:
            pull = max(0.0, (-ny - 0.05) * (0.36 - nz) * 2.5)
            y += 0.095 * pull
            z += 0.042 * pull
        # Gently taper behind ears down into sculpted occipital nape (z ~ 1.15)
        if ny > 0.12 and nz < 0.0:
            nt = min(1.0, -nz)
            z -= 0.020 * nt * ny
            x *= 1.0 - 0.30 * (nt ** 1.2)
            y -= 0.030 * (nt ** 1.3)
        if nz > 0.35:
            z += 0.022 * (nz - 0.35)
        v.co = Vector((x, y, z))
    vmap = {v: bm_hair.verts.new(v.co) for v in cap_bm.verts}
    for f in cap_bm.faces:
        bm_hair.faces.new([vmap[v] for v in f.verts])
    cap_bm.free()

    def s_pts(pts_raw):
        return [(p[0], p[1], p[2] + dz) for p in pts_raw]

    # Chunky, cohesive, layered Pixar flame locks (rich front cowlick + dense 3-tier shingled back!)
    hair_locks = [
        # 1. Iconic central sweeping flame cowlick + supporting bangs
        (s_pts([(-0.015, -0.140, 1.402), (-0.010, -0.176, 1.498), (0.028, -0.120, 1.592), (0.072, -0.020, 1.666)]), 0.086, 0.042),
        (s_pts([(-0.088, -0.132, 1.398), (-0.115, -0.150, 1.482), (-0.078, -0.096, 1.564), (-0.024, -0.020, 1.616)]), 0.068, 0.034),
        (s_pts([(0.070, -0.134, 1.398), (0.118, -0.134, 1.484), (0.148, -0.070, 1.562), (0.134, 0.005, 1.610)]), 0.068, 0.034),
        # Front-temple flaring side spikes
        (s_pts([(-0.138, -0.105, 1.396), (-0.188, -0.096, 1.466), (-0.212, -0.030, 1.540)]), 0.058, 0.030),
        (s_pts([(0.138, -0.102, 1.396), (0.188, -0.090, 1.466), (0.212, -0.026, 1.538)]), 0.058, 0.030),
        # Mid-temple locks tucked smoothly above ears
        (s_pts([(-0.168, -0.062, 1.398), (-0.214, -0.040, 1.434), (-0.218, 0.042, 1.468)]), 0.054, 0.028),
        (s_pts([(0.168, -0.062, 1.398), (0.214, -0.040, 1.434), (0.218, 0.042, 1.468)]), 0.054, 0.028),
        # Clean tapered sideburns hugging front of ears
        (s_pts([(-0.178, -0.056, 1.384), (-0.196, -0.044, 1.338), (-0.184, -0.022, 1.288)]), 0.032, 0.017),
        (s_pts([(0.178, -0.056, 1.384), (0.196, -0.044, 1.338), (0.184, -0.022, 1.288)]), 0.032, 0.017),

        # 2. Crown sweeping locks bridging top into rear shingles
        (s_pts([(-0.072, -0.072, 1.472), (-0.095, 0.022, 1.552), (-0.086, 0.140, 1.542)]), 0.072, 0.035),
        (s_pts([(0.068, -0.072, 1.474), (0.098, 0.025, 1.554), (0.090, 0.142, 1.540)]), 0.072, 0.035),
        (s_pts([(0.000, -0.065, 1.488), (0.012, 0.042, 1.576), (0.014, 0.166, 1.532)]), 0.076, 0.038),

        # 3. Side-to-back overlapping broad locks behind ears
        (s_pts([(-0.146, -0.018, 1.448), (-0.188, 0.064, 1.478), (-0.176, 0.162, 1.454)]), 0.062, 0.031),
        (s_pts([(0.146, -0.018, 1.448), (0.188, 0.064, 1.478), (0.176, 0.162, 1.454)]), 0.062, 0.031),
        (s_pts([(-0.166, 0.012, 1.388), (-0.196, 0.090, 1.392), (-0.170, 0.182, 1.356)]), 0.056, 0.029),
        (s_pts([(0.166, 0.012, 1.388), (0.196, 0.090, 1.392), (0.170, 0.182, 1.356)]), 0.056, 0.029),
        (s_pts([(-0.156, 0.036, 1.326), (-0.176, 0.106, 1.298), (-0.144, 0.172, 1.238)]), 0.050, 0.026),
        (s_pts([(0.156, 0.036, 1.326), (0.176, 0.106, 1.298), (0.144, 0.172, 1.238)]), 0.050, 0.026),

        # 4. Dense 3-Tier Shingled Leaf-Flame Rear Locks (eliminates bald back dome, matches fred_turnaround.jpg!)
        # Tier A: Upper-crown rear crest locks
        (s_pts([(-0.116, 0.072, 1.500), (-0.132, 0.176, 1.470), (-0.118, 0.228, 1.396)]), 0.064, 0.034),
        (s_pts([(-0.044, 0.086, 1.522), (-0.048, 0.196, 1.484), (-0.036, 0.242, 1.404)]), 0.068, 0.036),
        (s_pts([(0.044, 0.086, 1.520), (0.052, 0.196, 1.482), (0.042, 0.240, 1.402)]), 0.068, 0.036),
        (s_pts([(0.120, 0.070, 1.496), (0.136, 0.174, 1.464), (0.122, 0.224, 1.390)]), 0.064, 0.034),

        # Tier B: Mid-occiput staggered diamond-overlapping shingles (fills center back richly!)
        (s_pts([(-0.134, 0.084, 1.422), (-0.152, 0.184, 1.376), (-0.136, 0.224, 1.298)]), 0.060, 0.032),
        (s_pts([(-0.074, 0.098, 1.436), (-0.082, 0.204, 1.384), (-0.070, 0.238, 1.304)]), 0.064, 0.034),
        (s_pts([(0.002, 0.104, 1.442), (0.004, 0.214, 1.388), (0.006, 0.244, 1.306)]), 0.068, 0.036),
        (s_pts([(0.078, 0.096, 1.434), (0.088, 0.202, 1.382), (0.076, 0.236, 1.302)]), 0.064, 0.034),
        (s_pts([(0.136, 0.082, 1.418), (0.154, 0.182, 1.372), (0.138, 0.220, 1.294)]), 0.060, 0.032),

        # Tier C: Lower-mid back sculpted wedge locks
        (s_pts([(-0.106, 0.092, 1.346), (-0.118, 0.186, 1.288), (-0.100, 0.214, 1.212)]), 0.058, 0.030),
        (s_pts([(-0.036, 0.102, 1.356), (-0.040, 0.202, 1.296), (-0.030, 0.224, 1.216)]), 0.062, 0.032),
        (s_pts([(0.040, 0.100, 1.354), (0.046, 0.200, 1.294), (0.036, 0.222, 1.214)]), 0.062, 0.032),
        (s_pts([(0.108, 0.090, 1.344), (0.120, 0.184, 1.286), (0.102, 0.212, 1.210)]), 0.058, 0.030),

        # Tier D: Clean tapered nape locks hugging the neck transition
        (s_pts([(-0.088, 0.078, 1.258), (-0.096, 0.152, 1.202), (-0.080, 0.172, 1.148)]), 0.048, 0.024),
        (s_pts([(-0.026, 0.090, 1.264), (-0.028, 0.168, 1.206), (-0.022, 0.182, 1.146)]), 0.054, 0.026),
        (s_pts([(0.034, 0.090, 1.264), (0.038, 0.168, 1.206), (0.030, 0.182, 1.146)]), 0.054, 0.026),
        (s_pts([(0.094, 0.076, 1.254), (0.102, 0.146, 1.200), (0.084, 0.166, 1.150)]), 0.048, 0.023),
    ]

    for pts, w, th in hair_locks:
        add_hair_blade(bm_hair, pts, w, th, segs=12, samples=5)

    # Crisp VoxelFuse + gentle Smooth keeps individual Pixar sculpted hair ridges sharp & tactile!
    objs.append(
        finish_object(
            "SM_Char_Fred_Hair",
            bm_hair,
            mat,
            col,
            remesh_voxel=0.0034,
            smooth_iters=2,
            smooth_factor=0.30,
        )
    )
    return objs


# ============================================================================
# 2. REFERENCE-LOCKED NECK & SLIM SEAMLESS POLO SHIRT (Shoulders Z=0.975, Depth 0.196m!)
# ============================================================================
def build_torso_and_shirt(mat, col):
    objs = []

    # Fuller sculpted Pixar neck centered at measured Z = 1.073m
    bm_neck = bmesh.new()
    add_lofted_tube(
        bm_neck,
        [(0.0, 0.010, 1.005), (0.0, 0.006, 1.065), (0.0, 0.004, 1.140)],
        [0.062, 0.054, 0.058],
        [0.062, 0.056, 0.060],
        segs=22,
        samples=3,
    )
    objs.append(finish_object("SM_Char_Fred_Neck", bm_neck, mat, col, subdiv=1))

    # Seamless Voxel-Fused Polo Torso + Deltoid Shoulders + Short Sleeves!
    # Calibrated to exact measured Side depth = 0.196m (radius 0.096m) & shoulder Z = 0.975m!
    bm_shirt = bmesh.new()
    torso_pts = [
        (0.0, 0.004, 0.720),
        (0.0, 0.000, 0.760),
        (0.0, -0.004, 0.835),
        (0.0, -0.004, 0.915),
        (0.0, 0.002, 0.978),
        (0.0, 0.008, 1.022),
        (0.0, 0.010, 1.045),
    ]
    torso_depth = [0.088, 0.096, 0.098, 0.096, 0.086, 0.072, 0.058]
    torso_width = [0.130, 0.144, 0.140, 0.148, 0.156, 0.122, 0.068]
    add_lofted_tube(bm_shirt, torso_pts, torso_depth, torso_width, segs=28, samples=3, hint_up=(0, -1, 0))

    # Steeper natural ~47° A-pose short sleeves matching fred_turnaround.jpg!
    for sx in (-1.0, 1.0):
        s_pts = [
            (sx * 0.095, 0.002, 0.968),
            (sx * 0.150, 0.004, 0.954),
            (sx * 0.198, 0.006, 0.908),
            (sx * 0.236, 0.006, 0.864),
        ]
        add_lofted_tube(
            bm_shirt,
            s_pts,
            [0.068, 0.066, 0.058, 0.055],
            [0.068, 0.064, 0.056, 0.054],
            segs=20,
            samples=3,
            hint_up=(0, 0, 1),
        )

    # Subtle organic polo drapery creases near armpit/waist & tucked shirt hem fullness!
    for v in bm_shirt.verts:
        if 0.725 < v.co.z < 0.960 and abs(v.co.x) < 0.165:
            ang = math.atan2(v.co.x, -v.co.y)
            # Soft waist-tuck gathers above belt (Z ~ 0.75..0.82)
            waist_w = math.exp(-((v.co.z - 0.768) / 0.042) ** 2)
            gather = 0.0045 * math.sin(ang * 7.0 + 0.4) * waist_w
            # Gentle pectoral/shoulder drape crease near armpit
            armpit_w = math.exp(-((v.co.z - 0.905) / 0.038) ** 2) * min(1.0, abs(v.co.x) / 0.11)
            crease = -0.0038 * math.sin(ang * 4.0) * armpit_w
            r_xy = math.hypot(v.co.x, v.co.y)
            if r_xy > 1e-4:
                v.co.x += (v.co.x / r_xy) * (gather + crease)
                v.co.y += (v.co.y / r_xy) * (gather + crease)

    objs.append(
        finish_object(
            "SM_Char_Fred_Polo_Cloth",
            bm_shirt,
            mat,
            col,
            remesh_voxel=0.0040,
            smooth_iters=6,
            smooth_factor=0.50,
        )
    )

    # Double-Turned Rolled Sleeve Cuffs (crisp seam step!) & Sculpted Polo Collar
    bm_trims = bmesh.new()
    for sx in (-1.0, 1.0):
        cuff_pts = [
            (sx * 0.218, 0.006, 0.884),
            (sx * 0.234, 0.006, 0.868),
            (sx * 0.250, 0.006, 0.850),
        ]
        add_lofted_tube(bm_trims, cuff_pts, [0.060, 0.065, 0.061], [0.058, 0.063, 0.059], segs=24, samples=2, hint_up=(0, 0, 1))

    # Thick continuous folded polo collar wrapping around neck + soft rounded front points!
    collar_pts = []
    for i in range(25):
        a = math.radians(-162 + i * (324 / 24))
        x = math.sin(a) * 0.078
        y = math.cos(a) * 0.072 + 0.012
        z = 1.052 - (1.0 - math.cos(a)) * 0.020
        collar_pts.append((x, y, z))
    add_lofted_tube(
        bm_trims,
        collar_pts,
        [0.011, 0.016, 0.018, 0.016, 0.011],
        [0.018, 0.025, 0.028, 0.025, 0.018],
        segs=14,
        samples=2,
        hint_up=(0, 0, 1),
    )
    # Sleeker folded collar wings sitting crisp & flat onto upper chest (pointed Pixar shirt collar!)
    for sx in (-1.0, 1.0):
        wing_pts = [
            (sx * 0.072, -0.024, 1.044),
            (sx * 0.060, -0.064, 1.018),
            (sx * 0.036, -0.086, 0.996),
            (sx * 0.022, -0.090, 1.004),
        ]
        add_lofted_tube(
            bm_trims,
            wing_pts,
            [0.010, 0.011, 0.009, 0.006],
            [0.018, 0.024, 0.021, 0.011],
            segs=12,
            samples=3,
            hint_up=(0, -1, 0.4),
        )
    objs.append(finish_object("SM_Char_Fred_Polo_Trims", bm_trims, mat, col, subdiv=1))

    # Crisp 2-Button Placket & Flush Printed-Style 3-Arrow Recycling Emblem
    bm_detail = bmesh.new()
    bmesh.ops.create_cube(
        bm_detail,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.093, 0.968)) @ Euler((-0.12, 0, 0), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.025, 0.007, 0.082, 1.0)),
    )
    for bz_btn in (0.980, 0.946):
        bmesh.ops.create_cone(
            bm_detail,
            cap_ends=True,
            segments=16,
            radius1=0.0060,
            radius2=0.0060,
            depth=0.005,
            matrix=Matrix.Translation((0.0, -0.099, bz_btn)) @ Euler((math.pi * 0.5, 0, 0), "XYZ").to_matrix().to_4x4(),
        )

    # Clean, flat-printed-style 3-arrow recycle logo flush on chest
    center_z = 0.878
    for k in range(3):
        ang = math.radians(k * 120.0 + 90.0)
        rad_v = Vector((math.cos(ang), 0.0, math.sin(ang)))
        tan_v = Vector((-math.sin(ang), 0.0, math.cos(ang)))
        base_c = Vector((0.0, -0.100, center_z)) + rad_v * 0.027
        s_len, h_w, s_w = 0.022, 0.0135, 0.0078
        poly_pts = [
            base_c - tan_v * s_len - rad_v * s_w,
            base_c + tan_v * 0.008 - rad_v * s_w,
            base_c + tan_v * 0.008 - rad_v * h_w,
            base_c + tan_v * (s_len + 0.009),
            base_c + tan_v * 0.008 + rad_v * h_w,
            base_c + tan_v * 0.008 + rad_v * s_w,
            base_c - tan_v * s_len + rad_v * s_w,
        ]
        fv = [bm_detail.verts.new(p + Vector((0, -0.0028, 0))) for p in poly_pts]
        bv = [bm_detail.verts.new(p + Vector((0, 0.0055, 0))) for p in poly_pts]
        bm_detail.faces.new(fv)
        bm_detail.faces.new(bv[::-1])
        for i in range(len(poly_pts)):
            ni = (i + 1) % len(poly_pts)
            bm_detail.faces.new((fv[i], fv[ni], bv[ni], bv[i]))

    bmesh.ops.bevel(bm_detail, geom=list(bm_detail.edges), offset=0.0014, segments=2, affect="EDGES", clamp_overlap=True)
    objs.append(finish_object("SM_Char_Fred_Polo_Details", bm_detail, mat, col, subdiv=0))
    return objs


# ============================================================================
# 3. REFERENCE-LOCKED SCULPTED ARMS & EXPRESSIVE 5-FINGERED HANDS (Span ±0.485m!)
# ============================================================================
def build_arms_and_hands(mat, col):
    objs = []
    for side, sx in (("L", 1.0), ("R", -1.0)):
        bm = bmesh.new()
        # Anatomical upper-arm bicep -> slight elbow bend -> fuller muscular forearm -> sleek wrist bone!
        arm_pts = [
            (sx * 0.200, 0.005, 0.900),   # upper bicep tucked under sleeve
            (sx * 0.264, 0.007, 0.828),   # mid-bicep
            (sx * 0.318, 0.012, 0.760),   # slight natural backward elbow crease!
            (sx * 0.368, 0.004, 0.692),   # fuller brachioradialis upper forearm
            (sx * 0.418, -0.006, 0.628),  # sleek wrist joint
        ]
        add_lofted_tube(
            bm,
            arm_pts,
            [0.052, 0.047, 0.042, 0.044, 0.031],
            [0.050, 0.045, 0.040, 0.041, 0.028],
            segs=20,
            samples=3,
            hint_up=(0, 0, 1),
        )
        # Subtle wrist ulnar styloid & elbow olecranon contour spheres
        bmesh.ops.create_uvsphere(
            bm, u_segments=12, v_segments=8, radius=0.026,
            matrix=Matrix.Translation((sx * 0.318, 0.017, 0.758)),
        )

        wrist = Vector((sx * 0.418, -0.006, 0.628))
        arm_dir = Vector((sx * 0.50, -0.08, -0.86)).normalized()
        palm_mid = wrist + arm_dir * 0.042
        palm_end = wrist + arm_dir * 0.082
        add_lofted_tube(
            bm,
            [wrist - arm_dir * 0.014, wrist, palm_mid, palm_end],
            [0.031, 0.033, 0.047, 0.044],
            [0.025, 0.024, 0.023, 0.020],
            segs=18,
            samples=2,
            hint_up=(0, -1, 0),
        )
        # Sculpted thenar thumb pad on front-inner palm for Pixar warmth
        bmesh.ops.create_uvsphere(
            bm, u_segments=12, v_segments=8, radius=1.0,
            matrix=Matrix.Translation(wrist + arm_dir * 0.034 + Vector((-sx * 0.008, -0.018, -0.004))) @ Matrix.Diagonal((0.018, 0.022, 0.024, 1.0)),
        )

        # Articulated Thumb (2 phalanges + soft tip)
        t0 = wrist + arm_dir * 0.022 + Vector((-sx * 0.006, -0.018, -0.008))
        t1 = t0 + Vector((sx * 0.008, -0.032, -0.034))
        t2 = t1 + Vector((-sx * 0.006, -0.014, -0.033))
        add_lofted_tube(bm, [t0, t1, t2], [0.017, 0.014, 0.011], segs=12, samples=2)

        # 4 Sculpted Organic Fingers with slight natural curl & subtle knuckle swell!
        for y_off, flen, rad in [
            (-0.028, 0.080, 0.0116),
            (-0.009, 0.088, 0.0122),
            (0.010,  0.082, 0.0114),
            (0.029,  0.068, 0.0102),
        ]:
            f0 = palm_end - arm_dir * 0.010 + Vector((0.0, y_off, 0.004))
            f1 = f0 + Vector((sx * flen * 0.28, y_off * 0.14, -flen * 0.48))
            f2 = f1 + Vector((sx * flen * 0.04, y_off * 0.08, -flen * 0.54))
            add_lofted_tube(bm, [f0, f1, f2], [rad * 1.08, rad * 0.94, rad * 0.74], segs=10, samples=2)
            # Subtle MCP knuckle bead on dorsal hand
            bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=rad * 1.06, matrix=Matrix.Translation(f0 + Vector((sx * 0.005, 0.0, 0.002))))

        objs.append(
            finish_object(
                f"SM_Char_Fred_ArmHand_{side}",
                bm,
                mat,
                col,
                remesh_voxel=0.0028,
                smooth_iters=5,
                smooth_factor=0.46,
            )
        )
    return objs


# ============================================================================
# 4. REFERENCE-LOCKED BELT & SLIM SEAMLESS DENIM JEANS (Depth 0.141 -> 0.115m!)
# ============================================================================
def build_belt_and_jeans(mat, col):
    objs = []

    # Snug Belt at Z = 0.715..0.760
    bm_belt = bmesh.new()
    belt_pts = [(0.0, 0.004, 0.706), (0.0, 0.004, 0.730), (0.0, 0.004, 0.754)]
    add_lofted_tube(bm_belt, belt_pts, [0.094, 0.098, 0.094], [0.142, 0.146, 0.142], segs=32, samples=2, hint_up=(0, -1, 0))

    for deg in (-32, 32, -108, 108, 180):
        a = math.radians(deg)
        lx = math.sin(a) * 0.146
        ly = -math.cos(a) * 0.099 + 0.004
        bmesh.ops.create_cube(
            bm_belt,
            size=1.0,
            matrix=Matrix.Translation((lx, ly, 0.730)) @ Euler((0, 0, -a), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.020, 0.015, 0.054, 1.0)),
        )

    b_y = -0.100
    for dx, dz, sx_b, sz_b in [
        (0.0, 0.021, 0.056, 0.010),
        (0.0, -0.021, 0.056, 0.010),
        (-0.023, 0.0, 0.010, 0.048),
        (0.023, 0.0, 0.010, 0.048),
        (-0.004, 0.0, 0.028, 0.008),
    ]:
        bmesh.ops.create_cube(
            bm_belt,
            size=1.0,
            matrix=Matrix.Translation((dx, b_y, 0.730 + dz)) @ Matrix.Diagonal((sx_b, 0.015, sz_b, 1.0)),
        )
    objs.append(finish_object("SM_Char_Fred_Belt", bm_belt, mat, col, subdiv=1))

    # Seamless Voxel-Fused Slim Denim Jeans (matches exact side depth 0.141m -> 0.115m!)
    bm_jeans = bmesh.new()
    pelvis_pts = [
        (0.0, 0.008, 0.578),
        (0.0, 0.007, 0.630),
        (0.0, 0.005, 0.684),
        (0.0, 0.004, 0.736),
    ]
    add_lofted_tube(bm_jeans, pelvis_pts, [0.088, 0.098, 0.098, 0.092], [0.142, 0.152, 0.146, 0.138], segs=28, samples=2, hint_up=(0, -1, 0))

    for sx in (-1.0, 1.0):
        bmesh.ops.create_uvsphere(
            bm_jeans,
            u_segments=16,
            v_segments=12,
            radius=1.0,
            matrix=Matrix.Translation((sx * 0.058, 0.042, 0.625)) @ Matrix.Diagonal((0.068, 0.050, 0.060, 1.0)),
        )
        # Subtle outward A-stance matching fred_turnaround.jpg (thighs ±0.082 -> ankles ±0.112!)
        leg_pts = [
            (sx * 0.072, 0.005, 0.678),
            (sx * 0.082, 0.003, 0.585),
            (sx * 0.092, 0.000, 0.495),
            (sx * 0.098, -0.004, 0.412),
            (sx * 0.105, 0.005, 0.315),
            (sx * 0.112, 0.004, 0.230),
        ]
        add_lofted_tube(
            bm_jeans,
            leg_pts,
            [0.082, 0.074, 0.068, 0.060, 0.057, 0.054],
            [0.076, 0.070, 0.064, 0.058, 0.055, 0.052],
            segs=22,
            samples=3,
            hint_up=(0, -1, 0),
        )

    # Sculpted subtle knee & hip denim folds so jeans feel tailored, NOT stiff straight pipes!
    for v in bm_jeans.verts:
        # Gentle knee crease wrinkles around Z = 0.41m
        knee_w = math.exp(-((v.co.z - 0.415) / 0.048) ** 2)
        if knee_w > 0.05:
            # Subtle horizontal knee-back folds + front kneecap roundness
            k_fold = 0.0042 * math.sin((v.co.z - 0.415) * 95.0) * knee_w
            if v.co.y > 0.0:
                v.co.y += k_fold
            else:
                v.co.y -= 0.0035 * knee_w
        # Subtle outer leg denim seam welt along X-extremes
        if 0.24 < v.co.z < 0.70 and abs(v.co.y - 0.003) < 0.012:
            if abs(v.co.x) > 0.145:
                v.co.x += math.copysign(0.0024, v.co.x)

    objs.append(
        finish_object(
            "SM_Char_Fred_Jeans_Cloth",
            bm_jeans,
            mat,
            col,
            remesh_voxel=0.0040,
            smooth_iters=6,
            smooth_factor=0.50,
        )
    )

    # Crisp Fly Seam, Curved Front Hip Pocket Welts & Flush Pentagonal Back Pockets!
    bm_jdet = bmesh.new()
    bmesh.ops.create_cube(
        bm_jdet,
        size=1.0,
        matrix=Matrix.Translation((0.0, -0.092, 0.648)) @ Matrix.Diagonal((0.018, 0.007, 0.082, 1.0)),
    )
    # Front curved hip pocket seam trim strips (classic denim detail visible on fred_turnaround.jpg!)
    for sx in (-1.0, 1.0):
        fp_pts = [
            (sx * 0.072, -0.090, 0.696),
            (sx * 0.104, -0.076, 0.674),
            (sx * 0.138, -0.046, 0.646),
        ]
        add_lofted_tube(bm_jdet, fp_pts, [0.0042, 0.0046, 0.0040], [0.0055, 0.0060, 0.0052], segs=8, samples=2, hint_up=(0, -1, 0))

    for sx in (-1.0, 1.0):
        pts2d = [(-0.036, 0.038), (0.036, 0.038), (0.032, -0.018), (0.0, -0.040), (-0.032, -0.018)]
        xform = Matrix.Translation((sx * 0.064, 0.088, 0.642)) @ Euler((0.08, 0.0, -sx * 0.28), "XYZ").to_matrix().to_4x4()
        fv = [bm_jdet.verts.new(xform @ Vector((px, 0.0045, pz))) for px, pz in pts2d]
        bv = [bm_jdet.verts.new(xform @ Vector((px, -0.0065, pz))) for px, pz in pts2d]
        bm_jdet.faces.new(fv)
        bm_jdet.faces.new(bv[::-1])
        for i in range(5):
            ni = (i + 1) % 5
            bm_jdet.faces.new((fv[i], fv[ni], bv[ni], bv[i]))
    bmesh.ops.bevel(bm_jdet, geom=list(bm_jdet.edges), offset=0.0016, segments=2, affect="EDGES", clamp_overlap=True)
    objs.append(finish_object("SM_Char_Fred_Jeans_Pockets", bm_jdet, mat, col, subdiv=0))

    # Rolled Ankle Cuffs (lowered snugly to Z=0.184..0.240 so ZERO skinny ankle gap shows!)
    bm_cuffs = bmesh.new()
    for sx in (-1.0, 1.0):
        ax = sx * 0.112
        cuff_pts = [(ax, 0.004, 0.184), (ax, 0.004, 0.212), (ax, 0.004, 0.240)]
        add_lofted_tube(bm_cuffs, cuff_pts, [0.064, 0.068, 0.063], [0.062, 0.066, 0.061], segs=24, samples=2, hint_up=(0, -1, 0))
        add_lofted_tube(bm_cuffs, [(ax, 0.004, 0.152), (ax, 0.004, 0.194)], [0.050, 0.052], segs=16, samples=2)
    objs.append(finish_object("SM_Char_Fred_Jeans_Cuffs", bm_cuffs, mat, col, subdiv=1))
    return objs


# ============================================================================
# 5. CHUNKY HIGH-TOP SNEAKERS (Exact Span 0.402m, Side Length 0.260m, Flat Z = 0.000!)
# ============================================================================
def build_sneakers(mat, col):
    objs = []
    for side, sx in (("L", 1.0), ("R", -1.0)):
        fx = sx * 0.118

        bm_sole = bmesh.new()
        n_ring = 36
        # Classic high-top rubber sole with subtle stepped foxing lip & outsole tread rim!
        z_levels = [(0.000, 1.00), (0.007, 1.025), (0.014, 1.015), (0.025, 1.032), (0.031, 1.028), (0.038, 0.99)]
        rings = []
        for z_val, r_sc in z_levels:
            ring = []
            for i in range(n_ring):
                a = 2.0 * math.pi * i / n_ring
                ly, lx = math.sin(a), math.cos(a)
                w_scale = (0.080 if ly < 0 else 0.066) * r_sc
                y_pos = -0.052 + ly * 0.132 * r_sc
                x_pos = fx + lx * w_scale
                ring.append(bm_sole.verts.new((x_pos, y_pos, z_val)))
            rings.append(ring)
        for r_i in range(len(rings) - 1):
            r0, r1 = rings[r_i], rings[r_i + 1]
            for i in range(n_ring):
                ni = (i + 1) % n_ring
                bm_sole.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
        bm_sole.faces.new(rings[0][::-1])
        bm_sole.faces.new(rings[-1])
        objs.append(finish_object(f"SM_Char_Fred_Sneaker_Sole_{side}", bm_sole, mat, col, subdiv=0))

        bm = bmesh.new()
        upper_pts = [
            (fx, 0.068, 0.072),
            (fx, 0.008, 0.086),
            (fx, -0.058, 0.076),
            (fx, -0.122, 0.060),
            (fx, -0.168, 0.048),
        ]
        add_lofted_tube(
            bm,
            upper_pts,
            [0.044, 0.050, 0.046, 0.036, 0.024],
            [0.062, 0.070, 0.076, 0.072, 0.048],
            segs=20,
            samples=3,
            hint_up=(0, 0, 1),
        )
        bmesh.ops.create_uvsphere(
            bm,
            u_segments=22,
            v_segments=14,
            radius=1.0,
            matrix=Matrix.Translation((fx, -0.122, 0.056)) @ Matrix.Diagonal((0.074, 0.064, 0.042, 1.0)),
        )
        # High-top padded sneaker collar rises cleanly up to meet rolled jeans cuff (Z=0.186!)
        add_lofted_tube(
            bm,
            [(fx, 0.010, 0.082), (fx, 0.010, 0.138), (fx, 0.008, 0.184)],
            [0.065, 0.063, 0.067],
            [0.063, 0.061, 0.065],
            segs=24,
            samples=2,
            hint_up=(0, -1, 0),
        )
        add_lofted_tube(
            bm,
            [(fx, -0.056, 0.098), (fx, -0.054, 0.154), (fx, -0.066, 0.200)],
            [0.014, 0.014, 0.012],
            [0.046, 0.050, 0.044],
            segs=12,
            samples=2,
            hint_up=(0, -1, 0),
        )
        # Crisp visible white criss-cross shoelaces climbing up the high-top instep + silver eyelets!
        for ly, lz in [(-0.096, 0.094), (-0.082, 0.114), (-0.072, 0.134), (-0.068, 0.154)]:
            add_lofted_tube(
                bm,
                [(fx - 0.045, ly + 0.004, lz - 0.006), (fx, ly - 0.012, lz + 0.002), (fx + 0.045, ly + 0.004, lz + 0.006)],
                [0.0055, 0.0065, 0.0055],
                segs=8,
                samples=2,
            )
            add_lofted_tube(
                bm,
                [(fx - 0.045, ly + 0.004, lz + 0.006), (fx, ly - 0.012, lz + 0.002), (fx + 0.045, ly + 0.004, lz - 0.006)],
                [0.0055, 0.0065, 0.0055],
                segs=8,
                samples=2,
            )
            for ex_s in (-1.0, 1.0):
                bmesh.ops.create_uvsphere(
                    bm,
                    u_segments=8,
                    v_segments=6,
                    radius=0.0062,
                    matrix=Matrix.Translation((fx + ex_s * 0.047, ly + 0.004, lz)),
                )
        bmesh.ops.create_uvsphere(
            bm,
            u_segments=14,
            v_segments=10,
            radius=1.0,
            matrix=Matrix.Translation((fx, 0.068, 0.064)) @ Matrix.Diagonal((0.052, 0.020, 0.036, 1.0)),
        )
        for v in bm.verts:
            if v.co.z < 0.025:
                v.co.z = 0.025

        objs.append(finish_object(f"SM_Char_Fred_Sneaker_Upper_{side}", bm, mat, col, subdiv=1))
    return objs


def mount_reference_plane(ref_col):
    """Mount fred_turnaround.jpg as a non-rendering REF_ Image Empty behind Fred for live Blender inspection."""
    if not os.path.exists(REF_IMAGE_PATH):
        return
    img = bpy.data.images.load(REF_IMAGE_PATH, check_existing=True)
    empty = bpy.data.objects.new("REF_Fred_Turnaround", None)
    empty.empty_display_type = "IMAGE"
    empty.data = img
    empty.empty_display_size = 3.25
    empty.use_empty_image_alpha = True
    empty.color = (1.0, 1.0, 1.0, 0.38)
    empty.location = Vector((0.0, 0.85, 0.84))
    empty.rotation_euler = Euler((math.pi * 0.5, 0.0, 0.0), "XYZ")
    empty.hide_render = True
    ref_col.objects.link(empty)


def setup_clay_studio(studio_col):
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass

    world = bpy.data.worlds.get("ClayStudioWorld") or bpy.data.worlds.new("ClayStudioWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs["Color"].default_value = (0.37, 0.39, 0.42, 1.0)
        bg.inputs["Strength"].default_value = 0.72

    def add_area(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        studio_col.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    add_area("Clay_Key", (-2.1, -3.2, 2.7), (0, 0, 0.88), 235.0, 2.0, (1.0, 0.96, 0.92))
    add_area("Clay_Fill", (2.8, -2.4, 1.6), (0, 0, 0.85), 92.0, 2.8, (0.82, 0.90, 1.0))
    add_area("Clay_Rim", (1.4, 3.2, 2.4), (0, 0, 0.92), 195.0, 1.8, (1.0, 0.94, 0.86))
    add_area("Clay_BackKey", (-1.8, 3.4, 2.0), (0, 0, 0.88), 155.0, 2.2, (0.94, 0.96, 1.0))

    bm_g = bmesh.new()
    bmesh.ops.create_cone(bm_g, cap_ends=True, segments=48, radius1=0.68, radius2=0.66, depth=0.04, matrix=Matrix.Translation((0, 0, -0.02)))
    g_mat = create_clay_material("Turntable_Base", (0.50, 0.52, 0.56), (0.34, 0.35, 0.38), roughness=0.72)
    finish_object("Studio_Pedestal", bm_g, g_mat, studio_col, subdiv=0)


def render_clay_sheets(studio_col, prefix="fred"):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new(f"{prefix}_ClayCam")
    cam_obj = bpy.data.objects.new(f"{prefix}_ClayCam", cam_data)
    studio_col.objects.link(cam_obj)
    scene.camera = cam_obj

    out_dir = os.path.join(PROJECT_DIR, "blender_assets", "renders")
    os.makedirs(out_dir, exist_ok=True)

    scene.render.resolution_x = 600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = "PNG"

    target = Vector((0.0, 0.0, 0.83))
    views = [
        ("front", Vector((0.0, -4.5, 0.83))),
        ("side", Vector((4.5, 0.0, 0.83))),
        ("back", Vector((0.0, 4.5, 0.83))),
        ("three_quarter", Vector((2.6, -3.5, 1.04))),
    ]

    pedestal = bpy.data.objects.get("Studio_Pedestal")
    temp_paths = []
    for name, loc in views:
        if pedestal:
            pedestal.hide_render = (name != "three_quarter")
        if name == "three_quarter":
            cam_data.type = "PERSP"
            cam_data.lens = 75.0
        else:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = 1.98
        cam_obj.location = loc
        cam_obj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(out_dir, f"_{prefix}_clay_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        temp_paths.append(p)
    if pedestal:
        pedestal.hide_render = False

    imgs = [bpy.data.images.load(p) for p in temp_paths]
    w, h = imgs[0].size
    strip = bpy.data.images.new(f"{prefix}_ClayTurnaround", width=w * len(imgs), height=h, alpha=False)
    out_px = [0.0] * (w * len(imgs) * h * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for row in range(h):
            src_i = row * w * 4
            dst_i = (row * (w * len(imgs)) + idx * w) * 4
            out_px[dst_i : dst_i + w * 4] = px[src_i : src_i + w * 4]
    strip.pixels.foreach_set(out_px)
    turnaround_path = os.path.join(out_dir, f"{prefix}_clay_turnaround.png")
    strip.filepath_raw = turnaround_path
    strip.file_format = "PNG"
    strip.save()

    for p in temp_paths:
        try:
            os.remove(p)
        except OSError:
            pass

    cam_data.type = "PERSP"
    cam_data.lens = 85.0
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    bust_target = Vector((0.0, -0.02, 1.22))
    bust_loc = Vector((-0.78, -1.68, 1.32))
    cam_obj.location = bust_loc
    cam_obj.rotation_euler = (bust_target - bust_loc).to_track_quat("-Z", "Y").to_euler()
    closeup_path = os.path.join(out_dir, f"{prefix}_clay_closeup.png")
    scene.render.filepath = closeup_path
    bpy.ops.render.render(write_still=True)

    return turnaround_path, closeup_path


def run(save_blend=True, do_render=True):
    hide_default_cube_if_present()
    col = get_clean_collection("Fred_White_Model")
    studio_col = get_clean_collection("Clay_Studio")
    ref_col = get_clean_collection("Studio_Refs")

    clay_mat = create_clay_material()
    all_objs = []
    all_objs.extend(build_sculpted_head(clay_mat, col))
    all_objs.extend(build_torso_and_shirt(clay_mat, col))
    all_objs.extend(build_arms_and_hands(clay_mat, col))
    all_objs.extend(build_belt_and_jeans(clay_mat, col))
    all_objs.extend(build_sneakers(clay_mat, col))

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    min_z, max_z = 1e9, -1e9
    min_x, max_x = 1e9, -1e9
    total_verts, total_faces = 0, 0
    for o in all_objs:
        ev = o.evaluated_get(deps)
        me = ev.to_mesh()
        total_verts += len(me.vertices)
        total_faces += len(me.polygons)
        for v in me.vertices:
            w = o.matrix_world @ v.co
            min_z = min(min_z, w.z)
            max_z = max(max_z, w.z)
            min_x = min(min_x, w.x)
            max_x = max(max_x, w.x)
        ev.to_mesh_clear()

    mount_reference_plane(ref_col)
    setup_clay_studio(studio_col)

    blend_path = os.path.join(PROJECT_DIR, "blender_assets", "blend", "fred_white_model.blend")
    if save_blend:
        os.makedirs(os.path.dirname(blend_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    t_path, c_path = ("", "")
    if do_render:
        t_path, c_path = render_clay_sheets(studio_col, prefix="fred")

    stats = {
        "parts": len(all_objs),
        "verts": total_verts,
        "faces": total_faces,
        "height": round(max_z - min_z, 4),
        "width": round(max_x - min_x, 4),
        "aspect_wh": round((max_x - min_x) / max(0.001, max_z - min_z), 3),
        "z_range": [round(min_z, 4), round(max_z, 4)],
        "blend": blend_path,
        "turnaround": t_path,
        "closeup": c_path,
    }
    print("FRED_CLAY_V6_STATS:", stats)
    return stats


if __name__ == "__main__":
    run()
