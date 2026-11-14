// 打印合盘：把多个二进制 STL 平移拼到一个盘上（沿 X 排开，件间留缝）
// 用法: npx tsx scripts/merge-stl-plate.mts <输出.stl> <件1.stl> [件2.stl ...] [--gap 10]
// 同一文件传多次 = 打多个拷贝；各件已按打印方向摆正，脚本只做平面排布不改 z。
import { readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
const gapIdx = argv.indexOf("--gap");
const GAP = gapIdx >= 0 ? Number(argv[gapIdx + 1]) : 10;
const files = gapIdx >= 0 ? argv.filter((_, i) => i !== gapIdx && i !== gapIdx + 1) : argv.slice();
const out = files.shift()!;
if (!out || files.length < 1) {
  console.error("用法: npx tsx scripts/merge-stl-plate.mts <输出.stl> <件1.stl> [件2.stl ...] [--gap 10]");
  process.exit(1);
}

interface Tri { off: number; }
function trisOf(buf: Buffer): { tris: Tri[]; minX: number; minY: number; minZ: number } {
  const count = buf.readUInt32LE(80);
  const tris: Tri[] = [];
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  for (let i = 0; i < count; i++) {
    const off = 84 + i * 50;
    tris.push({ off });
    for (let v = 0; v < 3; v++) {
      const b = off + 12 + v * 12;
      minX = Math.min(minX, buf.readFloatLE(b));
      minY = Math.min(minY, buf.readFloatLE(b + 4));
      minZ = Math.min(minZ, buf.readFloatLE(b + 8));
    }
  }
  return { tris, minX, minY, minZ };
}

const chunks: Buffer[] = [];
let total = 0;
let cursorX = 0;
for (const f of files) {
  const src = readFileSync(f);
  const { tris, minX, minY, minZ } = trisOf(src);
  const part = Buffer.alloc(tris.length * 50);
  let maxX = -Infinity;
  tris.forEach((t, i) => {
    const dst = i * 50;
    src.copy(part, dst, t.off, t.off + 12); // 法向量原样抄（纯平移不变向）
    for (let v = 0; v < 3; v++) {
      const b = t.off + 12 + v * 12;
      const x = src.readFloatLE(b) - minX + cursorX;
      const y = src.readFloatLE(b + 4) - minY;
      const z = src.readFloatLE(b + 8) - minZ;
      part.writeFloatLE(x, dst + 12 + v * 12);
      part.writeFloatLE(y, dst + 12 + v * 12 + 4);
      part.writeFloatLE(z, dst + 12 + v * 12 + 8);
      maxX = Math.max(maxX, x);
    }
    part.writeUInt16LE(0, dst + 48);
  });
  chunks.push(part);
  total += tris.length;
  console.log(`${f.split(/[\\/]/).pop()}: ${tris.length} 三角 → x ${cursorX.toFixed(1)}~${maxX.toFixed(1)}`);
  cursorX = maxX + GAP;
}

const outBuf = Buffer.alloc(84 + total * 50);
outBuf.write("merged-plate", 0);
outBuf.writeUInt32LE(total, 80);
let off = 84;
for (const c of chunks) { c.copy(outBuf, off); off += c.length; }
writeFileSync(out, outBuf);
console.log(`已写出 ${out}（${total} 三角，盘面宽 ${cursorX - GAP}mm）`);
