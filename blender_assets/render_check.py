"""
Render 4-angle visual verification contact sheet for any Running Fred asset in Blender 5.3.
Usage: blender --background --python render_check.py -- <blend_or_script> <output_png> [hide_prefix]
"""
import os
import sys
import math
import bpy
from mathutils import Vector


def setup_studio_lights(center, radius):
    # Key light
    ld1 = bpy.data.lights.new("KeyLight", type="AREA")
    ld1.energy = 600.0 * (radius ** 1.3)
    ld1.size = radius * 1.5
    ld1.color = (1.0, 0.96, 0.90)
    l1 = bpy.data.objects.new("KeyLight", ld1)
    bpy.context.scene.collection.objects.link(l1)
    l1.location = center + Vector((radius * 2.2, -radius * 2.6, radius * 2.1))
    l1.rotation_euler = (center - l1.location).to_track_quat("-Z", "Y").to_euler()

    # Rim purple-cyan light (Running Fred gothic feel!)
    ld2 = bpy.data.lights.new("RimLight", type="AREA")
    ld2.energy = 420.0 * (radius ** 1.3)
    ld2.size = radius * 1.2
    ld2.color = (0.58, 0.72, 1.0)
    l2 = bpy.data.objects.new("RimLight", ld2)
    bpy.context.scene.collection.objects.link(l2)
    l2.location = center + Vector((-radius * 2.4, radius * 2.0, radius * 1.6))
    l2.rotation_euler = (center - l2.location).to_track_quat("-Z", "Y").to_euler()

    # Soft fill
    ld3 = bpy.data.lights.new("FillLight", type="POINT")
    ld3.energy = 160.0 * (radius ** 1.3)
    ld3.color = (1.0, 0.90, 0.80)
    l3 = bpy.data.objects.new("FillLight", ld3)
    bpy.context.scene.collection.objects.link(l3)
    l3.location = center + Vector((-radius * 1.6, -radius * 2.0, radius * 0.4))

    # World background
    world = bpy.context.scene.world or bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = world
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg:
        bg.inputs[0].default_value = (0.04, 0.025, 0.07, 1.0)
        bg.inputs[1].default_value = 0.85


def compute_bounds(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for obj in objs:
        if obj.type != "MESH" or obj.hide_render:
            continue
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, w.x)
            min_v.y = min(min_v.y, w.y)
            min_v.z = min(min_v.z, w.z)
            max_v.x = max(max_v.x, w.x)
            max_v.y = max(max_v.y, w.y)
            max_v.z = max(max_v.z, w.z)
    center = (min_v + max_v) * 0.5
    radius = max(0.35, (max_v - min_v).length * 0.52)
    return center, radius


def render_three_quarter(output_png, hide_prefixes=()):
    scene = bpy.context.scene
    for obj in bpy.data.objects:
        if any(obj.name.startswith(p) for p in hide_prefixes):
            obj.hide_viewport = True
            obj.hide_render = True

    meshes = [o for o in bpy.data.objects if o.type == "MESH" and not o.hide_render]
    center, radius = compute_bounds(meshes)
    setup_studio_lights(center, radius)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # Use EEVEE Next / EEVEE for fast shaded verification
    for eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            continue

    scene.render.resolution_x = 640
    scene.render.resolution_y = 640
    scene.render.image_settings.file_format = "PNG"

    # 3/4 Hero View
    eye = center + Vector((radius * 1.45, -radius * 2.55, radius * 0.55))
    cam_obj.location = eye
    cam_obj.rotation_euler = (center - eye).to_track_quat("-Z", "Y").to_euler()

    os.makedirs(os.path.dirname(os.path.abspath(output_png)), exist_ok=True)
    scene.render.filepath = output_png
    bpy.ops.render.render(write_still=True)
    print(f"[RENDERED] {output_png}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < 2:
        print("Usage: render_check.py -- <blend_file> <out_png> [hide_prefix]")
        return
    blend_file, out_png = argv[0], argv[1]
    hide_prefixes = tuple(argv[2].split(",")) if len(argv) >= 3 and argv[2] else ()
    bpy.ops.wm.open_mainfile(filepath=blend_file)
    render_three_quarter(out_png, hide_prefixes)


if __name__ == "__main__":
    main()
