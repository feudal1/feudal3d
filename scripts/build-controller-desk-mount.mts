// 16.5mm 桌板用手柄放置器（桌夹 + 45°斜置托盘）→ Feudal3D 装配 + 分件 STL
// 桌夹为免打孔 U 型夹，底唇两颗 M4 顶丝压紧桌板；托盘用 4×M4 螺栓锁在桌夹前板。
// 用法：npx tsx scripts/build-controller-desk-mount.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

// —— 主要尺寸（mm）——
const TABLE_T = 16.5;          // 桌板厚
const CLAMP_W = 130;           // 桌夹沿桌边宽度
const CHEEK_T = 6;             // 前立板厚
const TOP_T = 4;               // 顶板厚
const LIP_T = 6;               // 底唇厚
const GAP_CLEAR = 0.8;         // 桌板上下总间隙
const LIP_TOP = -GAP_CLEAR / 2;
const TOP_BOTTOM = TABLE_T + GAP_CLEAR / 2;
const TOP_TOP = TOP_BOTTOM + TOP_T;
const LIP_BOTTOM = LIP_TOP - LIP_T;
const CHEEK_BOTTOM = -75;
const TOP_DEPTH_IN = 90;       // 顶板伸进桌内深度
const LIP_DEPTH_IN = 39;       // 底唇伸进桌内深度

const TRAY_W = 130;            // 转接背板宽
const TRAY_PLATE_T = 5;
const ARM_Z0 = -70;
const ARM_T = 5;
const ARM_Z1 = ARM_Z0 + ARM_T;
const ARM_CENTER_SPACING = 80;
const ARM_W = 30;
const ARM_V0 = -50;
const ARM_V1 = 80;
const FRONT_BAR_V0 = 70;
const FRONT_BAR_V1 = 80;
const CRADLE_INNER_W = 110;
const LIP_H = 13.5;

const BOLT_X = 28;
const BOLT_ZS = [-28, -60];
const CLAMP_SCREW_X = 42;
const CLAMP_SCREW_Y = 24;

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
function orientedBox(center: number[], xAxis: number[], yAxis: number[], zAxis: number[], size: [number, number, number]): Manifold {
  const c = M.cube(size);
  const centered = c.translate([-size[0] / 2, -size[1] / 2, -size[2] / 2]);
  c.delete();
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3().fromArray(xAxis).normalize(),
    new THREE.Vector3().fromArray(yAxis).normalize(),
    new THREE.Vector3().fromArray(zAxis).normalize());
  basis.setPosition(new THREE.Vector3().fromArray(center));
  const out = centered.transform(basis.elements as Mat4);
  centered.delete();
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
function trimBeforeClampFace(solid: Manifold): Manifold {
  // 托盘零件不得伸进桌夹本体（桌夹前板占 y=-6..0）；切到 y=-6 接触面为止。
  const half = box(-500, -500, -500, 500, -6, 500);
  const out = solid.intersect(half);
  solid.delete(); half.delete();
  return out;
}

// ========== 桌夹（U 型夹 + 两颗 M4 顶丝）==========
function buildClamp(): Manifold {
  const x0 = -CLAMP_W / 2, x1 = CLAMP_W / 2;
  const adds = [
    box(x0, -CHEEK_T, CHEEK_BOTTOM, x1, 0, TOP_TOP),                    // 前立板/安装板
    box(x0, -CHEEK_T, TOP_BOTTOM, x1, TOP_DEPTH_IN, TOP_TOP),           // 顶板
    box(x0, -CHEEK_T, LIP_BOTTOM, x1, LIP_DEPTH_IN, LIP_TOP),           // 底唇
  ];
  const cuts: Manifold[] = [];
  // 托盘背板 4×M4 过孔（与背板同位）
  for (const x of [-BOLT_X, BOLT_X]) for (const z of BOLT_ZS)
    cuts.push(cylAt(x, -CHEEK_T - 1, z, [0, 1, 0], CHEEK_T + 2.5, 2.2));
  // 底唇顶丝：Ø4.4 通孔 + M4 螺母六角沉袋（螺母对边 7，按角径 8.6 留量）
  for (const x of [-CLAMP_SCREW_X, CLAMP_SCREW_X]) {
    cuts.push(cylAt(x, CLAMP_SCREW_Y, LIP_BOTTOM - 0.5, [0, 0, 1], LIP_T + 1.5, 2.2));
    cuts.push(cylAt(x, CLAMP_SCREW_Y, LIP_BOTTOM - 0.1, [0, 0, 1], 3.7, 4.3, 6));
  }
  return subtractAll(unionAll(adds), cuts);
}

// ========== 45°斜置托盘（背板 + 双托臂 + 前挡梁）==========
const C = Math.SQRT1_2;
// s = 手柄宽度方向，v = 手柄前后方向；整体相对桌边固定 45°。
const Q = [C, C, 0];       // 宽度方向（斜）
const D = [C, -C, 0];      // 向前/朝人方向（斜）
const Z = [0, 0, 1];
const TRAY_ORIGIN_Y = -11; // 背板外面
function svPoint(s: number, v: number, z: number): number[] {
  return [
    Q[0] * s + D[0] * v,
    TRAY_ORIGIN_Y + Q[1] * s + D[1] * v,
    z,
  ];
}
function svBox(s: number, v: number, z: number, alongV: number, acrossS: number, height: number): Manifold {
  // d × q = +z，所以本地 x=前后方向、y=宽度方向，保证右手系。
  return orientedBox(svPoint(s, v, z), D, Q, Z, [alongV, acrossS, height]);
}
function buildTray(): Manifold {
  const adds: Manifold[] = [
    box(-TRAY_W / 2, -11, CHEEK_BOTTOM, TRAY_W / 2, -6, -12), // 竖背板
  ];
  const armS = ARM_CENTER_SPACING / 2;
  const armLen = ARM_V1 - ARM_V0;
  const armV = (ARM_V0 + ARM_V1) / 2;
  for (const s of [-armS, armS]) {
    adds.push(trimBeforeClampFace(svBox(s, armV, (ARM_Z0 + ARM_Z1) / 2, armLen, ARM_W, ARM_T)));
    // 竖向加强肋贴在托臂下方，并伸进背板区域；近端/远端按 45° 几何错位。
    const ribV = s > 0 ? 52 : -27;
    adds.push(trimBeforeClampFace(svBox(s, ribV, ARM_Z0 + 14.5, 40, 4, 29)));
  }
  // 前横梁把两托臂连成整体，前挡边防止手柄滑出。
  adds.push(trimBeforeClampFace(svBox(0, (FRONT_BAR_V0 + FRONT_BAR_V1) / 2, (ARM_Z0 + ARM_Z1) / 2, FRONT_BAR_V1 - FRONT_BAR_V0, CRADLE_INNER_W, ARM_T)));
  adds.push(trimBeforeClampFace(svBox(0, 77.5, ARM_Z1 - 0.5 + LIP_H / 2, 5, CRADLE_INNER_W, LIP_H)));

  const cuts: Manifold[] = [];
  for (const x of [-BOLT_X, BOLT_X]) for (const z of BOLT_ZS)
    cuts.push(cylAt(x, -34, z, [0, 1, 0], 42, 2.25));
  return subtractAll(unionAll(adds), cuts);
}

// ========== 生成网格 ==========
const clampSolid = buildClamp();
const traySolid = buildTray();
const tableRefSolid = box(-90, 0, 0, 90, 130, TABLE_T);

const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of [["桌夹", clampSolid], ["斜置托盘A向", traySolid], ["桌板参照16.5", tableRefSolid]] as const) {
  const mesh = meshOf(solid);
  meshes.set(name, mesh);
  console.log(`${name}  体积 ${mesh.volumeMm3.toFixed(1)} mm³  三角 ${mesh.indices.length / 3}`);
  solid.delete();
}

// ========== Feudal3D 装配文档 ==========
const configuration = "默认";
const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const components = [
  { id: "桌夹-1", parentId: "", name: "桌夹", path: "feudal3d:桌夹", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "斜置托盘A向-1", parentId: "", name: "斜置托盘A向", path: "feudal3d:斜置托盘A向", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tId },
  { id: "桌板参照-1", parentId: "", name: "桌板参照16.5（不打印）", path: "feudal3d:桌板参照16.5", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];
const colors: Record<string, { color: string; opacity?: number }> = {
  桌夹: { color: "#3d6ea5" },
  斜置托盘A向: { color: "#e07b39" },
  "桌板参照16.5": { color: "#b8b8b8", opacity: 0.28 },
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
  name: "手柄放置器·16.5桌板45度",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates: [],
  warnings: [],
  parts,
  notes: "桌板厚按 16.5mm、夹槽总间隙 0.8mm；托盘按 A 向固定 45°。方向反了打印 B 向镜像 STL。",
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\手柄放置器-16.5桌板45度.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写出 ${out}`);

// ========== 分件 STL（打印方向已尽量摆正）==========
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
function reverseIndices(indices: number[]): number[] {
  const out = indices.slice();
  for (let i = 0; i < out.length; i += 3) {
    const t = out[i + 1];
    out[i + 1] = out[i + 2];
    out[i + 2] = t;
  }
  return out;
}

const printDir = join(dirname(out), "手柄放置器-打印");
mkdirSync(printDir, { recursive: true });
// 前立板/背板放床：U 夹的顶板与底唇变竖壁，托盘背板也平躺，尽量免支撑。
const flatOnBackMap = (x: number, y: number, z: number): [number, number, number] => [x, -z, y];
writeBinarySTL(join(printDir, "桌夹.stl"), dropToBed(meshes.get("桌夹")!.positions, flatOnBackMap), meshes.get("桌夹")!.indices);
writeBinarySTL(join(printDir, "斜置托盘-A向.stl"), dropToBed(meshes.get("斜置托盘A向")!.positions, flatOnBackMap), meshes.get("斜置托盘A向")!.indices);
// 45°方向反了时用的镜像托盘（x 镜像会反转绕向，所以同步翻转三角索引）。
const trayPos = meshes.get("斜置托盘A向")!.positions;
const trayMirrored: number[] = [];
for (let i = 0; i < trayPos.length; i += 3) trayMirrored.push(-trayPos[i], trayPos[i + 1], trayPos[i + 2]);
writeBinarySTL(join(printDir, "斜置托盘-B向镜像.stl"), dropToBed(trayMirrored, flatOnBackMap), reverseIndices(meshes.get("斜置托盘A向")!.indices));

const note = `手柄放置器（16.5mm 桌板，45°斜置）打印与装配

结构：
- 桌夹：130mm 宽 U 型夹，夹槽按 16.5mm 桌板 + 0.8mm 总间隙做；
  顶板伸进桌内 90mm，底唇伸进 39mm，前立板兼作托盘安装板。
- 托盘：A 向固定 45°双托臂，托臂宽 30、中心距 80，前横梁宽 110，
  前挡边高 13.5；适合 Xbox / PS5 / Switch Pro 一类常规手柄横放。
- 半透明桌板只是参照件，不打印。

打印摆放（STL 已按“前立板/背板放床”的方向摆正，底面在 Z=0）：
- 桌夹.stl：直接打。建议 PETG/ASA/PLA+，0.4 喷嘴，4 圈墙、30% 以上填充。
- 斜置托盘-A向.stl：先按模型里的 A 向打一份试装。
- 斜置托盘-B向镜像.stl：如果上桌后发现 45°方向反了，改打这份镜像件。
- 两件都是竖壁较高的打印姿态，建议开 8~10mm  brim 防倒；若切片软件提示悬垂，优先只给托盘前挡边/加强肋局部开支撑，桌夹正常不需要支撑。

五金：
- 托盘固定：M4×16 机丝 + 螺母 ×4（孔 Ø4.4/4.5；加垫圈更好）。
- 桌夹顶丝：M4×16 顶丝/手拧螺丝 + M4 螺母 ×2。螺母嵌进底唇六角袋，
  螺丝向上顶桌底；垫一小片橡胶/热熔胶垫更不伤桌面。

装配：
1. 把 M4 螺母压进桌夹底唇两个六角袋，装入顶丝但不要顶紧。
2. 桌夹套到桌边，确认顶板贴桌面、前立板贴桌沿，再拧紧两颗顶丝。
3. 托盘背板贴前立板，穿 4 颗 M4×16 并从桌下侧上螺母。
4. 手柄按托盘斜向放进去；若方向不顺手，换 B 向镜像托盘。

注意：桌板标称 16.5mm，若桌面贴皮/桌沿有倒角导致偏紧，先别硬压，
把夹槽上下各打磨 0.2~0.4mm 或让我把模型间隙改大。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}\\桌夹.stl / 斜置托盘-A向.stl / 斜置托盘-B向镜像.stl + 打印说明.txt`);
