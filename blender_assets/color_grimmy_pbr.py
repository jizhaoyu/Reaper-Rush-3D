"""
Pixar/Nintendo Stylized PBR Shading & Lookdev Pipeline for Grimmy the Reaper (死神) in Blender 5.3.
Loads the approved v3 white clay model (grimmy_white_model.blend), assigns precision multi-material
PBR shaders + custom 1024px textures (dark gothic purple wool with darker void interior via Solidify
material_offset, weathered ivory skull & bones with pitch-dark eye/nasal cavities, luminous cyan
emissive eyes, antique gothic gold trim, braided hemp rope, gnarled walnut shaft with forged iron
riveted collars, radiant violet soul-gem crystal, brushed steel notched crescent blade), renders
4-view turnaround + closeup, and saves blender_assets/blend/grimmy_textured.blend.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")
WHITE_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_white_model.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_textured.blend")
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
    base_srgb=(200, 200, 200),
    cavity_srgb=None,
    roughness=0.5,
    metallic=0.0,
    coat=0.0,
    sheen=0.0,
    emission_srgb=None,
    emission_strength=0.0,
    albedo_tex=None,
    rough_tex=None,
    bump_tex=None,
    bump_strength=0.14,
    uv_scale=1.0,
    ao_dist=0.11,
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
        ramp.color_ramp.elements[0].position = 0.16
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.84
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

    if rough_tex:
        rtex = nt.nodes.new("ShaderNodeTexImage")
        rtex.image = load_tex(rough_tex, "Non-Color")
        nt.links.new(mapping.outputs["Vector"], rtex.inputs["Vector"])
        nt.links.new(rtex.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = roughness

    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = 0.06
    if "Sheen Weight" in bsdf.inputs and sheen > 0.0:
        bsdf.inputs["Sheen Weight"].default_value = sheen
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = (*srgb_to_lin((155, 132, 184)), 1.0)

    if emission_srgb is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*srgb_to_lin(emission_srgb), 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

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


def make_cloak_gradient_mat(name="Grimmy_Cloak_DarkPurple"):
    """Dark gothic plum wool fading deeper into ghostly void-charcoal toward the tattered hem."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    uv_node = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (2.6, 2.6, 2.6)
    nt.links.new(uv_node.outputs["UV"], mapping.inputs["Vector"])

    wtex = nt.nodes.new("ShaderNodeTexImage")
    wtex.image = load_tex("grimmy_wool_albedo.png", "sRGB")
    nt.links.new(mapping.outputs["Vector"], wtex.inputs["Vector"])

    # Generated-space Z gradient so cloak hem darkening stays 100% locked during hover/lunge animations!
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.clamp = True
    mr.inputs["From Min"].default_value = 0.04
    mr.inputs["From Max"].default_value = 0.88
    mr.inputs["To Min"].default_value = 0.42
    mr.inputs["To Max"].default_value = 1.00

    mix_hem = nt.nodes.new("ShaderNodeMix")
    mix_hem.data_type = "RGBA"
    mix_hem.inputs["A"].default_value = (*srgb_to_lin((24, 19, 32)), 1.0)
    nt.links.new(uv_node.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], mix_hem.inputs["Factor"])
    nt.links.new(wtex.outputs["Color"], mix_hem.inputs["B"])

    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.16
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.14
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.inputs["A"].default_value = (*srgb_to_lin((18, 13, 25)), 1.0)
    nt.links.new(ao.outputs["AO"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], mix_ao.inputs["Factor"])
    nt.links.new(mix_hem.outputs["Result"], mix_ao.inputs["B"])
    nt.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.84
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.42
        if "Sheen Tint" in bsdf.inputs:
            bsdf.inputs["Sheen Tint"].default_value = (*srgb_to_lin((155, 132, 184)), 1.0)

    btex = nt.nodes.new("ShaderNodeTexImage")
    btex.image = load_tex("grimmy_wool_bump.png", "Non-Color")
    nt.links.new(mapping.outputs["Vector"], btex.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.004
    nt.links.new(btex.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (*srgb_to_lin((64, 51, 78)), 1.0)
    return mat


def make_soul_gem_mat(name="Grimmy_SoulGem_Purple"):
    """Rich jewel-like mystic amethyst soul-gem crystal (vivid royal purple, zero AgX white-out!)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.45
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*srgb_to_lin((196, 86, 255)), 1.0)   # Luminous mystic violet core
    e_mid = ramp.color_ramp.elements.new(0.45)
    e_mid.color = (*srgb_to_lin((132, 34, 232)), 1.0)                         # Vivid royal amethyst
    ramp.color_ramp.elements[1].position = 0.90
    ramp.color_ramp.elements[1].color = (*srgb_to_lin((52, 10, 120)), 1.0)    # Deep shadowed obsidian-violet rim

    nt.links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    if "Emission Color" in bsdf.inputs:
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Emission Color"])
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = 2.4

    bsdf.inputs["Roughness"].default_value = 0.06
    bsdf.inputs["Metallic"].default_value = 0.08
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 1.0
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = 0.03
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (*srgb_to_lin((132, 34, 232)), 1.0)
    return mat


def make_cyan_eye_mat(name="Grimmy_Eye_CyanGlow"):
    """Spectral emerald-cyan glowing pupil orb with saturated teal halo (zero white washout under AgX!)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.45
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*srgb_to_lin((92, 255, 212)), 1.0)  # Bright ghostly mint-cyan center
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (*srgb_to_lin((14, 152, 128)), 1.0)  # Deep spectral teal rim

    nt.links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    if "Emission Color" in bsdf.inputs:
        nt.links.new(ramp.outputs["Color"], bsdf.inputs["Emission Color"])
    if "Emission Strength" in bsdf.inputs:
        bsdf.inputs["Emission Strength"].default_value = 3.2
    bsdf.inputs["Roughness"].default_value = 0.12
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (*srgb_to_lin((52, 238, 190)), 1.0)
    return mat


def box_project_uv(mesh, scale=2.2):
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


def set_cloth_with_dark_lining(obj, outer_mat, inner_mat, uv_scale=2.2):
    if not obj or obj.type != "MESH":
        return
    box_project_uv(obj.data, uv_scale)
    obj.data.materials.clear()
    obj.data.materials.append(outer_mat)  # slot 0
    obj.data.materials.append(inner_mat)  # slot 1
    for m in obj.modifiers:
        if m.type == "SOLIDIFY":
            m.material_offset = 1
            m.material_offset_rim = 0


def set_single_mat(obj, mat, uv_scale=2.2):
    if not obj or obj.type != "MESH":
        return
    box_project_uv(obj.data, uv_scale)
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def apply_grimmy_materials():
    # --- Complete Gothic Stylized PBR Material Suite ---
    m_bone = make_pbr_mat(
        "Grimmy_Bone_Ivory",
        base_srgb=(220, 210, 178),
        cavity_srgb=(72, 62, 46),
        roughness=0.56,
        albedo_tex="grimmy_bone_albedo.png",
        bump_tex="grimmy_bone_bump.png",
        bump_strength=0.11,
        uv_scale=3.0,
        ao_dist=0.11,
    )
    m_bone_shadow = make_pbr_mat(
        "Grimmy_Bone_Shadow",
        base_srgb=(112, 102, 82),
        roughness=0.72,
    )
    m_skull_void = make_pbr_mat(
        "Grimmy_Skull_DarkCavity",
        base_srgb=(12, 10, 16),
        roughness=0.95,
    )
    m_teeth = make_pbr_mat(
        "Grimmy_Teeth_Ivory",
        base_srgb=(238, 232, 206),
        cavity_srgb=(112, 98, 72),
        roughness=0.34,
        coat=0.18,
        ao_dist=0.04,
    )
    m_eye_glow = make_cyan_eye_mat("Grimmy_Eye_CyanGlow")
    m_cloth = make_pbr_mat(
        "Grimmy_Cloth_DarkPurple",
        base_srgb=(54, 42, 66),
        cavity_srgb=(18, 13, 26),
        roughness=0.86,
        sheen=0.38,
        albedo_tex="grimmy_wool_albedo.png",
        bump_tex="grimmy_wool_bump.png",
        bump_strength=0.12,
        uv_scale=2.0,
        ao_dist=0.16,
    )
    m_cloak_grad = make_cloak_gradient_mat("Grimmy_Cloak_DarkPurple")
    m_void_in = make_pbr_mat(
        "Grimmy_Cloth_VoidInterior",
        base_srgb=(20, 14, 28),
        roughness=0.94,
    )
    m_gold = make_pbr_mat(
        "Grimmy_Gold_Antique",
        base_srgb=(188, 146, 68),
        cavity_srgb=(74, 52, 18),
        roughness=0.34,
        metallic=0.84,
        ao_dist=0.07,
    )
    m_rope = make_pbr_mat(
        "Grimmy_Rope_Hemp",
        base_srgb=(96, 86, 98),
        cavity_srgb=(36, 30, 40),
        roughness=0.88,
        bump_tex="cloth_weave_bump.png",
        bump_strength=0.18,
        uv_scale=10.0,
        ao_dist=0.06,
    )
    m_wood = make_pbr_mat(
        "Grimmy_Scythe_Wood",
        base_srgb=(78, 58, 44),
        cavity_srgb=(30, 20, 14),
        roughness=0.76,
        albedo_tex="grimmy_wood_albedo.png",
        bump_tex="grimmy_wood_bump.png",
        bump_strength=0.14,
        uv_scale=2.4,
        ao_dist=0.09,
    )
    m_iron = make_pbr_mat(
        "Grimmy_Scythe_Iron",
        base_srgb=(92, 98, 114),
        cavity_srgb=(36, 40, 48),
        roughness=0.36,
        metallic=0.86,
        ao_dist=0.06,
    )
    m_blade = make_pbr_mat(
        "Grimmy_Scythe_Blade",
        base_srgb=(204, 212, 224),
        cavity_srgb=(92, 100, 116),
        roughness=0.20,
        metallic=0.95,
        albedo_tex="grimmy_steel_albedo.png",
        rough_tex="grimmy_steel_rough.png",
        uv_scale=2.2,
        ao_dist=0.08,
    )
    m_gem = make_soul_gem_mat("Grimmy_SoulGem_Purple")

    # --- 1. Skull: Weathered Ivory Bone + Pitch-Dark Eye Sockets & Nasal Cavity! ---
    skull = bpy.data.objects["SM_Char_Grimmy_Skull"]
    # Apply VoxelFuse+Smooth modifiers first so per-face eye/nose socket shading is razor-clean!
    bpy.context.view_layer.objects.active = skull
    for mod_name in [m.name for m in skull.modifiers]:
        bpy.ops.object.modifier_apply(modifier=mod_name)
    box_project_uv(skull.data, 3.0)
    skull.data.materials.clear()
    skull.data.materials.append(m_bone)        # slot 0
    skull.data.materials.append(m_skull_void)  # slot 1
    bm = bmesh.new()
    bm.from_mesh(skull.data)
    SC_Y, SC_Z = -0.078, 1.498
    void_cnt = 0
    for f in bm.faces:
        c = f.calc_center_median()
        is_void = False
        if c.y < -0.105:
            # Deep recessed eye sockets (pushed strictly inside socket bevel so zero stair-step on brow!)
            for sx in (-1.0, 1.0):
                d_eye = math.hypot((c.x - sx * 0.046) / 0.035, (c.z - (SC_Z - 0.002)) / 0.030)
                if d_eye < 0.90 and c.y > -0.168:
                    is_void = True
                    break
            # Recessed triangular nasal cavity
            if not is_void:
                nz_off = c.z - (SC_Z - 0.048)
                nw = 0.016 * (1.0 - max(-0.4, min(0.8, nz_off / 0.028)) * 0.58)
                d_nose = math.hypot(c.x / max(0.007, nw), nz_off / 0.020)
                if d_nose < 0.90 and c.y > -0.173:
                    is_void = True
        f.material_index = 1 if is_void else 0
        if is_void:
            void_cnt += 1
    bm.to_mesh(skull.data)
    bm.free()
    print(f"Grimmy Skull dark socket/nasal faces: {void_cnt}")

    # --- 2. Teeth: Pearl Ivory Teeth vs Shadowed Aged-Bone Gum Arch (ZERO harsh black chiclet slits!) ---
    teeth = bpy.data.objects["SM_Char_Grimmy_Teeth"]
    box_project_uv(teeth.data, 5.0)
    teeth.data.materials.clear()
    teeth.data.materials.append(m_teeth)        # 0
    teeth.data.materials.append(m_bone_shadow)  # 1
    bm = bmesh.new()
    bm.from_mesh(teeth.data)
    for comp, _c, sz in get_face_components(bm):
        mi = 1 if sz.x > 0.065 else 0
        for f in comp:
            f.material_index = mi
    bm.to_mesh(teeth.data)
    bm.free()

    # --- 3. Eyes (Smaller Spooky Glowing Cyan Pupils floating deep in pitch-black sockets!) vs Cervical Vertebrae ---
    eyes = bpy.data.objects["SM_Char_Grimmy_Eyes"]
    box_project_uv(eyes.data, 4.0)
    eyes.data.materials.clear()
    eyes.data.materials.append(m_eye_glow)     # 0
    eyes.data.materials.append(m_bone_shadow)  # 1
    bm = bmesh.new()
    bm.from_mesh(eyes.data)
    for comp, c, _sz in get_face_components(bm):
        mi = 0 if c.z > 1.42 else 1
        if mi == 0:
            # Shrink glowing eye orbs slightly (~0.70x) & recess +0.004m so dramatic dark socket rings frame the glowing pupils!
            verts_c = list({v for f in comp for v in f.verts})
            for v in verts_c:
                v.co = c + (v.co - c) * 0.70 + Vector((0.0, 0.004, 0.0))
        for f in comp:
            f.material_index = mi
    bm.to_mesh(eyes.data)
    bm.free()

    # --- 4. Gothic Dark-Purple Cloak, Hood, Mantle, Sleeves (with Void Interior Lining!) ---
    set_cloth_with_dark_lining(bpy.data.objects.get("SM_Char_Grimmy_Hood"), m_cloth, m_void_in, 2.2)
    set_cloth_with_dark_lining(bpy.data.objects.get("SM_Char_Grimmy_Mantle_Upper"), m_cloth, m_void_in, 2.2)
    set_cloth_with_dark_lining(bpy.data.objects.get("SM_Char_Grimmy_Mantle_Lower"), m_cloth, m_void_in, 2.2)
    set_cloth_with_dark_lining(bpy.data.objects.get("SM_Char_Grimmy_Sleeves"), m_cloth, m_void_in, 2.2)
    set_cloth_with_dark_lining(bpy.data.objects.get("SM_Char_Grimmy_Cloak_Skirt"), m_cloak_grad, m_void_in, 2.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_Robe_Torso"), m_cloth, 2.4)

    # --- 5. Antique Ornate Gold Trims, Rope Belt & Skeletal Hands ---
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_Hood_Trim"), m_gold, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_Mantle_Trim"), m_gold, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_RopeBelt"), m_rope, 4.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_SkeletonHands"), m_bone, 4.0)

    # --- 6. Scythe Shaft: Dark Gnarled Wood vs Riveted Iron Bands ---
    shaft = bpy.data.objects["SM_Char_Grimmy_Scythe_Shaft"]
    box_project_uv(shaft.data, 2.5)
    shaft.data.materials.clear()
    shaft.data.materials.append(m_wood)  # 0
    shaft.data.materials.append(m_iron)  # 1
    bm = bmesh.new()
    bm.from_mesh(shaft.data)
    for comp, c, sz in get_face_components(bm):
        if sz.z > 0.40:
            mi = 0  # main wooden pole
        elif (abs(c.z - 1.185) < 0.045) or (abs(c.z - 1.635) < 0.045):
            mi = 1  # forged iron collar bands & rivets!
        else:
            mi = 0  # gnarled bark knots
        for f in comp:
            f.material_index = mi
    bm.to_mesh(shaft.data)
    bm.free()

    # --- 7. Scythe Socket: Blackened Iron Collar vs Silver-Steel Crescent Back-Barb Finial ---
    sock = bpy.data.objects["SM_Char_Grimmy_Scythe_Socket"]
    box_project_uv(sock.data, 3.0)
    sock.data.materials.clear()
    sock.data.materials.append(m_iron)   # 0
    sock.data.materials.append(m_blade)  # 1
    bm = bmesh.new()
    bm.from_mesh(sock.data)
    for comp, c, sz in get_face_components(bm):
        mi = 1 if (c.x < -0.575 and sz.z > 0.14) else 0
        for f in comp:
            f.material_index = mi
    bm.to_mesh(sock.data)
    bm.free()

    # --- 8. Radiant Violet Soul Gem & Brushed Steel Crescent Blade ---
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_SoulGem"), m_gem, 2.0)
    set_single_mat(bpy.data.objects.get("SM_Char_Grimmy_Scythe_Blade"), m_blade, 2.2)


def setup_lookdev_studio():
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
        # Balanced cool neutral backdrop so dark-purple cloth, gold filigree & cyan/violet glows pop dramatically!
        bg.inputs["Color"].default_value = (0.46, 0.49, 0.55, 1.0)
        bg.inputs["Strength"].default_value = 0.58

    for obj in list(bpy.data.objects):
        if obj.type == "LIGHT":
            if "Key" in obj.name and "Back" not in obj.name:
                obj.data.energy = 285.0
                obj.data.color = (1.0, 0.97, 0.94)
            elif "Fill" in obj.name:
                obj.data.energy = 120.0
                obj.data.color = (0.85, 0.92, 1.0)
            elif "Rim" in obj.name:
                obj.data.energy = 240.0
                obj.data.color = (0.94, 0.90, 1.0)
            elif "BackKey" in obj.name:
                obj.data.energy = 185.0
                obj.data.color = (0.94, 0.96, 1.0)

    # Subtle local practical glow accents (cyan eye bounce inside hood + violet soul-gem rim bounce!)
    studio_col = bpy.data.collections.get("Clay_Studio") or scene.collection
    for lname, loc, col_rgb, energy, rad in [
        ("Grimmy_EyeBounce", (0.0, -0.175, 1.495), (0.28, 1.0, 0.82), 1.6, 0.06),
        ("Grimmy_GemBounce", (-0.480, -0.430, 1.745), (0.72, 0.30, 1.0), 4.2, 0.08),
    ]:
        old = bpy.data.objects.get(lname)
        if old:
            bpy.data.objects.remove(old, do_unlink=True)
        ld = bpy.data.lights.new(lname, type="POINT")
        ld.color = col_rgb
        ld.energy = energy
        ld.shadow_soft_size = rad
        lo = bpy.data.objects.new(lname, ld)
        lo.location = Vector(loc)
        studio_col.objects.link(lo)

    ped = bpy.data.objects.get("Studio_Pedestal")
    if ped:
        ped_mat = make_pbr_mat("Lookdev_Plinth", (175, 182, 192), (124, 130, 140), roughness=0.58, coat=0.08)
        ped.data.materials.clear()
        ped.data.materials.append(ped_mat)


def render_sheets():
    scene = bpy.context.scene
    cam_obj = bpy.data.objects.get("grimmy_ClayCam") or scene.camera
    if cam_obj is None:
        cam_data = bpy.data.cameras.new("grimmy_LookdevCam")
        cam_obj = bpy.data.objects.new("grimmy_LookdevCam", cam_data)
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

    target = Vector((-0.05, 0.05, 1.02))
    views = [
        ("front", Vector((-0.05, -5.0, 1.02))),
        ("side", Vector((5.0, 0.05, 1.02))),
        ("back", Vector((-0.05, 5.0, 1.02))),
        ("34", Vector((2.8, -3.9, 1.24))),
    ]
    paths = []
    for name, loc in views:
        if pedestal:
            pedestal.hide_render = (name != "34")
        if name == "34":
            cam_data.type = "PERSP"
            cam_data.lens = 72.0
        else:
            cam_data.type = "ORTHO"
            cam_data.ortho_scale = 2.24
        cam_obj.location = loc
        cam_obj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
        p = os.path.join(OUT_DIR, f"_grimmy_tex_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    if pedestal:
        pedestal.hide_render = False

    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    strip = bpy.data.images.new("Grimmy_Tex_Strip", width=w * 4, height=h, alpha=False)
    out_px = [0.0] * (w * 4 * h * 4)
    for idx, img in enumerate(imgs):
        px = list(img.pixels[:])
        for row in range(h):
            src_i = row * w * 4
            dst_i = (row * (w * 4) + idx * w) * 4
            out_px[dst_i : dst_i + w * 4] = px[src_i : src_i + w * 4]
    strip.pixels.foreach_set(out_px)
    turnaround_path = os.path.join(OUT_DIR, "grimmy_textured_turnaround.png")
    strip.filepath_raw = turnaround_path
    strip.file_format = "PNG"
    strip.save()
    for p in paths:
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
    closeup_path = os.path.join(OUT_DIR, "grimmy_textured_closeup.png")
    scene.render.filepath = closeup_path
    bpy.ops.render.render(write_still=True)
    return turnaround_path, closeup_path


def main():
    bpy.ops.wm.open_mainfile(filepath=WHITE_BLEND)
    apply_grimmy_materials()
    setup_lookdev_studio()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    t_path, c_path = render_sheets()
    print("GRIMMY_TEXTURED_DONE:", OUT_BLEND, t_path, c_path)


if __name__ == "__main__":
    main()
