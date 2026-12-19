// A minimal .glb reader for the photoreal test's live guns (docs/photoreal-test-spec.md, package
// 9). No library: the 12-byte header, the JSON chunk and the BIN chunk, then the accessors of the
// first mesh's first primitive read into plain Float32Arrays. Pure bytes in, numbers out: no
// Pixi, no DOM, so a test can feed it a tiny hand-built file.
//
// What it understands: float and (KHR_mesh_quantization) normalized or plain byte, short and
// unsigned accessors, a bufferView stride, indices as u8, u16 or u32, the node transform of the
// mesh's node (the place a quantized file keeps its scale and offset), custom attributes such as
// `_ACCENT`, and images that are embedded (a bufferView) or named by a URI. What it does not:
// sparse accessors, several primitives, skins, animation, cameras, KTX2 (that needs a library).

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** The parts of a glTF document this reader looks at. */
export interface GltfJson {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: { primitives: GltfPrimitive[] }[];
  materials?: GltfMaterial[];
  textures?: { source?: number; extensions?: Record<string, { source?: number }> }[];
  images?: { uri?: string; bufferView?: number; mimeType?: string; name?: string }[];
  accessors?: GltfAccessor[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  extensionsRequired?: string[];
}

export interface GltfNode {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: { part?: number; muzzles?: number[] };
}

export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
}

export interface GltfMaterial {
  normalTexture?: { index: number };
  occlusionTexture?: { index: number };
  pbrMetallicRoughness?: {
    baseColorTexture?: { index: number };
    metallicRoughnessTexture?: { index: number };
  };
}

export interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT2' | 'MAT3' | 'MAT4';
  sparse?: unknown;
}

export interface GltfDocument {
  json: GltfJson;
  bin: Uint8Array;
}

/** An image of the file: its bytes (embedded) or its URI (external or a data URI). */
export interface GltfImage {
  mime: string;
  bytes?: Uint8Array;
  uri?: string;
}

/** The first mesh of a file, as numbers. */
export interface GltfMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** The `_ACCENT` attribute, one number per vertex (zeros when the file has none). */
  accent: Float32Array;
  /** Triangle corners, into the vertices. */
  indices: Uint16Array | Uint32Array;
  base?: GltfImage;
  normal?: GltfImage;
  /** Occlusion in R, roughness in G, metallic in B (glTF's layout). */
  orm?: GltfImage;
  extras: { part?: number; muzzles?: number[] };
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 } as const;
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/** Splits a .glb into its JSON and its binary chunk. Throws on anything that is not a glb 2. */
export function parseGlb(file: ArrayBuffer | ArrayBufferView): GltfDocument {
  const bytes =
    file instanceof ArrayBuffer
      ? new Uint8Array(file)
      : new Uint8Array(file.buffer, file.byteOffset, file.byteLength);
  if (bytes.length < 20) throw new Error('glb: too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) throw new Error('glb: not a glb file');
  if (view.getUint32(4, true) !== 2) throw new Error('glb: not version 2');
  const total = Math.min(view.getUint32(8, true), bytes.length);
  let json: GltfJson | null = null;
  let bin: Uint8Array = new Uint8Array(0);
  for (let at = 12; at + 8 <= total;) {
    const length = view.getUint32(at, true),
      type = view.getUint32(at + 4, true),
      start = at + 8;
    if (start + length > total) throw new Error('glb: chunk runs past the end');
    if (type === JSON_CHUNK)
      json = JSON.parse(new TextDecoder().decode(bytes.subarray(start, start + length)));
    else if (type === BIN_CHUNK && bin.length === 0) bin = bytes.subarray(start, start + length);
    at = start + ((length + 3) & ~3);
  }
  if (!json) throw new Error('glb: no JSON chunk');
  const needed = (json.extensionsRequired ?? []).filter(
    (name) => name !== 'EXT_texture_webp' && name !== 'KHR_mesh_quantization',
  );
  if (needed.length) throw new Error(`glb: needs ${needed.join(', ')}, which this reader lacks`);
  return { json, bin };
}

/** One accessor as floats (normalized integers scaled to 0..1 or -1..1), `size` numbers each. */
export function readAccessor(
  doc: GltfDocument,
  index: number,
): { data: Float32Array; size: number; count: number } {
  const accessor = doc.json.accessors?.[index];
  if (!accessor) throw new Error(`glb: no accessor ${index}`);
  if (accessor.sparse) throw new Error('glb: sparse accessors are not supported');
  const size = COMPONENTS[accessor.type],
    width = BYTES[accessor.componentType];
  if (!size || !width) throw new Error(`glb: accessor ${index} has an unknown type`);
  const out = new Float32Array(accessor.count * size);
  if (accessor.bufferView === undefined) return { data: out, size, count: accessor.count };
  const bufferView = doc.json.bufferViews?.[accessor.bufferView];
  if (!bufferView) throw new Error(`glb: no bufferView ${accessor.bufferView}`);
  const stride = bufferView.byteStride || size * width,
    origin = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0),
    last = origin + (accessor.count - 1) * stride + size * width;
  if (accessor.count > 0 && last > doc.bin.length)
    throw new Error('glb: accessor runs past the BIN');
  const view = new DataView(doc.bin.buffer, doc.bin.byteOffset, doc.bin.byteLength);
  const normalized = !!accessor.normalized;
  for (let i = 0; i < accessor.count; i++)
    for (let c = 0; c < size; c++) {
      const at = origin + i * stride + c * width;
      let v: number;
      switch (accessor.componentType) {
        case 5126:
          v = view.getFloat32(at, true);
          break;
        case 5120:
          v = view.getInt8(at);
          if (normalized) v = Math.max(v / 127, -1);
          break;
        case 5121:
          v = view.getUint8(at);
          if (normalized) v /= 255;
          break;
        case 5122:
          v = view.getInt16(at, true);
          if (normalized) v = Math.max(v / 32767, -1);
          break;
        case 5123:
          v = view.getUint16(at, true);
          if (normalized) v /= 65535;
          break;
        default:
          v = view.getUint32(at, true);
      }
      out[i * size + c] = v;
    }
  return { data: out, size, count: accessor.count };
}

/** The indices as u16 when they fit, else u32. */
function readIndices(doc: GltfDocument, index: number): Uint16Array | Uint32Array {
  const { data } = readAccessor(doc, index);
  let top = 0;
  for (let i = 0; i < data.length; i++) if (data[i]! > top) top = data[i]!;
  return top < 65536 ? Uint16Array.from(data) : Uint32Array.from(data);
}

type Matrix = number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  return out;
}

/** A node's local matrix (column-major), from `matrix` or translation, rotation and scale. */
export function nodeMatrix(node: GltfNode): Matrix {
  if (node.matrix?.length === 16) return node.matrix.slice();
  const [tx, ty, tz] = node.translation ?? [0, 0, 0],
    [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1],
    [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const xx = qx * qx,
    yy = qy * qy,
    zz = qz * qz,
    xy = qx * qy,
    xz = qx * qz,
    yz = qy * qz,
    wx = qw * qx,
    wy = qw * qy,
    wz = qw * qz;
  return [
    (1 - 2 * (yy + zz)) * sx,
    2 * (xy + wz) * sx,
    2 * (xz - wy) * sx,
    0,
    2 * (xy - wz) * sy,
    (1 - 2 * (xx + zz)) * sy,
    2 * (yz + wx) * sy,
    0,
    2 * (xz + wy) * sz,
    2 * (yz - wx) * sz,
    (1 - 2 * (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

/** The first node (depth first from the scene) that holds a mesh, with the matrix down to it. */
function findMeshNode(json: GltfJson): { node: GltfNode; world: Matrix } | null {
  const nodes = json.nodes ?? [];
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i);
  const walk = (
    index: number,
    parent: Matrix,
    depth: number,
  ): { node: GltfNode; world: Matrix } | null => {
    const node = nodes[index];
    if (!node || depth > 32) return null;
    const world = multiply(parent, nodeMatrix(node));
    if (node.mesh !== undefined) return { node, world };
    for (const child of node.children ?? []) {
      const found = walk(child, world, depth + 1);
      if (found) return found;
    }
    return null;
  };
  for (const root of roots) {
    const found = walk(root, IDENTITY, 0);
    if (found) return found;
  }
  return null;
}

function imageOf(doc: GltfDocument, textureIndex: number | undefined): GltfImage | undefined {
  if (textureIndex === undefined) return undefined;
  const texture = doc.json.textures?.[textureIndex];
  const source = texture?.source ?? texture?.extensions?.EXT_texture_webp?.source;
  const image = source === undefined ? undefined : doc.json.images?.[source];
  if (!image) return undefined;
  if (image.bufferView !== undefined) {
    const view = doc.json.bufferViews?.[image.bufferView];
    if (!view) throw new Error('glb: an image names a bufferView that is not there');
    const start = view.byteOffset ?? 0;
    return {
      mime: image.mimeType ?? 'application/octet-stream',
      bytes: doc.bin.subarray(start, start + view.byteLength),
    };
  }
  return { mime: image.mimeType ?? '', uri: image.uri };
}

/**
 * The first primitive of the file's first mesh as numbers, taken through its node's transform
 * (positions fully, normals by the rotation part), plus the images of its material.
 */
export function readGltfMesh(file: ArrayBuffer | ArrayBufferView): GltfMeshData {
  const doc = parseGlb(file),
    found = findMeshNode(doc.json);
  if (!found) throw new Error('glb: no mesh in the scene');
  const primitive = doc.json.meshes?.[found.node.mesh!]?.primitives?.[0];
  if (!primitive) throw new Error('glb: the mesh has no primitive');
  if (primitive.mode !== undefined && primitive.mode !== 4)
    throw new Error('glb: only triangle lists are supported');
  const at = primitive.attributes;
  if (at.POSITION === undefined) throw new Error('glb: no POSITION');
  const position = readAccessor(doc, at.POSITION),
    count = position.count;
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2),
    accent = new Float32Array(count);
  const m = found.world;
  for (let i = 0; i < count; i++) {
    const x = position.data[i * 3]!,
      y = position.data[i * 3 + 1]!,
      z = position.data[i * 3 + 2]!;
    positions[i * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    positions[i * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    positions[i * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
  }
  if (at.NORMAL !== undefined) {
    const n = readAccessor(doc, at.NORMAL).data;
    for (let i = 0; i < count; i++) {
      const x = n[i * 3]!,
        y = n[i * 3 + 1]!,
        z = n[i * 3 + 2]!;
      const nx = m[0]! * x + m[4]! * y + m[8]! * z,
        ny = m[1]! * x + m[5]! * y + m[9]! * z,
        nz = m[2]! * x + m[6]! * y + m[10]! * z,
        len = Math.hypot(nx, ny, nz) || 1;
      normals[i * 3] = nx / len;
      normals[i * 3 + 1] = ny / len;
      normals[i * 3 + 2] = nz / len;
    }
  } else for (let i = 0; i < count; i++) normals[i * 3 + 2] = 1;
  if (at.TEXCOORD_0 !== undefined) uvs.set(readAccessor(doc, at.TEXCOORD_0).data);
  if (at._ACCENT !== undefined) {
    const a = readAccessor(doc, at._ACCENT);
    for (let i = 0; i < count; i++) accent[i] = a.data[i * a.size]!;
  }
  let indices: Uint16Array | Uint32Array;
  if (primitive.indices !== undefined) indices = readIndices(doc, primitive.indices);
  else {
    indices = count < 65536 ? new Uint16Array(count) : new Uint32Array(count);
    for (let i = 0; i < count; i++) indices[i] = i;
  }
  if (indices.length % 3 !== 0) throw new Error('glb: the index count is not a multiple of 3');
  for (let i = 0; i < indices.length; i++)
    if (indices[i]! >= count) throw new Error('glb: an index points past the vertices');
  const material =
    primitive.material === undefined ? undefined : doc.json.materials?.[primitive.material];
  const pbr = material?.pbrMetallicRoughness;
  return {
    positions,
    normals,
    uvs,
    accent,
    indices,
    base: imageOf(doc, pbr?.baseColorTexture?.index),
    normal: imageOf(doc, material?.normalTexture?.index),
    orm: imageOf(doc, pbr?.metallicRoughnessTexture?.index ?? material?.occlusionTexture?.index),
    extras: found.node.extras ?? {},
  };
}
