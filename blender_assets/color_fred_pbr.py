"""
Pixar/Nintendo Stylized PBR Shading & Lookdev Pipeline for Running Fred (费雷德) in Blender 5.3.
Loads the approved v7 white clay model (fred_white_model.blend), assigns precision multi-material
connected-component / anatomical PBR materials + custom 1024px textures (face freckles/blush,
radial emerald iris, woven denim twill, cotton weave, hair ginger gradient), renders 4-view
turnaround + closeup, and saves blender_assets/blend/fred_textured.blend.

Material naming preserves game compatibility (Fred_Shirt_Polo, Fred_Jeans_Denim) for future GLB export!
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
WHITE_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_white_model.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_textured.blend")
OUT_DIR = os.path.join(SCRIPT_DIR, "renders")


def srgb_to_lin(rgb):
    return tuple((c / 255.0) ** 2.2 for c in rgb)


def load_tex(filename, colorspace="sRGB"):
    path = os.path.join(TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except TypeError:
        pass
    img.pack()
    return img


def make_pbr_mat(
    name,
    base_srgb=(220, 220, 220),
    cavity_srgb=None,
    roughness=0.5,
    metallic=0.0,
    coat=0.0,
    subsurface=0.0,
    sheen=0.0,
    albedo_tex=None,
    bump_tex=None,
    bump_strength=0.14,
    uv_scale=1.0,
    ao_dist=0.09,
):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    base_lin = (*srgb_to_lin(base_srgb), 1.0)

    uv_node = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale, uv_scale, uv_scale)
    nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    color_out = None
    if albedo_tex:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_tex(albedo_tex, "sRGB")
        nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
        color_out = tex.outputs["Color"]

    if cavity_srgb is not None:
        cav_lin = (*srgb_to_lin(cavity_srgb), 1.0)
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 16
        ao.inputs["Distance"].default_value = ao_dist
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.20
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.85
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.inputs["A"].default_value = cav_lin
        if color_out:
            nt.links.new(color_out, mix.inputs["B"])
        else:
            mix.inputs["B"].default_value = base_lin
        nt.links.new(ao.outputs["AO"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], mix.inputs["Factor"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    elif color_out:
        nt.links.new(color_out, bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = base_lin

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if "Coat Roughness" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    if "Subsurface Weight" in bsdf.inputs and subsurface > 0.0:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.015
        if "Subsurface Radius" in bsdf.inputs:
            bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.38, 0.22)
    if "Sheen Weight" in bsdf.inputs and sheen > 0.0:
        bsdf.inputs["Sheen Weight"].default_value = sheen

    if bump_tex:
        btex = nt.nodes.new("ShaderNodeTexImage")
        btex.image = load_tex(bump_tex, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], btex.inputs["Vector"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.004
        nt.links.new(btex.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = base_lin
    return mat


def make_hair_gradient_mat(name="Fred_Hair_Ginger"):
    """Rich stylized Pixar ginger-orange hair with subtle root-to-tip warmth & AO crease depth."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    # Deep rich saturated Pixar ginger-orange hair (Generated-space Z-gradient so color NEVER shifts during Jump/Flip!)
    tc_grad = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    map_r = nt.nodes.new("ShaderNodeMapRange")
    map_r.clamp = True
    map_r.inputs["From Min"].default_value = 0.05
    map_r.inputs["From Max"].default_value = 0.96
    map_r.inputs["To Min"].default_value = 0.0
    map_r.inputs["To Max"].default_value = 1.0

    grad = nt.nodes.new("ShaderNodeValToRGB")
    grad.color_ramp.elements[0].position = 0.0
    grad.color_ramp.elements[0].color = (*srgb_to_lin((148, 52, 10)), 1.0)   # Rich warm auburn root
    grad.color_ramp.elements[1].position = 1.0
    grad.color_ramp.elements[1].color = (*srgb_to_lin((232, 118, 30)), 1.0)  # Warm golden-orange tip (ZERO white!)
    e1 = grad.color_ramp.elements.new(0.55)
    e1.color = (*srgb_to_lin((212, 92, 18)), 1.0)                            # Deep vibrant carrot-ginger

    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.09
    ao_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].position = 0.16
    ao_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ao_ramp.color_ramp.elements[1].position = 0.85
    ao_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = (*srgb_to_lin((102, 34, 6)), 1.0)

    nt.links.new(tc_grad.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], map_r.inputs["Value"])
    nt.links.new(map_r.outputs["Result"], grad.inputs["Fac"])
    nt.links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])
    nt.links.new(ao_ramp.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(grad.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.66
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.30

    # Fine vertical procedural hair-fiber micro-bump so sculpted locks feel tactile & matte-satin (ZERO candy shine!)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (18.0, 18.0, 3.2)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.55
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.0025
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (*srgb_to_lin((212, 92, 18)), 1.0)
    return mat


def box_project_uv(mesh, scale=2.2):
    """Fast deterministic triplanar-style box UV unwrap directly on bmesh (glTF safe!)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            elif ay >= ax and ay >= az:
                u, v = co.x * scale, co.z * scale
            else:
                u, v = co.x * scale, co.y * scale
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh)
    bm.free()


def get_face_components(bm):
    """Split bmesh faces into connected islands (returns list of (faces_list, center, size_vec))."""
    visited = set()
    comps = []
    for f in bm.faces:
        if f in visited:
            continue
        stack = [f]
        comp = []
        visited.add(f)
        while stack:
            cur = stack.pop()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf not in visited:
                        visited.add(nf)
                        stack.append(nf)
        xs, ys, zs = [], [], []
        for cf in comp:
            for v in cf.verts:
                xs.append(v.co.x)
                ys.append(v.co.y)
                zs.append(v.co.z)
        c = Vector(((min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5))
        sz = Vector((max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)))
        comps.append((comp, c, sz))
    return comps


def set_single_mat(obj, mat, uv_scale=2.2):
    if not obj or obj.type != "MESH":
        return
    box_project_uv(obj.data, uv_scale)
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def apply_fred_materials():
    # --- Create complete Pixar PBR material suite for Fred ---
    m_face = make_pbr_mat(
        "Fred_Skin_Face",
        base_srgb=(231, 169, 139),
        cavity_srgb=(168, 96, 74),
        roughness=0.52,
        subsurface=0.30,
        albedo_tex="fred_face_skin.png",
        ao_dist=0.07,
    )
    m_skin = make_pbr_mat(
        "Fred_Skin_Warm",
        base_srgb=(231, 169, 139),
        cavity_srgb=(176, 106, 84),
        roughness=0.52,
        subsurface=0.28,
        ao_dist=0.08,
    )
    m_lash = make_pbr_mat(
        "Fred_Eyelash_Dark",
        base_srgb=(44, 24, 16),
        cavity_srgb=(20, 10, 8),
        roughness=0.52,
        ao_dist=0.03,
    )
    m_mouth = make_pbr_mat(
        "Fred_Mouth_Interior",
        base_srgb=(54, 14, 18),
        roughness=0.65,
    )
    m_tongue = make_pbr_mat(
        "Fred_Tongue_Rose",
        base_srgb=(182, 76, 82),
        cavity_srgb=(104, 34, 42),
        roughness=0.38,
        subsurface=0.25,
        coat=0.22,
        ao_dist=0.04,
    )
    m_foxing = make_pbr_mat(
        "Fred_Sneaker_FoxingStripe",
        base_srgb=(52, 54, 62),
        roughness=0.45,
    )
    m_teeth = make_pbr_mat(
        "Fred_Teeth_White",
        base_srgb=(245, 243, 236),
        roughness=0.20,
        coat=0.45,
    )
    m_sclera = make_pbr_mat(
        "Fred_Eye_Sclera",
        base_srgb=(246, 246, 244),
        cavity_srgb=(202, 206, 214),
        roughness=0.10,
        coat=0.95,
        ao_dist=0.04,
    )
    m_iris = make_pbr_mat(
        "Fred_Eye_Iris_Green",
        base_srgb=(56, 168, 72),
        roughness=0.06,
        coat=1.0,
        albedo_tex="fred_iris_emerald.png",
    )
    m_hair = make_hair_gradient_mat("Fred_Hair_Ginger")
    m_brows = make_pbr_mat(
        "Fred_Brows_Ginger",
        base_srgb=(194, 78, 16),
        cavity_srgb=(112, 38, 8),
        roughness=0.56,
        ao_dist=0.05,
    )
    m_ba_tan = make_pbr_mat(
        "Fred_Bandaid_Tan",
        base_srgb=(218, 178, 132),
        cavity_srgb=(162, 126, 86),
        roughness=0.68,
        bump_tex="cloth_weave_bump.png",
        bump_strength=0.10,
        uv_scale=8.0,
    )
    m_ba_pad = make_pbr_mat(
        "Fred_Bandaid_Pad",
        base_srgb=(234, 212, 180),
        roughness=0.72,
    )
    # Preserves 'Fred_Shirt' substring for src/player/fredAvatar.ts skin tinting!
    m_polo = make_pbr_mat(
        "Fred_Shirt_Polo",
        base_srgb=(236, 240, 246),
        cavity_srgb=(188, 196, 210),
        roughness=0.72,
        sheen=0.22,
        bump_tex="cloth_weave_bump.png",
        bump_strength=0.07,
        uv_scale=6.0,
        ao_dist=0.10,
    )
    m_btn = make_pbr_mat(
        "Fred_Shirt_Button",
        base_srgb=(244, 246, 250),
        roughness=0.28,
        coat=0.35,
    )
    m_recycle = make_pbr_mat(
        "Fred_Recycle_Green",
        base_srgb=(72, 174, 52),
        cavity_srgb=(36, 102, 26),
        roughness=0.46,
        ao_dist=0.04,
    )
    m_leather = make_pbr_mat(
        "Fred_Belt_Leather",
        base_srgb=(92, 56, 30),
        cavity_srgb=(46, 26, 12),
        roughness=0.40,
        coat=0.15,
        ao_dist=0.06,
    )
    m_brass = make_pbr_mat(
        "Fred_Belt_Brass",
        base_srgb=(220, 170, 58),
        cavity_srgb=(132, 92, 24),
        roughness=0.26,
        metallic=0.90,
        ao_dist=0.05,
    )
    # Preserves 'Fred_Jeans' substring for src/player/fredAvatar.ts skin tinting!
    m_jeans = make_pbr_mat(
        "Fred_Jeans_Denim",
        base_srgb=(46, 82, 126),
        cavity_srgb=(22, 42, 70),
        roughness=0.78,
        sheen=0.25,
        albedo_tex="fred_denim_albedo.png",
        bump_tex="fred_denim_bump.png",
        bump_strength=0.14,
        uv_scale=3.2,
        ao_dist=0.10,
    )
    m_cuff = make_pbr_mat(
        "Fred_Jeans_Cuff",
        base_srgb=(98, 126, 162),
        cavity_srgb=(52, 72, 102),
        roughness=0.80,
        bump_tex="fred_denim_bump.png",
        bump_strength=0.12,
        uv_scale=3.2,
        ao_dist=0.08,
    )
    m_shoe_red = make_pbr_mat(
        "Fred_Sneaker_RedCanvas",
        base_srgb=(184, 28, 34),
        cavity_srgb=(96, 12, 16),
        roughness=0.64,
        sheen=0.16,
        bump_tex="cloth_weave_bump.png",
        bump_strength=0.10,
        uv_scale=7.0,
        ao_dist=0.08,
    )
    m_shoe_white = make_pbr_mat(
        "Fred_Sneaker_WhiteRubber",
        base_srgb=(238, 240, 244),
        cavity_srgb=(184, 190, 200),
        roughness=0.40,
        coat=0.12,
        ao_dist=0.07,
    )
    m_shoe_lace = make_pbr_mat(
        "Fred_Sneaker_WhiteLace",
        base_srgb=(248, 248, 250),
        roughness=0.65,
    )
    m_metal = make_pbr_mat(
        "Fred_Metal_Silver",
        base_srgb=(218, 224, 232),
        roughness=0.22,
        metallic=0.92,
    )

    # --- 1. Head: Apply Subsurf first for razor-smooth curved mouth cavity + per-face UV (ZERO seam!) ---
    head = bpy.data.objects["SM_Char_Fred_Head"]
    bpy.context.view_layer.objects.active = head
    for mod_name in [m.name for m in head.modifiers]:
        bpy.ops.object.modifier_apply(modifier=mod_name)
    head.data.materials.clear()
    head.data.materials.append(m_face)   # slot 0
    head.data.materials.append(m_mouth)  # slot 1
    bm = bmesh.new()
    bm.from_mesh(head.data)
    uv_layer = bm.loops.layers.uv.verify()
    HC_Z = 1.288
    mouth_cnt = 0
    for f in bm.faces:
        c = f.calc_center_median()
        # Per-face front-projection UV (ZERO straddling UV jump / cheek seam!)
        if c.y < 0.02:
            for loop in f.loops:
                co = loop.vert.co
                u = max(0.01, min(0.99, (co.x + 0.21) / 0.42))
                v = max(0.01, min(0.99, (co.z - 1.08) / 0.42))
                loop[uv_layer].uv = (u, v)
        else:
            for loop in f.loops:
                loop[uv_layer].uv = (0.04, 0.94)
        # Assign dark recessed mouth cavity strictly deep inside the smooth lip depression!
        arch_z = (HC_Z - 0.112) - (c.x / 0.056) ** 2 * 0.022
        d_mcav = math.hypot(c.x / 0.042, (c.z - arch_z) / 0.013)
        if c.y < -0.10 and d_mcav < 0.95 and c.y > -0.168:
            f.material_index = 1
            mouth_cnt += 1
        else:
            f.material_index = 0
    bm.to_mesh(head.data)
    bm.free()
    print(f"Fred Head mouth faces assigned: {mouth_cnt}")

    # --- 2. Eyes: Apply Subsurf first so radial emerald iris boundary is razor-smooth circular! ---
    eyes = bpy.data.objects["SM_Char_Fred_Eyes"]
    bpy.context.view_layer.objects.active = eyes
    for mod_name in [m.name for m in eyes.modifiers]:
        bpy.ops.object.modifier_apply(modifier=mod_name)
    eyes.data.materials.clear()
    eyes.data.materials.append(m_sclera)  # slot 0
    eyes.data.materials.append(m_iris)    # slot 1
    eyes.data.materials.append(m_skin)    # slot 2
    bm = bmesh.new()
    bm.from_mesh(eyes.data)
    uv_layer = bm.loops.layers.uv.verify()
    for comp, center, sz in get_face_components(bm):
        is_eyeball = (sz.y > 0.062 and len(comp) > 600)
        if not is_eyeball:
            for f in comp:
                f.material_index = 2
                for loop in f.loops:
                    loop[uv_layer].uv = (0.5, 0.5)
        else:
            # Map seamless 512px iris+sclera texture across entire front eyeball hemisphere (ZERO jagged polygon edge!)
            ex = 0.066 if center.x > 0 else -0.066
            ez = HC_Z - 0.001
            map_r = 0.0405  # fuller expressive Pixar emerald iris & pupil!
            for f in comp:
                fc = f.calc_center_median()
                if fc.y < -0.145:
                    f.material_index = 1
                    for loop in f.loops:
                        co = loop.vert.co
                        u = 0.5 + (co.x - ex) / (map_r * 2.0)
                        v = 0.5 + (co.z - ez) / (map_r * 2.0)
                        loop[uv_layer].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, v)))
                else:
                    f.material_index = 0
                    for loop in f.loops:
                        loop[uv_layer].uv = (0.02, 0.02)
    bm.to_mesh(eyes.data)
    bm.free()

    # --- 3. Single-Material Head/Body Parts (seat teeth cleanly behind upper lip!) ---
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Ears"), m_skin, 3.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Eyelashes"), m_lash, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Tongue"), m_tongue, 4.0)
    teeth_obj = bpy.data.objects.get("SM_Char_Fred_Teeth")
    if teeth_obj:
        # Tuck teeth cleanly inside the upper mouth cavity behind lip contour
        teeth_obj.location = Vector((0.0, 0.019, 0.004))
        set_single_mat(teeth_obj, m_teeth, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Brows"), m_brows, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Hair"), m_hair, 2.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Neck"), m_skin, 3.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_ArmHand_L"), m_skin, 2.5)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_ArmHand_R"), m_skin, 2.5)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Polo_Cloth"), m_polo, 3.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Polo_Trims"), m_polo, 3.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Jeans_Cloth"), m_jeans, 2.2)
    set_single_mat(bpy.data.objects.get("SM_Char_Fred_Jeans_Pockets"), m_jeans, 2.2)

    # --- 4. Band-Aid: Tan Tape vs Lighter Center Gauze Pad ---
    ba = bpy.data.objects["SM_Char_Fred_Bandaid"]
    box_project_uv(ba.data, 6.0)
    ba.data.materials.clear()
    ba.data.materials.append(m_ba_tan)  # 0
    ba.data.materials.append(m_ba_pad)  # 1
    bm = bmesh.new()
    bm.from_mesh(ba.data)
    comps = get_face_components(bm)
    max_sz = max(c[2].length for c in comps)
    for comp, _c, sz in comps:
        idx = 0 if sz.length > max_sz * 0.75 else 1
        for f in comp:
            f.material_index = idx
    bm.to_mesh(ba.data)
    bm.free()

    # --- 5. Polo Details: White Placket, Pearl Button, Vibrant Green 3-Arrow Recycle Logo ---
    pdet = bpy.data.objects["SM_Char_Fred_Polo_Details"]
    box_project_uv(pdet.data, 4.0)
    pdet.data.materials.clear()
    pdet.data.materials.append(m_polo)     # 0
    pdet.data.materials.append(m_btn)      # 1
    pdet.data.materials.append(m_recycle)  # 2
    bm = bmesh.new()
    bm.from_mesh(pdet.data)
    for comp, c, sz in get_face_components(bm):
        if c.z < 0.922:
            mi = 2  # 3-arrow green recycle emblem!
        elif sz.z < 0.025:
            mi = 1  # pearl shirt button
        else:
            mi = 0  # white polo placket
        for f in comp:
            f.material_index = mi
    bm.to_mesh(pdet.data)
    bm.free()

    # --- 6. Belt: Dark Leather Strap, Burnished Brass Buckle, Indigo Denim Loops ---
    belt = bpy.data.objects["SM_Char_Fred_Belt"]
    box_project_uv(belt.data, 3.0)
    belt.data.materials.clear()
    belt.data.materials.append(m_leather)  # 0
    belt.data.materials.append(m_brass)    # 1
    belt.data.materials.append(m_jeans)    # 2
    bm = bmesh.new()
    bm.from_mesh(belt.data)
    for comp, c, sz in get_face_components(bm):
        if sz.x > 0.18:
            mi = 0  # main leather belt strap
        elif c.y < -0.088 and abs(c.x) < 0.042:
            mi = 1  # brass buckle bars
        else:
            mi = 2  # indigo denim belt loops!
        for f in comp:
            f.material_index = mi
    bm.to_mesh(belt.data)
    bm.free()

    # --- 7. Jeans Cuffs: Lighter Washed Inside-Out Denim vs Bare Ankle Stub ---
    cuffs = bpy.data.objects["SM_Char_Fred_Jeans_Cuffs"]
    box_project_uv(cuffs.data, 3.0)
    cuffs.data.materials.clear()
    cuffs.data.materials.append(m_cuff)  # 0
    cuffs.data.materials.append(m_skin)  # 1
    bm = bmesh.new()
    bm.from_mesh(cuffs.data)
    for comp, c, _sz in get_face_components(bm):
        mi = 0 if c.z > 0.192 else 1
        for f in comp:
            f.material_index = mi
    bm.to_mesh(cuffs.data)
    bm.free()

    # --- 8. High-Top Sneakers: Red Canvas, White Rubber Toe Cap & Sole + Crisp Foxing Stripe, White Laces, Silver Eyelets! ---
    for side in ("L", "R"):
        sole = bpy.data.objects.get(f"SM_Char_Fred_Sneaker_Sole_{side}")
        if sole:
            box_project_uv(sole.data, 3.0)
            sole.data.materials.clear()
            sole.data.materials.append(m_shoe_white)  # 0
            sole.data.materials.append(m_foxing)      # 1
            bm_s = bmesh.new()
            bm_s.from_mesh(sole.data)
            for f in bm_s.faces:
                fc = f.calc_center_median()
                # Subtle classic Converse/Pixar dark midsole foxing stripe around upper rim
                if 0.0255 < fc.z < 0.0308 and abs(f.normal.z) < 0.5:
                    f.material_index = 1
                else:
                    f.material_index = 0
            bm_s.to_mesh(sole.data)
            bm_s.free()

        up = bpy.data.objects.get(f"SM_Char_Fred_Sneaker_Upper_{side}")
        box_project_uv(up.data, 4.0)
        up.data.materials.clear()
        up.data.materials.append(m_shoe_red)    # 0
        up.data.materials.append(m_shoe_white)  # 1
        up.data.materials.append(m_shoe_lace)   # 2
        up.data.materials.append(m_metal)       # 3
        bm = bmesh.new()
        bm.from_mesh(up.data)
        for comp, c, sz in get_face_components(bm):
            # Classify every exact sneaker sub-component cleanly!
            if sz.length < 0.032:
                mi = 3  # metallic silver lace eyelets!
            elif c.y < -0.102 and c.z < 0.080 and sz.x > 0.11:
                mi = 1  # iconic white rubber toe-cap dome!
            elif c.y > 0.052 and sz.y < 0.065:
                mi = 1  # white rear heel patch!
            elif -0.115 < c.y < -0.055 and 0.080 < c.z < 0.168 and sz.z < 0.032:
                mi = 2  # crisp white criss-cross shoelaces!
            else:
                mi = 0  # crimson red canvas high-top upper + tongue!
            for f in comp:
                # Accent top padded rim of high-top collar slightly white like classic Converse trim!
                fc = f.calc_center_median()
                if mi == 0 and fc.z > 0.174 and fc.y > -0.042:
                    f.material_index = 1
                else:
                    f.material_index = mi
        bm.to_mesh(up.data)
        bm.free()


def setup_lookdev_studio():
    """Vibrant neutral Pixar lookdev lighting rig so accurate colors & specular highlights pop cleanly."""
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

    world = scene.world or bpy.data.worlds.new("LookdevWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        # Balanced studio gray-blue backdrop with lower ambient fill so PBR colors stay rich & saturated!
        bg.inputs["Color"].default_value = (0.48, 0.51, 0.57, 1.0)
        bg.inputs["Strength"].default_value = 0.58

    # Tune existing area lights for crisp warm key + cool fill + rim separation
    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            if "Key" in obj.name and "Back" not in obj.name:
                obj.data.energy = 240.0
                obj.data.color = (1.0, 0.96, 0.92)
            elif "Fill" in obj.name:
                obj.data.energy = 90.0
                obj.data.color = (0.84, 0.91, 1.0)
            elif "Rim" in obj.name:
                obj.data.energy = 195.0
                obj.data.color = (1.0, 0.95, 0.88)
            elif "BackKey" in obj.name:
                obj.data.energy = 155.0
                obj.data.color = (0.94, 0.96, 1.0)

    ped = bpy.data.objects.get("Studio_Pedestal")
    if ped:
        ped_mat = make_pbr_mat("Lookdev_Plinth", (175, 182, 192), (124, 130, 140), roughness=0.58, coat=0.08)
        ped.data.materials.clear()
        ped.data.materials.append(ped_mat)


def render_sheets():
    scene = bpy.context.scene
    cam_obj = bpy.data.objects.get("fred_ClayCam") or scene.camera
    if cam_obj is None:
        cam_data = bpy.data.cameras.new("fred_LookdevCam")
        cam_obj = bpy.data.objects.new("fred_LookdevCam", cam_data)
        studio_col = bpy.data.collections.get("Clay_Studio") or scene.collection
        studio_col.objects.link(cam_obj)
    else:
        cam_data = cam_obj.data
    scene.camera = cam_obj
    pedestal = bpy.data.objects.get("Studio_Pedestal")

    os.makedirs(OUT_DIR, exist_ok=True)
    scene.render.resolution_x = 600
    scene.render.resolution_y = 900
    scene.render.image_settings.file_format = "PNG"

    target = Vector((0.0, 0.0, 0.83))
    views = [
        ("front", Vector((0.0, -4.5, 0.83))),
        ("side", Vector((4.5, 0.0, 0.83))),
        ("back", Vector((0.0, 4.5, 0.83))),
        ("34", Vector((2.6, -3.5, 1.04))),
    ]
    paths = []
    for name, loc in views:
        if pedestal:
            pedestal.hide_render = (name != "34")
        if name == "34":
            cam_data.type = "PERSP"
            cam_data.lens = 75.0
        else:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = 1.98
        cam_obj.location = loc
        cam_obj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(OUT_DIR, f"_fred_tex_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    if pedestal:
        pedestal.hide_render = False

    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    strip = bpy.data.images.new("Fred_Tex_Strip", width=w * 4, height=h, alpha=False)
    out_px = [0.0] * (w * 4 * h * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for row in range(h):
            src_i = row * w * 4
            dst_i = (row * (w * 4) + idx * w) * 4
            out_px[dst_i : dst_i + w * 4] = px[src_i : src_i + w * 4]
    strip.pixels.foreach_set(out_px)
    turnaround_path = os.path.join(OUT_DIR, "fred_textured_turnaround.png")
    strip.filepath_raw = turnaround_path
    strip.file_format = "PNG"
    strip.save()
    for p in paths:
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
    closeup_path = os.path.join(OUT_DIR, "fred_textured_closeup.png")
    scene.render.filepath = closeup_path
    bpy.ops.render.render(write_still=True)
    return turnaround_path, closeup_path


def main():
    bpy.ops.wm.open_mainfile(filepath=WHITE_BLEND)
    apply_fred_materials()
    setup_lookdev_studio()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    t_path, c_path = render_sheets()
    print("FRED_TEXTURED_DONE:", OUT_BLEND, t_path, c_path)


if __name__ == "__main__":
    main()
