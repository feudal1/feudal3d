// 360×140mm 键盘桌边低位侧框（左右独立、后排悬出）→ Feudal3D 装配 + 打印 STL
// 设计目标：键盘完全不挡平板；平板后方 90mm 桌面放键盘前部，键盘后部 50mm 悬出桌边，由侧框和桌边钩槽独立支撑。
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
const TABLET_T = 10;
const KEYBOARD_BOTTOM_Z = 14;     // 低位打字高度；底面只抬离桌面 14mm
const KEYBOARD_L = 360;
const KEYBOARD_D = 140;
const KEYBOARD_T = 25;

const FRAME_T = 16;               // 侧框厚度（x 向）
const FRAME_Y0 = -4;
const FRAME_Y1 = 144;             // 含前后薄挡边；键盘 y 0..140
const FOOT_T = 4;
const TOP_T = 4;
const POST_W = 12;
const STOP_T = 4;
const STOP_H = 6;
const MODULE_SPACING = 330;       // 两侧框中心距；中间净宽约 314mm

// 桌边钩槽：桌面 z=0，桌边 y=90。键盘后 50mm 悬出桌边，钩槽负责防后翻。
const EDGE_Y = 90;
const CLAMP_GAP = 0.8;
const CLAMP_CHEEK_T = 4.5;
const CLAMP_LIP_T = 5.2;
const CLAMP_LIP_TOP = -TABLE_T - CLAMP_GAP;
const CLAMP_LIP_BOTTOM = CLAMP_LIP_TOP - CLAMP_LIP_T;
const CLAMP_LIP_Y0 = EDGE_Y - 34;

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
const M = kernel.Manifold;

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Manifold {
  const c = M.cube([x1 - x0, y1 - y0, z1 - z0]);
  const t = c.translate([x0, y0, z0]);
  c.delete();
  return t;
}
function cylAt(ox: number, oy: number, oz: number, axis: number[], depth: number, r: number, segs = 64): Manifold {
  const c = M.cylinder(depth, r, r, segs);
  const m = new THREE.Matrix4().makeRotationFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(axis).normalize()));
  m.setPosition(new THREE.Vector3(ox, oy, oz));
  const t = c.transform(m.elements as Mat4);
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

// ========== 单侧桌边低位侧框（打印两件；中心距 330mm）==========
function buildEdgeSideFrame(): Manifold {
  const x0 = -FRAME_T / 2, x1 = FRAME_T / 2;
  const railZ0 = KEYBOARD_BOTTOM_Z - TOP_T;
  const postZ0 = FOOT_T;
  const postZ1 = railZ0;
  const adds = [
    // 低矮闭合侧框：顶梁托键盘、底梁压桌面，四组竖肋把后悬段荷载带回桌面。
    box(x0, FRAME_Y0, 0, x1, FRAME_Y1, FOOT_T),
    box(x0, FRAME_Y0, railZ0, x1, FRAME_Y1, KEYBOARD_BOTTOM_Z),
    box(x0, FRAME_Y0, postZ0, x1, FRAME_Y0 + POST_W, postZ1),
    box(x0, 28, postZ0, x1, 42, postZ1),
    box(x0, 76, postZ0, x1, 92, postZ1),
    box(x0, FRAME_Y1 - POST_W, postZ0, x1, FRAME_Y1, postZ1),
    // 前后挡边都在键盘 footprint 外；不接触、也不依赖平板。
    box(x0, FRAME_Y0, KEYBOARD_BOTTOM_Z, x1, FRAME_Y0 + STOP_T, KEYBOARD_BOTTOM_Z + STOP_H),
    box(x0, FRAME_Y1 - STOP_T, KEYBOARD_BOTTOM_Z, x1, FRAME_Y1, KEYBOARD_BOTTOM_Z + STOP_H),
    // 桌边 C 形钩槽：外侧板越过桌边，底唇伸到桌底；防止按压后排时侧框向后翻。
    // 按 16.5mm 桌板留 0.8mm 总间隙滑入，另有两颗 M4 顶丝防止侧框向外滑脱。
    box(x0, EDGE_Y, CLAMP_LIP_BOTTOM, x1, EDGE_Y + CLAMP_CHEEK_T, FOOT_T),
    box(x0, CLAMP_LIP_Y0, CLAMP_LIP_BOTTOM, x1, EDGE_Y + CLAMP_CHEEK_T, CLAMP_LIP_TOP),
  ];
  const cuts: Manifold[] = [];
  // 每只侧框两颗 M4 顶丝：Ø4.4 通孔 + M4 螺母六角沉袋。孔在使用方向竖直，打印后可顺手用 4mm 钻头清理。
  for (const y of [64, 82]) {
    cuts.push(cylAt(0, y, CLAMP_LIP_BOTTOM - 0.1, [0, 0, 1], CLAMP_LIP_T + 0.8, 2.2));
    cuts.push(cylAt(0, y, CLAMP_LIP_BOTTOM - 0.1, [0, 0, 1], 3.7, 4.3, 6));
  }
  return subtractAll(unionAll(adds), cuts);
}

// ========== 生成网格与参照件 ==========
const frameSolid = buildEdgeSideFrame();
// 布局：用户/平板在 y 负方向，桌边在 y=90。平板后缘 y=0；键盘 y=0..140，完全不与平板顶视重叠。
const keyboardRefSolid = box(-KEYBOARD_L / 2, 0, KEYBOARD_BOTTOM_Z, KEYBOARD_L / 2, KEYBOARD_D, KEYBOARD_BOTTOM_Z + KEYBOARD_T);
const tabletRefSolid = box(-130, -180, 0, 130, 0, TABLET_T); // 260×180×10 透明参照
const tableRefSolid = box(-200, -190, -TABLE_T, 200, EDGE_Y, 0); // 桌板到 y=90 为止；平板后缘到桌边正好 90mm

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
  ["键盘桌边低架侧框", frameSolid],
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
  { id: "键盘桌边低架侧框-左", parentId: "", name: "键盘桌边低架侧框·左", path: "feudal3d:键盘桌边低架侧框", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(-MODULE_SPACING / 2) },
  { id: "键盘桌边低架侧框-右", parentId: "", name: "键盘桌边低架侧框·右", path: "feudal3d:键盘桌边低架侧框", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(MODULE_SPACING / 2) },
  { id: "键盘参照-1", parentId: "", name: "键盘参照360x140（不打印）", path: "feudal3d:键盘参照360x140", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "平板参照-1", parentId: "", name: "平板参照260x180（不打印）", path: "feudal3d:平板参照260x180", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "桌板参照-1", parentId: "", name: "桌板参照16.5（不打印）", path: "feudal3d:桌板参照16.5", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];
const colors: Record<string, { color: string; opacity?: number }> = {
  键盘桌边低架侧框: { color: "#3d6ea5" },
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
  name: "键盘桌边低架·360x140·不挡平板",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts,
  notes: "键盘低位放在桌面上方且顶视不挡平板；前 90mm 在桌面上，后 50mm 悬出桌边，由左右侧框和桌边钩槽独立支撑。",
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\键盘桌边低架-360x140-不挡平板.f3d.json";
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

const printDir = join(dirname(out), "键盘桌边低架-打印");
mkdirSync(printDir, { recursive: true });
// 侧框宽面躺平打印：钩槽轮廓全部在 XY 面内成形，免支撑且层向受力好。
const flatSideMap = (x: number, y: number, z: number): [number, number, number] => [y, z, x];
writeBinarySTL(join(printDir, "键盘桌边低架侧框-打印2只.stl"), dropToBed(meshes.get("键盘桌边低架侧框")!.positions, flatSideMap), meshes.get("键盘桌边低架侧框")!.indices);

const note = `360×140 键盘桌边低架（不挡平板版）打印与安装

设计口径：
- 键盘完全放在平板后方，顶视不压、不挡平板。
- 平板后缘到桌边按 90mm 排布；键盘深 140mm，所以键盘前 90mm 在桌面上，后 50mm 悬出桌边。
- 键盘底面距桌面 14mm，属于低位打字高度，不是高架收纳。
- 左右侧框带 C 形桌边钩槽，钩住 16.5mm 桌板边，防止按压键盘后排时向后翻。
- 键盘前后限位和支撑全部由打印侧框承担，不把平板当挡位；平板可随时拿走。

打印：
- 键盘桌边低架侧框-打印2只.stl 同一个零件打印 2 次。
- STL 已按侧框宽面躺平方向摆正，免支撑。
- 建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充。
- C 形钩槽按 16.5mm 桌板厚 + 0.8mm 总间隙设计。

五金：
- 每只侧框用 M4×16 顶丝/手拧螺丝 + M4 螺母 ×2；两只共 4 套。
- 螺母压进底唇六角袋，顶丝向上顶桌底，防止侧框向外滑脱。
- 孔位按使用方向竖直设计；躺平打印后如有少量垂料，用 4mm 钻头轻轻清理即可。

安装：
1. 两只侧框中心距按 330mm 放；中间净宽约 314mm。
2. 先把侧框的 C 形钩槽从桌边外侧滑到桌板上，确认底唇进入桌底。
3. 装入 M4 螺母并拧紧两颗顶丝；建议在顶丝端垫一小片橡胶/热熔胶垫保护桌面。
4. 键盘从上方放入两侧框之间，前后挡边限制滑动。
5. 平板放在键盘前方桌面，顶视不与键盘重叠，可以直接拿起。

注意：
- 这个方案依赖“键盘后排悬出桌边 50mm”。如果桌边后面贴墙或有挡板，物理上没有空间，就不能同时满足键盘 140mm 深、平板后只有 90mm、完全不挡平板这三个条件。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\键盘桌边低架侧框-打印2只.stl + 打印说明.txt`);
