// PMX（MMD）→ Feudal3D 装配工程（.f3d.json）：每个 PMX 材质烘成一个 importedBody
// 保形网格零件（带贴图 data URL），整机一个组件，可直接在装配页查看。
// 用法: npx tsx scripts/pmx-to-f3d.mts <输入.pmx> [输出.f3d.json] [--scale 80] [--push http://127.0.0.1:8787]
//   不给输出路径时写到 C:\my_data\feudal3d_projects\<文件名>.f3d.json
//   --scale 是 PMX 单位→毫米的倍数（默认 80 ≈ MMD 惯例 1 单位 8cm，莉莉 19.45 单位 ≈ 1556mm）
//   --push 时 POST /api/feudal3d-assembly-open，让正在看的 Feudal3D 窗口直接打开这个工程
// 表情/高光叠加层（emo*、Cheek、*hi*、`+` 后缀、贴图几乎全透明的材质）按 RE4R 惯例丢弃——
// importedBody 渲染不支持 alpha 裁剪，留着会变成不透明色板糊脸。
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import zlib from "node:zlib";
import { parsePmx } from "../src/pmxLoader";

const IDENTITY_SI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const WEB_IMAGE: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".bmp": "image/bmp", ".webp": "image/webp", ".gif": "image/gif" };
/** 名称即叠加层的材质（小写匹配）：emo、Cheek 开头，词尾 hi/hiN，`+` 后缀 */
const DROP_NAME = /^(emo|cheek)|(^|\s|_)hi\d*$|\+$/i;
/** 贴图透明像素超过该比例就丢（decal/高光片） */
const DROP_TRANSPARENT = 0.9;

const args = process.argv.slice(2);
const pushAt = args.findIndex((a) => a === "--push");
const scaleAt = args.findIndex((a) => a === "--scale");
const pushOrigin = pushAt >= 0 ? args[pushAt + 1] || "http://127.0.0.1:8787" : "";
const scale = scaleAt >= 0 ? Number(args[scaleAt + 1]) || 80 : 80;
const positional = args.filter((_, i) => (pushAt < 0 || (i !== pushAt && i !== pushAt + 1)) && (scaleAt < 0 || (i !== scaleAt && i !== scaleAt + 1)));
const input = positional[0];
if (!input) {
  console.error("用法: npx tsx scripts/pmx-to-f3d.mts <输入.pmx> [输出.f3d.json] [--scale 80] [--push origin]");
  process.exit(1);
}
const inAbs = resolve(input);
const stem = basename(inAbs).replace(/\.pmx$/i, "");
const outAbs = positional[1] ? resolve(positional[1]) : `C:\\my_data\\feudal3d_projects\\${stem}.f3d.json`;

// ---- 贴图目录索引：归一化相对路径/文件名 → 磁盘绝对路径 ----
const norm = (p: string) => p.replace(/\\/g, "/").split("/").filter((s) => s && s !== ".").join("/").toLowerCase();
const texIndex = new Map<string, string>();
const walkDir = (dir: string, prefix: string) => {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) walkDir(join(dir, ent.name), rel);
    else texIndex.set(norm(rel), join(dir, ent.name));
  }
};
const pmxDir = dirname(inAbs);
walkDir(pmxDir, "");
const findTexture = (texPath: string): string | undefined => {
  const want = norm(texPath);
  if (texIndex.has(want)) return texIndex.get(want);
  const base = want.split("/").pop()!;
  const hits = [...texIndex.entries()].filter(([k]) => k === base || k.endsWith(`/${base}`));
  return hits.length === 1 ? hits[0][1] : hits.find(([k]) => k === want)?.[1] ?? hits[0]?.[1];
};

// ---- 最小 PNG 解码：只要 alpha 分布判断是不是叠加层 ----
function pngAlphaStats(buf: Buffer): { transparent: number; total: number } | null {
  try {
    if (buf.readUInt32BE(0) !== 0x89504e47) return null;
    let off = 8, w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
    const idat: Buffer[] = [];
    let trns: Buffer | undefined;
    while (off < buf.length) {
      const len = buf.readUInt32BE(off), type = buf.toString("ascii", off + 4, off + 8);
      const d = buf.subarray(off + 8, off + 8 + len);
      if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bitDepth = d[8]; colorType = d[9]; interlace = d[12]; }
      else if (type === "IDAT") idat.push(d);
      else if (type === "tRNS") trns = d;
      off += 12 + len;
    }
    if (interlace) return null;
    const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colorType];
    if (bitDepth !== 8 || ch === undefined) return null;
    if ((colorType === 2 || colorType === 0) && !trns) return { transparent: 0, total: 1 }; // 无 alpha 通道
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = w * ch;
    const out = Buffer.alloc(stride * h);
    let p = 0;
    for (let y = 0; y < h; y++) {
      const f = raw[p++];
      const row = raw.subarray(p, p + stride); p += stride;
      const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
      const cur = out.subarray(y * stride, (y + 1) * stride);
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? cur[x - ch] : 0, b = prev ? prev[x] : 0, c = prev && x >= ch ? prev[x - ch] : 0;
        let v = row[x];
        if (f === 1) v = (v + a) & 255; else if (f === 2) v = (v + b) & 255;
        else if (f === 3) v = (v + ((a + b) >> 1)) & 255;
        else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
        cur[x] = v;
      }
    }
    const step = Math.max(1, Math.floor((w * h) / 200000));
    let transparent = 0, n = 0;
    for (let i = 0; i < w * h; i += step) {
      let a = 255;
      if (colorType === 6) a = out[i * 4 + 3];
      else if (colorType === 4) a = out[i * 2 + 1];
      else if (colorType === 3 && trns) a = trns[out[i]] ?? 255;
      n++;
      if (a === 0) transparent++;
    }
    return { transparent, total: n };
  } catch {
    return null;
  }
}

// ---- 解析 ----
const started = Date.now();
const raw = readFileSync(inAbs);
const model = parsePmx(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
if (!model.parts.length) throw new Error("PMX 里没有材质");

const warnings: string[] = [];
const nativeBodies: Record<string, unknown>[] = [];
let keptTris = 0;
const texUrlCache = new Map<string, string | null>();
const texAlphaCache = new Map<string, { transparent: number; total: number } | null>();
const textureDataUrl = (file: string): string | null => {
  if (texUrlCache.has(file)) return texUrlCache.get(file)!;
  const mime = WEB_IMAGE[extname(file).toLowerCase()];
  const url = mime ? `data:${mime};base64,${readFileSync(file).toString("base64")}` : null;
  texUrlCache.set(file, url);
  return url;
};
const textureAlpha = (file: string) => {
  if (!texAlphaCache.has(file)) texAlphaCache.set(file, extname(file).toLowerCase() === ".png" ? pngAlphaStats(readFileSync(file)) : null);
  return texAlphaCache.get(file)!;
};
const hexColor = (rgb: readonly number[]) => `#${rgb.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;

for (const part of model.parts) {
  const lname = part.name.toLowerCase();
  const texFile = part.texturePath ? findTexture(part.texturePath) : undefined;
  const alpha = texFile ? textureAlpha(texFile) : null;
  if (DROP_NAME.test(lname.trim()) || (alpha && alpha.transparent / alpha.total > DROP_TRANSPARENT)) {
    warnings.push(`丢弃叠加层材质「${part.name}」`);
    continue;
  }
  // 只收这个材质引用到的顶点，索引重映射成局部编号
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = part.indexStart; i < part.indexStart + part.indexCount; i++) {
    const vi = model.indices[i];
    let local = remap.get(vi);
    if (local === undefined) {
      local = remap.size;
      remap.set(vi, local);
      positions.push(
        Math.round(model.positions[vi * 3] * scale * 1e4) / 1e4,
        Math.round(model.positions[vi * 3 + 1] * scale * 1e4) / 1e4,
        Math.round(model.positions[vi * 3 + 2] * scale * 1e4) / 1e4,
      );
      uvs.push(model.uvs[vi * 2], model.uvs[vi * 2 + 1]);
    }
    indices.push(local);
  }
  const body: Record<string, unknown> = {
    type: "importedBody",
    name: part.name,
    positions,
    indices,
    uvs,
    scale: [1, 1, 1],
    color: hexColor(part.diffuse),
  };
  if (texFile) {
    const url = textureDataUrl(texFile);
    if (url) body.texture = url;
    else warnings.push(`材质「${part.name}」的贴图 ${basename(texFile)} 不是网页可解格式，按纯色显示`);
  } else if (part.texturePath) {
    warnings.push(`材质「${part.name}」的贴图 ${part.texturePath} 没找到，按纯色显示`);
  }
  keptTris += indices.length / 3;
  nativeBodies.push(body);
}
if (!nativeBodies.length) throw new Error("所有材质都被当叠加层丢了，检查模型");

const componentPath = `feudal3d:pmx-import/${stem}`;
const snapshot = {
  format: "feudal3d-assembly-2",
  name: stem,
  sourcePath: outAbs,
  configuration: "默认",
  capturedAt: new Date().toISOString(),
  components: [{
    id: `${stem}-1`, parentId: "", name: stem, path: componentPath,
    configuration: "默认", assembly: false, suppressed: false, hidden: false,
    fixed: true, transformSI: IDENTITY_SI.slice(),
  }],
  mates: [],
  warnings: [`PMX 导入 ${nativeBodies.length} 个材质体（保形网格，非参数化），比例 ×${scale}mm`, ...warnings],
  motors: [],
  purchased: [],
  parts: { [`${componentPath}|默认`]: { nativeBodies } },
};

mkdirSync(dirname(outAbs), { recursive: true });
writeFileSync(outAbs, JSON.stringify(snapshot));
console.log(`工程 ${outAbs}`);
console.log(`材质体 ${nativeBodies.length} · 三角形 ${keptTris.toLocaleString()} · 丢弃 ${warnings.length} · 解析+写盘 ${Date.now() - started} ms`);
for (const w of warnings) console.log(`  - ${w}`);

if (pushOrigin) {
  const res = await fetch(`${pushOrigin.replace(/\/$/, "")}/api/feudal3d-assembly-open`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: outAbs, snapshot }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`assembly-open HTTP ${res.status}: ${text.slice(0, 200)}`);
  console.log(`已推送到 Feudal3D：${text.slice(0, 160)}`);
}
