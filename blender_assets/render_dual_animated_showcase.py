"""
Assemble the Dual Animated Hero Chase Showcase (Fred + Grimmy, Full Articulated Rigs & Complete NLA Action Libraries)
in Blender 5.3!
Appends ARM_Fred (20 bones, 11 Parkour NLA tracks) from fred_rigged.blend and
ARM_Grimmy (16 bones, 5 Reaper NLA tracks) from grimmy_rigged.blend into one studio scene:
  - Fred sprinting dynamically in 'Run' (looped 4x across frames 1..64)
  - Grimmy hovering & pursuing right behind in 'ChaseFloat' (looped 2x across frames 1..64)
  - ALL 11 Fred actions & ALL 5 Grimmy actions preserved as NLA tracks for 1-click preview in Blender!
Outputs:
  - blender_assets/blend/dual_characters_animated.blend
  - blender_assets/renders/dual_animated_chase.png (1920x1080 dynamic action render)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
FRED_RIG_BLEND = os.path.join(SCRIPT_DIR, "blend", "fred_rigged.blend")
GRIMMY_RIG_BLEND = os.path.join(SCRIPT_DIR, "blend", "grimmy_rigged.blend")
OUT_BLEND = os.path.join(SCRIPT_DIR, "blend", "dual_characters_animated.blend")
OUT_IMG = os.path.join(SCRIPT_DIR, "renders", "dual_animated_chase.png")


def clean_startup():
    for name in ("Cube", "Light", "Camera"):
        obj = bpy.data.objects.get(name)
        if obj:
            bpy.data.objects.remove(obj, do_unlink=True)


def append_rigged_collection(blend_path, col_name, arm_name, loc, rot_z_deg, active_track, repeat_count):
    with bpy.data.libraries.load(blend_path, link=False) as (data_from, data_to):
        data_to.collections = [c for c in data_from.collections if c == col_name]
    col = bpy.data.collections.get(col_name)
    if not col:
        raise RuntimeError(f"Collection {col_name} not found in {blend_path}")
    bpy.context.scene.collection.children.link(col)

    arm_obj = bpy.data.objects.get(arm_name)
    if arm_obj is None:
        raise RuntimeError(f"Armature {arm_name} not found after appending {col_name}")

    # Move & orient the Armature root cleanly (all skinned meshes follow automatically!)
    arm_obj.location = Vector(loc)
    arm_obj.rotation_euler = Euler((0.0, 0.0, math.radians(rot_z_deg)), "XYZ")
    arm_obj.hide_render = True

    if arm_obj.animation_data:
        for tr in arm_obj.animation_data.nla_tracks:
            is_active = (tr.name == active_track)
            tr.mute = not is_active
            if is_active:
                for st in tr.strips:
                    st.repeat = repeat_count
    return arm_obj, col


def make_plinth_mat():
    mat = bpy.data.materials.new("Hero_Plinth_Mat")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.34, 0.37, 0.43, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.45
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.14
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def main():
    clean_startup()
    # Dynamic side-by-side chase showcase: Fred sprinting forward-left, Grimmy looming right behind!
    arm_fred, _ = append_rigged_collection(
        FRED_RIG_BLEND, "Fred_White_Model", "ARM_Fred",
        loc=(-0.62, -0.18, 0.0), rot_z_deg=24.0, active_track="Run", repeat_count=4.0,
    )
    arm_grimmy, _ = append_rigged_collection(
        GRIMMY_RIG_BLEND, "Grimmy_White_Model", "ARM_Grimmy",
        loc=(0.64, 0.22, 0.04), rot_z_deg=18.0, active_track="ChaseFloat", repeat_count=2.0,
    )

    studio_col = bpy.data.collections.new("Hero_Studio")
    bpy.context.scene.collection.children.link(studio_col)

    scene = bpy.context.scene
    scene.render.fps = 30
    scene.frame_start = 1
    scene.frame_end = 64
    scene.frame_set(5)  # Dynamic mid-stride sprinting + looming pursuit frame!

    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        pass
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass

    world = bpy.data.worlds.new("HeroAnimWorld")
    scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs["Color"].default_value = (0.40, 0.44, 0.52, 1.0)
        bg.inputs["Strength"].default_value = 0.56

    def add_area(name, loc, target, energy, size, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        studio_col.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    add_area("Key", (-2.9, -4.4, 3.2), (0.0, 0.0, 1.0), 350.0, 2.5, (1.0, 0.96, 0.92))
    add_area("Fill", (3.6, -2.8, 2.0), (0.0, 0.0, 0.95), 120.0, 3.2, (0.84, 0.91, 1.0))
    add_area("Rim", (0.4, 3.8, 2.8), (0.0, 0.0, 1.05), 280.0, 2.5, (0.96, 0.93, 1.0))

    # Ground display plinth
    bm_p = bmesh.new()
    bmesh.ops.create_cone(
        bm_p, cap_ends=True, segments=64, radius1=1.0, radius2=0.98, depth=0.055,
        matrix=Matrix.Translation((0.02, 0.0, -0.0275)) @ Matrix.Diagonal((1.55, 0.95, 1.0, 1.0)),
    )
    bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
    for f in bm_p.faces:
        f.smooth = True
    me_p = bpy.data.meshes.new("Hero_Plinth_Mesh")
    bm_p.to_mesh(me_p)
    bm_p.free()
    me_p.materials.append(make_plinth_mat())
    obj_p = bpy.data.objects.new("Hero_Plinth", me_p)
    studio_col.objects.link(obj_p)

    cam_d = bpy.data.cameras.new("HeroCam")
    cam_d.type = "PERSP"
    cam_d.lens = 58.0
    cam_o = bpy.data.objects.new("HeroCam", cam_d)
    studio_col.objects.link(cam_o)
    scene.camera = cam_o

    target = Vector((0.02, 0.0, 0.96))
    cam_o.location = Vector((0.15, -7.15, 1.38))
    cam_o.rotation_euler = (target - cam_o.location).to_track_quat("-Z", "Y").to_euler()

    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = OUT_IMG
    bpy.ops.render.render(write_still=True)

    print("DUAL_ANIMATED_SHOWCASE_DONE:", {
        "blend": OUT_BLEND,
        "render": OUT_IMG,
        "fred_tracks": [t.name for t in arm_fred.animation_data.nla_tracks],
        "grimmy_tracks": [t.name for t in arm_grimmy.animation_data.nla_tracks],
    })


if __name__ == "__main__":
    main()
