"""Render one real game tank in one bubble look, over the real background, where it stands.

blender -b -P tank.py -- <look L1|L2|L3> <design id> <side player|enemy|none> <ground.png>
                         <screen x> <screen y> <aim deg> <ppu> <res> <samples> <sprite|full> <out.png> [level] [shots]

ground.png  the picture the tank stands on, at the game screen scale (3 px per game unit)
screen x/y  where the tank centre is on that picture; aim = math degrees (0 right, 90 up)
ppu         render px per Blender unit (90 = 4.5 px per game unit, the sprite scale of make_screens)
sprite      RGBA cut-out: the ground is hidden from the camera but still refracted and reflected,
            so the sprite carries the real background seen through the bubbles (paste it back at
            the same place, unrotated); full = with the ground, for close-ups
level       light level of the water 0..1 (default 1)
shots       optional "dx,dy,r,g,b,watts;..." lights of shots near the tank (screen px from its centre)

Weapons use the decided "Core gun" mount: the gun hangs inside its bubble on a slim gimbal ring,
the barrel leaves the film through a sealed collar. No gold rings.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(1, os.path.join(HERE, "..", "tanks"))
import bpy  # noqa: E402
import look_lib as ll  # noqa: E402
import parts_lib as pl  # noqa: E402
from parts_lib import Rx, Tr  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

REAL = os.path.join(HERE, "..", "out", "screens", "real")
DESIGNS = {t["id"]: t for t in json.load(open(os.path.join(REAL, "designs.json")))}
DESIGNS.update({t["id"]: t for t in json.load(open(os.path.join(REAL, "tanks.json")))})
GUNMAP = {3015: "rocket", 3011: "beam", 3005: "spread3", 2015: "thrower", 2016: "thrower", 4001: "basic", 4004: "spread3", 4013: "leech", 4022: "twin"}
GW = Matrix.Diagonal((1.3, 1.0, 1.3, 1.0))


def core_gun(k, p, c, r):
    """Core gun: hangs inside the bubble, barrel out through a sealed collar."""
    if p["type"] >= 6000:
        # a module, not a gun: a small dark sealed pod hanging in the middle
        k.sphere("gunmetal", r * 0.3, Tr(c.x, c.y, 0), 20)
        k.torus("steel", r * 0.3, r * 0.03, Tr(c.x, c.y, 0), 32)
        return
    s = r / 0.8
    G = Tr(c.x, c.y - 0.4 * s, 0) @ Matrix.Scale(s, 4) @ GW
    pl.GUNS[GUNMAP.get(p["type"], "basic")](k, G)
    # slim gimbal hoop across the breech, standing upright: from above it is only a short bar
    k.torus("steel", r * 0.62, r * 0.02, Tr(c.x, c.y - 0.1 * r, 0), 48, 8)
    # sealed collar where the barrel goes through the film
    fy = c.y + r * 0.985
    k.torus("steel", r * 0.17, r * 0.035, Tr(c.x, fy, 0), 32, 10)
    k.torus("rubber", r * 0.205, r * 0.02, Tr(c.x, fy - r * 0.01, 0), 32, 8)


def main():
    a = sys.argv[sys.argv.index("--") + 1 :]
    look, did, side, ground = a[0], a[1], a[2], a[3]
    sx, sy, aim, ppu, res, samples = float(a[4]), float(a[5]), float(a[6]), float(a[7]), int(a[8]), int(a[9])
    mode, out = a[10], a[11]
    level = float(a[12]) if len(a) > 12 else 1.0
    tint = {"player": ll.COOL, "enemy": ll.WARM}.get(side)
    ll.reset()
    pl.reset_mats()
    img = bpy.data.images.load(ground)
    w, h = img.size
    # sprites: (almost) no depth of field, so the ground seen through the film matches the
    # ground pasted round it; close-ups: a little, as in a macro photo
    ll.setup_scene(ground, sx, sy, w, h, res, ppu, level=level, samples=samples, transparent=(mode == "sprite"), fstop=(32.0 if mode == "sprite" else 8.0))
    d = DESIGNS[did]
    specs, weapons = ll.bubble_specs_from_design(d)
    before = set(bpy.data.objects.keys())
    kit = pl.Kit("gun")
    for p, c, r in weapons:
        core_gun(kit, p, c, r)
    kit.build()
    worn_metal()
    ll.build_cluster(specs, look, "tk", tint=tint, seed=float(sum(ord(ch) for ch in did) % 97))
    # a faint glow from each weapon's charge, caught in the rims (stronger in dark water)
    glow = GLOW.get(side, (0.8, 0.9, 1.0))
    for p, c, r in weapons:
        if p["type"] < 6000:
            ll.add_point("charge", (c.x, c.y - 0.15 * r, 0.0), glow, (1.5 + 10.0 * (1.0 - level)) * r, 0.05 * r)
    piv = bpy.data.objects.new("pivot", None)
    bpy.context.scene.collection.objects.link(piv)
    piv.rotation_euler = (0, 0, math.radians(aim - 90.0))
    for n in bpy.data.objects.keys():
        if n not in before and n != "pivot":
            bpy.data.objects[n].parent = piv
    # shots flying near the tank light its rims: "dx,dy,r,g,b,watts;..." in screen px from the tank
    if len(a) > 13 and a[13]:
        for item in a[13].split(";"):
            dx, dy, r_, g_, b_, wt = (float(x) for x in item.split(","))
            ll.add_point("shot", (dx * ll.U / ll.SCREEN_PPGU, -dy * ll.U / ll.SCREEN_PPGU, 0.35), (r_, g_, b_), wt, 0.08)
    ll.render(out, "%s %s %s" % (look, did, side))


GLOW = {"player": (0.35, 0.8, 1.0), "enemy": (1.0, 0.45, 0.6)}


def worn_metal():
    """Slightly worn brass and steel: roughness that varies, fine scratches, a thin film of
    water on top, and darkening where parts touch (the collar, the gimbal)."""
    from look_lib import N, L, mnode, mat_new

    def build(name, base, rough):
        m, nt = mat_new(name + "-worn")
        out = N(nt, "ShaderNodeOutputMaterial")
        p = N(nt, "ShaderNodeBsdfPrincipled")
        p.inputs["Metallic"].default_value = 1.0
        tc = N(nt, "ShaderNodeTexCoord")
        # roughness: blotchy wear
        nz = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
        nz.inputs["Scale"].default_value = 9.0
        nz.inputs["Detail"].default_value = 6.0
        L(nt, tc, "Object", nz, "Vector")
        rv = mnode(nt, "SUBTRACT", (nz, "Fac"), 0.5)
        rv = mnode(nt, "MULTIPLY", (rv, 0), rough * 1.4)
        # scratches: thin stretched noise lines, polished brighter and smoother
        mp = N(nt, "ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (60.0, 2.0, 60.0)
        mp.inputs["Rotation"].default_value = (0.3, 0.0, 0.7)
        L(nt, tc, "Object", mp, "Vector")
        sn = N(nt, "ShaderNodeTexNoise", noise_dimensions="3D")
        sn.inputs["Scale"].default_value = 3.0
        sn.inputs["Detail"].default_value = 2.0
        L(nt, mp, 0, sn, "Vector")
        sc = mnode(nt, "SUBTRACT", (sn, "Fac"), 0.63)
        sc = mnode(nt, "MULTIPLY", (sc, 0), 12.0, clamp=True)
        rr = mnode(nt, "ADD", (rv, 0), rough)
        rr = mnode(nt, "SUBTRACT", (rr, 0), (mnode(nt, "MULTIPLY", (sc, 0), rough * 0.6), 0))
        L(nt, mnode(nt, "MAXIMUM", (rr, 0), 0.05), 0, p, "Roughness")
        # contact darkening (tarnish and grime gather where parts touch)
        ao = N(nt, "ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.04
        ao.samples = 8
        dk = mnode(nt, "POWER", (ao, "AO"), 1.6)
        dk = mnode(nt, "MULTIPLY", (dk, 0), 0.65)
        dk = mnode(nt, "ADD", (dk, 0), 0.35)
        col = N(nt, "ShaderNodeVectorMath", operation="SCALE")
        col.inputs[0].default_value = base
        L(nt, dk, 0, col, "Scale")
        L(nt, col, 0, p, "Base Color")
        # thin water film: a clear coat with a few beads
        p.inputs["Coat Weight"].default_value = 0.55
        p.inputs["Coat Roughness"].default_value = 0.03
        p.inputs["Coat IOR"].default_value = 1.33
        vo = N(nt, "ShaderNodeTexVoronoi", feature="SMOOTH_F1")
        vo.inputs["Scale"].default_value = 70.0
        L(nt, tc, "Object", vo, "Vector")
        bp = N(nt, "ShaderNodeBump")
        bp.inputs["Strength"].default_value = 0.15
        bp.inputs["Distance"].default_value = 0.003
        L(nt, vo, "Distance", bp, "Height")
        L(nt, bp, "Normal", p, "Coat Normal")
        L(nt, p, 0, out, "Surface")
        return m

    news = {
        "brass": build("brass", (0.72, 0.52, 0.24), 0.32),
        "steel": build("steel", (0.62, 0.64, 0.66), 0.26),
        "gunmetal": build("gunmetal", (0.22, 0.23, 0.25), 0.34),
        "copper": build("copper", (0.75, 0.40, 0.28), 0.3),
    }
    for ob in bpy.data.objects:
        if ob.type != "MESH":
            continue
        for slot in ob.material_slots:
            if slot.material is None:
                continue
            for k, m in news.items():
                if slot.material.name.split(".")[0] == k:
                    slot.material = m


main()
