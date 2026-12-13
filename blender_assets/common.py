"""
Common Blender 5.3 utilities for Running Fred 3D asset pipeline.
Compatible with both live Blender MCP (`execute_blender_code`) and headless CLI.
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix


def clear_scene():
    """Completely reset the active Blender scene."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_collection(name, parent=None):
    if name in bpy.data.collections:
        col = bpy.data.collections[name]
    else:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col


def _srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def make_pbr_mat(
    name,
    color,
    roughness=0.55,
    metallic=0.0,
    emission=None,
    emission_strength=0.0,
    coat=0.0,
):
    """Create a glTF-ready Principled BSDF material (sRGB input converted to linear, localized-UI safe)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        nt.nodes.clear()
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(bsdf.outputs[0], out.inputs[0])

    rgba = (
        _srgb_to_linear(color[0]),
        _srgb_to_linear(color[1]),
        _srgb_to_linear(color[2]),
        color[3] if len(color) > 3 else 1.0,
    )
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission is not None and emission_strength > 0.0:
        em_rgba = (
            _srgb_to_linear(emission[0]),
            _srgb_to_linear(emission[1]),
            _srgb_to_linear(emission[2]),
            1.0,
        )
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = em_rgba
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    mat.diffuse_color = rgba
    return mat


def add_mesh_obj(name, bm, mat=None, collection=None, smooth=True, location=(0, 0, 0)):
    """Convert a bmesh to a Blender object and link it to collection."""
    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    for f in bm.faces:
        f.smooth = smooth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    if mat is not None:
        if isinstance(mat, (list, tuple)):
            for m in mat:
                mesh.materials.append(m)
        else:
            mesh.materials.append(mat)

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    col = collection or bpy.context.scene.collection
    col.objects.link(obj)
    return obj


def bm_sphere(radius=1.0, segs=20, rings=14, scale=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    mat_xform = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1.0))
    bmesh.ops.transform(bm, matrix=mat_xform, verts=bm.verts)
    return bm


def bm_capsule(radius=0.1, length=0.4, segs=16, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Create a rounded capsule centered at loc along Z."""
    bm = bmesh.new()
    half_cyl = max(0.001, length * 0.5)
    rings = 6
    verts_rings = []
    # Bottom hemisphere -> top hemisphere
    for i in range(rings + 1):
        phi = -math.pi * 0.5 + (math.pi * 0.5) * (i / rings)
        r = radius * math.cos(phi)
        z = -half_cyl + radius * math.sin(phi)
        if i == 0:
            v = bm.verts.new((0.0, 0.0, -half_cyl - radius))
            verts_rings.append([v])
        else:
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            verts_rings.append(ring)
    for i in range(rings + 1):
        phi = (math.pi * 0.5) * (i / rings)
        r = radius * math.cos(phi)
        z = half_cyl + radius * math.sin(phi)
        if i == rings:
            v = bm.verts.new((0.0, 0.0, half_cyl + radius))
            verts_rings.append([v])
        else:
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            verts_rings.append(ring)

    # Connect poles and rings
    bot = verts_rings[0][0]
    first_ring = verts_rings[1]
    for s in range(segs):
        bm.faces.new((bot, first_ring[(s + 1) % segs], first_ring[s]))
    for idx in range(1, len(verts_rings) - 2):
        r0 = verts_rings[idx]
        r1 = verts_rings[idx + 1]
        for s in range(segs):
            bm.faces.new((r0[s], r0[(s + 1) % segs], r1[(s + 1) % segs], r1[s]))
    top = verts_rings[-1][0]
    last_ring = verts_rings[-2]
    for s in range(segs):
        bm.faces.new((last_ring[s], last_ring[(s + 1) % segs], top))

    mat_xform = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat_xform, verts=bm.verts)
    return bm


def bm_cone(r1=0.1, r2=0.0, depth=0.3, segs=12, loc=(0, 0, 0), rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    mat_xform = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat_xform, verts=bm.verts)
    return bm


def bm_box(size=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            segments=2,
            affect="EDGES",
            clamp_overlap=True,
        )
    mat_xform = Matrix.Translation(loc) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat_xform, verts=bm.verts)
    return bm


def join_parts(parts, name, collection, pivot=(0.0, 0.0, 0.0)):
    """Join a list of Blender mesh objects into a single multi-material mesh with clean pivot."""
    if not parts:
        raise ValueError(f"join_parts received empty list for {name}")

    # Convert each part into a unified bmesh while preserving per-face material indices
    mat_list = []
    mat_to_idx = {}
    master_bm = bmesh.new()
    pivot_vec = Vector(pivot)

    for obj in parts:
        mesh = obj.data
        local_mats = list(mesh.materials)
        idx_map = {}
        for i, m in enumerate(local_mats):
            if m is None:
                continue
            if m.name not in mat_to_idx:
                mat_to_idx[m.name] = len(mat_list)
                mat_list.append(m)
            idx_map[i] = mat_to_idx[m.name]

        tmp = bmesh.new()
        tmp.from_mesh(mesh)
        bmesh.ops.transform(tmp, matrix=obj.matrix_world, verts=tmp.verts)
        bmesh.ops.translate(tmp, vec=-pivot_vec, verts=tmp.verts)

        vmap = {}
        for v in tmp.verts:
            vmap[v.index] = master_bm.verts.new(v.co)
        master_bm.verts.ensure_lookup_table()

        for f in tmp.faces:
            try:
                nf = master_bm.faces.new([vmap[v.index] for v in f.verts])
                nf.smooth = f.smooth
                nf.material_index = idx_map.get(f.material_index, 0)
            except ValueError:
                pass
        tmp.free()

        # Remove original temp part
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh, do_unlink=True)

    bmesh.ops.recalc_face_normals(master_bm, faces=master_bm.faces)
    out_mesh = bpy.data.meshes.new(f"{name}_Mesh")
    master_bm.to_mesh(out_mesh)
    master_bm.free()

    for m in mat_list:
        out_mesh.materials.append(m)

    out_obj = bpy.data.objects.new(name, out_mesh)
    out_obj.location = pivot_vec
    collection.objects.link(out_obj)
    return out_obj


def parent_mesh_to_bone(mesh_obj, arm_obj, bone_name):
    """Parent a rigid mesh object cleanly to an armature bone while preserving exact world transform."""
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.data.bones.active = arm_obj.data.bones[bone_name]
    bpy.ops.object.parent_set(type="BONE", keep_transform=True)


def set_pose_bone_euler(arm_obj, bone_name, rot_deg=(0.0, 0.0, 0.0), loc=(0.0, 0.0, 0.0), frame=1):
    pb = arm_obj.pose.bones[bone_name]
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
    pb.location = Vector(loc)
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    pb.keyframe_insert(data_path="location", frame=frame)


def build_nla_action(arm_obj, action_name, frame_count, pose_fn):
    """Create a named Action, evaluate pose_fn(arm_obj, frame, t_norm), and push it to an NLA track."""
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()

    action = bpy.data.actions.new(name=action_name)
    action.use_fake_user = True
    arm_obj.animation_data.action = action

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")

    # Reset all pose bones before authoring this clip
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.location = Vector((0.0, 0.0, 0.0))
        pb.scale = Vector((1.0, 1.0, 1.0))

    for f in range(1, frame_count + 1):
        t_norm = (f - 1) / max(1, frame_count - 1)
        pose_fn(arm_obj, f, t_norm)

    bpy.ops.object.mode_set(mode="OBJECT")

    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, 1, action)
    strip.name = action_name
    strip.frame_end = frame_count
    # Detach active action so glTF exporter reads all NLA tracks cleanly
    arm_obj.animation_data.action = None
    return action


def export_glb(filepath, export_animations=True):
    """Export the active scene to glTF 2.0 binary (.glb) with Y-up and NLA actions."""
    os.makedirs(os.path.dirname(os.path.abspath(filepath)), exist_ok=True)
    kwargs = dict(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_materials="EXPORT",
        export_animations=export_animations,
        export_lights=False,
        export_cameras=False,
    )
    if export_animations:
        kwargs["export_animation_mode"] = "NLA_TRACKS"
        kwargs["export_force_sampling"] = True
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError:
        # Fallback if a specific option name changed in a Blender minor release
        kwargs.pop("export_animation_mode", None)
        bpy.ops.export_scene.gltf(**kwargs)
    size_kb = os.path.getsize(filepath) / 1024.0
    print(f"[EXPORTED] {filepath} ({size_kb:.1f} KB)")
    return filepath
