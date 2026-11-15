// 旋转 STL：按欧拉角(度)绕包围盒中心旋转，然后平移到 XY>=0、Z=0 落地
// 用法: npx tsx scripts/rotate-stl.mts <输入.stl> <输出.stl> <rx> <ry> <rz>
import { readFileSync, writeFileSync } from "node:fs";

const [inFile, outFile, sRx, sRy, sRz] = process.argv.slice(2);
if (!inFile || !outFile) {
  console.error("用法: npx tsx scripts/rotate-stl.mts <输入.stl> <输出.stl> <rx> <ry> <rz>");
  process.exit(1);
}
const rx = (Number(sRx || 0) * Math.PI) / 180;
const ry = (Number(sRy || 0) * Math.PI) / 180;
const rz = (Number(sRz || 0) * Math.PI) / 180;

const src = readFileSync(inFile);
const count = src.readUInt32LE(80);

// 包围盒中心
let minX = Infinity, minY = Infinity, minZ = Infinity;
let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
for (let i = 0; i < count; i++) {
  const off = 84 + i * 50;
  for (let v = 0; v < 3; v++) {
    const b = off + 12 + v * 12;
    const x = src.readFloatLE(b), y = src.readFloatLE(b + 4), z = src.readFloatLE(b + 8);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
}
const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;

const rot = (x: number, y: number, z: number): [number, number, number] => {
  // Rx
  let y1 = y * Math.cos(rx) - z * Math.sin(rx);
  let z1 = y * Math.sin(rx) + z * Math.cos(rx);
  let x1 = x;
  // Ry
  let x2 = x1 * Math.cos(ry) + z1 * Math.sin(ry);
  let z2 = -x1 * Math.sin(ry) + z1 * Math.cos(ry);
  let y2 = y1;
  // Rz
  const x3 = x2 * Math.cos(rz) - y2 * Math.sin(rz);
  const y3 = x2 * Math.sin(rz) + y2 * Math.cos(rz);
  return [x3, y3, z2];
};

const out = Buffer.alloc(84 + count * 50);
src.copy(out, 0, 0, 84);
let nMinX = Infinity, nMinY = Infinity, nMinZ = Infinity;
const verts: number[] = [];
for (let i = 0; i < count; i++) {
  const off = 84 + i * 50;
  for (let v = 0; v < 3; v++) {
    const b = off + 12 + v * 12;
    const [x, y, z] = rot(src.readFloatLE(b) - cx, src.readFloatLE(b + 4) - cy, src.readFloatLE(b + 8) - cz);
    verts.push(x, y, z);
    if (x < nMinX) nMinX = x;
    if (y < nMinY) nMinY = y;
    if (z < nMinZ) nMinZ = z;
  }
}
// 平移到原点+落地，重写顶点和法向量
let vi = 0;
for (let i = 0; i < count; i++) {
  const dst = 84 + i * 50;
  // 法向量同样旋转（不含平移）
  const [nx, ny, nz] = rot(
    src.readFloatLE(dst), src.readFloatLE(dst + 4), src.readFloatLE(dst + 8));
  out.writeFloatLE(nx, dst); out.writeFloatLE(ny, dst + 4); out.writeFloatLE(nz, dst + 8);
  for (let v = 0; v < 3; v++) {
    const b = dst + 12 + v * 12;
    out.writeFloatLE(verts[vi++] - nMinX, b);
    out.writeFloatLE(verts[vi++] - nMinY, b + 4);
    out.writeFloatLE(verts[vi++] - nMinZ, b + 8);
  }
  out.writeUInt16LE(0, dst + 48);
}
writeFileSync(outFile, out);
const dx = (maxX - minX), dy = (maxY - minY), dz = (maxZ - minZ);
console.log(`旋转(${sRx},${sRy},${sRz}) 原bbox ${dx.toFixed(1)}x${dy.toFixed(1)}x${dz.toFixed(1)} -> 落地bbox:`);
let bxMax = -Infinity, byMax = -Infinity, bzMax = -Infinity;
for (let i = 0; i < verts.length; i += 3) {
  bxMax = Math.max(bxMax, verts[i] - nMinX);
  byMax = Math.max(byMax, verts[i + 1] - nMinY);
  bzMax = Math.max(bzMax, verts[i + 2] - nMinZ);
}
console.log(`bbox: ${bxMax.toFixed(1)} x ${byMax.toFixed(1)} x ${bzMax.toFixed(1)} mm`);
