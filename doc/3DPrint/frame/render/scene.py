import bpy, math, os, sys
from mathutils import Vector

D = os.path.dirname(os.path.abspath(__file__))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
shot = argv[0] if argv else "hero"

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat(name, color, rough=0.6, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    return m

def srgb(h):
    h = h.lstrip("#"); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

def imp(fn, m):
    bpy.ops.wm.stl_import(filepath=os.path.join(D, fn), global_scale=0.001)
    o = bpy.context.selected_objects[0]
    o.rotation_euler = (math.radians(90), 0, 0)
    o.data.materials.append(m)
    return o

black = mat("black", srgb("#0b0b0b"), 0.8)
lime = mat("lime", srgb("#D3FC03"), 0.45)
imp("frame.stl", black)
imp("accent.stl", lime)

# Panel body (dark) and LED surface (emissive texture), flush with frame front (y = 0)
bpy.ops.mesh.primitive_cube_add(size=1)
body = bpy.context.object
body.scale = (0.4796, 0.015, 0.3196); body.location = (0.24, -0.0075 - 0.0003, 0.16)
body.data.materials.append(mat("pcb", srgb("#0c0c0c"), 0.5))

bpy.ops.mesh.primitive_plane_add(size=1)
led = bpy.context.object
led.scale = (-0.4796, 0.3196, 1); led.rotation_euler = (math.radians(90), 0, 0); led.location = (0.24, -0.0002, 0.16)
m = bpy.data.materials.new("leds"); m.use_nodes = True
nt = m.node_tree; nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 2.2
tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(os.path.join(D, "leds.png")); tex.interpolation = "Linear"
nt.links.new(tex.outputs["Color"], em.inputs["Color"]); nt.links.new(em.outputs[0], out.inputs[0])
led.data.materials.append(m)

# Room: wall behind, sideboard top below
bpy.ops.mesh.primitive_plane_add(size=6, location=(0.24, -0.35, 1.0), rotation=(math.radians(90), 0, 0))
bpy.context.object.data.materials.append(mat("wall", srgb("#b9b3aa"), 0.9))
bpy.ops.mesh.primitive_plane_add(size=6, location=(0.24, 0, -0.0205))
bpy.context.object.data.materials.append(mat("board", srgb("#6b4a33"), 0.45))

# Lights
bpy.ops.object.light_add(type="AREA", location=(-0.6, 1.0, 1.2))
l = bpy.context.object; l.data.energy = 120; l.data.size = 1.2
l.rotation_euler = (Vector((0.24, 0, 0.16)) - l.location).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.light_add(type="AREA", location=(1.4, 0.8, 0.5))
l = bpy.context.object; l.data.energy = 25; l.data.size = 1.0
l.rotation_euler = (Vector((0.24, 0, 0.16)) - l.location).to_track_quat("-Z", "Y").to_euler()
scene.world = bpy.data.worlds.new("w"); scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.15

# Camera
shots = {
    "hero":   ((0.95, 1.05, 0.42), (0.24, 0.0, 0.15), 45),
    "corner": ((0.62, 0.22, 0.42), (0.49, 0.0, 0.33), 50),
}
loc, tgt, lens = shots[shot]
bpy.ops.object.camera_add(location=loc)
cam = bpy.context.object; cam.data.lens = lens
cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
scene.camera = cam

scene.render.engine = "CYCLES"
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Punchy"
scene.render.filepath = os.path.join(D, f"{shot}.png")
bpy.ops.render.render(write_still=True)
