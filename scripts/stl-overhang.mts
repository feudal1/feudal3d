// 悬空比分析：统计 STL 中向下倾斜超过阈值(默认45°)的三角面面积占比
// 用法: npx tsx scripts/stl-overhang.mts <文件.stl> [文件2.stl ...]
import { readFileSync } from "node:fs";

const LIMIT = Math.cos((45 * Math.PI) / 180); // 面法向与竖直夹角>45° -> 悬空

for (const f of process.argv.slice(2)) {
  const buf = readFileSync(f);
  const count = buf.readUInt32LE(80);
  let total = 0, over45 = 0, over60 = 0;
  for (let i = 0; i < count; i++) {
    const off = 84 + i * 50;
    const ax = buf.readFloatLE(off + 12), ay = buf.readFloatLE(off + 16), az = buf.readFloatLE(off + 20);
    const bx = buf.readFloatLE(off + 24) - ax, by = buf.readFloatLE(off + 28) - ay, bz = buf.readFloatLE(off + 32) - az;
    const cx = buf.readFloatLE(off + 36) - ax, cy = buf.readFloatLE(off + 40) - ay, cz = buf.readFloatLE(off + 44) - az;
    // 叉积
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    const len = Math.hypot(nx, ny, nz);
    const area = len / 2;
    total += area;
    const d = -nz / len; // 面向下的程度: 1=水平向下, 0=竖直, 负数=朝上
    if (d > LIMIT) over45 += area;
    if (d > Math.cos((60 * Math.PI) / 180)) over60 += area;
  }
  const name = f.split(/[\\/]/).pop();
  console.log(`${name}: 总面積 ${(total / 100).toFixed(1)}cm² | 悬空>45° ${(over45 / 100).toFixed(1)}cm² (${((over45 / total) * 100).toFixed(1)}%) | >60° ${(over60 / 100).toFixed(1)}cm² (${((over60 / total) * 100).toFixed(1)}%)`);
}
