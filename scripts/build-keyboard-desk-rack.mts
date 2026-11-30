// 360×140mm 键盘桌面高架（两只独立桌夹支撑臂）→ Feudal3D 装配 + 打印 STL
// 设计目标：键盘悬在桌面上方，下方留出平板操作空间；两只小支撑臂利用键盘自身刚度跨接，省料且稳固。
// 用法：npx tsx scripts/build-keyboard-desk-rack.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

// —— 尺寸（mm）——
const TABLE_T = 16.5;             // 沿用上一套桌板厚
const GAP_CLEAR = 0.8;            // 夹槽上下总间隙
const TABLET_T = 10;              // 参照平板厚度；只影响高度换算，不参与结构
const CLEAR_ABOVE_TABLET = 90;    // 平板顶面到键盘底面的净空
const TABLE_TOP = TABLE_T;
const KEYBOARD_BOTTOM_Z = TABLE_TOP + TABLET_T + CLEAR_ABOVE_TABLET; // 桌面上方 100mm

const CLAMP_W = 60;               // 单只桌夹沿桌边宽度
const CHEEK_T = 4.5;
const TOP_T = 3.5;
const LIP_T = 6;
const LIP_TOP = -GAP_CLEAR / 2;
const TOP_BOTTOM = TABLE_T + GAP_CLEAR / 2;
const TOP_TOP = TOP_BOTTOM + TOP_T;
const LIP_BOTTOM = LIP_TOP - LIP_T;
const CLAMP_CHEEK_BOTTOM = LIP_BOTTOM;
const TOP_DEPTH_IN = 60;
const LIP_DEPTH_IN = 30;

const RISER_W = 34;
const RISER_TOP = KEYBOARD_BOTTOM_Z + 12; // 高出键盘底面，兼作后挡边
const ARM_W = 34;                 // 托键盘的小悬臂宽
const ARM_Y0 = 0;                 // 桌边/立板内侧
const ARM_Y1 = 150;               // 外端，含前挡边厚度
const ARM_Z1 = KEYBOARD_BOTTOM_Z;
const ARM_Z0 = ARM_Z1 - 4;
const FRONT_LIP_Z1 = ARM_Z1 + 13;
const CLAMP_SCREW_X = 19;
const CLAMP_SCREW_Y = 20;
const MODULE_SPACING = 230;       // 两臂中心距，360 键盘两端各悬出约 65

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
/** y-z 截面三角/多边形薄板，沿 x 挤出（用于省料的三角加强筋）。loop 必须逆时针。 */
function prismYZ(loop: number[][], xCenter: number, thickness: number): Manifold {
  const cs = new kernel.CrossSection([loop] as never);
  const raw = cs.extrude(thickness);
  cs.delete();
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0));
  basis.setPosition(new THREE.Vector3(xCenter - thickness / 2, 0, 0));
  const out = raw.transform(basis.elements as Mat4);
  raw.delete();
  return out;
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

// ========== 单只桌夹支撑臂（打印两件；沿桌边间距 230mm）==========
function buildRackArm(): Manifold {
  const x0 = -CLAMP_W / 2, x1 = CLAMP_W / 2;
  const adds: Manifold[] = [
    // U 型桌夹：外侧立板、顶板、底唇。顶板开大窗省料，四周一圈仍保持完整受力。
    box(x0, -CHEEK_T, CLAMP_CHEEK_BOTTOM, x1, 0, TOP_TOP),
    box(x0, -CHEEK_T, TOP_BOTTOM, x1, TOP_DEPTH_IN, TOP_TOP),
    box(x0, -CHEEK_T, LIP_BOTTOM, x1, LIP_DEPTH_IN, LIP_TOP),
    // 上部收窄的立板：保住强度但不沿用整宽，省料。
    box(-RISER_W / 2, -CHEEK_T, TOP_TOP, RISER_W / 2, 0, RISER_TOP),
    // 高位键盘托臂：不是整块托盘，只是一条 34mm 宽悬臂；两只支撑臂让键盘自己当横梁。
    box(-ARM_W / 2, ARM_Y0, ARM_Z0, ARM_W / 2, ARM_Y1, ARM_Z1),
    // 前挡边，防止键盘向外滑出。
    box(-ARM_W / 2, ARM_Y1 - 6, ARM_Z1, ARM_W / 2, ARM_Y1, FRONT_LIP_Z1),
    // 三角形根部加强筋：材料集中在受力最大的根部，向前逐渐收窄。
    prismYZ([[0, TOP_TOP], [82, ARM_Z0], [0, ARM_Z0]], 0, 5),
  ];
  const cuts: Manifold[] = [];
  // 顶板减重窗（保留周边框架；避开桌夹喉部）。
  cuts.push(box(-16, 15, TOP_BOTTOM - 1, 16, 50, TOP_TOP + 1));
  // 每臂两颗 M4 顶丝：Ø4.4 通孔 + M4 螺母六角沉袋。
  for (const x of [-CLAMP_SCREW_X, CLAMP_SCREW_X]) {
    cuts.push(cylAt(x, CLAMP_SCREW_Y, LIP_BOTTOM - 0.5, [0, 0, 1], LIP_T + 1.5, 2.2));
    cuts.push(cylAt(x, CLAMP_SCREW_Y, LIP_BOTTOM - 0.1, [0, 0, 1], 3.7, 4.3, 6));
  }
  return subtractAll(unionAll(adds), cuts);
}

// ========== 生成网格 ==========
const armSolid = buildRackArm();
const keyboardRefSolid = box(-180, 3, ARM_Z1, 180, 143, ARM_Z1 + 25); // 360×140×25 透明参照，前后共留 4mm 装配余量
const tabletRefSolid = box(-130, 155, TABLE_TOP, 130, 335, TABLE_TOP + TABLET_T); // 260×180×10 透明参照；放在键盘前方，顶视不被键盘遮挡
const tableRefSolid = box(-190, 0, 0, 190, 380, TABLE_T);

// 装配位干涉检查：两臂分别平移到 ±115mm，和桌板/平板/键盘参照件都不得有体积重叠。
for (const side of [-1, 1]) {
  const placed = armSolid.translate([side * MODULE_SPACING / 2, 0, 0]);
  for (const [label, ref] of [["桌板", tableRefSolid], ["平板", tabletRefSolid], ["键盘", keyboardRefSolid]] as const) {
    const hit = placed.intersect(ref);
    const v = hit.volume();
    hit.delete();
    if (v > 0.01) throw new Error(`${side < 0 ? "左" : "右"}支撑臂与${label}参照件干涉 ${v.toFixed(2)}mm³`);
  }
  placed.delete();
}
console.log("干涉检查：支撑臂×桌板/平板/键盘 均为 0");

const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of [
  ["键盘高架臂", armSolid],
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
  { id: "键盘高架臂-左", parentId: "", name: "键盘高架臂·左", path: "feudal3d:键盘高架臂", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(-MODULE_SPACING / 2) },
  { id: "键盘高架臂-右", parentId: "", name: "键盘高架臂·右", path: "feudal3d:键盘高架臂", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAtX(MODULE_SPACING / 2) },
  { id: "键盘参照-1", parentId: "", name: "键盘参照360x140（不打印）", path: "feudal3d:键盘参照360x140", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "平板参照-1", parentId: "", name: "平板参照260x180（不打印）", path: "feudal3d:平板参照260x180", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "桌板参照-1", parentId: "", name: "桌板参照16.5（不打印）", path: "feudal3d:桌板参照16.5", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];
const colors: Record<string, { color: string; opacity?: number }> = {
  键盘高架臂: { color: "#3d6ea5" },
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
  name: "键盘桌面高架·360x140·平板上方90净空",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts,
  notes: "键盘悬在桌面上方；按 10mm 厚平板计算，平板顶面到键盘底面净空 90mm。两只相同桌夹支撑臂中心距 230mm。",
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\键盘桌面高架-360x140-平板上方90.f3d.json";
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

const printDir = join(dirname(out), "键盘桌面高架-打印");
mkdirSync(printDir, { recursive: true });
// 外侧立板放床：托臂/三角筋变成竖壁，层向比平放悬空打印更结实。
const flatOnBackMap = (x: number, y: number, z: number): [number, number, number] => [x, -z, y];
writeBinarySTL(join(printDir, "键盘高架臂-打印2只.stl"), dropToBed(meshes.get("键盘高架臂")!.positions, flatOnBackMap), meshes.get("键盘高架臂")!.indices);
// 备用平放向：高度低但高位托臂会悬空，适合愿意用 slicer 支撑的人。
writeBinarySTL(join(printDir, "键盘高架臂-平放需支撑-打印2只.stl"), dropToBed(meshes.get("键盘高架臂")!.positions), meshes.get("键盘高架臂")!.indices);

const note = `360×140 键盘桌面高架（两只桌夹支撑臂）打印与安装

设计口径：
- 键盘放在桌面上方，不是桌下挂架。
- 键盘底面在桌面上方 100mm；参照平板按 10mm 厚计算，平板顶面到键盘底面净空 90mm。
- 不做整块托板：两只 34mm 宽小托臂撑住键盘，键盘本体充当横梁，省料且受力直接。
- 适配 360×140mm 键盘；透明绿色参照件按 25mm 厚画，实际薄厚都能放。
- 紫色平板参照件按 260×180×10mm 画；默认放在键盘前方，顶视不被键盘遮挡。支架尺寸不依赖平板宽度。
- 平板如果临时往后推入键盘下方，平板顶面到键盘底面仍有 90mm 净空。
- 桌板厚沿用 16.5mm，夹槽上下共留 0.8mm 间隙。

打印：
- 键盘高架臂-打印2只.stl 同一个零件打印 2 次；这是推荐的免支撑高立式摆放，零件较高，强烈建议开 8~10mm brim 防倒。
- 键盘高架臂-平放需支撑-打印2只.stl 是备用矮高度摆放，适合打印机高度不够；高位托臂悬空区需要 slicer 支撑，拆支撑后检查贴合面。
- 建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充。
- 顶板大减重窗和三角根筋是有意设计，不是破损。

五金：
- 每只支撑臂用 M4×16 顶丝/手拧螺丝 + M4 螺母 ×2；两只共 4 套。
- 螺母压进底唇六角袋，顶丝向上顶桌底。建议垫一小片橡胶/热熔胶垫保护桌面。

安装：
1. 两只支撑臂中心距按 230mm 装（模型即此间距；可在 210~250mm 内微调）。
2. 两只支撑臂要保持同一高度、前端平齐，否则键盘会歪。
3. 键盘从高位托臂上方放入，后沿贴近立板、前沿被前挡边挡住。
4. 平板日常放在键盘前方桌面使用，避免被键盘遮挡；临时往后推入键盘下方时，90mm 是触控/手写笔操作净空。
5. 这是轻便高架，正常放键盘和平板没问题；不要在键盘上猛烈敲击或放很重的东西。

改高度：
- 脚本顶部 TABLET_T 是参照平板厚度，CLEAR_ABOVE_TABLET 是平板顶面到键盘底面的净空；改完重新运行脚本即可。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\键盘高架臂-打印2只.stl + 打印说明.txt`);
