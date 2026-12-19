"""Photoreal test, guns as live 3D models (decisions 253, 201): the proof for 2001, 2011 and 2024.

Run (from the repo root):
  blender -b -noaudio --python design/photoreal-lab/ingame/gun_proof.py -- <out_dir> [ids] [tex] [samples]
  defaults: design/photoreal-lab/ingame/gun-proof, 2001,2011,2024, 0, 96
  tex 0 = 512 px maps, 1024 px for large guns (part radius x scale >= 25), decision 203

Per part, from the same model as the sprite bake (bake_guns.py is the model library):
  <id>.glb          the gun for live drawing: one mesh, one material, up to about 5000 triangles,
                    normals, UVs, a vertex attribute _ACCENT (1 on the accent paint: tint
                    there with the side's colour) and its own baked textures (glTF PBR):
                      baseColor  colour with wear (the accent in neutral grey paint);
                      metallicRoughness  G = roughness, B = metallic (glTF layout), R = ambient
                                 occlusion (also bound as the occlusion texture: ORM);
                      normal     tangent space: bevelled edges, scratches and brushing.
                    Textures are WebP (EXT_texture_webp). Axes as glTF: +Y up; the barrel points
                    along -Z (Blender +Y); the pivot (the part's centre) is the origin; 1 unit = the
                    part's radius. The node's extras carry part = ID and muzzles = [forward, side, forward,
                    side, ...] in units (forward = -Z, side = +X).
  <id>.png          the baked sprite of that same low-poly model with its baked textures,
  <id>-accent.png   and its accent layer, in the sprite frame of bake_guns.py.
  <id>.json         triangles, texture size, muzzles, file sizes.
"""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bake_guns as bg  # noqa: E402
import bubble_lib as bl  # noqa: E402
import parts_lib as pl  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = args[0] if args else os.path.join(HERE, "gun-proof")
IDS = [int(v) for v in args[1].split(",")] if len(args) > 1 else [2001, 2011, 2024]
TEX_ARG = int(args[2]) if len(args) > 2 else 0  # 0: 512 px, 1024 px for a part radius of 25 or more
LARGE = 25.0
SAMPLES = int(args[3]) if len(args) > 3 else 96


# ---------------------------------------------------------- low-poly kit ----
# The library's shapes with fewer segments: polygon shapes (3..12 sides) keep their sides,
# round ones drop to about half.


def _seg(seg):
    return seg if seg <= 12 else max(16, int(round(seg * 0.75)))


class LowKit(pl.Kit):
    def lathe(self, key, prof, P=pl.I4, seg=40):
        super().lathe(key, prof, P, _seg(seg))

    def sphere(self, key, r, P=pl.I4, seg=24):
        prof = [(-r * math.cos(math.pi * i / 8), r * math.sin(math.pi * i / 8)) for i in range(9)]
        pl.Kit.lathe(self, key, prof, P, _seg(seg) if seg > 8 else seg)

    def torus(self, key, R, r, P=pl.I4, seg=48, tseg=12):
        super().torus(key, R, r, P, seg if seg <= 12 else max(16, int(round(seg * 0.6))), 8)

    def tube(self, key, pts, r, P=pl.I4, seg=10, closed=False, taper=None):
        super().tube(key, pts, r, P, min(seg, 10), closed, taper)


# ----------------------------------------------------------------- baking ----


def new_image(name, size, alpha=False, data=False):
    img = bpy.data.images.new(name, size, size, alpha=alpha, float_buffer=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    return img


def join_all(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = "gun"
    return ob


def unwrap(ob):
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.012, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def triangulate(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return len(ob.data.polygons)


def principled_of(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def output_of(m):
    return next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL")


def bake_pass(ob, img, kind, emit=None, samples=16):
    """Bakes one pass into img. emit(material) -> (r, g, b) bakes that colour as emission."""
    sc = bpy.context.scene
    sc.cycles.samples = samples
    saved = []
    for m in ob.data.materials:
        nt = m.node_tree
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        nt.nodes.active = tex
        if emit:
            out = output_of(m)
            old = out.inputs["Surface"].links[0].from_socket if out.inputs["Surface"].links else None
            em = nt.nodes.new("ShaderNodeEmission")
            value = emit(m)
            if isinstance(value, tuple):
                em.inputs["Color"].default_value = (*value, 1)
            else:  # a socket (or a principled input to copy)
                if value.links:
                    nt.links.new(value.links[0].from_socket, em.inputs["Color"])
                else:
                    em.inputs["Color"].default_value = value.default_value
            nt.links.new(em.outputs[0], out.inputs["Surface"])
            saved.append((m, tex, em, old))
        else:
            saved.append((m, tex, None, None))
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    kw = dict(type=kind, margin=6, use_clear=True)
    if kind == "DIFFUSE":
        kw["pass_filter"] = {"COLOR"}
    if kind == "NORMAL":
        kw["normal_space"] = "TANGENT"
    bpy.ops.object.bake(**kw)
    for m, tex, em, old in saved:
        nt = m.node_tree
        if em:
            nt.nodes.remove(em)
            if old:
                nt.links.new(old, output_of(m).inputs["Surface"])
        nt.nodes.remove(tex)


def pixels(img):
    a = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


def set_pixels(img, arr):
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    img.update()


def baked_material(name, base, orm, normal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    p = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tb = nt.nodes.new("ShaderNodeTexImage")
    tb.image = base
    to = nt.nodes.new("ShaderNodeTexImage")
    to.image = orm
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = normal
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tb.outputs["Color"], p.inputs["Base Color"])
    nt.links.new(to.outputs["Color"], sep.inputs[0])
    nt.links.new(sep.outputs["Green"], p.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], p.inputs["Metallic"])
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    nt.links.new(p.outputs[0], out.inputs["Surface"])
    # glTF occlusion: the exporter takes it from a node group named "glTF Material Output"
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng is None:
        ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    gn = nt.nodes.new("ShaderNodeGroup")
    gn.node_tree = ng
    nt.links.new(sep.outputs["Red"], gn.inputs["Occlusion"])
    return m


def metal_of(m):
    p = principled_of(m)
    return p.inputs["Metallic"].default_value


def build(pid):
    bl.reset()
    pl.reset_mats()
    kit = LowKit("gun")
    muzzles = bg.MODELS[pid](kit)
    obs = kit.build()
    ob = join_all(obs)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    return ob, muzzles


def mark_accent(ob):
    """A per-vertex attribute _ACCENT: 1 on the accent paint (its own vertices), else 0."""
    idx = [i for i, m in enumerate(ob.data.materials) if m.name.startswith(bg.ACCENT)]
    on = set()
    for poly in ob.data.polygons:
        if poly.material_index in idx:
            on.update(poly.vertices)
    att = ob.data.attributes.new("_ACCENT", "FLOAT", "POINT")
    att.data.foreach_set("value", [1.0 if i in on else 0.0 for i in range(len(ob.data.vertices))])


def proof(pid):
    global TEX
    TEX = TEX_ARG or (1024 if bg.RADIUS[str(pid)] * bg.SCALE.get(pid, 1.0) >= LARGE else 512)
    r = bg.atlas_r(pid)
    ob, muzzles = build(pid)
    tris = triangulate(ob)
    unwrap(ob)
    bg.studio(max(2 * r, 120))
    sc = bpy.context.scene
    sc.cycles.use_denoising = False

    mark_accent(ob)
    base = new_image("%d-base" % pid, TEX)
    rough = new_image("%d-rough" % pid, TEX, data=True)
    metal = new_image("%d-metal" % pid, TEX, data=True)
    ao = new_image("%d-ao" % pid, TEX, data=True)
    normal = new_image("%d-normal" % pid, TEX, data=True)
    bake_pass(ob, base, "EMIT", emit=lambda m: principled_of(m).inputs["Base Color"], samples=4)
    bake_pass(ob, rough, "ROUGHNESS", samples=8)
    bake_pass(ob, metal, "EMIT", emit=lambda m: (metal_of(m),) * 3, samples=4)
    bake_pass(ob, ao, "AO", samples=64)
    bake_pass(ob, normal, "NORMAL", samples=8)

    orm_img = new_image("%d-orm" % pid, TEX, data=True)
    o = np.stack([pixels(ao)[..., 0], pixels(rough)[..., 0], pixels(metal)[..., 0], np.ones(pixels(ao).shape[:2], np.float32)], axis=-1)
    set_pixels(orm_img, o)
    for img in (base, orm_img, normal):
        img.file_format = "PNG"

    # one material with the baked maps; export the glTF
    ob.data.materials.clear()
    ob.data.materials.append(baked_material("%d" % pid, base, orm_img, normal))
    ob["muzzles"] = [float(v) for p in muzzles for v in p]  # flat [forward, side, ...]
    ob["part"] = pid
    ob.name = "gun-%d" % pid
    glb = os.path.join(OUT, "%d.glb" % pid)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=glb,
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_image_format="WEBP",
        export_image_quality=92,
        export_apply=True,
        export_attributes=True,
    )

    # the sprite from that same model and its baked material
    sc.cycles.samples = SAMPLES
    sc.cycles.use_denoising = True
    sc.render.filepath = os.path.join(OUT, "%d.png" % pid)
    bpy.ops.render.render(write_still=True)
    # accent layer: the baked mask as emission, nothing else lit
    m = ob.data.materials[0]
    nt = m.node_tree
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "_ACCENT"
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(at.outputs["Fac"], em.inputs["Strength"])
    nt.links.new(em.outputs[0], output_of(m).inputs["Surface"])
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    for o2 in bpy.data.objects:
        if o2.type == "LIGHT":
            o2.hide_render = True
    mask_path = os.path.join(OUT, "%d-mask.png" % pid)
    sc.render.filepath = mask_path
    sc.cycles.samples = 16
    bpy.ops.render.render(write_still=True)
    # accent layer = the sprite's grey shading where the mask is, the mask as alpha
    sprite = pixels(bpy.data.images.load(os.path.join(OUT, "%d.png" % pid)))
    mask = pixels(bpy.data.images.load(mask_path))
    lum = sprite[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    acc = np.stack([lum, lum, lum, np.clip(mask[..., 0], 0, 1) * sprite[..., 3]], axis=-1)
    out = bpy.data.images.new("acc", sprite.shape[1], sprite.shape[0], alpha=True)
    set_pixels(out, acc)
    out.filepath_raw = os.path.join(OUT, "%d-accent.png" % pid)
    out.file_format = "PNG"
    out.save()
    os.remove(mask_path)

    info = dict(part=pid, triangles=tris, texture=TEX, muzzles=[[round(f, 3), round(s, 3)] for f, s in muzzles], glb_bytes=os.path.getsize(glb), sprite_r=r)
    with open(os.path.join(OUT, "%d.json" % pid), "w") as f:
        json.dump(info, f, indent=1)
        f.write("\n")
    print("PROOF", info)


if __name__ == "__main__":  # also imported by export_guns.py for its baking helpers
    os.makedirs(OUT, exist_ok=True)
    for pid in IDS:
        proof(pid)
