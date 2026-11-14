// 牡丹鹦鹉挡风窝（双向翻板门 + 铰链翻盖）→ Feudal3D 装配 + 分件 STL
// 窝体 170×160×165 外壳 R8 全倒圆角，壁 3 底 4；内腔 164×154，壁底交界 R6。
// 底面开 148×138 大孔（留 3mm 平底圈边）——窝坐笼底上，鸟直接站笼底。
// 正面入口 Ø70，装「门框圈 + 翻板」：翻板 Ø62 顶部耳轴铰链（耳筒通孔 Ø3.4，
// 圈壁双侧盲座孔不穿透外缘圆台，两根 Ø3×18 双锥头短销从圈内孔侧捅过耳筒口
// 推入盲座到底），鸟从外顶开进、从内顶开出，平时垂下挡风。
// 顶盖 170×160×8 R4，后沿双铰链耳配 M3×10 自攻（耳孔 Ø3.4、盖孔 Ø2.6）。
// 门框圈用 2× M4×10 固定到前壁（法兰+凸台过孔 Ø4.3，壁上攻丝底孔 Ø3.4）。
// 两侧壁各 3 个 Ø6 透气孔，后壁上下各两条扎带槽（高处挂笼壁、低处绑笼底）。
// 用法：npx tsx scripts/build-lovebird-hut.mts <输出.f3d.json>
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import type { Manifold, ManifoldToplevel, Mat4 } from "manifold-3d";
import type { NativeBody } from "../src/feudal3dNative.ts";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";

// —— 尺寸（mm）——
const W = 170, D = 160, H = 165;            // 窝体外形
const WALL = 3, FLOOR = 4;                  // 壁厚 / 底厚
const R_OUT = 8, R_IN = 6;                  // 外棱 / 内腔倒角
const FACE = -D / 2, BACK = D / 2;          // 前壁外面 / 后壁外面 y 坐标
const HOLE_R = 35, HOLE_Z = 48;             // 入口 Ø70，下沿离地 13（鸟从笼底迈进）
const FLOOR_HOLE_X = 74, FLOOR_HOLE_Y = 69; // 底孔 148×138（留 3mm 圈边）
const VENT_D = 6, VENT_Z = 132;             // 侧壁透气孔
// 翻板门
const BORE_R = 32;                          // 门框圈内孔 Ø64
const FLAP_R = 31, FLAP_T = 3;              // 翻板 Ø62
const FLAP_Y = FACE + 2;                    // 翻板平面（贴壁内侧，-78）
const HINGE_Y = FLAP_Y, HINGE_Z = HOLE_Z + BORE_R - 4; // 翻板铰链轴（门圈内孔顶 z=104）
const STUB_D = 3, STUB_CH = 3.4;            // 耳轴销 / 圈壁销孔 + 耳筒通孔
// 顶盖铰链
const LID_Z0 = H, LID_T = 8;                // 盖底 z=165，厚 8
const LAX_Y = BACK + 5, LAX_Z = H + 8;      // 顶盖铰链轴（后沿上方 y=85 z=173）
const LID_EAR_X0 = 65, LID_EAR_X1 = 68;     // 铰链耳 x=±65..68
const LID_KNU_X0 = 58, LID_KNU_X1 = 63;     // 盖铰链筒 x=±58..63
const RING_FLANGE_R = 46;                   // 门框圈法兰 Ø92
const M4_POS: [number, number][] = [[30, 76], [-30, 76]]; // M4 凸台/底孔位（洞顶上方、法兰内实体区）

const kernel = await (Module as unknown as () => Promise<ManifoldToplevel>)();
kernel.setup();
const M = kernel.Manifold;

// —— 基础工具（mm，世界坐标）——
function roundedBox(w: number, d: number, h: number, r: number): Manifold {
  const a = w / 2 - r, b = d / 2 - r, c = h / 2 - r;
  const spheres: Manifold[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
    spheres.push(M.sphere(r, 32).translate([sx * a, sy * b, sz * c]));
  const out = M.hull(spheres);
  for (const s of spheres) s.delete();
  return out;
}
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
function sphereAt(x: number, y: number, z: number, r: number): Manifold {
  const s = M.sphere(r, 32);
  const t = s.translate([x, y, z]);
  s.delete();
  return t;
}
// 把多个实体合并（逐步 delete）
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

// ========== 窝体 ==========
function buildBody(): Manifold {
  const outer = roundedBox(W, D, H, R_OUT).translate([0, 0, H / 2]);
  const inner = roundedBox(W - WALL * 2, D - WALL * 2, H + 40, R_IN).translate([0, 0, FLOOR + (H + 40) / 2]);
  const adds: Manifold[] = [outer.subtract(inner)];
  outer.delete(); inner.delete();
  const cuts: Manifold[] = [];
  // 入口 Ø64（前面）
  cuts.push(cylAt(0, FACE - 15, HOLE_Z, [0, 1, 0], 30, HOLE_R));
  // 底面开孔：窝坐笼底，鸟站笼底（留 3mm 圈边防塌边）
  cuts.push(box(-FLOOR_HOLE_X, -FLOOR_HOLE_Y, -10, FLOOR_HOLE_X, FLOOR_HOLE_Y, 10));
  // 两侧壁各 3 个透气孔（一刀穿两壁）
  for (const y of [-25, 0, 25]) cuts.push(cylAt(-W / 2 - 5, y, VENT_Z, [1, 0, 0], W + 10, VENT_D / 2, 32));
  // 门框圈 M4 攻丝底孔 Ø3.4（与法兰凸台对位）
  for (const [x, z] of M4_POS) cuts.push(cylAt(x, FACE - 10, z, [0, 1, 0], 15, 1.7));
  // 后壁扎带槽（胶囊形 5×15，中心 x=±45）：高位挂笼壁 + 低位绑笼底
  for (const sx of [-1, 1]) {
    const x = sx * 45;
    for (const [z0, z1] of [[125, 135], [12, 24]] as const) {
      cuts.push(box(x - 2.5, BACK - 10, z0, x + 2.5, BACK + 10, z1));
      cuts.push(cylAt(x, BACK - 10, z0, [0, 1, 0], 20, 2.5, 24));
      cuts.push(cylAt(x, BACK - 10, z1, [0, 1, 0], 20, 2.5, 24));
    }
  }
  // 顶盖铰链耳（后壁顶部，x=±57..60，轴 y=75 z=148）
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx > 0 ? [LID_EAR_X0, LID_EAR_X1] : [-LID_EAR_X1, -LID_EAR_X0];
    adds.push(box(x0, BACK - 3, H - 12, x1, BACK + 9, H - 4));       // 底座（咬进后壁顶部）
    adds.push(box(x0, BACK + 0.5, H - 6, x1, BACK + 9, H + 10.5));   // 立板（盖背沿以外，与底座咬 2mm）
    adds.push(cylAt(sx * LID_EAR_X0, LAX_Y, LAX_Z, [sx, 0, 0], 3, 4.8)); // 顶部圆头
    cuts.push(cylAt(sx * (LID_EAR_X0 - 4), LAX_Y, LAX_Z, [sx, 0, 0], 15, 1.7)); // M3 过孔 Ø3.4
  }
  return subtractAll(unionAll(adds), cuts);
}

// ========== 门框圈（翻板门的框，M4×10 固定，打印件先装好再粘进洞口）==========
function buildRing(): Manifold {
  const tube = cylAt(0, FACE - 1, HOLE_Z, [0, 1, 0], 6, HOLE_R - 0.3); // 外圈 Ø69.4，伸进法兰 1mm 咬合
  const flange = cylAt(0, FACE - 2, HOLE_Z, [0, 1, 0], 2, RING_FLANGE_R); // 法兰 Ø92
  const pads: Manifold[] = [];
  for (const [x, z] of M4_POS)                                     // M4 凸台（外鼓，咬进法兰）
    pads.push(cylAt(x, FACE - 7, z, [0, 1, 0], 6.8, 4.5));           // 壁薄→凸台加深，M4×10 尖端与内壁齐平
  const ring = unionAll([tube, flange, ...pads]);
  const cuts: Manifold[] = [];
  cuts.push(cylAt(0, FACE - 10, HOLE_Z, [0, 1, 0], 20, BORE_R));     // 内孔 Ø64
  // 翻板铰链凹槽（让翻板耳转进来，凹槽藏在壁孔里）
  cuts.push(box(-10, FACE - 4, HINGE_Z - 4, 10, FACE + 9, HINGE_Z + 10));
  // 耳轴销盲座孔 Ø3.4：铰链高度 z=76 处内孔弦到 |x|=15.5、圈壁实体 |x|15.5..20.5——
  // 孔从圈内孔口 |x|=9.5 一直钻到 |x|=20（销身全程不穿环壁材料），
  // 底停在 20 留 0.5mm 外缘壳不穿透圆台；销从圈内孔侧捅过耳筒口推入盲座。
  cuts.push(cylAt(9.5, HINGE_Y, HINGE_Z, [1, 0, 0], 10.5, STUB_CH / 2));
  cuts.push(cylAt(-20, HINGE_Y, HINGE_Z, [1, 0, 0], 10.5, STUB_CH / 2));
  // M4 过孔 Ø4.3（穿透凸台+法兰，壁上攻丝）
  for (const [x, z] of M4_POS)
    cuts.push(cylAt(x, FACE - 10, z, [0, 1, 0], 15, 2.15));
  return subtractAll(ring, cuts);
}

// ========== 翻板（圆片 + 顶部耳板 + 铰链筒，耳轴销为独立件）==========
function buildFlap(): Manifold {
  const parts: Manifold[] = [];
  // 圆片 Ø62：顶部帽沿沿销轴走廊开缺口（|x|<17、z>73.8 切除——须宽过销底
  // 高度 z74.5 处的圆片弦 |x|<14.3 并留余量，否则销底蹭片缘），
  // 耳轴销从缺口上方悬空跨过，与圆片分离。
  const disc = cylAt(0, FLAP_Y - FLAP_T / 2, HOLE_Z - 1, [0, 1, 0], FLAP_T, FLAP_R)
    .subtract(box(-17, FLAP_Y - FLAP_T, 73.8, 17, FLAP_Y + FLAP_T, 82));
  parts.push(disc);
  parts.push(box(-8, FLAP_Y - FLAP_T / 2, HOLE_Z + 21, 8, FLAP_Y + FLAP_T / 2, HINGE_Z + 0.5)); // 顶耳板
  // 铰链筒 Ø7.6 两端削到与圆片面齐平（否则筒面比片低 2.3，圆片打印悬空）。
  // Ø3.4 孔径大于 3mm 片厚，孔道在 z75.2~76.8 把筒段整体切穿、筒顶拱冠会被割成
  // 孤岛——内侧（+y）加铰链凸台 x±6、dy0.6~3.1、z73~79 桥接：凸台 dy>1.7 段
  // 在孔径外连续，dy<1.5 段下接耳板、上接拱冠，封闭孔保住且全件连体。
  const barrel = cylAt(-8, HINGE_Y, HINGE_Z, [1, 0, 0], 16, 3.8)
    .intersect(box(-9, FLAP_Y - FLAP_T / 2, 70, 9, FLAP_Y + FLAP_T / 2, 84));
  parts.push(barrel);
  parts.push(box(-6, HINGE_Y - 0.6, 73, 6, HINGE_Y + 3.1, 79)); // 铰链凸台（内面）
  const flap = unionAll(parts);
  return subtractAll(flap, [cylAt(-11, HINGE_Y, HINGE_Z, [1, 0, 0], 22, STUB_CH / 2)]);
}

// ========== 耳轴销（打印件 ×2，Ø3 双锥头短销，从圈内孔侧插入盲座）==========
// 全长 18、双头锥尖（两端都吃进销身防共面判两件）：就位后外端抵盲座底 ±19.8、
// 内端锥尖在耳筒心 ±1.2 会师，座孔咬合 15.5~19.2、耳筒咬合 ~7.8mm。
function buildAxle(): Manifold {
  const coneM = (x: number, lo: number, hi: number) => {
    const c = M.cylinder(1.6, lo, hi, 24);
    const m = new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
    m.setPosition(new THREE.Vector3(x, 0, 0));
    const t = c.transform(m.elements as Mat4); c.delete(); return t;
  };
  return unionAll([
    coneM(0, 0.4, STUB_D / 2),                              // 头锥 0..1.6（0.4→1.5）
    cylAt(1, 0, 0, [1, 0, 0], 16, STUB_D / 2, 24),          // 销身 1..17
    coneM(16.4, STUB_D / 2, 0.4),                           // 尾锥 16.4..18（1.5→0.4）
  ]);
}

// ========== 翻盖 ==========
function buildLid(): Manifold {
  const parts: Manifold[] = [roundedBox(W, D, LID_T, 4).translate([0, 0, LID_Z0 + LID_T / 2])];
  for (const sx of [-1, 1]) {
    const [x0, x1] = sx > 0 ? [LID_KNU_X0, LID_KNU_X1] : [-LID_KNU_X1, -LID_KNU_X0];
    parts.push(box(x0, BACK - 2.5, LID_Z0 + 2, x1, LAX_Y + 0.5, LAX_Z - 1)); // 铰链臂（咬盖后沿，弧面让位）
    parts.push(cylAt(sx * LID_KNU_X0, LAX_Y, LAX_Z, [sx, 0, 0], 5, 4.5)); // 铰链筒 Ø9
  }
  parts.push(box(-12, FACE - 4, LID_Z0 + 4, 12, FACE + 4, LID_Z0 + 10));  // 前缘捏手
  const lid = unionAll(parts);
  const cuts: Manifold[] = [];
  for (const sx of [-1, 1]) {
    cuts.push(cylAt(sx * (LID_KNU_X0 - 4), LAX_Y, LAX_Z, [sx, 0, 0], 9, 1.3)); // M3 攻丝 Ø2.6
  }
  // 盖底后沿 45° 倒角（开盖扫掠让位）
  const chamfer = M.cube([W + 12, 5, 5]);
  const cm = new THREE.Matrix4().makeRotationX(Math.PI / 4);
  cm.setPosition(0, BACK + 0.5, LID_Z0 - 1);
  const chamferTool = chamfer.transform(cm.elements as Mat4);
  chamfer.delete();
  cuts.push(chamferTool);
  return subtractAll(lid, cuts);
}

// ========== 螺丝（外购件模型，仅装配示意/校核；头在轴负端）==========
function buildScrewM3(): Manifold {   // M3×10：模型轴按 Ø2.5
  const head = cylAt(-2.5, 0, 0, [1, 0, 0], 2.5, 2.75, 24);
  const shaft = cylAt(-2, 0, 0, [1, 0, 0], 12, 1.25, 24);
  return unionAll([head, shaft]);
}
function buildScrewM4(): Manifold {   // M4×10：模型轴按 Ø3.3（底孔 Ø3.4 自攻）
  const head = cylAt(-3, 0, 0, [1, 0, 0], 3, 3.5, 24);
  const shaft = cylAt(-2.5, 0, 0, [1, 0, 0], 12.5, 1.65, 24);
  return unionAll([head, shaft]);
}

// —— 求值 ——
const solids: [string, Manifold][] = [
  ["窝体", buildBody()],
  ["门框圈", buildRing()],
  ["翻板", buildFlap()],
  ["耳轴销", buildAxle()],
  ["翻盖", buildLid()],
  ["螺丝M3", buildScrewM3()],
  ["螺丝M4", buildScrewM4()],
];
const meshes = new Map<string, { positions: number[]; indices: number[]; volumeMm3: number }>();
for (const [name, solid] of solids) {
  try {
    const m = meshOf(solid);
    meshes.set(name, m);
    console.log(`${name}  体积 ${m.volumeMm3.toFixed(1)} mm³  三角 ${m.indices.length / 3}`);
  } finally { solid.delete(); }
}

// 翻板/翻盖网格改烤到「铰链轴 = 局部原点」：电机绕世界 X 轴过组件原点转 = 绕销轴转
const PIVOT_FLAP: [number, number, number] = [0, HINGE_Y, HINGE_Z];
const PIVOT_LID: [number, number, number] = [0, LAX_Y, LAX_Z];
function shiftMesh(name: string, dx: number, dy: number, dz: number) {
  const p = meshes.get(name)!.positions;
  for (let i = 0; i < p.length; i += 3) { p[i] += dx; p[i + 1] += dy; p[i + 2] += dz; }
}
shiftMesh("翻板", -PIVOT_FLAP[0], -PIVOT_FLAP[1], -PIVOT_FLAP[2]);
shiftMesh("翻盖", -PIVOT_LID[0], -PIVOT_LID[1], -PIVOT_LID[2]);

// —— 参考件：地面基准面（半透明薄板）+ 两根铰链轴心线 ——
const refColors: Record<string, { color: string; opacity: number }> = {
  "基准面·地面": { color: "#60a5fa", opacity: 0.12 },
  "轴心线·翻板": { color: "#ef4444", opacity: 0.55 },
  "轴心线·翻盖": { color: "#ef4444", opacity: 0.55 },
};
const refSolids: [string, Manifold][] = [
  ["基准面·地面", box(-130, -130, -0.25, 130, 130, 0.25)],
  ["轴心线·翻板", cylAt(-105, HINGE_Y, HINGE_Z, [1, 0, 0], 210, 0.8, 12)],
  ["轴心线·翻盖", cylAt(-105, LAX_Y, LAX_Z, [1, 0, 0], 210, 0.8, 12)],
];
for (const [name, solid] of refSolids) {
  try {
    const m = meshOf(solid);
    meshes.set(name, m);
    console.log(`${name}（参考件）`);
  } finally { solid.delete(); }
}

// —— 装配（transformSI = 列主序 3×3 旋转 + 平移（米）+ 缩放）——
const tId = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
const ID9 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const rotY180 = [-1, 0, 0, 0, 1, 0, 0, 0, -1];
const rotZ90 = [0, 1, 0, -1, 0, 0, 0, 0, 1]; // 列主序 Rz(+90°)：局部 +X → 世界 +Y
const tAt = (rot: number[], x: number, y: number, z: number) => [...rot, x / 1000, y / 1000, z / 1000, 1];

const configuration = "默认";
const components = [
  { id: "窝体-1", parentId: "", name: "窝体", path: "feudal3d:窝体", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "门框圈-1", parentId: "", name: "门框圈", path: "feudal3d:门框圈", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tId },
  { id: "翻板-1", parentId: "", name: "翻板", path: "feudal3d:翻板", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(ID9, ...PIVOT_FLAP) }, // 原点在销轴上，电机绕世界X转
  { id: "耳轴销-左", parentId: "", name: "耳轴销", path: "feudal3d:耳轴销", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(ID9, -19.2, HINGE_Y, HINGE_Z) }, // -19.2..-1.2，外端抵盲座底
  { id: "耳轴销-右", parentId: "", name: "耳轴销", path: "feudal3d:耳轴销", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(rotY180, 19.2, HINGE_Y, HINGE_Z) }, // 1.2..19.2，镜像
  { id: "翻盖-1", parentId: "", name: "翻盖", path: "feudal3d:翻盖", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(ID9, ...PIVOT_LID) }, // 原点在铰链轴上
  { id: "螺丝M3-右", parentId: "", name: "螺丝M3-右", path: "feudal3d:螺丝M3", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(rotY180, LID_EAR_X1, LAX_Y, LAX_Z) },
  { id: "螺丝M3-左", parentId: "", name: "螺丝M3-左", path: "feudal3d:螺丝M3", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(ID9, -LID_EAR_X1, LAX_Y, LAX_Z) },
  { id: "螺丝M4-上", parentId: "", name: "螺丝M4-上", path: "feudal3d:螺丝M4", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(rotZ90, M4_POS[0][0], FACE - 7, M4_POS[0][1]) },
  { id: "螺丝M4-下", parentId: "", name: "螺丝M4-下", path: "feudal3d:螺丝M4", configuration, assembly: false, suppressed: false, hidden: false, fixed: false, transformSI: tAt(rotZ90, M4_POS[1][0], FACE - 7, M4_POS[1][1]) },
  // 参考件：地面基准面 + 两根铰链轴心线（半透明，不打印）
  { id: "基准面地面", parentId: "", name: "基准面·地面", path: "feudal3d:基准面·地面", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "轴心线翻板", parentId: "", name: "轴心线·翻板", path: "feudal3d:轴心线·翻板", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
  { id: "轴心线翻盖", parentId: "", name: "轴心线·翻盖", path: "feudal3d:轴心线·翻盖", configuration, assembly: false, suppressed: false, hidden: false, fixed: true, transformSI: tId },
];

// —— 铰链配合（记录意图；单转轴不成四杆，求解器自动忽略）+ 电机仿真 ——
// ========== 装配仿真：门组拆成可切换的两组——装配态（显示）/ 爆炸态（隐藏） ==========
// 爆炸态是门组四件的副本，各自沿安装方向拉开；在组件列表里
// 隐藏「门组·装配态」+ 显示「门组·爆炸态」即切换查看爆炸分解。
const asmGroup = { id: "门组·装配态", parentId: "", name: "门组·装配态", path: "feudal3d:assembly:门组·装配态", configuration, assembly: true, suppressed: false, hidden: false, fixed: false, transformSI: tId };
const expGroup = { id: "门组·爆炸态", parentId: "", name: "门组·爆炸态", path: "feudal3d:assembly:门组·爆炸态", configuration, assembly: true, suppressed: false, hidden: true, fixed: false, transformSI: tId };
components.push(asmGroup, expGroup);
const doorIds = new Set(["门框圈-1", "翻板-1", "耳轴销-左", "耳轴销-右"]);
for (const c of components) if (doorIds.has(c.id)) c.parentId = "门组·装配态";
for (const [srcId, newId, dy] of [
  ["门框圈-1", "门框圈·爆炸", 0],
  ["翻板-1", "翻板·爆炸", -0.055],
  ["耳轴销-左", "耳轴销·爆炸1", -0.035],
  ["耳轴销-右", "耳轴销·爆炸2", -0.035],
] as [string, string, number][]) {
  const src = components.find(c => c.id === srcId)!;
  const t = [...src.transformSI];
  t[10] += dy;
  components.push({ ...src, id: newId, name: newId, parentId: "门组·爆炸态", transformSI: t, fixed: false });
}

const refEnt = (componentId: string, x: number, y: number) => ({ componentId, type: "reference", parametersSI: [x / 1000, y / 1000], parametersFrame: "local" });
const mates = [
  { id: "@mate/翻板铰链", scope: "", name: "翻板铰链", type: "feudal3dHINGE", alignment: "swMateAlignALIGNED", suppressed: false,
    entities: [refEnt("窝体-1", 0, HINGE_Y), refEnt("翻板-1", 0, 0)] },
  { id: "@mate/翻盖铰链", scope: "", name: "翻盖铰链", type: "feudal3dHINGE", alignment: "swMateAlignALIGNED", suppressed: false,
    entities: [refEnt("窝体-1", 0, LAX_Y), refEnt("翻盖-1", 0, 0)] },
];
// 电机绕「过组件原点的世界轴」转：翻板/翻盖原点都烤在销轴上 → axis x = 销轴方向
const motors = [
  // 不写死限位：装配页碰撞检测会实测定行程（翻板约±50°卡门圈、翻盖正向穿顶/负向到-240°）
  { id: "motor-翻板", name: "翻板（双向推门）", componentId: "翻板-1", axis: "x", angleDeg: 0, speedDegPerSec: -60, baseTransformSI: tAt(ID9, ...PIVOT_FLAP) },
  { id: "motor-翻盖", name: "翻盖（向后掀开）", componentId: "翻盖-1", axis: "x", angleDeg: 0, speedDegPerSec: -30, baseTransformSI: tAt(ID9, ...PIVOT_LID) },
];

// —— 各零件 evaluated 缓存（内核重算，保证与显示一致）——
const colors: Record<string, string> = {
  窝体: "#c9a06c", 门框圈: "#8fb3d9", 翻板: "#e07b39", 耳轴销: "#888888",
  翻盖: "#8fbf6f", 螺丝M3: "#aaaaaa", 螺丝M4: "#999999",
};
const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
for (const name of Object.keys(colors)) {
  const mesh = meshes.get(name)!;
  const body: NativeBody = { type: "importedBody", name, color: colors[name], positions: mesh.positions, indices: mesh.indices, scale: [1, 1, 1] };
  const evaluated = evaluateNativeBody(kernel, body);
  parts[`feudal3d:${name}|默认`] = { nativeBodies: [{ ...body, evaluated }] };
}
for (const [name, rc] of Object.entries(refColors)) {
  const mesh = meshes.get(name)!;
  const body: NativeBody = { type: "importedBody", name, color: rc.color, opacity: rc.opacity, positions: mesh.positions, indices: mesh.indices, scale: [1, 1, 1] };
  const evaluated = evaluateNativeBody(kernel, body);
  parts[`feudal3d:${name}|默认`] = { nativeBodies: [{ ...body, evaluated }] };
}

const snapshot = {
  format: "feudal3d-assembly-2",
  name: "牡丹鹦鹉挡风窝",
  sourcePath: "feudal3d://local",
  configuration,
  capturedAt: new Date().toISOString(),
  components,
  mates,
  motors,
  warnings: [],
  parts,
};

const out = process.argv[2] || "E:\\my_data\\feudal3d_projects\\牡丹鹦鹉挡风窝.f3d.json";
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(snapshot));
console.log(`已写出 ${out}`);

// ========== 分件 STL（打印方向已摆正）==========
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
      view.setFloat32(off, px(t, v), true); view.setFloat32(off + 4, py(t, v), true); view.setFloat32(off + 8, pz(t, v), true);
      off += 12;
    }
    view.setUint16(off, 0, true);
    off += 2;
  }
  writeFileSync(path, Buffer.from(buffer));
}

const printDir = join(dirname(out), "牡丹鹦鹉挡风窝-打印");
mkdirSync(printDir, { recursive: true });
// 窝体：开口朝上原样打
writeBinarySTL(join(printDir, "窝体.stl"), dropToBed(meshes.get("窝体")!.positions), meshes.get("窝体")!.indices);
// 门框圈：圈轴转到竖直，内端面朝下放床
const ringMap = (x: number, y: number, z: number): [number, number, number] => [x, -z, y];
writeBinarySTL(join(printDir, "门框圈.stl"), dropToBed(meshes.get("门框圈")!.positions, ringMap), meshes.get("门框圈")!.indices);
// 翻板：圆片面朝下放床
writeBinarySTL(join(printDir, "翻板.stl"), dropToBed(meshes.get("翻板")!.positions, ringMap), meshes.get("翻板")!.indices);
// 耳轴销：横躺平放（同一根打 2 次，或切片时复制）
writeBinarySTL(join(printDir, "耳轴销.stl"), dropToBed(meshes.get("耳轴销")!.positions), meshes.get("耳轴销")!.indices);
// 翻盖：顶面朝下放床（铰链筒朝上）
const lidMap = (x: number, y: number, z: number): [number, number, number] => [x, y, 310 - z];
writeBinarySTL(join(printDir, "翻盖.stl"), dropToBed(meshes.get("翻盖")!.positions, lidMap), meshes.get("翻盖")!.indices);
const note = `牡丹鹦鹉挡风窝（双向翻板门 + 铰链翻盖）打印与装配

外形 170×160×165，壁 3、底 4；内腔 164×154×161。外壳全部 R8 倒圆角，内腔底角 R6。
正面入口 Ø70（中心高 48，下沿离地 13，鸟从笼底一步迈进），内装「门框圈 + 翻板」：
- 翻板 Ø62 顶部铰链，鸟从外顶开进、从内顶开出，松手自然垂下挡风；
- 翻板与框内孔 Ø64 之间留 1mm 边缝保证摆动，挡风靠板面遮挡而非密封；
- 耳轴铰链：耳筒通孔 Ø3.4，圈壁两侧盲座孔（不穿透外缘圆台）。
  耳轴销 Ø3×18 双锥头为打印件 ×2：翻板斜放进框孔对正耳筒，
  从圈内孔侧把销尖捅过耳筒口、推入盲座到底，两侧各一根；
  座孔朝向被圈壁封死，销无路可脱。
顶盖 170×160×8 全 R4 倒圆角，后沿两只铰链筒：
- M3×10 自攻从外向内穿过铰链耳（Ø3.4 过孔）拧进盖耳筒（Ø2.6），
  盖即可向后翻开；捏前缘小舌掀开。
门框圈固定：法兰两个 Ø9 凸台处用 M4×10 自攻拧进前壁（壁底孔 Ø3.4，
螺丝头不外凸）；也可在圈外缘点胶辅助。
底面开 148×138 大孔（留 3mm 圈边）：窝直接坐笼底，鸟站笼子底板，
不用再配站棍；想加站棍插根 Ø10~12 木棍横架笼内即可。
两侧壁各 3 个 Ø6 透气孔（高 132）；后壁四条 5×15 扎带槽：
高位两条挂笼壁、低位两条（z12~24）绑笼底网格防挪窝。

打印摆放（STL 已摆正，底面在 Z=0，均免支撑）：
- 窝体：开口朝上原样打。
- 门框圈：内端面朝下，圈内朝上。
- 翻板：圆片面朝下。
- 耳轴销：横躺平放，同件打 2 次（或切片时复制一份）。
- 翻盖：顶面（外观面）朝下，铰链筒朝上。

外购/自备：
- M3×10 自攻 ×2（翻盖铰链）；M4×10 自攻 ×2（门框圈固定）。头径别超过
  Ø8 / Ø10，螺丝长不够可换同径更长规格，别加垫片顶起铰链耳。

装配顺序：翻板斜放进圈对正耳筒 → 两根耳轴销从圈内孔侧捅过耳筒口推入盲座 → 圈涂胶压入正面洞口（法兰贴墙面）
→ M4×10 上对角两钉 → 翻盖对上铰链耳拧 M3×10 → 底孔坐上笼底、
低位扎带槽绑笼底网格。
`;
writeFileSync(join(printDir, "打印说明.txt"), note, "utf8");
console.log(`STL ${printDir}（窝体/门框圈/翻板/翻盖 + 打印说明.txt）`);
