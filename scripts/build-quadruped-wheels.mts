import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "three";
import Module from "manifold-3d";
import { bodyGeometry, matrixToTransformSI, worldMatrix, type NativeBody } from "../src/feudal3dNative.ts";
import { checkInterferences, evaluateNativeBody, type InterferenceMesh } from "../src/feudal3dSolidKernel.ts";
import type { AssemblySnapshot } from "../src/Feudal3dAssembly.tsx";

// 四足机器人后加四轮模块（不改正本）：
//   npx tsx scripts/build-quadruped-wheels.mts [正本.f3d.json] [输出.f3d.json]
// 只从已打印正本读取几何，原始打印件一个顶点都不改；仅把底盘下排 10 颗 M2.6 裙沿锁钉换成加长版。
// 四只 WHEELTEC 85mm 单向天然橡胶轮紧凑挂在 6mm 一体轮架下面，轮轴沿左右（X）方向、可前后滚动；轮子不再拖长叉脚到地面，站姿轮底远高于脚底。
type V = [number, number, number];
type Loop = number[][];
type Pt = [number, number];
type BaseProject = AssemblySnapshot & { readOnly?: boolean; readOnlyNote?: string };
type PartRecord = { nativeBodies: NativeBody[] };

const basePath = path.resolve(process.argv[2] || "E:/code/feudal3d/examples/quadruped/quadruped.f3d.json");
const output = path.resolve(process.argv[3] || "E:/code/feudal3d/examples/quadruped/quadruped-wheels.f3d.json");
if (basePath === output) throw new Error("输出不能覆盖四足正本；请指定新的 .f3d.json 路径");
if (!/quadruped/i.test(path.basename(basePath))) throw new Error(`输入看起来不是四足正本：${basePath}`);

const original = JSON.parse(await fs.readFile(basePath, "utf8")) as BaseProject;
const project = structuredClone(original);
delete project.readOnly;
delete project.readOnlyNote;

const PREFIX = "feudal3d:quadruped-detail/";
const partKey = (key: string) => `${PREFIX}${key}|默认`;
const kernel = await Module();
kernel.setup();

const C = {
  shell: "#dce3e9", frame: "#344855", accent: "#d97a39", dark: "#202c36",
  metal: "#91a5b4", rubber: "#34423f", blue: "#397b9d", glass: "#367b99", pcb: "#21665a",
};
// 实际选型：WHEELTEC（轮趣）85mm 天然橡胶轮，单向（非全向），8mm 抱紧式六角联轴器。
// 卖家 2026-12-17 确认：外径 85mm、轮宽 35.4mm、轮毂直径 57.6mm、选 8mm 联轴器即可用。
const WHEEL_RADIUS_MM = 42.5;
const WHEEL_WIDTH_MM = 35.4;
const WHEEL_HUB_DIAMETER_MM = 57.6;
const WHEEL_TOP_GAP_MM = 3; // 轮胎顶面到轮架底面的间隙
// 车轮轴线沿左右（X），轮胎朝前（机器人前方为 -Y），四个轮子能前后滚动。
// 轮子不再用长叉架吊到地面，而是紧凑贴在 6mm 一体轮架下面：
// 顶板下面直接做 8 片短轮耳（每轮左右各 1 片，Ø8.4 轴孔），整块轮架是一个打印件。
// 轮耳 24mm 宽、9mm 厚，前后轮耳与 y=-15/30 的裙沿锁钉、过线孔错开。
const WHEEL_YAW = Math.PI / 2;
const WHEEL_CENTERS: { id: string; x: number; y: number }[] = [
  { id: "左前", x: -39, y: -48 },
  { id: "右前", x: 39, y: -48 },
  { id: "左后", x: -39, y: 48 },
  { id: "右后", x: 39, y: 48 },
];
// 底盘下裙沿 10 个现有 M2.6 对锁孔（与 build-quadruped.mts 的 rimXY 一致）
const rimXY: Pt[] = [[-20, -71.5], [0, -71.5], [20, -71.5], [-20, 71.5], [0, 71.5], [20, 71.5], [-66.5, -15], [-66.5, 30], [66.5, -15], [66.5, 30]];
// 与正本底盘 4 个 Ø6 过线孔对齐（legs.at - 84u）
const legs = [
  { x: -90, y: -87, yaw: -3 * Math.PI / 4 }, { x: 90, y: -87, yaw: -Math.PI / 4 },
  { x: -90, y: 87, yaw: 3 * Math.PI / 4 }, { x: 90, y: 87, yaw: Math.PI / 4 },
];
const wireXY: Pt[] = legs.map(l => [l.x - 84 * Math.cos(l.yaw), l.y - 84 * Math.sin(l.yaw)]);

function circle(r: number, cx = 0, cy = 0, n = 96): Loop {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i * 2 * Math.PI / n), cy + r * Math.sin(i * 2 * Math.PI / n)]);
}
// 轮架顶板圆角矩形；n=16 每角
function rounded(w: number, h: number, r: number, cx = 0, cy = 0, n = 16): Loop {
  const pts: number[][] = [];
  for (const [x, y, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, -Math.PI / 2]] as const)
    for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push([cx + x + r * Math.cos(a), cy + y + r * Math.sin(a)]); }
  return pts;
}
function plate(name: string, loops: Loop[], depth: number, origin: V, color: string, x: V = [1, 0, 0], y: V = [0, 1, 0], axis: V = [0, 0, 1]): NativeBody {
  return { type: "extrusion", name, loops, depth, origin, color, x, y, axis };
}
function tube(name: string, radius: number, length: number, at: V, color: string, axis: V = [0, 0, 1], bore = 0, n = 40): NativeBody {
  const a = new THREE.Vector3(...axis).normalize();
  const x = new THREE.Vector3(...(Math.abs(a.z) > .9 ? [1, 0, 0] as V : [0, 0, 1] as V));
  const y = a.clone().cross(x).normalize();
  const o = new THREE.Vector3(...at).addScaledVector(a, -length / 2);
  return plate(name, [circle(radius, 0, 0, n), ...(bore ? [circle(bore, 0, 0, n)] : [])], length, o.toArray() as V, color, x.toArray() as V, y.toArray() as V, a.toArray() as V);
}
function pose(at: V, yaw = 0): number[] {
  const m = new THREE.Matrix4().makeRotationZ(yaw); m.setPosition(...at); return matrixToTransformSI(m);
}

function componentBounds(comp: AssemblySnapshot["components"][number]): THREE.Box3 {
  const bodies = (project.parts[`${comp.path}|${comp.configuration}`] as PartRecord | undefined)?.nativeBodies;
  if (!bodies) throw new Error(`找不到零件 ${comp.path}`);
  const box = new THREE.Box3();
  for (const body of bodies) {
    if (!body.evaluated) body.evaluated = evaluateNativeBody(kernel, body);
    const g = bodyGeometry(body);
    g.applyMatrix4(worldMatrix(comp.transformSI));
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    g.dispose();
  }
  return box;
}

const footBox = new THREE.Box3();
for (const c of project.components.filter(c => !c.assembly && /脚掌/.test(c.name))) footBox.union(componentBounds(c));
if (footBox.isEmpty()) throw new Error("找不到脚掌，无法确定站姿脚底高度");
const chassis = project.components.find(c => c.id === "底盘");
if (!chassis) throw new Error("找不到底盘");
const chassisBottomZ = componentBounds(chassis).min.z;
const footBottomZ = footBox.min.z;
const ADAPTER_T = 6;
const adapterTopZ = chassisBottomZ;
const adapterBottomZ = adapterTopZ - ADAPTER_T;
const wheelCenterZ = adapterBottomZ - WHEEL_TOP_GAP_MM - WHEEL_RADIUS_MM;
const wheelTopZ = wheelCenterZ + WHEEL_RADIUS_MM;
const wheelBottomZ = wheelCenterZ - WHEEL_RADIUS_MM;
const axleLocalZ = adapterTopZ - wheelCenterZ; // 轮架零件局部 z：装配时正好落到轮心
if (wheelTopZ >= adapterBottomZ) throw new Error("车轮顶到轮架了");
if (wheelBottomZ <= footBottomZ) throw new Error("站姿轮子触地了");

const templates = new Map<string, { bodies: NativeBody[]; printed: boolean }>();
function define(key: string, bodies: NativeBody[], printed = true) {
  if (templates.has(key) || project.parts[partKey(key)]) throw new Error(`零件重名：${key}`);
  templates.set(key, { bodies, printed });
  project.parts[partKey(key)] = { nativeBodies: bodies };
}
function placeInstance(key: string, id: string, parentId: string, transformSI: number[]) {
  if (!templates.has(key)) throw new Error(`未定义零件：${key}`);
  project.components.push({
    id, name: id, parentId, path: `${PREFIX}${key}`, configuration: "默认",
    assembly: false, fixed: false, suppressed: false, hidden: false, transformSI,
  });
}
function instance(key: string, id: string, at: V, parentId: string) {
  placeInstance(key, id, parentId, pose(at));
}
function group(id: string) {
  project.components.push({
    id, name: id, parentId: "", path: `feudal3d:assembly:${id}`, configuration: "默认",
    assembly: true, fixed: false, suppressed: false, hidden: false, transformSI: pose([0, 0, 0]),
  });
}

// 先留好“原机上排 10 颗裙沿锁钉”；正本的下排 10 颗由车轮模块的加长钉替代。
const oldScrewKey = "裙沿锁紧螺钉";
const oldScrewPartKey = partKey(oldScrewKey);
const oldScrewPart = project.parts[oldScrewPartKey] as PartRecord | undefined;
if (!oldScrewPart) throw new Error("找不到裙沿锁紧螺钉零件");
const upperScrews = oldScrewPart.nativeBodies.filter(b => (b.origin?.[2] ?? 0) > 190);
if (upperScrews.length !== 20) throw new Error(`上排裙沿锁钉数量异常：${upperScrews.length}（应 20 个实体）`);
const oldScrewComp = project.components.find(c => c.id === "裙沿对锁螺钉M2.6×20");
if (!oldScrewComp) throw new Error("找不到裙沿对锁螺钉组件");
define("裙沿上排锁钉包络（M2.6×20）", upperScrews, false);
delete project.parts[oldScrewPartKey];
oldScrewComp.path = `${PREFIX}裙沿上排锁钉包络（M2.6×20）`;
oldScrewComp.name = "裙沿上排锁钉M2.6×20（保留原上排）";

// ---------------- 四轮一体轮架：6mm 顶板 + 8 片短轮耳，一个打印件 ----------------
// 零件局部坐标按打印姿态：z=0 是贴床面（装配时翻过来贴底盘底面），顶板 z=0..6 平放，
// 8 片轮耳朝 +z 长到 z=61。顶板复用底盘 10 个下锁孔（M2.6×25 从轮架下面穿上去）
// 和 4 个 Ø6.4 过线孔；不用再单独装叉架，也没有 16 颗 M4 叉架螺栓。
const FRAME_OUTLINE = rounded(142, 152, 20); // 比底盘每边大1mm，给M2.6杯头沉窝留壁厚
const frameChassisHoles = [
  ...rimXY.map(([x, y]) => circle(1.65, x, y)),
  ...wireXY.map(([x, y]) => circle(3.2, x, y)),
];
const frameWheelSideHoles = [
  ...rimXY.map(([x, y]) => circle(3.6, x, y)),
  ...wireXY.map(([x, y]) => circle(3.2, x, y)),
];
const LUG_HALF_WIDTH = 12;
const LUG_THICKNESS = 9;
const LUG_TOP_LOCAL = 5;
function lugOutline(): Loop {
  const r = LUG_HALF_WIDTH;
  const l: Loop = [[-r, LUG_TOP_LOCAL], [r, LUG_TOP_LOCAL], [r, axleLocalZ]];
  for (let i = 1; i < 24; i++) { const a = Math.PI * i / 24; l.push([r * Math.cos(a), axleLocalZ + r * Math.sin(a)]); }
  l.push([-r, axleLocalZ]);
  return l;
}
const LUGS: { wheelId: string; label: string; x0: number; y: number }[] = WHEEL_CENTERS.flatMap(w => {
  const outerFirst = w.x < 0;
  // 先在装配世界坐标里定好轮耳位置，再按轮架绕 Y 翻 180° 反推零件局部 x。
  return [
    { wheelId: w.id, label: outerFirst ? "外" : "内", x0: w.x - 30, y: w.y },
    { wheelId: w.id, label: outerFirst ? "内" : "外", x0: w.x + 21, y: w.y },
  ].map(l => ({ ...l, x0: -(l.x0 + LUG_THICKNESS) }));
});
const frameBodies: NativeBody[] = [
  plate("四轮一体轮架·顶板底盘侧通孔层", [FRAME_OUTLINE, ...frameChassisHoles], 3.5, [0, 0, 0], C.frame),
  plate("四轮一体轮架·顶板M2.6杯头沉窝层", [FRAME_OUTLINE, ...frameWheelSideHoles], 2.5, [0, 0, 3.5], C.frame),
  ...LUGS.map(l => plate(
    `四轮一体轮架·${l.wheelId}${l.label}轮耳（Ø8.4轴孔）`,
    [lugOutline(), circle(4.2, 0, axleLocalZ)],
    LUG_THICKNESS, [l.x0, l.y, 0], C.accent, [0, 1, 0], [0, 0, 1], [1, 0, 0],
  )),
];
define("四轮一体轮架", frameBodies);

// 轮架孔位体检：轮耳必须完全落在顶板轮廓内，不能压住裙沿锁钉沉窝或过线孔，也不能碰轮胎。
for (const lug of LUGS) {
  const x1 = lug.x0 + LUG_THICKNESS, y0 = lug.y - LUG_HALF_WIDTH, y1 = lug.y + LUG_HALF_WIDTH;
  for (const [cx, cy] of [[lug.x0, y0], [x1, y0], [lug.x0, y1], [x1, y1]] as Pt[]) {
    const nx = Math.max(Math.abs(cx) - (71 - 20), 0), ny = Math.max(Math.abs(cy) - (76 - 20), 0);
    if (Math.hypot(nx, ny) > 20 - 1) throw new Error(`轮耳 ${lug.wheelId}${lug.label} 超出顶板轮廓`);
  }
  const distToRect = ([px, py]: Pt) => Math.hypot(Math.max(lug.x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1));
  for (const [px, py] of rimXY) if (distToRect([px, py]) < 3.6 + 1) throw new Error(`轮耳 ${lug.wheelId}${lug.label} 压住裙沿锁钉沉窝 (${px},${py})`);
  for (const [px, py] of wireXY) if (distToRect([px, py]) < 3.2 + 1) throw new Error(`轮耳 ${lug.wheelId}${lug.label} 压住过线孔 (${px},${py})`);
  const w = WHEEL_CENTERS.find(c => c.id === lug.wheelId)!;
  const lx = -w.x; // 轮架绕 Y 翻转，零件局部 x 与装配世界 x 相反
  const gap = Math.max(lx - WHEEL_WIDTH_MM / 2 - x1, lug.x0 - (lx + WHEEL_WIDTH_MM / 2));
  if (gap < 1 - 1e-9) throw new Error(`轮耳 ${lug.wheelId}${lug.label} 与轮胎间隙不足 1mm`);
}

// ---------------- 单向橡胶轮包络（实际选型，8mm 轴孔） ----------------
// WHEELTEC 85mm 天然橡胶轮：外径 85、轮宽 35.4、轮毂直径 57.6，选 8mm 抱紧式六角联轴器。
// 只按卖家确认尺寸建包络；实心大承重款 / 花纹等外形差异以外购件为准。
const WHEEL_HUB_RADIUS_MM = WHEEL_HUB_DIAMETER_MM / 2;
const hubHoles = [circle(4.2), ...Array.from({ length: 6 }, (_, i) => {
  const a = i * Math.PI / 3;
  return circle(5, 19 * Math.cos(a), 19 * Math.sin(a), 48);
})];
define("单向橡胶轮包络（Ø85×35.4，8mm轴孔）", [
  plate("单向橡胶轮·胎面包络（Ø85×35.4）", [circle(WHEEL_RADIUS_MM), circle(WHEEL_HUB_RADIUS_MM)], WHEEL_WIDTH_MM, [0, WHEEL_WIDTH_MM / 2, 0], C.rubber, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
  plate("单向橡胶轮·轮毂包络（Ø57.6，8mm轴孔）", [circle(WHEEL_HUB_RADIUS_MM), ...hubHoles], WHEEL_WIDTH_MM, [0, WHEEL_WIDTH_MM / 2, 0], C.metal, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
], false);

// ---------------- 轮轴、加长裙沿钉（外购/示意） ----------------
define("轮轴包络（M8×70）", [
  tube("M8轮轴头Ø13", 6.5, 5, [0, -33, 0], C.metal, [0, 1, 0]),
  tube("M8轮轴Ø8", 4, 61, [0, 0, 0], C.metal, [0, 1, 0]),
  tube("M8尼龙锁紧螺母Ø13", 6.5, 5, [0, 33, 0], C.metal, [0, 1, 0], 4.1),
], false);
define("裙沿加长下排锁钉包络（M2.6×25）", [
  ...rimXY.flatMap(([x, y]): NativeBody[] => [
    tube("M2.6杯头Ø4.8（轮板底沉窝）", 2.4, 2.4, [x, y, 1.3], C.metal, [0, 0, 1], 1.05, 6),
    tube("M2.6丝杆Ø2.0（加长）", 1, 19, [x, y, 12], C.metal, [0, 0, 1]),
  ]),
], false);

// ---------------- 实例化 ----------------
group("车轮模块总成");
// 轮架按打印姿态建（局部 z=0 贴床），装配时翻转 180°，局部 z=0 那一面贴到
// 底盘底面，8 片短轮耳向下；绕 Y 翻而不是绕 X 翻，左右镜像不影响对称的孔位/轮耳，
// 同时保留前后方向，避免 y=-15/30 那四处不对称裙沿孔被镜像错位。
// 轮子、轮轴绕 Z 转 WHEEL_YAW 让轮轴沿左右（X）。
const frameMatrix = new THREE.Matrix4().makeRotationY(Math.PI);
frameMatrix.setPosition(0, 0, adapterTopZ);
placeInstance("四轮一体轮架", "四轮一体轮架", "车轮模块总成", matrixToTransformSI(frameMatrix));
instance("裙沿加长下排锁钉包络（M2.6×25）", "裙沿加长下排锁钉M2.6×25（穿轮板）", [0, 0, adapterBottomZ], "车轮模块总成");
for (const w of WHEEL_CENTERS) {
  const at: V = [w.x, w.y, wheelCenterZ];
  placeInstance("单向橡胶轮包络（Ø85×35.4，8mm轴孔）", `${w.id}橡胶轮`, "车轮模块总成", pose(at, WHEEL_YAW));
  placeInstance("轮轴包络（M8×70）", `${w.id}轮轴`, "车轮模块总成", pose(at, WHEEL_YAW));
}

// ---------------- 项目元数据 ----------------
project.name = "四足机器人 · 已打印版 + 四单向橡胶轮一体轮架";
project.sourcePath = output.replace(/\\/g, "/");
project.capturedAt = new Date().toISOString();
project.warnings = [
  ...(original.warnings ?? []),
  `后加四轮模块：4×WHEELTEC 85mm 天然橡胶轮（单向，含8mm抱紧式六角联轴器）紧凑挂在 6mm 一体轮架下；站姿脚底 z=${footBottomZ.toFixed(1)}，轮底 z=${wheelBottomZ.toFixed(1)}，轮底比脚底高 ${(wheelBottomZ - footBottomZ).toFixed(1)}mm，站姿不触地；轮胎顶距轮架底面 ${WHEEL_TOP_GAP_MM}mm。`,
  "四足正本（quadruped.f3d.json）未改写：所有已打印件几何原样保留；仅底盘下排10颗M2.6×20裙沿锁钉换成M2.6×25（上排10颗M2.6×20保留），以穿6mm一体轮架。",
  `车轮模块只新增1个打印件：四轮一体轮架×1（142×152×${(axleLocalZ + LUG_HALF_WIDTH).toFixed(1)}mm），6mm顶板下面直接带8片短轮耳（每轮左右各1片，Ø8.4轴孔）；顶板复用底盘原10个下锁孔和4个Ø6过线孔，不钻孔、不粘接，不再需要叉架和16颗M4叉架螺栓。`,
  `车轮实际选型：WHEELTEC 85mm 天然橡胶轮（单向），天猫 wheeltec 旗舰店，商品 id 670160152244（https://detail.tmall.com/item.htm?id=670160152244）；客服确认外径85mm、轮宽35.4mm、轮毂直径57.6mm、选8mm抱紧式六角联轴器即可用；天然橡胶款单轮负载约10kg。`,
  `车轮方向：轮轴沿左右（X），四轮可前后滚动（-Y）；轮心位于 (±39,±48)mm；一体轮架顶板贴在底盘底面，轮胎顶比顶板底面低 ${WHEEL_TOP_GAP_MM}mm，轮底 z=${wheelBottomZ.toFixed(1)}。`,
  `本轮为从动单向橡胶轮（未加轮毂电机/驱动）；四轮固定朝向，转向靠差速/滑移；需要轮子落地时要把四腿收脚下压约 ${(wheelBottomZ - footBottomZ).toFixed(0)}mm（收脚行程与轮式步态尚未验证）。`,
];
project.purchased = [
  ...(original.purchased ?? []),
  { id: "wheel-85-rubber", name: "WHEELTEC 85mm 天然橡胶轮（单向，含8mm抱紧式六角联轴器）", spec: "外径85mm；轮宽35.4mm；轮毂直径57.6mm；8mm抱紧式六角联轴器；4只；天然橡胶款单轮负载约10kg（实心大承重款约17kg可选）", qty: "4", unit: "只", vendor: "天猫 wheeltec 旗舰店", note: "商品 id 670160152244；https://detail.tmall.com/item.htm?id=670160152244；下单选“85mm天然橡胶轮胎*1个（含8mm孔径抱紧式六角联轴器）”或“85mm实心大承重橡胶轮胎*1个（含8mm孔径抱紧式六角联轴器）”；尺寸为2026-12-17客服确认。" },
  { id: "wheel-m8-axle", name: "M8×70轮轴+尼龙锁紧螺母", spec: "Ø8光杆/内六角螺栓70mm，4组", qty: "4", unit: "组", vendor: "标准件商", note: "配8mm抱紧式联轴器夹紧；轮耳内侧间距42mm，轴长70mm两边各余5mm。" },
  { id: "wheel-skirtscrew", name: "M2.6×25自攻杯头螺钉", spec: "M2.6×25，替换原下排10颗M2.6×20", qty: "10", unit: "颗", vendor: "标准件商", note: "自攻进原裙沿Ø2.1引孔；上排10颗不动。" },
];

// ---------------- 求值与验收 ----------------
let maxPrinted = 0;
const printedBBoxes = new Map<string, { mn: number[]; mx: number[]; volume: number }>();
for (const [key, { bodies, printed }] of templates) {
  let volume = 0;
  for (const body of bodies) {
    try { if (!body.evaluated) body.evaluated = evaluateNativeBody(kernel, body); }
    catch (error) { throw new Error(`新零件求值失败：${key}/${body.name}：${String(error)}`); }
    if (!(body.evaluated.volumeMm3 > 0)) throw new Error(`新零件不是有效实体：${key}/${body.name}`);
    volume += body.evaluated.volumeMm3;
    if (printed) {
      const ps = body.evaluated.positions;
      let rec = printedBBoxes.get(key);
      if (!rec) { rec = { mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9], volume: 0 }; printedBBoxes.set(key, rec); }
      for (let i = 0; i < ps.length; i += 3) for (let k = 0; k < 3; k++) { rec.mn[k] = Math.min(rec.mn[k], ps[i + k]); rec.mx[k] = Math.max(rec.mx[k], ps[i + k]); }
      rec.volume = volume;
    }
  }
}
for (const [key, rec] of printedBBoxes) {
  const size = rec.mx.map((v, i) => v - rec.mn[i]);
  const extent = Math.max(...size);
  maxPrinted = Math.max(maxPrinted, extent);
  if (extent > 250.01) throw new Error(`新增打印件超250mm：${key} ${size.map(v => v.toFixed(0)).join("×")}`);
}

if (Math.abs((adapterBottomZ - wheelTopZ) - WHEEL_TOP_GAP_MM) > 1e-6) throw new Error(`轮胎顶到轮架底面的间隙不是 ${WHEEL_TOP_GAP_MM}mm`);
if (!(wheelBottomZ > footBottomZ + 50)) throw new Error("站姿轮子太低，不算紧凑贴底盘");
const wheelComponents = project.components.filter(c => /橡胶轮$/.test(c.id));
if (wheelComponents.length !== 4) throw new Error("单向橡胶轮数量不是4");
for (const c of wheelComponents) {
  const bottom = componentBounds(c).min.z;
  if (Math.abs(bottom - wheelBottomZ) > 1e-6) throw new Error(`${c.id} 轮底 z=${bottom.toFixed(2)}，与计算的 ${wheelBottomZ.toFixed(2)} 不符`);
}
if (project.components.filter(c => c.id === "四轮一体轮架").length !== 1) throw new Error("四轮一体轮架数量不是1");
if (project.components.filter(c => /轮轴$/.test(c.id)).length !== 4) throw new Error("轮轴数量不是4");
// 原正本的打印件（以及除裙沿下排锁钉外的全部零件）必须逐字节未改
for (const key of Object.keys(original.parts)) {
  if (key === oldScrewPartKey) continue;
  if (JSON.stringify(original.parts[key]) !== JSON.stringify(project.parts[key])) throw new Error(`原零件被改动：${key}`);
}
for (const c of original.components) {
  const after = project.components.find(x => x.id === c.id);
  if (!after) throw new Error(`原装配节点丢失：${c.id}`);
  // 下排裙沿锁钉换成加长版，原节点只改 path/name，几何沿用上排；
  if (c.id === oldScrewComp.id) continue;
  if (JSON.stringify(c) !== JSON.stringify(after)) throw new Error(`原装配节点被改动：${c.id}`);
}

// 全装配零实体干涉（新增模块与正本之间、模块内不同零件之间）
const meshes: InterferenceMesh[] = [];
for (const c of project.components.filter(c => !c.assembly)) {
  const bodies = (project.parts[`${c.path}|${c.configuration}`] as PartRecord | undefined)?.nativeBodies;
  if (!bodies) throw new Error(`找不到零件 ${c.path}`);
  bodies.forEach((body, i) => {
    if (!body.evaluated) body.evaluated = evaluateNativeBody(kernel, body);
    meshes.push({
      componentId: c.id, componentName: c.name, bodyIndex: i,
      positions: body.evaluated.positions, indices: body.evaluated.indices,
      matrix: worldMatrix(c.transformSI).elements.slice(), source: "native",
    });
  });
}
const sweep = checkInterferences(kernel, meshes);
const ruleFor = (a: string, b: string) => (project.interferenceRules ?? []).find(r => (r.componentA === a && r.componentB === b) || (r.componentA === b && r.componentB === a));
const undeclared = sweep.pairs.filter(p => !ruleFor(p.componentA, p.componentB));
if (undeclared.length || sweep.uncheckable.length) {
  const lines = [
    ...undeclared.map(p => `  ${p.componentA} × ${p.componentB}  ${p.volumeMm3.toFixed(2)} mm³`),
    ...sweep.uncheckable.map(u => `  无法检查 ${u.componentId} body${u.bodyIndex}：${u.reason}`),
  ];
  throw new Error(`零干涉断言失败：${undeclared.length} 对未声明相交 / ${sweep.uncheckable.length} 项无法检查\n${lines.join("\n")}`);
}

await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, JSON.stringify(project));
console.log(`已写入 ${output}`);
console.log(`站姿脚底 z=${footBottomZ.toFixed(2)}，轮底 z=${wheelBottomZ.toFixed(2)}，轮底比脚底高 ${(wheelBottomZ - footBottomZ).toFixed(2)}mm`);
console.log(`轮心 z=${wheelCenterZ.toFixed(2)}，轮架顶板底 z=${adapterBottomZ.toFixed(2)}，轮顶距顶板 ${(adapterBottomZ - wheelTopZ).toFixed(2)}mm，轮耳底 z=${(adapterTopZ - (axleLocalZ + LUG_HALF_WIDTH)).toFixed(1)}mm`);
for (const [key, rec] of printedBBoxes) console.log(`打印件 ${key}: ${(rec.mx[0] - rec.mn[0]).toFixed(1)}×${(rec.mx[1] - rec.mn[1]).toFixed(1)}×${(rec.mx[2] - rec.mn[2]).toFixed(1)} mm，体积 ${rec.volume.toFixed(1)} mm³`);
console.log(`全装配零干涉通过；四足正本未改写。`);
