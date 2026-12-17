"""Photoreal test, the live guns (decisions 197, 201, 203): bake every weapon's low-poly model.

Run (from the repo root), then pack_models.py:
  blender -b -noaudio --python design/photoreal-lab/ingame/export_guns.py -- <work_dir> [ids]
  ids: an optional comma list (default: all 75 weapon parts)

Per part, into work_dir, the model of gun_proof.py with lossless maps, for pack_models.py to shrink:
  <id>.glb   one mesh, one material: baseColor (sRGB), ORM and normal (linear) as PNG, the vertex
             attribute _ACCENT, extras part and muzzles; axes and units as gun_proof.py.
  <id>.json  triangles, texture size, muzzles.
Texture size: TEX_SMALL px, TEX_LARGE px for a part radius x scale of LARGE or more.
"""

import json
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bake_guns as bg  # noqa: E402
import gun_proof as gp  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
WORK = args[0]
IDS = [int(v) for v in args[1].split(",")] if len(args) > 1 else sorted(bg.MODELS)
TEX_SMALL, TEX_LARGE, LARGE = 512, 768, 25.0


def export(pid):
    tex = TEX_LARGE if bg.RADIUS[str(pid)] * bg.SCALE.get(pid, 1.0) >= LARGE else TEX_SMALL
    ob, muzzles = gp.build(pid)
    tris = gp.triangulate(ob)
    gp.unwrap(ob)
    bg.studio(max(2 * bg.atlas_r(pid), 120))
    sc = bpy.context.scene
    sc.cycles.use_denoising = False
    gp.mark_accent(ob)
    base = gp.new_image("%d-base" % pid, tex)
    rough = gp.new_image("%d-rough" % pid, tex, data=True)
    metal = gp.new_image("%d-metal" % pid, tex, data=True)
    ao = gp.new_image("%d-ao" % pid, tex, data=True)
    normal = gp.new_image("%d-normal" % pid, tex, data=True)
    gp.bake_pass(ob, base, "EMIT", emit=lambda m: gp.principled_of(m).inputs["Base Color"], samples=4)
    gp.bake_pass(ob, rough, "ROUGHNESS", samples=8)
    gp.bake_pass(ob, metal, "EMIT", emit=lambda m: (gp.metal_of(m),) * 3, samples=4)
    gp.bake_pass(ob, ao, "AO", samples=64)
    gp.bake_pass(ob, normal, "NORMAL", samples=8)
    orm = gp.new_image("%d-orm" % pid, tex, data=True)
    a = gp.pixels(ao)
    o = gp.np.stack([a[..., 0], gp.pixels(rough)[..., 0], gp.pixels(metal)[..., 0], gp.np.ones(a.shape[:2], gp.np.float32)], axis=-1)
    gp.set_pixels(orm, o)
    for img in (base, orm, normal):
        img.file_format = "PNG"
    ob.data.materials.clear()
    ob.data.materials.append(gp.baked_material("%d" % pid, base, orm, normal))
    ob["muzzles"] = [float(v) for p in muzzles for v in p]
    ob["part"] = pid
    ob.name = "gun-%d" % pid
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(WORK, "%d.glb" % pid),
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_image_format="AUTO",
        export_apply=True,
        export_attributes=True,
    )
    info = dict(part=pid, triangles=tris, texture=tex, muzzles=[[round(f, 3), round(s, 3)] for f, s in muzzles])
    with open(os.path.join(WORK, "%d.json" % pid), "w") as f:
        json.dump(info, f)
    print("EXPORTED", info, flush=True)


os.makedirs(WORK, exist_ok=True)
for pid in IDS:
    export(pid)
