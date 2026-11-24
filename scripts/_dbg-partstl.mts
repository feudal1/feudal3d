// 单件导出 STL：npx tsx scripts/_dbg-partstl.mts <件名(如 顶盖)> <输出.stl>
import * as fs from "node:fs";
import Module from "manifold-3d";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

const [,, partName, outFile = "part.stl"] = process.argv;
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const key = Object.keys(doc.parts).find(k => k.includes(`/${partName}|`));
if (!key) throw new Error(`找不到件 ${partName}，可用: ${Object.keys(doc.parts).join(" | ")}`);
const pos: number[] = [], idx: number[] = [];
let minZ = 1e9;
for (const body of doc.parts[key].nativeBodies) {
  const m = evaluateNativeBody(kernel, body);
  const base = pos.length / 3;
  for (let i = 0; i < m.positions.length; i++) pos.push(m.positions[i]);
  for (const i of m.indices) idx.push(base + i);
}
for (let i = 2; i < pos.length; i += 3) minZ = Math.min(minZ, pos[i]);
for (let i = 2; i < pos.length; i += 3) pos[i] -= minZ;
// 也贴 XY 原点；第4参数 center 时件心平移到床心(128,128)——arrange 0 切片保持 STL 原位置，大件要居中不然贴床角
let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
for (let i = 0; i < pos.length; i += 3) { minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]); minY = Math.min(minY, pos[i+1]); maxY = Math.max(maxY, pos[i+1]); }
const [dx, dy] = process.argv[4] === "center" ? [128 - (minX + maxX) / 2, 128 - (minY + maxY) / 2] : [-minX, -minY];
for (let i = 0; i < pos.length; i += 3) { pos[i] += dx; pos[i+1] += dy; }
// 第5参数 flip：绕z翻转(底朝天重排)，反绕三角形保持法向朝外
if (process.argv[5] === "flip") {
  let mz = -1e9; for (let i = 2; i < pos.length; i += 3) mz = Math.max(mz, pos[i]);
  for (let i = 2; i < pos.length; i += 3) pos[i] = mz - pos[i];
  for (let t = 0; t < idx.length; t += 3) { const s = idx[t+1]; idx[t+1] = idx[t+2]; idx[t+2] = s; }
}
const tris = idx.length / 3;
const buf = Buffer.alloc(84 + tris * 50);
buf.writeUInt32LE(tris, 80);
for (let t = 0; t < tris; t++) {
  const o = 84 + t * 50;
  for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++)
    buf.writeFloatLE(pos[idx[t*3+v]*3+k], o + 12 + v*12 + k*4);
}
fs.writeFileSync(outFile, buf);
const xs = [], ys = [], zs = [];
for (let i = 0; i < pos.length; i += 3) { xs.push(pos[i]); ys.push(pos[i+1]); zs.push(pos[i+2]); }
console.log(`STL ${outFile}  ${tris}tri  ${(Math.max(...xs)-Math.min(...xs)).toFixed(1)}x${(Math.max(...ys)-Math.min(...ys)).toFixed(1)}x${(Math.max(...zs)-Math.min(...zs)).toFixed(1)}mm`);
