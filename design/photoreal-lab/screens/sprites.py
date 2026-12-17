"""Render the sprites for one mock-up scene (cut-outs, lit for the scene's depth).

blender -b -P sprites.py -- <S1|S2|S3> <r> <g> <b> <level> <rim> <outdir> [name ...]
tint r g b = mean colour of the background (0..1), level = light 0..1, rim = cold rim light 0..1.

The tanks are the game's own: the bubbles and the gold weapon symbols come from
out/screens/real/tanks.json (written by capture/capture.ts from src/game/data), rebuilt here as
photoreal film bubbles with a photoreal weapon where each gold symbol is, at the symbol's size.
One game unit is 0.05 Blender units; a sprite is 640 px at 4.5 px per game unit, tank forward = up.
"""
import sys
import os
import math
import json
import random

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "tanks"))
import bpy  # noqa: E402
import bubble_lib as bl  # noqa: E402
import parts_lib as pl  # noqa: E402
from parts_lib import Tr, Rx, Rz  # noqa: E402
from mount_common import GW, cap_shell, sph  # noqa: E402
from mathutils import Vector, Matrix  # noqa: E402

U = 0.05
PPU = 90.0  # px per Blender unit (4.5 px per game unit)
_REAL = os.path.join(HERE, "..", "out", "screens", "real")
TANKS = {t["id"]: t for t in json.load(open(os.path.join(_REAL, "designs.json")))}  # all built-in designs
TANKS.update({t["id"]: t for t in json.load(open(os.path.join(_REAL, "tanks.json")))})
PLAYER, E54, E53, E50, E48 = "A10000055", "E10000054", "E10000053", "E10000050", "E10000048"
INFERNO = "A10000059"
COOL, WARM = (0.45, 0.72, 1.0), (1.0, 0.55, 0.78)  # film tints for the player and the enemies (question 3)


def _q3(variant):
    """The five tanks of the S1 layout, for question 3: variant 'tint', 'glow' or 'plain'."""
    out = []
    for name, tid, style, side in (("player", PLAYER, "core", 0), ("e1", E54, "strap", 1), ("e2", E53, "diver", 1), ("e3", E50, "cradle", 1), ("e4", E48, "collar", 1)):
        o = dict(id=tid, style=style)
        if variant == "tint":
            o["tint"] = WARM if side else COOL
        if variant == "glow":
            o["ring"] = "glowhot" if side else "glow"
        out.append((name, o))
    return out


# name, options. style = the mount look of the weapons (core = mount 4 Core gun)
JOBS = {
    "S1": [
        ("player", dict(id=PLAYER, style="core")),
        ("e1", dict(id=E54, style="strap")),
        ("e2", dict(id=E53, style="diver")),
        ("e3", dict(id=E50, style="cradle")),
        ("e4", dict(id=E48, style="collar")),
        ("bp", dict(kind="bullet_player")),
        ("be", dict(kind="bullet_enemy")),
    ],
    "S2": [
        ("player", dict(id=PLAYER, style="core")),
        ("eA", dict(id=E50, style="cradle", dent=True)),
        ("eB", dict(id=E53, style="diver", pale=True)),
        ("eC", dict(id=E54, style="strap", pop=True)),
        ("eD", dict(id=E48, style="collar", bare=True)),
        ("gun", dict(kind="gun", gun="basic")),
        ("bp", dict(kind="bullet_player")),
        ("be", dict(kind="bullet_enemy")),
    ],
    "S3": [
        ("player", dict(id=PLAYER, style="core")),
        ("e1", dict(id=E50, style="cradle")),
        ("e2", dict(id=E54, style="strap")),
        ("bp", dict(kind="bullet_player")),
        ("be", dict(kind="bullet_enemy")),
    ],
    # question 1: the same tank, four ways to mount the weapons (big renders)
    "Q1": [
        ("core", dict(id=INFERNO, style="core", res=1000, ppu=150.0)),
        ("net", dict(id=INFERNO, style="net", res=1000, ppu=150.0)),
        ("diver", dict(id=INFERNO, style="diver", res=1000, ppu=150.0)),
        ("mix", dict(id=INFERNO, style=["strap", "foam", "net"], res=1000, ppu=150.0)),
    ],
    # question 3: light (L) and dark (D) water, three ways to tell the sides apart
    "Q3-tint-L": _q3("tint"),
    "Q3-tint-D": _q3("tint"),
    "Q3-glow-L": _q3("glow"),
    "Q3-glow-D": _q3("glow"),
    "Q3-plain-D": _q3("plain"),
    # question 4: the film sleeve round the tank, and the spray of droplets
    "Q4": [
        ("sleeve", dict(kind="sleeve", res=900, ppu=90.0)),
        ("drops", dict(kind="drops", res=900, ppu=90.0)),
    ],
}

GUNMAP = {3015: "rocket", 3011: "beam", 3005: "spread3", 2015: "thrower", 2016: "thrower", 4001: "basic", 4004: "spread3", 4013: "leech", 4022: "twin"}


def ripple(direction, depth, radius, amp, k):
    u = Vector(direction).normalized()

    def f(p):
        pn = p.normalized()
        phi = math.acos(max(-1.0, min(1.0, pn.dot(u))))
        g = math.exp(-((phi / radius) ** 2))
        w = amp * math.cos(k * phi) * math.exp(-phi / 0.55) * (1 if phi > radius * 0.7 else 0.3)
        return p - pn * (depth * g - w)

    return f


def snapshot():
    return set(bpy.data.objects.keys())


def parent_new(before, yaw, tilt=0.0, loc=(0, 0, 0)):
    emp = bpy.data.objects.new("pivot", None)
    bpy.context.scene.collection.objects.link(emp)
    emp.rotation_euler = (tilt, 0, yaw)
    emp.location = loc
    for n in bpy.data.objects.keys():
        if n not in before and n != "pivot":
            bpy.data.objects[n].parent = emp


# ------------------------------------------------------------- weapon bits ----


def trim(k, style, c, r):
    """The mount's metalwork round a weapon bubble of radius r at c (tank forward = +Y)."""
    ring = Tr(c.x, c.y, 0) @ Rx(math.pi / 2)
    if style == "core":
        # gimbal ring round the breech and a sealed collar where the barrel leaves the bubble
        k.torus("brass", r * 0.62, r * 0.05, ring, 40)
        fc = Tr(c.x, c.y + r * 0.98, 0)
        k.torus("brass", r * 0.2, r * 0.055, fc, 28)
        for i in range(8):
            a = 2 * math.pi * i / 8
            k.sphere("steel", r * 0.04, Tr(c.x + r * 0.26 * math.cos(a), c.y + r * 0.98, r * 0.26 * math.sin(a)), 8)
    elif style == "strap":
        for dy in (-0.32, 0.28):
            k.torus("brass", r * 1.0, r * 0.045, Tr(c.x, c.y + dy * r, 0) @ Rz(-math.pi / 2) @ Rx(0), 40)
            for sx in (-1, 1):
                k.sphere("steel", r * 0.06, Tr(c.x + sx * r * 0.98, c.y + dy * r, r * 0.1), 8)
    elif style == "diver":
        cap_shell(k, "brass", r * 1.0, r * 1.06, 34, Tr(c.x, c.y, 0), seg=40)
        for a in range(15, 360, 45):
            p = sph(32, a, r * 1.06, (c.x, c.y, 0))
            k.sphere("steel", r * 0.035, Tr(*p), 8)
    elif style == "cradle":
        k.torus("brass", r * 0.98, r * 0.04, ring, 40)
        for sx in (-1, 1):
            k.cyl("brass", r * 0.06, r * 0.4, Tr(c.x + sx * r * 0.98, c.y, 0) @ Rz(0), 12)
    elif style == "net":
        # a net of thin brass lines over the weapon bubble, with small glass floats at the knots
        for lat in (-0.5, 0.0, 0.5):
            rr = r * math.sqrt(1 - lat * lat) * 1.01
            k.torus("brass", rr, r * 0.022, Tr(c.x, c.y + lat * r, 0), 40)
            for j in range(6):
                a = 2 * math.pi * (j + 0.5 * (lat != 0)) / 6
                k.sphere("glass", r * 0.1, Tr(c.x + rr * math.cos(a), c.y + lat * r, rr * math.sin(a)), 12)
        for j in range(3):
            k.torus("brass", r * 1.01, r * 0.022, Tr(c.x, c.y, 0) @ Matrix.Rotation(math.pi * j / 3, 4, "Y") @ Rz(math.pi / 2), 40)
    elif style == "foam":
        # a collar of small foam bubbles where the barrel leaves the weapon bubble
        for j in range(10):
            a = 2 * math.pi * j / 10
            k.sphere("glass", r * 0.12, Tr(c.x + r * 0.3 * math.cos(a), c.y + r * 0.96, r * 0.3 * math.sin(a)), 14)
        for j in range(5):
            a = 2 * math.pi * (j + 0.5) / 5
            k.sphere("glass", r * 0.08, Tr(c.x + r * 0.2 * math.cos(a), c.y + r * 1.06, r * 0.2 * math.sin(a)), 12)
        k.torus("brass", r * 0.24, r * 0.03, Tr(c.x, c.y + r * 0.92, 0), 24)
    else:  # collar
        k.torus("brass", r * 0.22, r * 0.05, Tr(c.x, c.y + r * 0.95, 0), 24)


def weapon(k, p, c, r, style, ring="brass"):
    """A photoreal weapon at the gold symbol: gold ring (or a glowing ring), mount metalwork, the gun."""
    if ring == "brass":
        k.torus("brass", r * 0.86, r * 0.12, Tr(c.x, c.y, 0) @ Rx(math.pi / 2), 48)
    else:
        k.torus(ring, r * 0.86, r * 0.07, Tr(c.x, c.y, 0) @ Rx(math.pi / 2), 48)
    typ = p["type"]
    s = r / 0.8
    G = Tr(c.x, c.y - 0.4 * s, 0) @ Matrix.Scale(s, 4) @ GW
    if typ >= 6000:
        k.sphere("brass", r * 0.36, Tr(c.x, c.y, 0), 16)
        return
    if typ == 4026:  # spike
        k.lathe("steel", [(-0.2, 0.0), (-0.2, 0.3), (0.2, 0.28), (1.7, 0.0)], G, 28)
        k.torus("brass", 0.3, 0.04, G @ Tr(0, 0.1, 0))
    else:
        pl.GUNS[GUNMAP.get(typ, "basic")](k, G)
    trim(k, style, c, r)


# ---------------------------------------------------------------- the tanks ----


def real_tank(name, o):
    d = TANKS[o["id"]]
    specs, weapons = [], []
    for i, p in enumerate(d["parts"]):
        if p["weapon"] and o.get("bare"):
            continue
        r = p["r"] * U
        c = Vector((p["y"] * U, p["x"] * U, 0.0))
        # skip a bubble that sits on another of the same size
        if any((s["c"] - c).length < 1e-3 and abs(s["r"] - r) < 1e-3 for s in specs):
            continue
        spec = dict(c=c, r=r, seed=1.0 + i * 1.73)
        t = p["type"]
        if p["weapon"]:
            spec["film"] = dict(gain=2.4, drain=0.8)
        elif 1100 <= t < 1200:
            spec["film"] = dict(gain=3.8, drain=1.4)  # the "dark" bubbles: a deeper film
        else:
            spec["film"] = dict(gain=2.6, drain=1.0, pale=0.25)
        if o.get("tint"):
            spec["film"]["tint"] = o["tint"]
        if o.get("pale"):
            spec["film"] = dict(drain=1.9, gain=1.7, pale=0.7)
        specs.append(spec)
        if p["weapon"]:
            weapons.append((p, c, r))
    body = [s for s in specs if not any(abs(s["c"].x - w[1].x) < 1e-6 and abs(s["c"].y - w[1].y) < 1e-6 for w in weapons)]
    big = max(body, key=lambda s: s["r"]) if body else specs[0]
    if o.get("dent"):
        d_ = ripple((-0.5, 0.45, 0.74), 0.2 * big["r"], 0.38, 0.05 * big["r"], 13)
        big["deform"] = bl.compose(big.get("deform"), d_)
    kit = pl.Kit("tk")
    if o.get("pop"):
        # about half the film of the biggest bubble is gone: a ragged edge curled into a thick bead,
        # and a spray of droplets thrown out of the opening
        hd = Vector((0.55, -0.55, 0.62)).normalized()
        big["holes"] = [(hd, 1.5)]
        big["hole_noise"] = 0.45
        big["rim_bead"] = max(0.03, 0.052 * big["r"])
        rnd = random.Random(4)
        br = big["r"]
        side = hd.cross(Vector((0, 0, 1))).normalized()
        up = hd.cross(side).normalized()
        for i in range(90):
            spread = rnd.uniform(0.0, 0.95)
            a = rnd.uniform(0, 6.283)
            dd = (hd + (side * math.cos(a) + up * math.sin(a)) * spread).normalized()
            pp = big["c"] + dd * br * rnd.uniform(0.95, 2.1)
            kit.sphere("glass", rnd.choice((0.02, 0.03, 0.04, 0.055, 0.085)) * rnd.uniform(0.8, 1.2) * max(0.6, br), Tr(*pp), 12)
    for wi, (p, c, r) in enumerate(weapons):
        st = o["style"]
        if isinstance(st, list):
            st = st[wi % len(st)]
        weapon(kit, p, c, r, st, o.get("ring", "brass"))
    ext = max(max(abs(s["c"].x) + s["r"], abs(s["c"].y) + s["r"]) for s in specs)
    print("EXTENT %s %.2f BU of %.2f" % (name, ext, 640 / PPU / 2))
    kit.build()
    bl.build_cluster(specs, name)


def make(name, o, env, outdir):
    bl.reset()
    pl.reset_mats()
    kind = o.get("kind", "tank")
    bullet = kind.startswith("bullet")
    res = o.get("res", 256 if bullet else 640)
    ppu = o.get("ppu", 160.0 if bullet else PPU)
    sc = bl.setup_scene((0, 0, 0), res, 56 if not bullet else 48, transparent=True, px_per_unit=ppu, env=env)
    before = snapshot()
    if kind == "tank":
        real_tank(name, o)
    elif kind == "gun":
        kit = pl.Kit("gun")
        pl.GUNS[o["gun"]](kit, pl.Tr(0, -0.5, 0) @ GW)
        kit.build()
    elif kind == "sleeve":
        # the film that clings round a tank passing through the wall: one clear bubble, 2.9 BU radius
        bl.build_cluster([dict(c=Vector((0, 0, 0)), r=2.9, seed=11.0, film=dict(gain=5.0, drain=1.6, pale=0.3))], "sleeve")
    elif kind == "drops":
        # a spray of droplets thrown out of a torn film: a fan up (+Y) from the origin
        kit = pl.Kit("drops")
        rnd = random.Random(8)
        for i in range(120):
            ang = rnd.uniform(-1.3, 1.3)
            dd = rnd.uniform(3.0, 4.5)
            rr = rnd.choice((0.07, 0.1, 0.14, 0.2, 0.28)) * rnd.uniform(0.8, 1.2)
            kit.sphere("glass", rr, Tr(dd * math.sin(ang), dd * math.cos(ang), 0), 14)
        kit.build()
    elif kind == "bullet_player":
        kit = pl.Kit("bp")
        # teardrop: round head forward (+Y), tapering tail
        prof = []
        for i in range(25):
            t = i / 24
            y = -0.55 + 1.05 * t
            r = 0.24 * math.sin(math.pi * t ** 0.62) ** 0.9
            prof.append((y, r))
        kit.lathe("glass", prof, pl.Rx(0), 40)
        prof2 = [(y * 0.7 + 0.05, r * 0.55) for (y, r) in prof]
        kit.lathe("glow", prof2, pl.Rx(0), 24)
        kit.build()
    elif kind == "bullet_enemy":
        kit = pl.Kit("be")
        kit.sphere("glowhot", 0.15, pl.Tr(0, 0, 0), 16)
        kit.build()
        bl.build_cluster([dict(c=Vector((0, 0, 0)), r=0.42, seed=7.0)], "be")
    if kind in ("tank", "gun"):
        parent_new(before, yaw=0.0, tilt=(math.radians(50) if kind == "gun" else 0.0))
    path = os.path.join(outdir, name + ".png")
    bl.render(path, name)


def main():
    a = sys.argv[sys.argv.index("--") + 1 :]
    scene, r, g, b, level, rim, outdir = a[0], float(a[1]), float(a[2]), float(a[3]), float(a[4]), float(a[5]), a[6]
    only = a[7:]
    env = dict(tint=(r, g, b), level=level, rim=rim)
    os.makedirs(outdir, exist_ok=True)
    for name, o in JOBS[scene]:
        if only and name not in only:
            continue
        make(name, o, env, outdir)


main()
