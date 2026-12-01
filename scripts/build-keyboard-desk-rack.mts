// 360×140mm 键盘桌面低架（左右独立侧框）→ Feudal3D 装配 + 打印 STL
// 设计目标：键盘低位放在桌面上方并能正常打字；平板可从键盘下方前向抽出，键盘固定不依赖平板。
// 用法：npx tsx scripts/build-keyboard-desk-rack.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

// —— 尺寸（mm）——
const TABLE_T = 16.5;
const TABLET_T = 10;              // 参照平板厚度
const KEYBOARD_BOTTOM_Z = 20;     // 键盘底面距桌面；20mm 时薄平板上方约 10mm 抽拉净空
const KEYBOARD_L = 360;
const KEYBOARD_D = 140;
const KEYBOARD_T = 25;

const FRAME_T = 12;               // 侧框厚度（x 向）
const FRAME_Y0 = -4;
const FRAME_Y1 = 144;             // 含前后薄挡边；侧框比键盘前后各多一点
const FRAME_D = FRAME_Y1 - FRAME_Y0;
const FOOT_T = 5;
const TOP_T = 4;
const POST_W = 12;
const STOP_T = 4;
const STOP_H = 6;
const MODULE_SPACING = 330;       // 两侧框中心距；中间净宽约 318mm，260mm 宽平板可抽出

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
const M = kernel.Manifold;

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Manifold {
  const c = M.cube([x1 - x0, y1 - y0, z1 - z0]);
  const t = c.translate([x0, y0, z0]);
  c.delete();
  return t;
}
function unionAll(parts: Manifold[]): Manifold {
  let acc = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = acc.add(parts[i]);
    acc.delete(); parts[i].delete();
    acc = next;
  }
  return acc;
}
function subtractAll(base: Manifold, tools: Manifold[]): Manifold {
  let acc = base;
  for (const t of tools) {
    const next = acc.subtract(t);
    acc.delete(); t.delete();
    acc = next;
  }
  return acc;
}
function meshOf(solid: Manifold): { positions: number[]; indices: number[]; volumeMm3: number } {
  const mesh = solid.getMesh();
  return {
    positions: Array.from(mesh.vertProperties),
    indices: Array.from(mesh.triVerts),
    volumeMm3: solid.volume(),
  };
}

// ========== 单侧低位侧框（打印两件；中心距 330mm）==========
function buildLowSideFrame(): Manifold {
  const x0 = -FRAME_T / 2, x1 = FRAME_T / 2;
  const railZ0 = KEYBOARD_BOTTOM_Z - TOP_T;
  const postZ0 = FOOT_T;
  const postZ1 = railZ0;
  const frontPostY1 = FRAME_Y0 + POST_W;
  const rearPostY0 = FRAME_Y1 - POST_W;
  const centerPostY0 = 62;
  const centerPostY1 = 76;
  const adds: Manifold[] = [
    // 底脚和顶梁形成闭合矩形侧框，低矮但抗弯/抗扭都比单独悬臂好。
    box(x0, FRAME_Y0, 0, x1, FRAME_Y1, FOOT_T),
    box(x0, FRAME_Y0, railZ0, x1, FRAME_Y1, KEYBOARD_BOTTOM_Z),
    // 前/中/后三根短立柱：中柱显著减小顶梁跨度，打字按压不容易弹。
    box(x0, FRAME_Y0, postZ0, x1, frontPostY1, postZ1),
    box(x0, centerPostY0, postZ0, x1, centerPostY1, postZ1),
    box(x0, rearPostY0, postZ0, x1, FRAME_Y1, postZ1),
    // 前后挡边都在键盘 footprint 外，不把平板当挡位；平板拿走后键盘仍被侧框独立限位。
    box(x0, FRAME_Y0, KEYBOARD_BOTTOM_Z, x1, FRAME_Y0 + STOP_T, KEYBOARD_BOTTOM_Z + STOP_H),
    box(x0, FRAME_Y1 - STOP_T, KEYBOARD_BOTTOM_Z, x1, FRAME_Y1, KEYBOARD_BOTTOM_Z + STOP_H),
  ];
  const cuts: Manifold[] = [
    // 底脚橡胶垫浅袋；没有橡胶垫时也可以贴双面胶/防滑垫。
    box(-4, 12, -0.1, 4, 48, 1.2),
    box(-4, 96, -0.1, 4, 132, 1.2),
  ];
  return subtractAll(unionAll(adds), cuts);
}

// ========== 生成网格与参照件 ==========
const frameSolid = buildLowSideFrame();
// 键盘 y 0..140；平板后缘 y50，键盘后部 50mm 低位跨过平板后缘，平板可向前抽出。
const keyboardRefSolid = box(-KEYBOARD_L / 2, 0, KEYBOARD_BOTTOM_Z, KEYBOARD_L / 2, KEYBOARD_D, KEYBOARD_BOTTOM_Z + KEYBOARD_T);
const tabletRefSolid = box(-130, -130, 0, 130, 50, TABLET_T); // 260×180×10 透明参照
const tableRefSolid = box(-200, -170, -TABLE_T, 200, 140, 0); // 桌板顶面 z=0，桌边 y=140；平板后缘到桌边正好 90mm

// 装配位干涉检查：两侧框分别平移到 ±165mm，和桌板/平板/键盘参照件都不得有体积重叠。
for (const side of [-1, 1]) {
  const placed = frameSolid.translate([side * MODULE_SPACING / 2, 0, 0]);
  for (const [label, ref] of [["桌板", tableRefSolid], ["平板", tabletRefSolid], ["键盘", keyboardRefSolid]] as const) {
    const hit = placed.intersect(ref);
    const v = hit.volume();
    hit.delete();
    if (v > 0.01) throw new Error(`${side < 0 ? "左" : "右"}侧框与${label}参照件干涉 ${v.toFixed(2)}mm³`);
  }
  placed.delete();
}
console.log("干涉检查：侧框×桌板/平板/键盘 均为 0");

const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of [
  ["键盘低架侧框", frameSolid],
  ["键盘参照360x140", keyboardRefSolid],
  ["平板参照260x180", tabletRefSolid],
  ["桌板参照16.5", tableRefSolid],
] as const) {
  const mesh = meshOf(solid);
  meshes.set(name, mesh);
  console.log(`${name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
  solid.delete();
}

// ========== Feudal3D 装配文档 ==========
const configuration = "默认";
const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const tAtX = (xmm: number) => [1, 0, 0, 0, 1, 0, 0, 0, 1, xmm / 1000, 0, 0, 1];
const components = [
  { id: "键盘低架侧框-左", parentId: "", name: "键盘低架侧框·左", path: "feudal3d:键盘低架侧框", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(-MODULE_SPACING / 2) },
  { id: "键盘低架侧框-右", parentId: "", name: "键盘低架侧框·右", path: "feudal3d:键盘低架侧框", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(MODULE_SPACING / 2) },
  { id: "键盘参照-1", parentId: "", name: "键盘参照360x140（不打印）", path: "feudal3d:键盘参照360x140", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "平板参照-1", parentId: "", name: "平板参照260x180（不打印）", path: "feudal3d:平板参照260x180", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "桌板参照-1", parentId: "", name: "桌板参照16.5（不打印）", path: "feudal3d:桌板参照16.5", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];
const colors: Record<string, { color: string; opacity?: number }> = {
  键盘低架侧框: { color: "#3d6ea5" },
  键盘参照360x140: { color: "#8fbf6f", opacity: 0.32 },
  平板参照260x180: { color: "#c78bd9", opacity: 0.30 },
  "桌板参照16.5": { color: "#b8b8b8", opacity: 0.24 },
};
const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
for (const [name, rc] of Object.entries(colors)) {
  const mesh = meshes.get(name)!;
  const body: NativeBody = { type: "importedBody", name, color: rc.color, opacity: rc.opacity, positions: mesh.positions, indices: mesh.indices, scale: [1, 1, 1] };
  const evaluated = evaluateNativeBody(kernel, body);
  parts[`feudal3d:${name}|默认`] = { nativeBodies: [{ ...body, evaluated }] };
}
const snapshot = {
  format: "feudal3d-assembly-2",
  name: "键盘桌面低架·360x140·平板可抽离",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts,
  notes: "键盘低位放在桌面上方，底面高 20mm；薄平板可从键盘下方前向抽出。左右侧框独立限位，不把平板当挡位。",
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\键盘桌面低架-360x140-平板可抽离.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写出 ${out}`);

// ========== STL（同一件打印 2 次）==========
function dropToBed(pos: number[], map?: (x: number, y: number, z: number) => [number, number, number]) {
  const out: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const p = map ? map(pos[i], pos[i + 1], pos[i + 2]) : [pos[i], pos[i + 1], pos[i + 2]] as [number, number, number];
    out.push(p[0], p[1], p[2]);
  }
  let minZ = Infinity;
  for (let i = 2; i < out.length; i += 3) minZ = Math.min(minZ, out[i]);
  for (let i = 2; i < out.length; i += 3) out[i] -= minZ;
  return out;
}
function writeBinarySTL(path: string, positions: number[], indices: number[]) {
  const triCount = indices.length / 3;
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);
  view.setUint32(80, triCount, true);
  const px = (t: number, v: number) => positions[indices[t * 3 + v] * 3];
  const py = (t: number, v: number) => positions[indices[t * 3 + v] * 3 + 1];
  const pz = (t: number, v: number) => positions[indices[t * 3 + v] * 3 + 2];
  let off = 84;
  for (let t = 0; t < triCount; t++) {
    const ux = px(t, 1) - px(t, 0), uy = py(t, 1) - py(t, 0), uz = pz(t, 1) - pz(t, 0);
    const vx = px(t, 2) - px(t, 0), vy = py(t, 2) - py(t, 0), vz = pz(t, 2) - pz(t, 0);
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-12) { nx /= len; ny /= len; nz /= len; } else nx = ny = nz = 0;
    view.setFloat32(off, nx, true); view.setFloat32(off + 4, ny, true); view.setFloat32(off + 8, nz, true);
    off += 12;
    for (let v = 0; v < 3; v++) {
      view.setFloat32(off, px(t, v), true);
      view.setFloat32(off + 4, py(t, v), true);
      view.setFloat32(off + 8, pz(t, v), true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  writeFileSync(path, Buffer.from(buffer));
}

const printDir = join(dirname(out), "键盘桌面低架-打印");
mkdirSync(printDir, { recursive: true });
// 侧框宽面躺平打印：约 148×26×12mm，层高方向穿过 12mm 厚度，结实且免支撑。
const flatSideMap = (x: number, y: number, z: number): [number, number, number] => [y, z, x];
writeBinarySTL(join(printDir, "键盘低架侧框-打印2只.stl"), dropToBed(meshes.get("键盘低架侧框")!.positions, flatSideMap), meshes.get("键盘低架侧框")!.indices);

const note = `360×140 键盘桌面低架（左右独立侧框）打印与安装

设计口径：
- 这是桌面上方低架，不是桌下挂架，也不是高架收纳架。
- 键盘底面距桌面 20mm；参照平板按 10mm 厚计算，平板顶面到键盘底面约 10mm 抽拉净空。
- 键盘和平板在前后方向会有约 50mm 重叠，因为平板后方只剩 90mm 而键盘深 140mm；平板需要向前抽出再拿起。
- 键盘前后限位完全由打印侧框承担，不把平板当挡位；平板拿走后键盘仍然固定。
- 透明紫色平板参照件为 260×180×10mm。侧框中间净宽约 318mm，平板从中间抽出，不碰侧框。

打印：
- 键盘低架侧框-打印2只.stl 同一个零件打印 2 次。
- STL 已按侧框宽面躺平方向摆正，约 148×26×12mm，免支撑。
- 建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充。
- 底脚两个浅袋是贴防滑垫/橡胶垫的位置，不是破损。

安装：
1. 两只侧框中心距按 330mm 放；中间净宽约 318mm。
2. 键盘从上方放入两侧框之间，前后挡边限制滑动。
3. 侧框底部建议贴橡胶垫；如果桌面光滑，也可以用少量可移除双面胶固定。
4. 平板放在键盘前下方区域，需要用时向前抽出再拿起。
5. 这个高度按正常打字设计；不要再叠厚垫，否则手腕会明显抬高。

改高度：
- 脚本顶部 KEYBOARD_BOTTOM_Z 是键盘底面距桌面高度；觉得 20mm 还高可以改到 16~18mm，但平板抽拉净空会变小。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\键盘低架侧框-打印2只.stl + 打印说明.txt`);
