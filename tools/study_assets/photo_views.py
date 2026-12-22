# Review renders of a bird baked by photo_bake.py:  blender --background --factory-startup --python tools/study_assets/photo_views.py -- bird.blend outdir
import bpy, sys, math, os
from mathutils import Vector
blend, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.open_mainfile(filepath=blend)
o = bpy.data.objects['bird']
pts = [v.co.copy() for v in o.data.vertices]
mn = Vector(min(p[i] for p in pts) for i in range(3)); mx = Vector(max(p[i] for p in pts) for i in range(3))
c = (mn + mx) / 2
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'; sc.view_settings.view_transform = 'Standard'
sc.render.film_transparent = True
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (.8, .8, .8, 1); bg.inputs['Strength'].default_value = .55
suns = []
for i, e in enumerate((2.0, .5)):
    s = bpy.data.lights.new(f's{i}', 'SUN'); s.energy = e; s.angle = .2
    so = bpy.data.objects.new(f's{i}', s); sc.collection.objects.link(so); suns.append(so)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'
co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
def shot(name, az, el, at, width, res):
    a, e = math.radians(az), math.radians(el)
    d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    suns[0].rotation_euler = (math.radians(48), 0, a - math.radians(35))
    suns[1].rotation_euler = (math.radians(65), 0, a + math.radians(75))
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.ortho_scale = width if res[0] >= res[1] else width * res[1] / res[0]
    co.location = at + d * 20; co.rotation_euler = (math.radians(90) - e, 0, a)
    sc.render.filepath = os.path.join(out, name + '.png'); bpy.ops.render.render(write_still=True)
L = mx.x - mn.x
shot('side', 0, 0, c, L * 1.04, (1100, 520))
shot('far', 180, 0, c, L * 1.04, (1100, 520))
shot('front34', -48, 14, c, L * .86, (800, 640))
shot('back34', 42, 22, c, L * 1.0, (900, 640))
shot('front', -90, 4, c, L * .62, (640, 640))
head = Vector((mn.x + L * .13, c.y, mx.z - (mx.z - mn.z) * .2))
shot('head', -12, 4, head, L * .25, (700, 640))
shot('head34', -55, 10, head, L * .27, (700, 640))
