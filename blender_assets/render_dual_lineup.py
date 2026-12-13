"""
Render a studio side-by-side white clay scale & silhouette lineup of BOTH
Fred (fred_white_model.blend) and Grimmy (grimmy_white_model.blend) in Blender 5.3.
Outputs:
  - blender_assets/blend/dual_characters_white_lineup.blend
  - blender_assets/renders/dual_clay_lineup.png (1920x1080)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, ".."))
FRED_BLEND = os.path.join(PROJECT_DIR, "blender_assets", "blend", "fred_white_model.blend")
GRIMMY_BLEND = os.path.join(PROJECT_DIR, "blender_assets", "blend", "grimmy_white_model.blend")
OUT_BLEND = os.path.join(PROJECT_DIR, "blender_assets", "blend", "dual_characters_white_lineup.blend")
OUT_IMG = os.path.join(PROJECT_DIR, "blender_assets", "renders", "dual_clay_lineup.png")


def clean_startup():
    for name in ("Cube", "Light", "Camera"):
        obj = bpy.data.objects.get(name)
        if obj:
            bpy.data.objects.remove(obj, do_unlink=True)


def append_collection_into_parent(blend_path, col_name, parent_name, loc, rot_z_deg=0.0):
    with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
        data_to.collections = [c for c in data_from.collections if c == col_name]
    col = bpy.data.collections.get(col_name)
    if not col:
        raise RuntimeError(f"Collection {col_name} not found in {blend_path}")
    bpy.context.scene.collection.children.link(col)
    root = bpy.data.objects.new(parent_name, None)
    root.location = Vector(loc)
    root.rotation_euler = Euler((0.0, 0.0, math.radians(rot_z_deg)), "XYZ")
    col.objects.link(root)
    for o in list(col.objects):
        if o is root:
            continue
        if o.parent is None:
            o.parent = root
    return root, col


def create_clay_mat(name, base_rgb, cavity_rgb, roughness):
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
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def main():
    clean_startup()
    append_collection_into_parent(FRED_BLEND, "Fred_White_Model", "ROOT_Fred", (-0.58, 0.04, 0.0), rot_z_deg=12.0)
    append_collection_into_parent(GRIMMY_BLEND, "Grimmy_White_Model", "ROOT_Grimmy", (0.64, -0.02, 0.0), rot_z_deg=-14.0)

    studio_col = bpy.data.collections.new("Lineup_Studio")
    bpy.context.scene.collection.children.link(studio_col)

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

    world = bpy.data.worlds.new("LineupWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs["Color"].default_value = (0.34, 0.36, 0.40, 1.0)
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

    add_area("Key", (-2.8, -4.0, 3.2), (0.0, 0.0, 1.0), 340.0, 2.6, (1.0, 0.96, 0.92))
    add_area("Fill", (3.6, -2.8, 2.0), (0.0, 0.0, 0.95), 125.0, 3.2, (0.82, 0.90, 1.0))
    add_area("Rim", (0.6, 3.8, 2.8), (0.0, 0.0, 1.05), 260.0, 2.5, (1.0, 0.94, 0.86))

    # Wide oval studio display plinth
    bm_p = bmesh.new()
    bmesh.ops.create_cone(
        bm_p,
        cap_ends=True,
        segments=64,
        radius1=1.0,
        radius2=0.98,
        depth=0.055,
        matrix=Matrix.Translation((0.02, 0.0, -0.0275)) @ Matrix.Diagonal((1.42, 0.82, 1.0, 1.0)),
    )
    bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
    for f in bm_p.faces:
        f.smooth = True
    me_p = bpy.data.meshes.new("Lineup_Plinth_Mesh")
    bm_p.to_mesh(me_p)
    bm_p.free()
    me_p.materials.append(create_clay_mat("Lineup_Plinth", (0.48, 0.50, 0.54), (0.32, 0.33, 0.37), 0.72))
    obj_p = bpy.data.objects.new("Lineup_Plinth", me_p)
    studio_col.objects.link(obj_p)

    cam_d = bpy.data.cameras.new("LineupCam")
    cam_d.type = "PERSP"
    cam_d.lens = 58.0
    cam_o = bpy.data.objects.new("LineupCam", cam_d)
    studio_col.objects.link(cam_o)
    scene.camera = cam_o

    target = Vector((0.02, 0.0, 0.96))
    cam_o.location = Vector((0.04, -6.95, 1.32))
    cam_o.rotation_euler = (target - cam_o.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = OUT_IMG
    bpy.ops.render.render(write_still=True)
    print("DUAL_LINEUP_DONE:", OUT_IMG)


if __name__ == "__main__":
    main()
