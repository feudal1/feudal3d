// 生成 24 个立方体朝向的 STL 并按包围盒去重，输出到目录 + 打印清单
// 用法: npx tsx scripts/rot-all-stl.mts <输入.stl> <输出目录>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [inFile, outDir] = process.argv.slice(2);
if (!inFile || !outDir) { console.error("用法: npx tsx scripts/rot-all-stl.mts <输入.stl> <输出目录>"); process.exit(1); }
mkdirSync(outDir, { recursive: true });

const src = readFileSync(inFile);
const count = src.readUInt32LE(80);

// 收集顶点（去重没必要，直接逐三角顶点）
interface V { x: number; y: number; z: number }
const base: V[] = [];
let minX = Infinity, minY = Infinity, minZ = Infinity;
let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
for (let i = 0; i < count; i++) {
  const off = 84 + i * 50;
  for (let v = 0; v < 3; v++) {
    const b = off + 12 + v * 12;
    const p = { x: src.readFloatLE(b), y: src.readFloatLE(b + 4), z: src.readFloatLE(b + 8) };
    base.push(p);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
}
const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
console.log(`原bbox ${(maxX-minX).toFixed(1)} x ${(maxY-minY).toFixed(1)} x ${(maxZ-minZ).toFixed(1)} mm, ${count} 三角`);

const mkRot = (dx: number, dy: number, dz: number) => {
  const rx = dx * Math.PI / 180, ry = dy * Math.PI / 180, rz = dz * Math.PI / 180;
  return (x: number, y: number, z: number): V => {
    const y1 = y * Math.cos(rx) - z * Math.sin(rx);
    const z1 = y * Math.sin(rx) + z * Math.cos(rx);
    const x2 = x * Math.cos(ry) + z1 * Math.sin(ry);
    const z2 = -x * Math.sin(ry) + z1 * Math.cos(ry);
    return { x: x2 * Math.cos(rz) - y1 * Math.sin(rz), y: x2 * Math.sin(rz) + y1 * Math.cos(rz), z: z2 };
  };
};

// 24 朝向：6 个面朝上 × 绕竖轴 4 转
const rots: [number, number, number][] = [];
for (const rz of [0, 90, 180, 270]) rots.push([0, 0, rz], [180, 0, rz], [0, 90, rz], [0, 270, rz], [90, 0, rz], [270, 0, rz]);

const seen = new Map<string, string[]>();
for (const [dx, dy, dz] of rots) {
  const rot = mkRot(dx, dy, dz);
  let nMinX = Infinity, nMinY = Infinity, nMinZ = Infinity;
  const pts: V[] = base.map(p => rot(p.x - cx, p.y - cy, p.z - cz));
  for (const p of pts) { nMinX = Math.min(nMinX, p.x); nMinY = Math.min(nMinY, p.y); nMinZ = Math.min(nMinZ, p.z); }
  let w = 0, d = 0, h = 0;
  for (const p of pts) { w = Math.max(w, p.x - nMinX); d = Math.max(d, p.y - nMinY); h = Math.max(h, p.z - nMinZ); }
  const key = `${w.toFixed(1)}x${d.toFixed(1)}x${h.toFixed(1)}`;
  const tag = `r${dx}-${dy}-${dz}`;
  if (seen.has(key)) { seen.get(key)!.push(tag); continue; }
  seen.set(key, [tag]);
  const out = Buffer.alloc(84 + count * 50);
  src.copy(out, 0, 0, 84);
  for (let i = 0; i < count; i++) {
    const dst = 84 + i * 50;
    const n = rot(src.readFloatLE(dst), src.readFloatLE(dst + 4), src.readFloatLE(dst + 8));
    out.writeFloatLE(n.x, dst); out.writeFloatLE(n.y, dst + 4); out.writeFloatLE(n.z, dst + 8);
    for (let v = 0; v < 3; v++) {
      const p = pts[i * 3 + v], b = dst + 12 + v * 12;
      out.writeFloatLE(p.x - nMinX, b); out.writeFloatLE(p.y - nMinY, b + 4); out.writeFloatLE(p.z - nMinZ, b + 8);
    }
    out.writeUInt16LE(0, dst + 48);
  }
  writeFileSync(join(outDir, `hut-${tag}.stl`), out);
}
for (const [k, v] of seen) console.log(`${k}  <=  ${v.join(", ")}`);
