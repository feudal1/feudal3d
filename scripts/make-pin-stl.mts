// 生成简单销 STL：Ø3×55 带双头引导锥（参数可调）
// 用法: npx tsx scripts/make-pin-stl.mts <输出.stl> [直径] [全长] [锥长]
import { writeFileSync } from "node:fs";

const out = process.argv[2];
const D = Number(process.argv[3]) || 3;
const L = Number(process.argv[4]) || 55;
const CL = Number(process.argv[5]) || 2; // 两端锥长
if (!out) { console.error("用法: npx tsx scripts/make-pin-stl.mts <输出.stl> [直径] [全长] [锥长]"); process.exit(1); }

const R = D / 2, SEG = 24;
// 沿 X 轴：左端锥 (0,0)→(CL,R)，柱身 CL..L-CL，右端锥 (L-CL,R)→(L,0)
const prof: [number, number][] = [[0, 0.3], [CL, R], [L - CL, R], [L, 0.3]];
const pos: number[] = [], idx: number[] = [];
const ring = (i: number) => prof.map(([x, r], j) => {
  const vi = pos.length / 3;
  for (let s = 0; s < SEG; s++) {
    const a = (s / SEG) * Math.PI * 2;
    pos.push(x, r * Math.cos(a), r * Math.sin(a));
  }
  return vi;
});
const rings = prof.map((_, i) => ring(i));
for (let i = 0; i < rings.length - 1; i++) {
  for (let s = 0; s < SEG; s++) {
    const a = rings[i] + s, b = rings[i] + ((s + 1) % SEG);
    const c = rings[i + 1] + s, d = rings[i + 1] + ((s + 1) % SEG);
    idx.push(a, c, b, b, c, d);
  }
}
// 端盖
for (const [ri, flip] of [[0, true], [rings.length - 1, false]] as const) {
  const ci = pos.length / 3;
  pos.push(prof[ri][0], 0, 0);
  for (let s = 0; s < SEG; s++) idx.push(ci, flip ? rings[ri] + ((s + 1) % SEG) : rings[ri] + s, flip ? rings[ri] + s : rings[ri] + ((s + 1) % SEG));
}

const triN = idx.length / 3;
const buf = Buffer.alloc(84 + triN * 50);
buf.writeUInt32LE(triN, 80);
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
for (let t = 0; t < triN; t++) {
  const off = 84 + t * 50;
  const v = [0, 1, 2].map(i => pos.slice(idx[t * 3 + i] * 3, idx[t * 3 + i] * 3 + 3));
  const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  [0, 1, 2].forEach(i => buf.writeFloatLE(n[i] / len, off + i * 4));
  v.forEach((p, i) => p.forEach((x, j) => buf.writeFloatLE(x, off + 12 + i * 12 + j * 4)));
}
writeFileSync(out, buf);
console.log(`已写出 ${out}（Ø${D}×${L}mm 销，${triN} 三角）`);
