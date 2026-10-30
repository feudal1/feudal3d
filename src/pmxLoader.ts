import * as THREE from "three";

/**
 * PMX（MikuMikuDance）静态参考。顶点用绑定姿势，不做骨骼动画。
 * 坐标系按 MMD 惯例从左手系翻到 three.js 右手系（Z 取反、三角形对调绕序）。
 * 贴图不在文件里，按相对路径到同一次选择或拖入的文件里找。
 */

const relativePaths = new WeakMap<File, string>();

export function rememberModelRelativePath(file: File, path: string): void {
  if (path) relativePaths.set(file, path.replace(/\\/g, "/"));
}

export function modelRelativePath(file: File): string {
  return relativePaths.get(file) || file.webkitRelativePath || file.name;
}

export type PmxPart = {
  name: string;
  diffuse: [number, number, number, number];
  specular: [number, number, number];
  shininess: number;
  doubleSided: boolean;
  texturePath: string | null;
  indexStart: number;
  indexCount: number;
};

export type PmxModel = {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array | Uint32Array;
  parts: PmxPart[];
};

const IMAGE_EXT = /\.(png|jpe?g|bmp|tga|webp|gif)$/i;

class PmxReader {
  private offset = 0;
  encoding = 0;
  private readonly view: DataView;

  constructor(view: DataView) {
    this.view = view;
  }

  private need(bytes: number): void {
    if (this.offset + bytes > this.view.byteLength) throw new Error("PMX 数据被截断");
  }

  u8(): number {
    this.need(1);
    return this.view.getUint8(this.offset++);
  }

  u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  f32(): number {
    this.need(4);
    const value = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return value;
  }

  skip(bytes: number): void {
    if (bytes < 0) throw new Error("PMX 数据被截断");
    this.need(bytes);
    this.offset += bytes;
  }

  index(size: number, signed: boolean): number {
    if (size === 1) {
      const value = this.u8();
      return signed && value > 127 ? value - 256 : value;
    }
    if (size === 2) {
      this.need(2);
      const value = signed ? this.view.getInt16(this.offset, true) : this.view.getUint16(this.offset, true);
      this.offset += 2;
      return value;
    }
    if (size === 4) {
      this.need(4);
      const value = signed ? this.view.getInt32(this.offset, true) : this.view.getUint32(this.offset, true);
      this.offset += 4;
      return value;
    }
    throw new Error(`PMX 索引宽度无效：${size}`);
  }

  text(): string {
    const size = this.u32();
    this.need(size);
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.offset, size);
    this.offset += size;
    const decoded = new TextDecoder(this.encoding === 1 ? "utf-8" : "utf-16le").decode(bytes);
    return decoded.replace(/^\uFEFF/, "").replace(/\0+$/g, "");
  }
}

function indexSize(value: number, label: string): number {
  if (value === 1 || value === 2 || value === 4) return value;
  throw new Error(`PMX ${label}索引宽度无效：${value}`);
}

/** 读 PMX 2.0 / 2.1 的网格和材质。蒙皮只跳过，顶点位置已是绑定姿势。 */
export function parsePmx(buffer: ArrayBuffer): PmxModel {
  if (buffer.byteLength < 4) throw new Error("不是 PMX 文件");
  const head = new Uint8Array(buffer, 0, 4);
  const magic = String.fromCharCode(head[0], head[1], head[2], head[3]);
  if (magic.startsWith("Pmd")) throw new Error("这是 PMD，请在 PMX 编辑器里另存为 PMX");
  if (buffer.byteLength < 8 || magic !== "PMX ") throw new Error("不是 PMX 文件");
  const version = new DataView(buffer).getFloat32(4, true);
  if (!(version >= 2 && version < 3)) throw new Error(`不支持的 PMX 版本 ${version}`);

  const reader = new PmxReader(new DataView(buffer));
  reader.skip(8);
  const globalsCount = reader.u8();
  if (globalsCount < 8) throw new Error("PMX 文件头太短");
  reader.encoding = reader.u8();
  const additionalUv = reader.u8();
  if (additionalUv > 4) throw new Error(`PMX 追加 UV 数量无效：${additionalUv}`);
  const vertexIndexSize = indexSize(reader.u8(), "顶点");
  const textureIndexSize = indexSize(reader.u8(), "贴图");
  indexSize(reader.u8(), "材质");
  const boneIndexSize = indexSize(reader.u8(), "骨骼");
  indexSize(reader.u8(), "变形");
  indexSize(reader.u8(), "刚体");
  if (globalsCount > 8) reader.skip(globalsCount - 8);

  const name = reader.text();
  reader.text();
  reader.text();
  reader.text();

  const vertexCount = reader.u32();
  if (vertexCount <= 0 || vertexCount > 5_000_000) throw new Error("PMX 顶点数无效");
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  for (let i = 0; i < vertexCount; i++) {
    positions[i * 3] = reader.f32();
    positions[i * 3 + 1] = reader.f32();
    positions[i * 3 + 2] = -reader.f32();
    normals[i * 3] = reader.f32();
    normals[i * 3 + 1] = reader.f32();
    normals[i * 3 + 2] = -reader.f32();
    uvs[i * 2] = reader.f32();
    uvs[i * 2 + 1] = reader.f32();
    if (additionalUv) reader.skip(additionalUv * 16);
    const weightType = reader.u8();
    const boneBytes = boneIndexSize;
    if (weightType === 0) reader.skip(boneBytes);
    else if (weightType === 1) reader.skip(boneBytes * 2 + 4);
    else if (weightType === 2 || weightType === 4) reader.skip(boneBytes * 4 + 16);
    else if (weightType === 3) reader.skip(boneBytes * 2 + 4 + 36);
    else throw new Error(`不支持的蒙皮类型 ${weightType}`);
    reader.skip(4);
  }

  const indexCount = reader.u32();
  if (indexCount < 3 || indexCount % 3 !== 0 || indexCount > 15_000_000) throw new Error("PMX 面数无效");
  const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  for (let i = 0; i < indexCount; i += 3) {
    const a = reader.index(vertexIndexSize, false);
    const b = reader.index(vertexIndexSize, false);
    const c = reader.index(vertexIndexSize, false);
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) throw new Error("PMX 顶点索引越界");
    indices[i] = c;
    indices[i + 1] = b;
    indices[i + 2] = a;
  }

  const textureCount = reader.u32();
  if (textureCount > 100_000) throw new Error("PMX 贴图数量无效");
  const textures: string[] = [];
  for (let i = 0; i < textureCount; i++) textures.push(reader.text());

  const materialCount = reader.u32();
  if (materialCount > 100_000) throw new Error("PMX 材质数量无效");
  const parts: PmxPart[] = [];
  let cursor = 0;
  for (let i = 0; i < materialCount; i++) {
    const materialName = reader.text();
    reader.text();
    const diffuse: [number, number, number, number] = [reader.f32(), reader.f32(), reader.f32(), reader.f32()];
    const specular: [number, number, number] = [reader.f32(), reader.f32(), reader.f32()];
    const shininess = reader.f32();
    reader.skip(12);
    const flag = reader.u8();
    reader.skip(16 + 4);
    const textureIndex = reader.index(textureIndexSize, true);
    reader.index(textureIndexSize, true);
    reader.u8();
    const toonFlag = reader.u8();
    if (toonFlag === 0) reader.index(textureIndexSize, true);
    else if (toonFlag === 1) reader.u8();
    else throw new Error(`PMX 卡通贴图标记无效：${toonFlag}`);
    reader.text();
    const faceVertices = reader.u32();
    if (faceVertices % 3 !== 0 || faceVertices > indexCount - cursor) throw new Error("PMX 材质面数对不上，文件可能已损坏");
    const texturePath = textureIndex >= 0 && textureIndex < textures.length ? textures[textureIndex] : null;
    if (faceVertices > 0) {
      parts.push({
        name: materialName || `材质 ${i + 1}`,
        diffuse,
        specular,
        shininess,
        doubleSided: (flag & 0x1) === 1,
        texturePath: texturePath && IMAGE_EXT.test(texturePath) ? texturePath : null,
        indexStart: cursor,
        indexCount: faceVertices,
      });
    }
    cursor += faceVertices;
  }
  if (cursor !== indexCount) throw new Error("PMX 材质面数对不上，文件可能已损坏");
  if (!parts.length) throw new Error("PMX 里没有三角形");
  return { name, positions, normals, uvs, indices, parts };
}

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const raw of path.replace(/\\/g, "/").split("/")) {
    const seg = raw.trim();
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/").toLowerCase();
}

export function findSiblingFile(texturePath: string, modelFile: File, siblings: File[]): File | undefined {
  const want = normalizePath(texturePath);
  if (!want) return undefined;
  const modelKey = normalizePath(modelRelativePath(modelFile));
  const modelDir = modelKey.includes("/") ? modelKey.slice(0, modelKey.lastIndexOf("/")) : "";
  const rooted = normalizePath(modelDir ? `${modelDir}/${want}` : want);
  const indexed = siblings.map((file) => ({ file, key: normalizePath(modelRelativePath(file)) }));
  const exact = indexed.find((item) => item.key === rooted || item.key === want);
  if (exact) return exact.file;
  const suffix = `/${want}`;
  const suffixed = indexed.filter((item) => item.key.endsWith(suffix));
  if (suffixed.length === 1) return suffixed[0].file;
  if (suffixed.length > 1) return suffixed.find((item) => item.key === rooted)?.file ?? suffixed[0].file;
  const base = want.slice(want.lastIndexOf("/") + 1);
  const byBase = indexed.filter((item) => item.key === base || item.key.endsWith(`/${base}`));
  if (byBase.length === 1) return byBase[0].file;
  return undefined;
}

type AlphaKind = "opaque" | "cutout" | "blend";

function classifyAlpha(data: ArrayLike<number>): AlphaKind {
  let cutout = false;
  const stride = Math.max(4, Math.floor(data.length / (64 * 64)) * 4);
  for (let i = 3; i < data.length; i += stride) {
    const alpha = data[i];
    if (alpha === 255 || alpha === undefined) continue;
    if (alpha === 0) {
      cutout = true;
      continue;
    }
    return "blend";
  }
  return cutout ? "cutout" : "opaque";
}

function decodeTga(buffer: ArrayBuffer): { data: Uint8Array; width: number; height: number } {
  if (buffer.byteLength < 18) throw new Error("TGA 太短");
  const view = new DataView(buffer);
  const idLength = view.getUint8(0);
  const colorMapType = view.getUint8(1);
  const imageType = view.getUint8(2);
  const colorMapLength = view.getUint16(5, true);
  const colorMapDepth = view.getUint8(7);
  const width = view.getUint16(12, true);
  const height = view.getUint16(14, true);
  const pixelDepth = view.getUint8(16);
  const descriptor = view.getUint8(17);
  if (!width || !height || width > 16384 || height > 16384) throw new Error("TGA 尺寸无效");
  const grey = imageType === 3 || imageType === 11;
  const trueColor = imageType === 2 || imageType === 10;
  if (!grey && !trueColor) throw new Error(`不支持的 TGA 类型 ${imageType}`);
  const bytesPerPixel = grey ? 1 : pixelDepth >> 3;
  if (grey ? pixelDepth !== 8 : pixelDepth !== 24 && pixelDepth !== 32) throw new Error(`不支持的 TGA 位深 ${pixelDepth}`);
  let offset = 18 + idLength;
  if (colorMapType === 1) offset += colorMapLength * Math.ceil(colorMapDepth / 8);
  const src = new Uint8Array(buffer);
  const pixelCount = width * height;
  const raw = new Uint8Array(pixelCount * bytesPerPixel);
  const rle = imageType === 10 || imageType === 11;
  if (!rle) {
    if (offset + raw.length > src.length) throw new Error("TGA 数据被截断");
    raw.set(src.subarray(offset, offset + raw.length));
  } else {
    let written = 0;
    let cursor = offset;
    while (written < pixelCount) {
      if (cursor >= src.length) throw new Error("TGA 数据被截断");
      const packet = src[cursor++];
      const count = (packet & 0x7f) + 1;
      if (written + count > pixelCount) throw new Error("TGA 数据被截断");
      if (packet & 0x80) {
        if (cursor + bytesPerPixel > src.length) throw new Error("TGA 数据被截断");
        const pixel = src.subarray(cursor, cursor + bytesPerPixel);
        cursor += bytesPerPixel;
        for (let i = 0; i < count; i++) raw.set(pixel, (written + i) * bytesPerPixel);
      } else {
        const size = count * bytesPerPixel;
        if (cursor + size > src.length) throw new Error("TGA 数据被截断");
        raw.set(src.subarray(cursor, cursor + size), written * bytesPerPixel);
        cursor += size;
      }
      written += count;
    }
  }
  const rgba = new Uint8Array(pixelCount * 4);
  const topDown = (descriptor & 0x20) !== 0;
  const rightToLeft = (descriptor & 0x10) !== 0;
  for (let i = 0; i < pixelCount; i++) {
    const fileRow = Math.floor(i / width);
    const fileCol = i % width;
    const outRow = topDown ? fileRow : height - 1 - fileRow;
    const outCol = rightToLeft ? width - 1 - fileCol : fileCol;
    const out = (outRow * width + outCol) * 4;
    const sample = i * bytesPerPixel;
    if (grey) {
      rgba[out] = rgba[out + 1] = rgba[out + 2] = raw[sample];
      rgba[out + 3] = 255;
    } else {
      rgba[out] = raw[sample + 2];
      rgba[out + 1] = raw[sample + 1];
      rgba[out + 2] = raw[sample];
      rgba[out + 3] = bytesPerPixel === 4 ? raw[sample + 3] : 255;
    }
  }
  return { data: rgba, width, height };
}

function classifyImageAlpha(image: CanvasImageSource & { width: number; height: number }): AlphaKind {
  if (typeof document === "undefined" || !image.width || !image.height) return "opaque";
  const canvas = document.createElement("canvas");
  const step = Math.max(1, Math.floor(Math.max(image.width, image.height) / 64));
  canvas.width = Math.max(1, Math.ceil(image.width / step));
  canvas.height = Math.max(1, Math.ceil(image.height / step));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "opaque";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return classifyAlpha(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

type LoadedMap = { texture: THREE.Texture; alpha: AlphaKind };

async function loadMap(file: File): Promise<LoadedMap | null> {
  const lower = file.name.toLowerCase();
  try {
    if (lower.endsWith(".tga")) {
      const decoded = decodeTga(await file.arrayBuffer());
      const texture = new THREE.DataTexture(decoded.data, decoded.width, decoded.height);
      prepareTexture(texture);
      return { texture, alpha: classifyAlpha(decoded.data) };
    }
    if (!IMAGE_EXT.test(lower)) return null;
    const url = URL.createObjectURL(file);
    try {
      const texture = await new THREE.TextureLoader().loadAsync(url);
      prepareTexture(texture);
      return { texture, alpha: classifyImageAlpha(texture.image as CanvasImageSource & { width: number; height: number }) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (err) {
    console.warn("[PMX] 贴图读取失败", file.name, err);
    return null;
  }
}

function prepareTexture(texture: THREE.Texture): void {
  // PMX 的 UV 原点在左上，跟 three 默认把图上下翻转的方向相反。
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
}

function applyAlpha(material: THREE.MeshPhongMaterial, alpha: AlphaKind, opacity: number): void {
  if (opacity < 0.999 || alpha === "blend") {
    material.transparent = true;
    material.depthWrite = false;
    material.alphaTest = 0.01;
    if (material.side === THREE.FrontSide) material.side = THREE.DoubleSide;
    return;
  }
  if (alpha === "cutout") {
    material.alphaTest = 0.5;
    material.transparent = false;
    material.depthWrite = true;
  }
}

function clamp01(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

export async function objectFromPmx(buffer: ArrayBuffer, file: File, siblings: File[] = []): Promise<THREE.Group> {
  const model = parsePmx(buffer);
  const position = new THREE.BufferAttribute(model.positions, 3);
  const normal = new THREE.BufferAttribute(model.normals, 3);
  const uv = new THREE.BufferAttribute(model.uvs, 2);
  const maps = new Map<File, Promise<LoadedMap | null>>();
  const loadCached = (textureFile: File) => {
    let pending = maps.get(textureFile);
    if (!pending) {
      pending = loadMap(textureFile);
      maps.set(textureFile, pending);
    }
    return pending;
  };

  let referenced = 0;
  let present = 0;
  let found = 0;
  const resolved = new Map<string, LoadedMap | null>();
  const group = new THREE.Group();
  group.name = model.name || file.name;

  for (let i = 0; i < model.parts.length; i++) {
    const part = model.parts[i];
    const opacity = clamp01(part.diffuse[3], 1);
    const material = new THREE.MeshPhongMaterial({
      name: part.name,
      color: new THREE.Color(clamp01(part.diffuse[0], 1), clamp01(part.diffuse[1], 1), clamp01(part.diffuse[2], 1)),
      specular: new THREE.Color(clamp01(part.specular[0], 0), clamp01(part.specular[1], 0), clamp01(part.specular[2], 0)),
      shininess: Number.isFinite(part.shininess) ? Math.min(512, Math.max(0, part.shininess)) : 0,
      opacity,
      transparent: opacity < 0.999,
      depthWrite: opacity >= 0.999,
      side: part.doubleSided || opacity < 0.999 ? THREE.DoubleSide : THREE.FrontSide,
    });
    if (part.texturePath) {
      const key = normalizePath(part.texturePath);
      let loaded = resolved.get(key);
      if (loaded === undefined) {
        referenced += 1;
        const textureFile = findSiblingFile(part.texturePath, file, siblings);
        if (textureFile) present += 1;
        loaded = textureFile ? await loadCached(textureFile) : null;
        if (loaded) found += 1;
        resolved.set(key, loaded);
      }
      if (loaded) {
        material.map = loaded.texture;
        applyAlpha(material, loaded.alpha, opacity);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", normal);
    geometry.setAttribute("uv", uv);
    geometry.setIndex(new THREE.BufferAttribute(model.indices.subarray(part.indexStart, part.indexStart + part.indexCount), 1));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = part.name;
    mesh.renderOrder = i;
    group.add(mesh);
  }

  if (referenced > 0 && found < referenced) {
    const missing = referenced - found;
    group.userData.pmxNote = present === 0
      ? "未带贴图，按材质色显示。把整个文件夹拖进视图，或和贴图一起多选"
      : found === 0
        ? "贴图没能读出来，按材质色显示"
        : `还有 ${missing} 张贴图没找到`;
  }
  return group;
}
