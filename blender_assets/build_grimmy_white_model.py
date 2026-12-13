"""
Reference-Locked Studio White Clay Model (白模 v1) for Grimmy the Reaper (死神) in Blender 5.3.
Strictly calibrated to pixel-measured orthographic landmarks from blender_assets/reference/grimmy_turnaround.jpg:
  - Hovering Silhouette Height: Z = 0.140 .. 1.940 m (body Z = 0.16..1.69 m, scythe Z = 0.14..1.94 m)
  - Sculpted Cartoon Skull + Articulated Jaw + Distinct Upper/Lower Grinning Teeth + Recessed Eye Globes
  - Deep Pointed Ogive Hood with S-Curved Trailing Tail + Scrolled Gold Relief Border Trim
  - Layered Winged Shoulder Mantle Cape (upturned shoulder tips, V-back drape, scalloped filigree trim)
  - Crossed V-Lapel Robe Torso + Twisted Double-Rope Waist Belt with Front Knot & Twin Ribbed Tassels
  - Dramatic Backward-Sweeping Pleated Tattered Cloak (jagged flame-point hem + pierced diamond tear cutouts!)
  - Wide Flared Gothic Bell Sleeves + Twin Forearm Bones + 5-Fingered Articulated Skeletal Hands (R grips scythe, L splayed)
  - Iconic Oversized Gothic Crescent Scythe (gnarled wood shaft, iron bands, soul-gem socket, crescent back-barb finial, notched beveled blade)

Supports BOTH Live Blender 5.3 MCP (Safe Mode compatible core) and Headless CLI.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
REF_IMAGE_PATH = os.path.join(PROJECT_DIR, "blender_assets", "reference", "grimmy_turnaround.jpg")


def get_clean_collection(name):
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


def remove_default_scene_objects():
    """Remove Blender startup Cube/Light/Camera so they never occlude headless or live studio renders."""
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


def remove_collection_if_present(name):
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
        bpy.data.collections.remove(col)


def create_clay_material(
    name="Studio_Clay_White",
    base_rgb=(0.79, 0.77, 0.75),
    cavity_rgb=(0.36, 0.35, 0.40),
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
    ao.inputs["Distance"].default_value = 0.14
    ramp.color_ramp.elements[0].position = 0.16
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
        bsdf.inputs["Coat Weight"].default_value = 0.05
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
        tangents.append(Vector((0.0, 0.0, 1.0)) if t.length < 1e-6 else t.normalized())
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
    segs=16,
    samples=4,
    cap_start=True,
    cap_end=True,
    hint_up=(0, -1, 0),
    twist_turns=0.0,
    rib_amp=0.0,
    rib_count=3,
    closed=False,
):
    pts = _catmull_rom(ctrl_pts, samples)
    if closed and len(pts) > 2 and (pts[0] - pts[-1]).length < 1e-4:
        pts = pts[:-1]

    def interp_r(vals, t_global):
        if len(vals) == 1:
            return vals[0]
        f = t_global * (len(vals) - 1)
        i0 = min(len(vals) - 2, int(f))
        return vals[i0] + (vals[i0 + 1] - vals[i0]) * (f - i0)

    frames = _parallel_frames(pts, Vector(hint_up))
    rings = []
    n_pts = len(pts)
    for i, (pt, (_t, n_vec, b_vec)) in enumerate(zip(pts, frames)):
        u = i / max(1, n_pts - 1)
        rn = max(0.001, interp_r(radii_n, u))
        rb = max(0.001, interp_r(radii_b if radii_b is not None else radii_n, u))
        ring = []
        tw = twist_turns * 2.0 * math.pi * u
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            rib = 1.0 + rib_amp * math.sin(rib_count * (ang + tw)) if rib_amp > 0.0 else 1.0
            pos = pt + n_vec * (math.cos(ang) * rn * rib) + b_vec * (math.sin(ang) * rb * rib)
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    n_links = len(rings) if closed else len(rings) - 1
    for i in range(n_links):
        r0, r1 = rings[i], rings[(i + 1) % len(rings)]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    if not closed and cap_start:
        c0 = bm.verts.new(pts[0])
        for s in range(segs):
            bm.faces.new((c0, rings[0][(s + 1) % segs], rings[0][s]))
    if not closed and cap_end:
        c1 = bm.verts.new(pts[-1])
        for s in range(segs):
            bm.faces.new((rings[-1][s], rings[-1][(s + 1) % segs], c1))


def add_bone_segment(bm, p0, p1, r_mid, r_end=None, segs=10):
    p0, p1 = Vector(p0), Vector(p1)
    if r_end is None:
        r_end = r_mid * 1.45
    d = p1 - p0
    if d.length < 1e-5:
        return
    p_a = p0 + d * 0.18
    p_m = p0 + d * 0.50
    p_b = p0 + d * 0.82
    add_lofted_tube(bm, [p0, p_a, p_m, p_b, p1], [r_end, r_mid * 1.05, r_mid, r_mid * 1.05, r_end], segs=segs, samples=2)
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=r_end * 1.05, matrix=Matrix.Translation(p0))
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=r_end * 1.02, matrix=Matrix.Translation(p1))


def finish_object(name, bm, mat, col, subdiv=0, remesh_voxel=0.0, smooth_iters=0, smooth_factor=0.5, solidify=0.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    if solidify > 0.0:
        sol = obj.modifiers.new("ClothThickness", "SOLIDIFY")
        sol.thickness = solidify
        sol.offset = 0.0
        sol.use_even_offset = True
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
# 1. SCULPTED STYLIZED CARTOON SKULL + TEETH + GLOW-READY EYES (Z = 1.32..1.62)
# ============================================================================
def build_skull(mat, col):
    objs = []
    # Positioned slightly forward so brow, eye socket, cheekbone & grinning jaw clearly read in Side profile!
    SC_Y = -0.078
    SC_Z = 1.498

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=76, v_segments=52, radius=1.0)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        # Bolder chunky stylized skull filling the pointed gothic hood cleanly
        rx = 0.110
        ry = 0.118
        rz = 0.112
        if nz < 0.0:
            t = min(1.0, -nz)
            rx *= 1.0 - 0.36 * (t ** 1.25)
            if ny < 0.0:
                ry *= 1.0 - 0.12 * (t ** 1.1)
            else:
                ry *= 1.0 - 0.52 * (t ** 1.15)
        x = nx * rx
        y = SC_Y + ny * ry
        z = SC_Z + nz * rz

        if ny < -0.10:
            fw = max(0.0, (-ny - 0.10) / 0.90)

            # Fierce furrowed cartoon brow ridge (dips V-shaped toward glabella between eyes!)
            brow_z = (SC_Z + 0.032) + abs(x) * 0.22 - (abs(x) ** 2) * 1.4
            brow = math.exp(-((z - brow_z) / 0.017) ** 2) * math.exp(-((abs(x) - 0.044) / 0.052) ** 2)
            y -= 0.028 * brow * fw

            # Deep sunken dramatic angled teardrop eye sockets!
            for sx in (-1.0, 1.0):
                ex = sx * 0.046
                ez = SC_Z - 0.002 + abs(x - ex) * 0.05
                d_eye = math.hypot((x - ex) / 0.038, (z - ez) / 0.033)
                if d_eye < 1.32:
                    y += 0.068 * math.exp(-(d_eye ** 2) * 1.85) * fw

            # Prominent sculpted zygomatic cheekbones flaring under eye sockets
            for sx in (-1.0, 1.0):
                d_zygo = math.hypot((x - sx * 0.086) / 0.034, (z - (SC_Z - 0.036)) / 0.024)
                if d_zygo < 1.50:
                    g = math.exp(-(d_zygo ** 2) * 1.55)
                    y -= 0.027 * g * fw
                    x += sx * 0.022 * g * fw

            # Sharp sub-malar hollow cheek indents accentuating skull cheekbones
            for sx in (-1.0, 1.0):
                d_hol = math.hypot((x - sx * 0.074) / 0.026, (z - (SC_Z - 0.072)) / 0.024)
                if d_hol < 1.35:
                    g = math.exp(-(d_hol ** 2) * 1.75)
                    x -= sx * 0.021 * g * fw
                    y += 0.020 * g * fw

            # Subtle carved gothic cranial forehead crack/suture accent above brow
            if z > SC_Z + 0.042:
                crk = math.exp(-((x - 0.018 - (z - SC_Z - 0.042) * 0.35) / 0.0045) ** 2) * math.exp(-((z - (SC_Z + 0.072)) / 0.034) ** 2)
                y += 0.0045 * crk * fw

            # Sculpted inverted-heart / gothic nasal cavity
            nz_off = z - (SC_Z - 0.048)
            nw = 0.018 * (1.0 - max(-0.4, min(0.8, nz_off / 0.028)) * 0.58)
            d_nose = math.hypot(x / max(0.008, nw), nz_off / 0.023)
            if d_nose < 1.25:
                y += 0.052 * math.exp(-(d_nose ** 2) * 2.3) * fw

            # Protruding curved maxilla gum arch smoothly seating upper teeth
            d_max = math.hypot(x / 0.056, (z - (SC_Z - 0.088)) / 0.018)
            if d_max < 1.45:
                y -= 0.020 * math.exp(-(d_max ** 2) * 1.7) * fw

        if abs(nx) > 0.65 and -0.15 < nz < 0.35:
            dt = math.hypot((ny + 0.15) / 0.40, (nz - 0.12) / 0.30)
            if dt < 1.2:
                x *= 1.0 - 0.09 * math.exp(-(dt ** 2) * 2.0)

        v.co = Vector((x, y, z))

    # Articulated Skull Mandible / Lower Jawbone (bold boxy cartoon chin at Z = 1.320..1.392!)
    jaw_pts = [
        (-0.068, SC_Y - 0.004, 1.430),
        (-0.064, SC_Y - 0.032, 1.372),
        (-0.044, SC_Y - 0.080, 1.340),
        (0.000,  SC_Y - 0.098, 1.334),
        (0.044,  SC_Y - 0.080, 1.340),
        (0.064,  SC_Y - 0.032, 1.372),
        (0.068,  SC_Y - 0.004, 1.430),
    ]
    add_lofted_tube(
        bm,
        jaw_pts,
        [0.015, 0.019, 0.021, 0.023, 0.021, 0.019, 0.015],
        [0.013, 0.016, 0.018, 0.019, 0.018, 0.016, 0.013],
        segs=14,
        samples=3,
        hint_up=(0, 0, 1),
    )

    objs.append(
        finish_object(
            "SM_Char_Grimmy_Skull",
            bm,
            mat,
            col,
            remesh_voxel=0.0021,
            smooth_iters=5,
            smooth_factor=0.45,
        )
    )

    # Distinct Sculpted Anatomical Upper & Lower Grinning Teeth Rows (8 sleek rounded teeth per arch, ZERO boxy chiclets!)
    bm_teeth = bmesh.new()
    # Recessed inner dental gum arch smoothly bridging skull maxilla & mandible
    for gz, gr in ((1.400, 0.050), (1.362, 0.048)):
        gum_pts = [(math.sin(math.radians(d)) * gr, SC_Y - 0.044 - math.cos(math.radians(d)) * (gr * 0.90), gz) for d in (-58, -30, 0, 30, 58)]
        add_lofted_tube(bm_teeth, gum_pts, [0.0085], [0.010], segs=10, samples=2)
    for row_z, h_tooth, y_push in [(1.394, 0.022, 0.003), (1.368, 0.019, 0.006)]:
        for deg in (-49, -35, -21, -7, 7, 21, 35, 49):
            a = math.radians(deg)
            tx = math.sin(a) * 0.052
            ty = SC_Y - 0.044 - math.cos(a) * 0.050 + y_push
            w_t = 0.0118 if abs(deg) < 25 else 0.0102
            bmesh.ops.create_cube(
                bm_teeth,
                size=1.0,
                matrix=Matrix.Translation((tx, ty, row_z))
                @ Euler((0.0, 0.0, a), "XYZ").to_matrix().to_4x4()
                @ Matrix.Diagonal((w_t, 0.019, h_tooth, 1.0)),
            )
    bmesh.ops.bevel(bm_teeth, geom=list(bm_teeth.edges), offset=0.0032, segments=2, affect="EDGES", clamp_overlap=True)
    objs.append(finish_object("SM_Char_Grimmy_Teeth", bm_teeth, mat, col, subdiv=1))

    # Glowing-Ready Eye Globes deep in sockets + Cervical Neck Vertebrae
    bm_eyes = bmesh.new()
    for sx in (-1.0, 1.0):
        bmesh.ops.create_uvsphere(
            bm_eyes,
            u_segments=20,
            v_segments=14,
            radius=0.023,
            matrix=Matrix.Translation((sx * 0.046, SC_Y - 0.082, SC_Z - 0.002)),
        )
    for vz in (1.32, 1.29, 1.26):
        bmesh.ops.create_cone(
            bm_eyes,
            cap_ends=True,
            segments=14,
            radius1=0.032,
            radius2=0.028,
            depth=0.026,
            matrix=Matrix.Translation((0.0, 0.002, vz)),
        )
    objs.append(finish_object("SM_Char_Grimmy_Eyes", bm_eyes, mat, col, subdiv=1))
    return objs


# ============================================================================
# 2. POINTED GOTHIC HOOD WITH S-CURVED TRAILING TAIL + SCROLLED TRIM (Z = 1.28..1.69)
# ============================================================================
def build_hood(mat, col):
    objs = []
    bm = bmesh.new()

    # Tighter, sharper gothic pointed-ogive hood!
    # Crucially, the front rim sweeps BACK along the cheeks (y_back_sweep) so the skull's face, eye & jaw
    # peek cleanly out in Side profile just like grimmy_turnaround.jpg!
    slices = [
        # (center_y, center_z, half_w, half_h, ogive_peak, cheek_flare, tilt_x)
        (-0.112, 1.466, 0.140, 0.166, 0.36, 0.18, 0.24),   # Crisp front gothic ogive opening!
        (-0.068, 1.484, 0.166, 0.188, 0.30, 0.14, 0.14),
        (0.005,  1.500, 0.178, 0.194, 0.22, 0.08, 0.02),
        (0.085,  1.512, 0.168, 0.180, 0.14, 0.04, -0.08),
        (0.155,  1.526, 0.142, 0.148, 0.08, 0.00, -0.18),
        # Iconic dramatic sweeping S-curve gothic tail!
        (0.225,  1.552, 0.102, 0.100, 0.06, 0.00, -0.26),
        (0.290,  1.556, 0.064, 0.060, 0.04, 0.00, -0.45),
        (0.350,  1.508, 0.038, 0.036, 0.02, 0.00, -0.78),
        (0.405,  1.458, 0.020, 0.020, 0.00, 0.00, -0.52),
        (0.458,  1.438, 0.006, 0.006, 0.00, 0.00, -0.15),
    ]

    segs = 40
    rings = []
    front_rim_pts = []
    for idx, (cy, cz, hw, hh, p_sharp, c_flare, tilt) in enumerate(slices):
        ring = []
        cos_t, sin_t = math.cos(tilt), math.sin(tilt)
        for s in range(segs):
            a = 2.0 * math.pi * s / segs  # a=0 TOP ogive apex, a=pi BOTTOM chin/collar
            ca, sa = math.cos(a), math.sin(a)
            # Iconic gothic pointed arch peak at top + dramatic flared triangular cheek drapes near lower jaw!
            ogive = (max(0.0, ca) ** 2.4) * p_sharp * hh
            # Narrower near forehead temples, wider flaring outward at cheek-jaw corners (ca ~ -0.35)
            cheek_bell = math.exp(-((ca + 0.35) / 0.45) ** 2) * c_flare
            w_mod = (1.0 - 0.16 * max(0.0, ca) + cheek_bell)
            if ca < -0.55 and idx < 4:
                w_mod *= 1.0 - 0.25 * ((-ca - 0.55) / 0.45)
            fold = 1.0 + ((0.052 * math.sin(a * 4.0 + idx * 0.35) + 0.024 * math.cos(a * 7.0 - idx * 0.45)) if 0 < idx < 7 else 0.0)
            lx = sa * hw * w_mod * fold
            lz = ca * hh * fold + ogive
            y = cy - lz * sin_t
            z = cz + lz * cos_t
            # Sweep the front opening rim backward along the temples/cheeks so skull profile peeks out cleanly in Side view!
            if idx == 0:
                cheek_cutback = 0.068 * (abs(sa) ** 1.35)
                y += cheek_cutback
                # Pointed gothic peak overhangs slightly forward over brow
                y -= 0.036 * (max(0.0, ca) ** 2.5)
            elif idx == 1:
                y += 0.032 * (abs(sa) ** 1.4)
            if idx in (1, 2, 3, 4) and ca < -0.35:
                z = min(z, 1.318 - 0.015 * idx)
            p = Vector((lx, y, z))
            ring.append(bm.verts.new(p))
            if idx == 0:
                front_rim_pts.append(p)
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    tip_v = bm.verts.new(Vector((0.0, 0.478, 1.434)))
    for s in range(segs):
        bm.faces.new((rings[-1][s], rings[-1][(s + 1) % segs], tip_v))

    objs.append(finish_object("SM_Char_Grimmy_Hood", bm, mat, col, subdiv=2, solidify=0.018))

    # Sleek Surface-Hugging Antique Gold Embroidered Hood Trim (ZERO thick sausage pipe or stray interior curls!)
    bm_trim = bmesh.new()
    add_lofted_tube(
        bm_trim,
        front_rim_pts + [front_rim_pts[0]],
        [0.0082, 0.0088, 0.0082, 0.0070, 0.0082, 0.0088, 0.0082],
        [0.0072, 0.0078, 0.0072, 0.0062, 0.0072, 0.0078, 0.0072],
        segs=10,
        samples=2,
        closed=True,
        hint_up=(0, -1, 0),
    )
    # Refined exterior scroll filigree hugging the OUTER cheek surface of the hood (strictly outside hood wall!)
    for sx in (-1.0, 1.0):
        idx_anchor = 13 if sx > 0 else (segs - 13)
        base_p = front_rim_pts[idx_anchor]
        curl_pts = [
            base_p + Vector((sx * 0.014, 0.004, -0.012)),
            base_p + Vector((sx * 0.026, 0.032, 0.006)),
            base_p + Vector((sx * 0.028, 0.056, 0.030)),
            base_p + Vector((sx * 0.024, 0.040, 0.048)),
        ]
        add_lofted_tube(bm_trim, curl_pts, [0.0055, 0.0068, 0.0062, 0.0042], segs=8, samples=3)
    objs.append(finish_object("SM_Char_Grimmy_Hood_Trim", bm_trim, mat, col, subdiv=1))
    return objs


# ============================================================================
# 3. LAYERED WINGED SHOULDER MANTLE CAPE + FLUSH FILIGREE TRIM (Z = 1.08..1.35)
# ============================================================================
def build_mantle(mat, col):
    objs = []
    segs_m = 48

    # Layer A (Upper Winged Collar-Cape with sharp gothic shoulder tips curving naturally over shoulders)
    bm_top = bmesh.new()
    rings_top = []
    for ri, (z_base, rx, ry_f, ry_b, wing_lift, drop_fb) in enumerate([
        (1.334, 0.142, 0.112, 0.128, 0.000, 0.000),
        (1.296, 0.208, 0.126, 0.152, 0.004, 0.028),
        (1.264, 0.272, 0.136, 0.174, 0.018, 0.056),
        (1.250, 0.318, 0.134, 0.192, 0.042, 0.078),
    ]):
        ring = []
        for s in range(segs_m):
            a = 2.0 * math.pi * s / segs_m
            sa, ca = math.sin(a), math.cos(a)
            wing = (abs(sa) ** 3.4)
            x = sa * rx * (1.0 + 0.09 * wing)
            y = -ca * (ry_f if ca > 0 else ry_b)
            # Deeper sculptural cowl draping creases radiating from collar out to gothic shoulder wingtips!
            drape = (0.014 * math.sin(a * 6.0) + 0.007 * math.cos(a * 10.0 + 0.5)) * (ri / 3.0)
            z = z_base + wing * wing_lift - (abs(ca) ** 1.45) * drop_fb + drape
            ring.append(bm_top.verts.new(Vector((x, y, z))))
        rings_top.append(ring)
    for i in range(len(rings_top) - 1):
        r0, r1 = rings_top[i], rings_top[i + 1]
        for s in range(segs_m):
            sn = (s + 1) % segs_m
            bm_top.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    objs.append(finish_object("SM_Char_Grimmy_Mantle_Upper", bm_top, mat, col, subdiv=2, solidify=0.015))

    # Layer B (Lower Scalloped Gothic Mantle Skirt — parametric helper guarantees 100% flush filigree!)
    low_levels = [
        (1.288, 0.158, 0.116, 0.136, 0.000, 0.000),
        (1.236, 0.236, 0.134, 0.172, 0.022, 0.045),
        (1.184, 0.298, 0.144, 0.208, 0.042, 0.105),
        (1.148, 0.318, 0.146, 0.228, 0.056, 0.165),
    ]

    def sample_lower_mantle(a, u_v, out_push=0.0):
        f = u_v * (len(low_levels) - 1)
        i0 = min(len(low_levels) - 2, int(f))
        t = f - i0
        z_base = low_levels[i0][0] * (1 - t) + low_levels[i0 + 1][0] * t
        rx = low_levels[i0][1] * (1 - t) + low_levels[i0 + 1][1] * t
        ry_f = low_levels[i0][2] * (1 - t) + low_levels[i0 + 1][2] * t
        ry_b = low_levels[i0][3] * (1 - t) + low_levels[i0 + 1][3] * t
        drop_b = low_levels[i0][5] * (1 - t) + low_levels[i0 + 1][5] * t
        sa, ca = math.sin(a), math.cos(a)
        back_v = max(0.0, -ca) ** 1.65
        front_split = max(0.0, ca) ** 2.0
        scallop = 0.012 * math.cos(a * 6.0) * u_v
        x = sa * (rx + out_push) * (1.0 + 0.035 * math.sin(a * 4.0) * u_v)
        y = -ca * ((ry_f if ca > 0 else ry_b) + out_push) + 0.015 * u_v
        z = z_base - back_v * drop_b + front_split * (0.044 * max(0.0, (u_v - 0.33) / 0.67)) - (1.0 - abs(ca)) * 0.036 * u_v + scallop
        return Vector((x, y, z))

    bm_low = bmesh.new()
    rings_low = []
    hem_pts = []
    for ri in range(4):
        u_v = ri / 3.0
        ring = []
        for s in range(segs_m):
            a = 2.0 * math.pi * s / segs_m
            p = sample_lower_mantle(a, u_v, 0.0)
            ring.append(bm_low.verts.new(p))
            if ri == 3:
                hem_pts.append(p)
        rings_low.append(ring)
    for i in range(len(rings_low) - 1):
        r0, r1 = rings_low[i], rings_low[i + 1]
        for s in range(segs_m):
            sn = (s + 1) % segs_m
            bm_low.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    objs.append(finish_object("SM_Char_Grimmy_Mantle_Lower", bm_low, mat, col, subdiv=2, solidify=0.015))

    # 100% Surface-Flush Refined Antique Gold Border Molding & Embossed Gothic Filigree (ZERO floating tubes or egg button!)
    bm_mtrim = bmesh.new()
    add_lofted_tube(
        bm_mtrim,
        hem_pts + [hem_pts[0]],
        [0.0072],
        [0.0072],
        segs=8,
        samples=1,
        closed=True,
        hint_up=(0, 0, 1),
    )
    # Surface-locked gothic S-wave filigree arches + curled volute accents embedded flush onto the lower mantle cloth!
    for a0_deg, a1_deg in [(22, 60), (68, 112), (120, 166), (194, 240), (248, 292), (300, 338)]:
        pts_sc = []
        for j in range(9):
            ft = j / 8.0
            ang = math.radians(a0_deg + (a1_deg - a0_deg) * ft)
            u_scroll = 0.89 - 0.13 * math.sin(ft * math.pi)
            pts_sc.append(sample_lower_mantle(ang, u_scroll, out_push=0.0040))
        add_lofted_tube(bm_mtrim, pts_sc, [0.0032, 0.0050, 0.0056, 0.0056, 0.0050, 0.0032], segs=8, samples=2)
        # Inner curled filigree flourish centered inside each gothic arch (matches grimmy_turnaround.jpg!)
        mid_a = math.radians(0.5 * (a0_deg + a1_deg))
        span_a = math.radians((a1_deg - a0_deg) * 0.28)
        vol_pts = [
            sample_lower_mantle(mid_a - span_a, 0.85, out_push=0.0038),
            sample_lower_mantle(mid_a, 0.72, out_push=0.0042),
            sample_lower_mantle(mid_a + span_a, 0.85, out_push=0.0038),
        ]
        add_lofted_tube(bm_mtrim, vol_pts, [0.0028, 0.0045, 0.0028], segs=7, samples=2)

    objs.append(finish_object("SM_Char_Grimmy_Mantle_Trim", bm_mtrim, mat, col, subdiv=1))
    return objs


# ============================================================================
# 4. TAILORED OVERLAPPING V-WRAP ROBE TORSO + SHARP TATTERED CLOAK (Z = 0.16..1.25)
# ============================================================================
def build_robe_and_cloak(mat, col):
    objs = []

    # A. Tailored Robe Torso with Clean Sculpted Overlapping Kimono/Monk V-Lapel Seam (NOT chunky X-sausages!)
    bm_torso = bmesh.new()
    segs_t = 40
    rows_t = 14
    t_grid = []
    for r in range(rows_t):
        u = r / float(rows_t - 1)  # 0 at waist (Z=0.92) -> 1 at collar (Z=1.245)
        z = 0.920 + u * 0.325
        # Subtle hourglass taper into rope belt waist
        w_prof = 0.140 + 0.032 * math.sin(u * math.pi * 0.82)
        d_prof = 0.114 + 0.020 * math.sin(u * math.pi * 0.82)
        row_v = []
        for s in range(segs_t):
            a = 2.0 * math.pi * s / segs_t  # a=0 front (-Y)
            sa, ca = math.sin(a), math.cos(a)
            x = sa * w_prof
            y = -ca * d_prof + 0.006
            # Sculpted crisp overlapping kimono wrap step on front chest (ca > 0.35)!
            # Left flap overlaps right flap along diagonal line x_seam = -0.055 + 0.135 * u
            if ca > 0.30:
                fw = (ca - 0.30) / 0.70
                x_diag1 = -0.052 + 0.128 * u   # Crisp outer overlapping diagonal monk-robe lapel fold!
                x_diag2 = 0.052 - 0.128 * u    # Secondary recessed under-lapel V-seam (upper chest)
                # Stronger sculpted kimono cloth step (+0.014m) + deep shadowed V-groove matching grimmy_turnaround.jpg!
                step = 0.014 * math.tanh((x - x_diag1) / 0.011)
                groove1 = -0.011 * math.exp(-((x - x_diag1) / 0.009) ** 2)
                groove2 = (-0.009 * math.exp(-((x - x_diag2) / 0.009) ** 2)) if (x < x_diag1 and u > 0.36) else 0.0
                drape = 0.006 * math.sin(a * 6.0) * (1.0 - u)
                y -= (step + groove1 + groove2 + drape) * fw
            row_v.append(bm_torso.verts.new(Vector((x, y, z))))
        t_grid.append(row_v)
    for r in range(rows_t - 1):
        for s in range(segs_t):
            sn = (s + 1) % segs_t
            bm_torso.faces.new((t_grid[r][s], t_grid[r][sn], t_grid[r + 1][sn], t_grid[r + 1][s]))
    # Cap top & bottom cleanly
    c_bot = bm_torso.verts.new(Vector((0.0, 0.006, 0.920)))
    c_top = bm_torso.verts.new(Vector((0.0, 0.006, 1.245)))
    for s in range(segs_t):
        sn = (s + 1) % segs_t
        bm_torso.faces.new((c_bot, t_grid[0][sn], t_grid[0][s]))
        bm_torso.faces.new((t_grid[-1][s], t_grid[-1][sn], c_top))
    objs.append(finish_object("SM_Char_Grimmy_Robe_Torso", bm_torso, mat, col, subdiv=1))

    # B. Dramatic Backward-Sweeping Pleated Tattered Cloak Skirt with RAZOR-CRISP Jagged Gothic Points (Z = 0.16..0.98!)
    bm_skirt = bmesh.new()
    segs = 96
    n_rows = 28
    # 13 crisp asymmetric flame-pointed gothic tattered tips & deep notches matching grimmy_turnaround.jpg!
    hem_teeth = [
        (0.00, 0.158),   # Sharp lowest center-front gothic point!
        (0.32, 0.305),
        (0.60, 0.210),   # Front-left sharp dagger tip
        (0.88, 0.315),
        (1.18, 0.222),   # Outer-left flame tip
        (1.48, 0.325),
        (1.80, 0.238),   # Side-left tip
        (2.16, 0.342),
        (2.54, 0.268),   # Rear-left trailing point
        (2.86, 0.375),
        (3.14, 0.325),   # Long backward-streaming razor rear streamer (sweeps to Y=+0.60m!)
        (3.42, 0.375),
        (3.74, 0.268),
        (4.12, 0.342),
        (4.48, 0.238),   # Side-right tip
        (4.80, 0.325),
        (5.10, 0.222),   # Outer-right flame tip
        (5.40, 0.315),
        (5.68, 0.210),   # Front-right sharp dagger tip
        (5.96, 0.305),
        (6.283185, 0.158),
    ]

    def sample_hem_z(ang):
        a = ang % (2.0 * math.pi)
        for k in range(len(hem_teeth) - 1):
            a0, z0 = hem_teeth[k]
            a1, z1 = hem_teeth[k + 1]
            if a0 <= a <= a1:
                t = (a - a0) / max(1e-5, a1 - a0)
                # Slightly concave V-cusp sharpening so tattered points read razor-sharp in clay!
                if z1 < z0:
                    t_s = t ** 1.25
                else:
                    t_s = 1.0 - ((1.0 - t) ** 1.25)
                return z0 + (z1 - z0) * t_s
        return 0.24

    grid = []
    for r in range(n_rows):
        v_t = r / float(n_rows - 1)
        row_verts = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            sa, ca = math.sin(a), math.cos(a)
            z_hem = sample_hem_z(a)
            z = 0.975 * (1.0 - v_t) + z_hem * v_t

            rx = 0.140 + 0.165 * (v_t ** 0.88)
            ry_front = 0.112 + 0.008 * v_t
            ry_back = 0.132 + 0.195 * (v_t ** 1.15)

            pleat = (0.028 * math.sin(a * 9.0 + 0.3) + 0.015 * math.cos(a * 5.0 - 0.4) + 0.008 * math.sin(a * 14.0)) * (v_t ** 1.05)
            x = sa * (rx + pleat)
            back_w = max(0.0, (0.35 - ca) / 1.35) ** 1.35
            wind_sweep_y = 0.308 * (v_t ** 1.85) * back_w
            front_drift_y = 0.050 * (v_t ** 1.4) * max(0.0, ca)
            y = -ca * ((ry_front if ca > 0 else ry_back) + pleat * 0.7) + wind_sweep_y + front_drift_y

            if ca < -0.55 and v_t > 0.65:
                z += 0.068 * (((v_t - 0.65) / 0.35) ** 1.4) * ((-ca - 0.55) / 0.45)

            row_verts.append(bm_skirt.verts.new(Vector((x, y, z))))
        grid.append(row_verts)

    # Crisp narrow gothic diamond battle-tear holes near lower hem (scaled for 96 segs x 28 rows!)
    tear_holes = [
        (20.5, 8,  2.4, 1.3),   # Front-left narrow diamond tear
        (21.0, 88, 2.3, 1.3),   # Front-right narrow diamond tear
        (19.8, 33, 2.5, 1.4),   # Back-left side tear
        (19.8, 63, 2.5, 1.4),   # Back-right side tear
    ]

    def is_hole(ri, si):
        for rc, sc, rh, sh in tear_holes:
            ds = min(abs(si - sc), segs - abs(si - sc))
            if abs(ri - rc) / rh + ds / sh < 1.0:
                return True
        return False

    for r in range(n_rows - 1):
        for s in range(segs):
            if is_hole(r + 0.5, s + 0.5):
                continue
            sn = (s + 1) % segs
            bm_skirt.faces.new((grid[r][s], grid[r][sn], grid[r + 1][sn], grid[r + 1][s]))

    # High-res 96x28 smooth-shaded quads + Solidify without Subsurf rounding keeps razor-crisp gothic tatters!
    objs.append(finish_object("SM_Char_Grimmy_Cloak_Skirt", bm_skirt, mat, col, subdiv=0, solidify=0.013))

    # C. Twisted Double-Strand Rope Waist Belt + Front Knot + Twin Hanging Ribbed Tassels (Z = 0.68..0.99)
    bm_rope = bmesh.new()
    for rz_off, twist_phase in ((0.976, 0.0), (0.946, 0.5)):
        belt_pts = []
        for i in range(33):
            a = 2.0 * math.pi * i / 32.0
            sa, ca = math.sin(a), math.cos(a)
            bx = sa * 0.150
            by = -ca * (0.124 if ca > 0 else 0.144) + 0.008
            bz = rz_off - 0.008 * max(0.0, ca)
            belt_pts.append((bx, by, bz))
        add_lofted_tube(
            bm_rope,
            belt_pts,
            [0.0160],
            [0.0160],
            segs=14,
            samples=1,
            cap_start=False,
            cap_end=False,
            hint_up=(0, 0, 1),
            twist_turns=11.0,
            rib_amp=0.22,
            rib_count=3,
        )

    # Sculpted Crossed Overhand Rope Knot off-center front-left (X = +0.056, Y = -0.134, Z = 0.956)
    bmesh.ops.create_uvsphere(
        bm_rope,
        u_segments=16,
        v_segments=12,
        radius=1.0,
        matrix=Matrix.Translation((0.056, -0.134, 0.956)) @ Matrix.Diagonal((0.025, 0.022, 0.028, 1.0)),
    )
    add_lofted_tube(
        bm_rope,
        [(0.032, -0.136, 0.974), (0.056, -0.156, 0.962), (0.080, -0.134, 0.942)],
        [0.012, 0.014, 0.012], segs=10, samples=2, twist_turns=2.0, rib_amp=0.18, rib_count=3,
    )
    add_lofted_tube(
        bm_rope,
        [(0.034, -0.136, 0.942), (0.056, -0.152, 0.952), (0.078, -0.134, 0.974)],
        [0.011, 0.013, 0.011], segs=10, samples=2, twist_turns=2.0, rib_amp=0.18, rib_count=3,
    )
    # Twin Hanging Twisted Rope Cords + Sculpted Multi-Strand Frayed Tassels!
    for tx_off, ty_off, z_end in ((0.044, -0.136, 0.725), (0.072, -0.132, 0.695)):
        tail_pts = [
            (tx_off, ty_off, 0.950),
            (tx_off + 0.005, ty_off - 0.006, 0.865),
            (tx_off + 0.012, ty_off - 0.004, 0.785),
            (tx_off + 0.016, ty_off + 0.002, z_end),
        ]
        add_lofted_tube(bm_rope, tail_pts, [0.012, 0.011, 0.011, 0.010], segs=12, samples=2, twist_turns=5.5, rib_amp=0.20, rib_count=3)
        # Bound tassel collar bead + 6 splayed frayed fringe cords!
        bmesh.ops.create_uvsphere(
            bm_rope, u_segments=12, v_segments=8, radius=0.0135,
            matrix=Matrix.Translation((tx_off + 0.016, ty_off + 0.002, z_end)),
        )
        for fi in range(6):
            fa = 2.0 * math.pi * fi / 6.0
            f0 = Vector((tx_off + 0.016, ty_off + 0.002, z_end - 0.004))
            f1 = f0 + Vector((math.cos(fa) * 0.014, math.sin(fa) * 0.014, -0.044))
            add_lofted_tube(bm_rope, [f0, f0.lerp(f1, 0.5), f1], [0.0055, 0.0045, 0.0025], segs=6, samples=2)
    objs.append(finish_object("SM_Char_Grimmy_RopeBelt", bm_rope, mat, col, subdiv=1))
    return objs


# ============================================================================
# 5. WIDE FLARED GOTHIC BELL SLEEVES + ARTICULATED SKELETAL HANDS
# ============================================================================
def build_sleeves_and_hands(mat, col):
    objs = []

    # ---- RIGHT ARM (-X, viewer's LEFT in Front): Reaches forward (-Y) to grip Scythe Shaft at (-0.39, -0.34, 1.04)! ----
    # ---- LEFT ARM (+X, viewer's RIGHT in Front): Hangs gracefully down-outward to splayed hand at (+0.36, 0.00, 0.80)! ----
    bm_sleeves = bmesh.new()

    def build_bell_sleeve(ctrl_pts, r_top_list, r_bot_list, segs=24):
        pts = _catmull_rom(ctrl_pts, 4)
        frames = _parallel_frames(pts, Vector((0.0, 0.0, 1.0)))
        n_pts = len(pts)

        def interp(vals, u):
            f = u * (len(vals) - 1)
            i0 = min(len(vals) - 2, int(f))
            return vals[i0] + (vals[i0 + 1] - vals[i0]) * (f - i0)

        rings = []
        for i, (pt, (_t, n_v, b_v)) in enumerate(zip(pts, frames)):
            u = i / max(1, n_pts - 1)
            r_up = interp(r_top_list, u)
            r_dn = interp(r_bot_list, u)
            r_lat = 0.55 * r_up + 0.45 * min(r_up * 1.4, r_dn)
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ca, sa = math.cos(a), math.sin(a)
                # Asymmetric hanging gothic bell-sleeve drape: tight on top, dramatic drooping cloth curtain underneath!
                r_vert = r_up if ca >= 0 else r_dn
                pleat = 1.0 + (0.085 * math.sin(a * 5.0) + 0.035 * math.cos(a * 8.0 + 0.6)) * (u ** 1.15)
                # Extra downward droop vector in world -Z on bottom of bell cuff
                droop_z = -0.055 * (u ** 2.0) * max(0.0, -ca)
                pos = pt + n_v * (ca * r_vert * pleat) + b_v * (sa * r_lat * pleat) + Vector((0, 0, droop_z))
                ring.append(bm_sleeves.verts.new(pos))
            rings.append(ring)
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                bm_sleeves.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    # Right gothic bell sleeve (-X -> reaching forward toward scythe grip!)
    r_sleeve_pts = [
        (-0.145, 0.015, 1.185),
        (-0.225, -0.018, 1.085),
        (-0.275, -0.095, 1.015),
        (-0.320, -0.205, 1.032),
    ]
    build_bell_sleeve(
        r_sleeve_pts,
        [0.068, 0.064, 0.066, 0.072],
        [0.074, 0.092, 0.148, 0.215],
    )

    # Left gothic bell sleeve (+X -> sleeker tailored outward-down flare matching grimmy_turnaround.jpg!)
    l_sleeve_pts = [
        (0.145, 0.015, 1.185),
        (0.218, 0.020, 1.095),
        (0.276, 0.015, 0.985),
        (0.332, 0.006, 0.865),
    ]
    build_bell_sleeve(
        l_sleeve_pts,
        [0.066, 0.064, 0.068, 0.076],
        [0.072, 0.082, 0.112, 0.146],
    )
    objs.append(finish_object("SM_Char_Grimmy_Sleeves", bm_sleeves, mat, col, subdiv=2, solidify=0.014))

    # ---- ARTICULATED BONY SKELETAL FOREARMS & 5-FINGERED HANDS ----
    bm_bones = bmesh.new()

    # 1. RIGHT SKELETAL FOREARM & GRIPPING HAND (-X, wrapped cleanly around scythe shaft at X=-0.395, Y=-0.340, Z=1.045!)
    grip_c = Vector((-0.395, -0.340, 1.045))
    r_wrist = Vector((-0.352, -0.275, 1.040))
    # Twin forearm bones (radius & ulna) emerging from deep inside right bell sleeve
    add_bone_segment(bm_bones, (-0.270, -0.100, 1.020), r_wrist + Vector((0.0, 0.0, 0.012)), 0.0095, 0.014)
    add_bone_segment(bm_bones, (-0.270, -0.105, 0.996), r_wrist + Vector((0.0, 0.0, -0.012)), 0.0090, 0.013)
    # Carpal wrist bones cluster
    for dz_c in (-0.012, 0.000, 0.012):
        bmesh.ops.create_uvsphere(bm_bones, u_segments=10, v_segments=7, radius=0.013, matrix=Matrix.Translation(r_wrist + Vector((-0.010, -0.012, dz_c))))
    # 4 bony fingers wrapping cleanly around the circular scythe shaft (shaft radius ~0.025m!)
    shaft_r = 0.032
    for f_idx, dz_f in enumerate((0.028, 0.010, -0.008, -0.026)):
        k0 = r_wrist + Vector((-0.016, -0.018, dz_f * 0.65))
        # Metacarpal to knuckle on inner/back side of shaft
        k1 = grip_c + Vector((0.024, 0.024, dz_f))
        # Proximal phalanx curving around front-outer side of shaft
        k2 = grip_c + Vector((-0.024, 0.018, dz_f))
        # Middle phalanx across front of shaft (-Y!)
        k3 = grip_c + Vector((-0.024, -0.024, dz_f))
        # Distal fingertip curled firmly inward onto shaft front
        k4 = grip_c + Vector((0.016, -0.028, dz_f))
        add_bone_segment(bm_bones, k0, k1, 0.0065, 0.0095)
        add_bone_segment(bm_bones, k1, k2, 0.0068, 0.0092)
        add_bone_segment(bm_bones, k2, k3, 0.0062, 0.0085)
        add_bone_segment(bm_bones, k3, k4, 0.0052, 0.0072)
    # Opposable bony thumb bracing across upper-front of shaft!
    th0 = r_wrist + Vector((-0.012, -0.024, 0.020))
    th1 = grip_c + Vector((0.022, -0.024, 0.038))
    th2 = grip_c + Vector((-0.012, -0.034, 0.036))
    add_bone_segment(bm_bones, th0, th1, 0.0075, 0.0105)
    add_bone_segment(bm_bones, th1, th2, 0.0065, 0.0088)

    # 2. LEFT SKELETAL FOREARM & SPLAYED SPOOKY HAND (+X, hanging gracefully out of left sleeve!)
    l_wrist = Vector((0.352, 0.004, 0.835))
    add_bone_segment(bm_bones, (0.275, 0.014, 0.990), l_wrist + Vector((-0.010, -0.005, 0.0)), 0.0095, 0.014)
    add_bone_segment(bm_bones, (0.295, 0.016, 0.985), l_wrist + Vector((0.010, 0.005, 0.0)), 0.0090, 0.013)
    for dy_c in (-0.014, 0.000, 0.014):
        bmesh.ops.create_uvsphere(bm_bones, u_segments=10, v_segments=7, radius=0.013, matrix=Matrix.Translation(l_wrist + Vector((0.006, dy_c, -0.012))))
    # 4 splayed bony fingers curving subtly inward-downward (Z = 0.64 .. 0.81, X up to +0.415!)
    for dy_f, dx_sp, flen in [(-0.026, 0.022, 0.115), (-0.009, 0.030, 0.128), (0.009, 0.026, 0.120), (0.026, 0.016, 0.098)]:
        m0 = l_wrist + Vector((0.008, dy_f * 0.6, -0.016))
        m1 = l_wrist + Vector((0.026 + dx_sp * 0.5, dy_f * 1.15, -0.068))
        p1 = m1 + Vector((dx_sp * 0.65, dy_f * 0.35, -flen * 0.36))
        p2 = p1 + Vector((dx_sp * 0.25, dy_f * 0.15, -flen * 0.34))
        p3 = p2 + Vector((-0.012, dy_f * 0.05, -flen * 0.28))
        add_bone_segment(bm_bones, m0, m1, 0.0060, 0.0090)
        add_bone_segment(bm_bones, m1, p1, 0.0060, 0.0086)
        add_bone_segment(bm_bones, p1, p2, 0.0052, 0.0076)
        add_bone_segment(bm_bones, p2, p3, 0.0044, 0.0062)
    # Left skeletal thumb splayed slightly inward-forward (-X / -Y)
    lt0 = l_wrist + Vector((-0.004, -0.022, -0.024))
    lt1 = l_wrist + Vector((-0.024, -0.044, -0.068))
    lt2 = l_wrist + Vector((-0.034, -0.052, -0.106))
    add_bone_segment(bm_bones, lt0, lt1, 0.0070, 0.0098)
    add_bone_segment(bm_bones, lt1, lt2, 0.0058, 0.0080)

    objs.append(finish_object("SM_Char_Grimmy_SkeletonHands", bm_bones, mat, col, subdiv=1))
    return objs


# ============================================================================
# 6. ICONIC GOTHIC CRESCENT SCYTHE + SOUL-GEM SOCKET + NOTCHED BLADE (Z = 0.14..1.94)
# ============================================================================
def build_scythe(mat, col):
    objs = []

    # A. Gnarled Sinuous Wooden Shaft + Iron Collar Bands + Small Bark Knots
    bm_shaft = bmesh.new()
    shaft_pts = [
        (-0.355, -0.220, 0.140),   # Tapered wooden butt hovering cleanly at Z=0.14m!
        (-0.368, -0.242, 0.420),
        (-0.398, -0.280, 0.720),
        (-0.395, -0.340, 1.045),   # Exact right skeletal hand grip center!
        (-0.422, -0.335, 1.320),
        (-0.452, -0.348, 1.540),
        (-0.480, -0.360, 1.725),   # Connects straight into soul-gem socket!
    ]
    add_lofted_tube(
        bm_shaft,
        shaft_pts,
        [0.016, 0.024, 0.023, 0.024, 0.025, 0.027, 0.030],
        [0.015, 0.022, 0.022, 0.023, 0.024, 0.026, 0.029],
        segs=16,
        samples=4,
        hint_up=(0, -1, 0),
        twist_turns=1.6,
        rib_amp=0.06,
        rib_count=5,
    )
    # 2 small gnarled bark stubs along shaft (matching Front & Back of grimmy_turnaround.jpg!)
    add_lofted_tube(bm_shaft, [(-0.386, -0.264, 0.600), (-0.418, -0.262, 0.635)], [0.015, 0.005], segs=8, samples=2)
    add_lofted_tube(bm_shaft, [(-0.436, -0.342, 1.440), (-0.402, -0.340, 1.472)], [0.014, 0.005], segs=8, samples=2)

    # Riveted Forged-Iron Collar Bands on Shaft (Z=1.18m & Z=1.63m)
    for bz, bx, by, r_band in [(1.185, -0.409, -0.338, 0.031), (1.635, -0.466, -0.354, 0.035)]:
        add_lofted_tube(
            bm_shaft,
            [(bx, by, bz - 0.020), (bx, by, bz), (bx, by, bz + 0.020)],
            [r_band, r_band * 1.08, r_band],
            segs=16,
            samples=2,
            hint_up=(0, -1, 0),
        )
        for deg in range(0, 360, 60):
            a = math.radians(deg)
            bmesh.ops.create_uvsphere(
                bm_shaft,
                u_segments=8,
                v_segments=6,
                radius=0.0055,
                matrix=Matrix.Translation((bx + math.cos(a) * (r_band + 0.003), by + math.sin(a) * (r_band + 0.003), bz)),
            )
    objs.append(finish_object("SM_Char_Grimmy_Scythe_Shaft", bm_shaft, mat, col, subdiv=1))

    # B. Ornate Socket Housing + Glowing-Ready Soul-Gem Orb + Crescent Back-Barb Finial
    gem_c = Vector((-0.480, -0.360, 1.745))
    bm_head = bmesh.new()

    # Thick toroidal forged socket housing framing the soul gem (faces -Y / +Y so gem shows Front & Back!)
    tor_pts = []
    for i in range(25):
        a = 2.0 * math.pi * i / 24.0
        tor_pts.append(gem_c + Vector((math.cos(a) * 0.056, 0.0, math.sin(a) * 0.056)))
    add_lofted_tube(bm_head, tor_pts, [0.024], [0.020], segs=12, samples=1, cap_start=False, cap_end=False, hint_up=(0, -1, 0))

    # Recessed metallic collar cradle & spikes at top/bottom of socket
    bmesh.ops.create_cone(
        bm_head,
        cap_ends=True,
        segments=16,
        radius1=0.038,
        radius2=0.048,
        depth=0.046,
        matrix=Matrix.Translation(gem_c + Vector((0.0, 0.0, -0.070))),
    )
    # Iconic Sleek Curved Crescent Back-Barb Finial hooking gracefully around outer (-X) side of socket!
    barb_spine = [
        gem_c + Vector((-0.072, 0.000, 0.105)),   # Sharp upper inward-curling hook tip!
        gem_c + Vector((-0.142, 0.000, 0.042)),
        gem_c + Vector((-0.150, 0.000, -0.032)),
        gem_c + Vector((-0.106, 0.000, -0.142)),  # Sharp lower sweeping crescent barb tip!
    ]
    barb_inner = [
        gem_c + Vector((-0.072, 0.000, 0.105)),
        gem_c + Vector((-0.088, 0.000, 0.035)),
        gem_c + Vector((-0.072, 0.000, -0.026)),
        gem_c + Vector((-0.106, 0.000, -0.142)),
    ]
    bs_pts = _catmull_rom(barb_spine, 6)
    bi_pts = _catmull_rom(barb_inner, 6)
    b_rings = []
    for idx_b, (po, pi) in enumerate(zip(bs_pts, bi_pts)):
        u = idx_b / max(1, len(bs_pts) - 1)
        th = 0.013 * math.sin(u * math.pi)
        pm = po.lerp(pi, 0.45)
        ring = [
            bm_head.verts.new(po),
            bm_head.verts.new(pm + Vector((0, -th, 0))),
            bm_head.verts.new(pi),
            bm_head.verts.new(pm + Vector((0, th, 0))),
        ]
        b_rings.append(ring)
    for i in range(len(b_rings) - 1):
        r0, r1 = b_rings[i], b_rings[i + 1]
        for s in range(4):
            sn = (s + 1) % 4
            bm_head.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    # Strut connecting crescent barb cleanly into outer socket ring
    add_lofted_tube(bm_head, [gem_c + Vector((-0.050, 0, 0.002)), gem_c + Vector((-0.115, 0, 0.002))], [0.014, 0.012], [0.018, 0.015], segs=10, samples=2)

    # 4 Gothic Forged-Iron Claw Prongs cradling the glowing Soul Gem crystal (front & back!)
    for sy_p in (-1.0, 1.0):
        for deg_p in (45, 135, 225, 315):
            ap = math.radians(deg_p)
            p_base = gem_c + Vector((math.cos(ap) * 0.056, sy_p * 0.014, math.sin(ap) * 0.056))
            p_mid = gem_c + Vector((math.cos(ap) * 0.044, sy_p * 0.036, math.sin(ap) * 0.044))
            p_tip = gem_c + Vector((math.cos(ap) * 0.028, sy_p * 0.043, math.sin(ap) * 0.028))
            add_lofted_tube(bm_head, [p_base, p_mid, p_tip], [0.008, 0.006, 0.0025], segs=8, samples=2)

    objs.append(finish_object("SM_Char_Grimmy_Scythe_Socket", bm_head, mat, col, subdiv=1))

    # Soul-Gem Sphere (separate object so PBR pass can give it glowing purple crystal shader!)
    bm_gem = bmesh.new()
    bmesh.ops.create_uvsphere(bm_gem, u_segments=28, v_segments=20, radius=0.044, matrix=Matrix.Translation(gem_c))
    objs.append(finish_object("SM_Char_Grimmy_SoulGem", bm_gem, mat, col, subdiv=1))

    # C. Sweeping Beveled Gothic Crescent Blade with Raised Spine Rib & 2 Battle Notches!
    # Sweeps gracefully from socket (-0.44, -0.36, 1.76) -> apex (-0.14, -0.33, 1.94) -> razor tip (+0.30, -0.25, 1.67)!
    bm_blade = bmesh.new()
    outer_ctrl = [
        (-0.440, -0.360, 1.785),
        (-0.345, -0.352, 1.885),
        (-0.180, -0.335, 1.936),   # Highest blade spine peak Z = 1.94m!
        (0.015,  -0.305, 1.912),
        (0.185,  -0.275, 1.815),
        (0.308,  -0.250, 1.668),   # Razor sweeping crescent tip!
    ]
    inner_ctrl = [
        (-0.435, -0.360, 1.700),
        (-0.315, -0.352, 1.788),
        (-0.140, -0.335, 1.838),
        (0.035,  -0.305, 1.834),
        (0.180,  -0.275, 1.772),
        (0.308,  -0.250, 1.668),
    ]
    o_pts = _catmull_rom(outer_ctrl, 8)
    i_pts = _catmull_rom(inner_ctrl, 8)
    n_b = len(o_pts)

    # Carve 2 crisp battle notches into the upper outer spine (at u ~ 0.30 and u ~ 0.62, matching grimmy_turnaround.jpg!)
    blade_rings = []
    for k in range(n_b):
        u = k / max(1, n_b - 1)
        po = o_pts[k].copy()
        pi = i_pts[k].copy()
        span_v = pi - po
        # Battle notches along upper dorsal edge
        notch = 0.0
        for nu, nw, nd in ((0.28, 0.028, 0.022), (0.62, 0.025, 0.018)):
            dist = abs(u - nu)
            if dist < nw:
                notch = max(notch, nd * (1.0 - dist / nw))
        if notch > 0.0 and span_v.length > 1e-4:
            po += span_v.normalized() * notch

        # Blade cross-section: thick flat-beveled dorsal spine -> raised central fuller ridge -> razor sharp lower cutting edge!
        taper = max(0.04, (1.0 - u) ** 0.72)
        th_spine = 0.014 * taper
        th_ridge = 0.019 * taper
        p_ridge = po.lerp(pi, 0.28)
        p_bevel = po.lerp(pi, 0.72)
        th_bevel = 0.008 * taper
        # Normal perpendicular to blade surface (mainly Y, gently tilted with blade sweep)
        ny = Vector((0.0, 1.0, 0.0))

        # 6-vertex diamond-fuller airfoil ring around blade cross-section
        if k == n_b - 1:
            # Converge cleanly to single sharp tip vertex
            tip_v = bm_blade.verts.new(po)
            blade_rings.append([tip_v] * 6)
        else:
            ring = [
                bm_blade.verts.new(po + ny * th_spine * 0.45),
                bm_blade.verts.new(p_ridge + ny * th_ridge),
                bm_blade.verts.new(p_bevel + ny * th_bevel),
                bm_blade.verts.new(pi),
                bm_blade.verts.new(p_bevel - ny * th_bevel),
                bm_blade.verts.new(p_ridge - ny * th_ridge),
            ]
            blade_rings.append(ring)

    for k in range(n_b - 2):
        r0, r1 = blade_rings[k], blade_rings[k + 1]
        for s in range(6):
            sn = (s + 1) % 6
            bm_blade.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    # Connect penultimate ring to sharp tip vertex as crisp triangles
    r_last = blade_rings[-2]
    tip_v = blade_rings[-1][0]
    for s in range(6):
        sn = (s + 1) % 6
        bm_blade.faces.new((r_last[s], r_last[sn], tip_v))
    # Cap root end tucked inside socket
    bm_blade.faces.new(blade_rings[0][::-1])

    objs.append(finish_object("SM_Char_Grimmy_Scythe_Blade", bm_blade, mat, col, subdiv=0))
    return objs


def mount_reference_plane(ref_col):
    if not os.path.exists(REF_IMAGE_PATH):
        return
    img = bpy.data.images.load(REF_IMAGE_PATH, check_existing=True)
    empty = bpy.data.objects.new("REF_Grimmy_Turnaround", None)
    empty.empty_display_type = "IMAGE"
    empty.data = img
    empty.empty_display_size = 3.85
    empty.use_empty_image_alpha = True
    empty.color = (1.0, 1.0, 1.0, 0.38)
    empty.location = Vector((0.0, 1.15, 1.04))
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

    add_area("Clay_Key", (-2.4, -3.5, 2.9), (0, 0, 1.05), 255.0, 2.2, (1.0, 0.96, 0.92))
    add_area("Clay_Fill", (3.0, -2.5, 1.8), (0, 0, 1.00), 96.0, 2.8, (0.82, 0.90, 1.0))
    add_area("Clay_Rim", (1.6, 3.4, 2.5), (0, 0, 1.10), 210.0, 1.9, (1.0, 0.94, 0.86))
    add_area("Clay_BackKey", (-2.0, 3.6, 2.1), (0, 0, 1.05), 165.0, 2.2, (0.94, 0.96, 1.0))

    bm_g = bmesh.new()
    bmesh.ops.create_cone(bm_g, cap_ends=True, segments=48, radius1=0.76, radius2=0.74, depth=0.04, matrix=Matrix.Translation((0, 0, -0.02)))
    g_mat = create_clay_material("Turntable_Base", (0.50, 0.52, 0.56), (0.34, 0.35, 0.38), roughness=0.72)
    finish_object("Studio_Pedestal", bm_g, g_mat, studio_col, subdiv=0)


def render_clay_sheets(studio_col, prefix="grimmy"):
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

    target = Vector((-0.05, 0.05, 1.02))
    views = [
        ("front", Vector((-0.05, -5.0, 1.02))),
        ("side", Vector((5.0, 0.05, 1.02))),
        ("back", Vector((-0.05, 5.0, 1.02))),
        ("three_quarter", Vector((2.8, -3.9, 1.24))),
    ]
    pedestal = bpy.data.objects.get("Studio_Pedestal")
    temp_paths = []
    for name, loc in views:
        if pedestal:
            pedestal.hide_render = (name != "three_quarter")
        if name == "three_quarter":
            cam_data.type = "PERSP"
            cam_data.lens = 72.0
        else:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = 2.24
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
    cam_data.lens = 82.0
    scene.render.resolution_x = 960
    scene.render.resolution_y = 960
    bust_target = Vector((-0.10, -0.08, 1.44))
    bust_loc = Vector((0.86, -1.92, 1.54))
    cam_obj.location = bust_loc
    cam_obj.rotation_euler = (bust_target - bust_loc).to_track_quat("-Z", "Y").to_euler()
    closeup_path = os.path.join(out_dir, f"{prefix}_clay_closeup.png")
    scene.render.filepath = closeup_path
    bpy.ops.render.render(write_still=True)
    return turnaround_path, closeup_path


def run(save_blend=True, do_render=True):
    remove_default_scene_objects()
    remove_collection_if_present("Fred_White_Model")
    col = get_clean_collection("Grimmy_White_Model")
    studio_col = get_clean_collection("Clay_Studio")
    ref_col = get_clean_collection("Studio_Refs")

    clay_mat = create_clay_material()
    all_objs = []
    all_objs.extend(build_skull(clay_mat, col))
    all_objs.extend(build_hood(clay_mat, col))
    all_objs.extend(build_mantle(clay_mat, col))
    all_objs.extend(build_robe_and_cloak(clay_mat, col))
    all_objs.extend(build_sleeves_and_hands(clay_mat, col))
    all_objs.extend(build_scythe(clay_mat, col))

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    min_z, max_z, min_x, max_x = 1e9, -1e9, 1e9, -1e9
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

    blend_path = os.path.join(PROJECT_DIR, "blender_assets", "blend", "grimmy_white_model.blend")
    if save_blend:
        os.makedirs(os.path.dirname(blend_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    t_path, c_path = ("", "")
    if do_render:
        t_path, c_path = render_clay_sheets(studio_col, prefix="grimmy")

    stats = {
        "parts": len(all_objs),
        "verts": total_verts,
        "faces": total_faces,
        "height": round(max_z - min_z, 4),
        "width": round(max_x - min_x, 4),
        "z_range": [round(min_z, 4), round(max_z, 4)],
        "blend": blend_path,
        "turnaround": t_path,
        "closeup": c_path,
    }
    print("GRIMMY_CLAY_V3_STATS:", stats)
    return stats


if __name__ == "__main__":
    run()
