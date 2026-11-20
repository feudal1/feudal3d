// 把项目里指定零件的全部实体求值后合并成单个二进制 STL（三角汤，打印用）。
// 用法：npx tsx scripts/_dbg-partstl.mts <项目.f3d.json> <零件名包含> <输出.stl>
import { readFileSync, writeFileSync } from "node:fs";
import Module from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const [project, partMatch, out] = [process.argv[2], process.argv[3], process.argv[4]];
if (!project || !partMatch || !out) {
  console.error("用法: npx tsx scripts/_dbg-partstl.mts <项目> <零件名包含> <输出.stl>");
  process.exit(1);
}
const snap = JSON.parse(readFileSync(project, "utf8")) as {
  parts: Record<string, { nativeBodies: NativeBody[] }>;
};
const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();

const key = Object.keys(snap.parts).find((k) => k.replace(/^feudal3d:/, "").includes(partMatch));
if (!key) throw new Error(`找不到零件 ${partMatch}`);
const bodies = snap.parts[key].nativeBodies ?? [];
const meshes = bodies.map((body) => evaluateNativeBody(kernel as never, body));
const count = meshes.reduce((n, m) => n + m.indices.length / 3, 0);

const buf = Buffer.alloc(84 + count * 50);
buf.writeUInt32LE(count, 80);
let o = 84, ti = 0;
for (const mesh of meshes) {
  const p = mesh.positions, idx = mesh.indices;
  for (let i = 0; i < idx.length; i += 3, ti++) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    buf.writeFloatLE(uy * vz - uz * vy, o);
    buf.writeFloatLE(uz * vx - ux * vz, o + 4);
    buf.writeFloatLE(ux * vy - uy * vx, o + 8);
    buf.writeFloatLE(p[a], o + 12); buf.writeFloatLE(p[a + 1], o + 16); buf.writeFloatLE(p[a + 2], o + 20);
    buf.writeFloatLE(p[b], o + 24); buf.writeFloatLE(p[b + 1], o + 28); buf.writeFloatLE(p[b + 2], o + 32);
    buf.writeFloatLE(p[c], o + 36); buf.writeFloatLE(p[c + 1], o + 40); buf.writeFloatLE(p[c + 2], o + 44);
    o += 50;
  }
}
writeFileSync(out, buf);
console.log(`写入 ${out}  ${bodies.length} 体 ${ti} 三角  ${buf.length} 字节`);
