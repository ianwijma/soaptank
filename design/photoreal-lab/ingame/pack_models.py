"""Photoreal test, the live guns (decisions 197, 201, 203): the final model files.

Run: python3 design/photoreal-lab/ingame/pack_models.py <work_dir> [out_dir]
  work_dir: export_guns.py's output (<id>.glb with PNG maps, <id>.json)
  out_dir:  default public/photoreal
Writes:
  guns/<id>.glb      per weapon part: the same mesh, quantized (KHR_mesh_quantization: positions as
                     normalized shorts with the node's uniform scale and offset, normals as bytes,
                     UVs as unsigned shorts, _ACCENT as an unsigned byte), no tangents, and its maps
                     as WebP (EXT_texture_webp): baseColor sRGB, ORM and normal linear.
  gun-models.json    the table the game reads: per part ID its file, pivot (the origin: the part's
                     centre, in units of its radius), muzzles ([forward, side] in units), scale (the
                     heavy cannons grow), tint (the accent's colour: "side" or a fixed one) and body
                     (how far its housing reaches from the pivot, for the sprite fallback).
The maps get more contrast than the bake (the live shader's small studio flattens metal): the base
colour spreads around its mean in linear light, the occlusion deepens, the roughness spreads and the
normals stand up a little more.
"""

import io
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image

WORK = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else "public/photoreal"
SCALE = {2014: 1.1, 3008: 1.15, 3017: 1.2}  # as bake_guns.py
TINT = {2015: "#9be3ff", 2024: "#efe4ff", 4018: "#54478c"}  # as pack_guns.py
BARREL_START = 0.6  # as render/photoreal/gun-geometry.ts
QUALITY = {"base": 74, "orm": 66, "normal": 76}  # fits the set in about 12 MB (decision 203)
CONTRAST = 0.35  # base colour: c * (lum / mean lum) ** CONTRAST, in linear light
AO_POWER = 1.4
ROUGH_SPREAD = 1.35
NORMAL_GAIN = 1.3


def read_glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20 : 20 + n])
    at = 20 + ((n + 3) & ~3)
    m = struct.unpack("<I", b[at : at + 4])[0]
    return j, b[at + 8 : at + 8 + m]


def accessor(j, bin_, i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a["componentType"]]
    size = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    arr = np.frombuffer(bin_, dt, a["count"] * size, start)
    return arr.reshape(a["count"], size) if size > 1 else arr


def image(j, bin_, name_end):
    for im in j["images"]:
        if im["name"].endswith(name_end):
            v = j["bufferViews"][im["bufferView"]]
            s = v.get("byteOffset", 0)
            return np.asarray(Image.open(io.BytesIO(bin_[s : s + v["byteLength"]])).convert("RGB"), np.float32) / 255
    raise KeyError(name_end)


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def webp(arr, quality):
    out = io.BytesIO()
    Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").save(out, "WEBP", quality=quality, method=6)
    return out.getvalue()


def maps(j, bin_):
    base = to_linear(image(j, bin_, "-base"))
    lum = base @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mean = max(float(np.median(lum)), 1e-3)
    base = base * (np.clip(lum / mean, 1e-3, 8) ** CONTRAST)[..., None]
    orm = image(j, bin_, "-orm").copy()
    orm[..., 0] = orm[..., 0] ** AO_POWER
    rough = orm[..., 1]
    orm[..., 1] = np.clip(np.median(rough) + (rough - np.median(rough)) * ROUGH_SPREAD, 0.08, 1)
    n = image(j, bin_, "-normal") * 2 - 1
    n[..., :2] *= NORMAL_GAIN
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    return {
        "base": webp(to_srgb(base), QUALITY["base"]),
        "orm": webp(orm, QUALITY["orm"]),
        "normal": webp(n * 0.5 + 0.5, QUALITY["normal"]),
    }


def pack(pid):
    j, bin_ = read_glb(os.path.join(WORK, "%d.glb" % pid))
    prim = j["meshes"][0]["primitives"][0]
    at = prim["attributes"]
    pos = accessor(j, bin_, at["POSITION"]).astype(np.float64)
    nor = accessor(j, bin_, at["NORMAL"])
    uv = accessor(j, bin_, at["TEXCOORD_0"])
    acc = accessor(j, bin_, at["_ACCENT"])
    idx = accessor(j, bin_, prim["indices"]).astype(np.uint16)
    lo, hi = pos.min(0), pos.max(0)
    centre = (lo + hi) / 2
    half = float((hi - lo).max() / 2) or 1.0
    qpos = np.round((pos - centre) / half * 32767).astype(np.int16)
    count = len(pos)
    # interleave-free views, each element padded to 4 bytes (glTF vertex alignment)
    pos4 = np.zeros((count, 4), np.int16)
    pos4[:, :3] = qpos
    nor4 = np.zeros((count, 4), np.int8)
    nor4[:, :3] = np.round(np.clip(nor, -1, 1) * 127)
    uvq = np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)
    acc4 = np.zeros((count, 4), np.uint8)
    acc4[:, 0] = np.round(np.clip(acc, 0, 1) * 255)
    blobs = [pos4.tobytes(), nor4.tobytes(), uvq.tobytes(), acc4.tobytes(), idx.tobytes()]
    images = maps(j, bin_)
    blobs += [images["normal"], images["orm"], images["base"]]
    views, data = [], b""
    for k, blob in enumerate(blobs):
        view = {"buffer": 0, "byteOffset": len(data), "byteLength": len(blob)}
        if k < 4:
            view.update(byteStride={0: 8, 1: 4, 2: 4, 3: 4}[k], target=34962)
        elif k == 4:
            view["target"] = 34963
        views.append(view)
        data += blob + b"\0" * (-len(blob) % 4)
    accessors = [
        {"bufferView": 0, "componentType": 5122, "normalized": True, "count": count, "type": "VEC3", "min": qpos.min(0).tolist(), "max": qpos.max(0).tolist()},
        {"bufferView": 1, "componentType": 5120, "normalized": True, "count": count, "type": "VEC3"},
        {"bufferView": 2, "componentType": 5123, "normalized": True, "count": count, "type": "VEC2"},
        {"bufferView": 3, "componentType": 5121, "normalized": True, "count": count, "type": "SCALAR"},
        {"bufferView": 4, "componentType": 5123, "count": len(idx), "type": "SCALAR"},
    ]
    node = j["nodes"][0]
    tex = lambda i: {"sampler": 0, "extensions": {"EXT_texture_webp": {"source": i}}}
    gltf = {
        "asset": {"version": "2.0", "generator": "soaptank pack_models.py"},
        "extensionsUsed": ["KHR_mesh_quantization", "EXT_texture_webp"],
        "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_webp"],
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": node["name"], "mesh": 0, "translation": centre.tolist(), "scale": [half] * 3, "extras": node["extras"]}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2, "_ACCENT": 3}, "indices": 4, "material": 0}]}],
        "materials": [
            {
                "name": str(pid),
                "doubleSided": True,
                "normalTexture": {"index": 0},
                "occlusionTexture": {"index": 1},
                "pbrMetallicRoughness": {"baseColorTexture": {"index": 2}, "metallicRoughnessTexture": {"index": 1}},
            }
        ],
        "textures": [tex(0), tex(1), tex(2)],
        "images": [{"bufferView": 5 + k, "mimeType": "image/webp"} for k in range(3)],
        "samplers": [{"magFilter": 9729, "minFilter": 9987}],
        "buffers": [{"byteLength": len(data)}],
        "bufferViews": views,
        "accessors": accessors,
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(data))
    glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(data), 0x004E4942) + data
    path = os.path.join(OUT, "guns", "%d.glb" % pid)
    with open(path, "wb") as f:
        f.write(glb)
    # the housing's reach in the game's axes (forward = -z, side = x), as gun-geometry.ts
    fwd, side = -pos[:, 2], pos[:, 0]
    body = float(np.hypot(fwd, side)[fwd <= BARREL_START].max(initial=0)) or 1.0
    info = json.load(open(os.path.join(WORK, "%d.json" % pid)))
    entry = dict(
        file="%d.glb" % pid,
        pivot=[0, 0],
        muzzles=info["muzzles"],
        scale=SCALE.get(pid, 1.0),
        tint=TINT.get(pid, "side"),
        body=round(body, 3),
    )
    sizes = {k: len(v) for k, v in images.items()}
    return entry, len(glb), sizes, info["triangles"], info["texture"]


if __name__ == "__main__":
    os.makedirs(os.path.join(OUT, "guns"), exist_ok=True)
    ids = sorted(int(f[:-5]) for f in os.listdir(WORK) if f.endswith(".json"))
    models, total, maps_total = {}, 0, 0
    for pid in ids:
        entry, size, sizes, tris, texture = pack(pid)
        models[str(pid)] = entry
        total += size
        maps_total += sum(sizes.values())
        print(pid, size, sizes, tris, texture, entry["body"], flush=True)
    table = {"base": "/photoreal/guns/", "models": models}
    with open(os.path.join(OUT, "gun-models.json"), "w") as f:
        json.dump(table, f, indent=1)
        f.write("\n")
    print("models", len(ids), "total", total, "bytes; maps", maps_total)
