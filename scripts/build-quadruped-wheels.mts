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
// 四只 Ø80 全向轮吊在底盘正下方，轮轴沿左右（X）方向、可前后滚动，站姿轮底比脚底高 15mm，不触地；需要轮子落地时把四腿收脚下压即可。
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
const WHEEL_CLEARANCE_MM = 15;
const WHEEL_RADIUS_MM = 40;
const WHEEL_WIDTH_MM = 40;
// 车轮轴线沿左右（X），轮胎朝前（机器人前方为 -Y），四个轮子能前后滚动。
// 叉架随轮子一起转 90°：顶板 60mm 长边沿 X、32mm 短边沿 Y，M4 孔位绕轮心从 (±8,±16) 转到 (±16,±8)。
// 为避开底盘 4 个 Ø6 过线孔（±30.6,±27.6）和裙沿锁钉（y=±30），轮心改为 (±41, ±50)：
// 叉架顶板在 X 向与 142mm 宽的安装板基本齐边，前后叉架顶板离 y=±30 的锁钉各留 4mm。
const FORK_YAW = Math.PI / 2;
const WHEEL_CENTERS: { id: string; x: number; y: number }[] = [
  { id: "左前", x: -41, y: -50 },
  { id: "右前", x: 41, y: -50 },
  { id: "左后", x: -41, y: 50 },
  { id: "右后", x: 41, y: 50 },
];
// 底盘下裙沿 10 个现有 M2.6 对锁孔（与 build-quadruped.mts 的 rimXY 一致）
const rimXY: Pt[] = [[-20, -71.5], [0, -71.5], [20, -71.5], [-20, 71.5], [0, 71.5], [20, 71.5], [-66.5, -15], [-66.5, 30], [66.5, -15], [66.5, 30]];
// 每个叉架 4 颗 M4，孔距叉架中心 ±8 / ±16
const FORK_BOLTS: Pt[] = [[-8, -16], [8, -16], [-8, 16], [8, 16]];
// 与正本底盘 4 个 Ø6 过线孔对齐（legs.at - 84u）
const legs = [
  { x: -90, y: -87, yaw: -3 * Math.PI / 4 }, { x: 90, y: -87, yaw: -Math.PI / 4 },
  { x: -90, y: 87, yaw: 3 * Math.PI / 4 }, { x: 90, y: 87, yaw: Math.PI / 4 },
];
const wireXY: Pt[] = legs.map(l => [l.x - 84 * Math.cos(l.yaw), l.y - 84 * Math.sin(l.yaw)]);

function circle(r: number, cx = 0, cy = 0, n = 96): Loop {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i * 2 * Math.PI / n), cy + r * Math.sin(i * 2 * Math.PI / n)]);
}
// 四肢叉架顶板与安装板圆角矩形；n=16 每角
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
const wheelCenterZ = footBottomZ + WHEEL_CLEARANCE_MM + WHEEL_RADIUS_MM;
const wheelBottomZ = wheelCenterZ - WHEEL_RADIUS_MM;
const forkTopLocal = adapterBottomZ - wheelCenterZ;
if (wheelBottomZ <= footBottomZ + 5) throw new Error("车轮离地间隙不够");
if (wheelBottomZ > adapterBottomZ - 10) throw new Error("车轮会碰安装板");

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

// ---------------- 车轮模块安装板：6mm 三明治层，复用底盘 10 个下锁孔 ----------------
// 下排螺钉头从底面沉入（M2.6 杯头 Ø4.8），上排 4 颗 M4 叉架螺栓的杯头从顶面沉入。
// 两层沉窝分前后 2.5mm，1mm 中隔层保(1.65/2.1)通孔；另开 4 个 Ø6.4 过线孔，不堵原机走线。
const forkHoleXY: Pt[] = WHEEL_CENTERS.flatMap(w => FORK_BOLTS.map(([dx, dy]) => {
  // 叉架装配时绕 Z 转 FORK_YAW，安装板上的 M4 孔必须跟着转，否则对不上叉架顶板。
  const c = Math.cos(FORK_YAW), s = Math.sin(FORK_YAW);
  return [w.x + dx * c - dy * s, w.y + dx * s + dy * c] as Pt;
}));
const ADAPTER_OUTLINE = rounded(142, 152, 20); // 比底盘每边大1mm，给M2.6杯头沉窝留壁厚
const adapterBottomHoles = [
  ...rimXY.map(([x, y]) => circle(3.6, x, y)),
  ...wireXY.map(([x, y]) => circle(3.2, x, y)),
  ...forkHoleXY.map(([x, y]) => circle(2.1, x, y)),
];
const adapterMidHoles = [
  ...rimXY.map(([x, y]) => circle(1.65, x, y)),
  ...wireXY.map(([x, y]) => circle(3.2, x, y)),
  ...forkHoleXY.map(([x, y]) => circle(2.1, x, y)),
];
const adapterTopHoles = [
  ...rimXY.map(([x, y]) => circle(1.65, x, y)),
  ...wireXY.map(([x, y]) => circle(3.2, x, y)),
  ...forkHoleXY.map(([x, y]) => circle(3.8, x, y)),
];
define("车轮模块安装板", [
  plate("车轮模块安装板·底层承头（M2.6头沉窝）", [ADAPTER_OUTLINE, ...adapterBottomHoles], 2.5, [0, 0, 0], C.frame),
  plate("车轮模块安装板·中隔层", [ADAPTER_OUTLINE, ...adapterMidHoles], 1, [0, 0, 2.5], C.frame),
  plate("车轮模块安装板·顶层承头（M4叉架栓沉窝）", [ADAPTER_OUTLINE, ...adapterTopHoles], 2.5, [0, 0, 3.5], C.frame),
]);

// 安装板孔位体检：叉架孔不能和固定不动的裙沿孔/过线孔重叠，叉架顶板也不能压到向下伸出的加长锁钉。
for (const [fx, fy] of forkHoleXY) {
  // 圆角矩形 142×152 r20 内，孔边至少留 2mm
  const nx = Math.max(Math.abs(fx) - (71 - 20), 0), ny = Math.max(Math.abs(fy) - (76 - 20), 0);
  if (Math.hypot(nx, ny) > 20 - 3.8 - 2) throw new Error(`叉架孔 (${fx},${fy}) 太靠近安装板边缘`);
  for (const [rx, ry] of rimXY) for (const [rFork, rRim] of [[2.1, 3.6], [2.1, 1.65], [3.8, 1.65]] as const) if (Math.hypot(fx - rx, fy - ry) < rFork + rRim + 0.2) throw new Error(`叉架孔 (${fx},${fy}) 与裙沿孔 (${rx},${ry}) 重叠`);
  for (const [wx, wy] of wireXY) if (Math.hypot(fx - wx, fy - wy) < 3.8 + 3.2 + 0.2) throw new Error(`叉架孔 (${fx},${fy}) 与过线孔 (${wx},${wy}) 重叠`);
}
for (const w of WHEEL_CENTERS) {
  for (const [rx, ry] of rimXY) {
    const d = Math.hypot(Math.max(Math.abs(rx - w.x) - 30, 0), Math.max(Math.abs(ry - w.y) - 16, 0));
    if (d < 1.5) throw new Error(`叉架顶板压到裙沿加长锁钉 (${rx},${ry})`);
  }
}

// ---------------- 车轮叉架：顶板 5mm + 两侧叉腿 9mm，Ø80轮夹在中间 ----------------
// 叉架零件坐标系直接按“打印姿态”建：顶板在 z=0..5 贴床，叉腿朝 +z 长到 123；
// 装配时绕 X 转 180° 挂到安装板下（3MF 打开即可切片，不用再翻）。轮心在零件局部 z=107。
const flangeT = 5;
const forkAxleLocal = forkTopLocal; // 107：装配时正好落到轮心
function legOutlinePrint(): Loop {
  const r = 16;
  const l: Loop = [[-r, flangeT - 1], [r, flangeT - 1], [r, forkAxleLocal]];
  for (let i = 1; i < 24; i++) { const a = Math.PI * i / 24; l.push([r * Math.cos(a), forkAxleLocal + r * Math.sin(a)]); }
  l.push([-r, forkAxleLocal]);
  return l;
}
const forkHoles = FORK_BOLTS.map(([x, y]) => circle(2.1, x, y));
const legHoles = [circle(4.2, 0, forkAxleLocal), circle(5.5, 0, forkAxleLocal - 45), circle(5.5, 0, forkAxleLocal - 75)];
define("车轮叉架", [
  plate("车轮叉架·顶板（4×M4，打印贴床面）", [rounded(32, 60, 6), ...forkHoles], flangeT, [0, 0, 0], C.accent),
  // 轮轴孔 Ø8.4；两片叉腿的 +y/-y 内面离轮心 21，夹 40mm 宽全向轮（每侧 1mm 间隙）
  plate("车轮叉架·+y叉腿", [legOutlinePrint(), ...legHoles], 9, [0, 30, 0], C.frame, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
  plate("车轮叉架·-y叉腿", [legOutlinePrint(), ...legHoles], 9, [0, -21, 0], C.frame, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
]);

// ---------------- Ø80 全向轮包络（外购，8mm 轴孔，宽 40） ----------------
// 外径 / 宽度按外购件包络建模；胎面与轮毂同轴，轴孔 Ø8.4。实际滚子轮外形以外购件为准。
const hubHoles = [circle(4.2), ...Array.from({ length: 6 }, (_, i) => {
  const a = i * Math.PI / 3;
  return circle(5, 19 * Math.cos(a), 19 * Math.sin(a), 48);
})];
define("全向轮包络（Ø80×40，8mm轴孔）", [
  plate("全向轮·胎面包络（Ø80×40）", [circle(40), circle(28)], 40, [0, 20, 0], C.rubber, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
  plate("全向轮·轮毂包络（8mm轴孔）", [circle(28), ...hubHoles], 34, [0, 17, 0], C.metal, [1, 0, 0], [0, 0, 1], [0, -1, 0]),
], false);

// ---------------- 轮轴、叉架螺栓、加长裙沿钉（外购/示意） ----------------
define("全向轮轴包络（M8×70）", [
  tube("M8轮轴头Ø13", 6.5, 5, [0, -33, 0], C.metal, [0, 1, 0]),
  tube("M8轮轴Ø8", 4, 61, [0, 0, 0], C.metal, [0, 1, 0]),
  tube("M8尼龙锁紧螺母Ø13", 6.5, 5, [0, 33, 0], C.metal, [0, 1, 0], 4.1),
], false);
define("叉架螺栓包络（M4×10，4颗/组）", [
  ...FORK_BOLTS.flatMap(([x, y]): NativeBody[] => [
    tube("M4杯头Ø7.2", 3.6, 2.4, [x, y, forkTopLocal + 4.7], C.metal, [0, 0, 1], 2.1, 6),
    tube("M4丝杆Ø4", 2, 10, [x, y, forkTopLocal - 1.5], C.metal, [0, 0, 1]),
  ]),
], false);
define("裙沿加长下排锁钉包络（M2.6×25）", [
  ...rimXY.flatMap(([x, y]): NativeBody[] => [
    tube("M2.6杯头Ø4.8（轮板底沉窝）", 2.4, 2.4, [x, y, 1.3], C.metal, [0, 0, 1], 1.05, 6),
    tube("M2.6丝杆Ø2.0（加长）", 1, 19, [x, y, 12], C.metal, [0, 0, 1]),
  ]),
], false);

// ---------------- 实例化 ----------------
group("车轮模块总成");
instance("车轮模块安装板", "车轮模块安装板", [0, 0, adapterBottomZ], "车轮模块总成");
instance("裙沿加长下排锁钉包络（M2.6×25）", "裙沿加长下排锁钉M2.6×25（穿轮板）", [0, 0, adapterBottomZ], "车轮模块总成");
for (const w of WHEEL_CENTERS) {
  const at: V = [w.x, w.y, wheelCenterZ];
  // 叉架零件按打印姿态建（顶板 z=0）：先绕 X 翻 180° 让顶板贴安装板底，
  // 再绕 Z 转 FORK_YAW 让两片叉腿跨在左右两侧；轮子、轮轴和 M4 栓跟着转同一个角，
  // 轮轴从前后方向（Y）转成左右方向（X），轮子就能朝前滚动。
  const forkMatrix = new THREE.Matrix4().makeRotationZ(FORK_YAW).multiply(new THREE.Matrix4().makeRotationX(Math.PI));
  forkMatrix.setPosition(w.x, w.y, wheelCenterZ + forkTopLocal);
  placeInstance("车轮叉架", `${w.id}叉架`, "车轮模块总成", matrixToTransformSI(forkMatrix));
  placeInstance("全向轮包络（Ø80×40，8mm轴孔）", `${w.id}全向轮`, "车轮模块总成", pose(at, FORK_YAW));
  placeInstance("全向轮轴包络（M8×70）", `${w.id}轮轴`, "车轮模块总成", pose(at, FORK_YAW));
  placeInstance("叉架螺栓包络（M4×10，4颗/组）", `${w.id}叉架螺栓`, "车轮模块总成", pose(at, FORK_YAW));
}

// ---------------- 项目元数据 ----------------
project.name = "四足机器人 · 已打印版 + 四全向轮可拆模块";
project.sourcePath = output.replace(/\\/g, "/");
project.capturedAt = new Date().toISOString();
project.warnings = [
  ...(original.warnings ?? []),
  `后加四轮模块：4×Ø80mm 全向轮（8mm轴孔、40mm宽按包络建模）吊在底盘正下方；站姿脚底 z=${footBottomZ.toFixed(1)}，轮底 z=${wheelBottomZ.toFixed(1)}，轮底比脚底高 ${WHEEL_CLEARANCE_MM.toFixed(0)}mm，站姿不触地。`,
  "四足正本（quadruped.f3d.json）未改写：所有已打印件几何原样保留；仅底盘下排10颗M2.6×20裙沿锁钉换成M2.6×25（上排10颗M2.6×20保留），以穿6mm车轮安装板。",
  "车轮模块自带打印件：车轮模块安装板×1、车轮叉架×4；叉架每只4×M4×10，安装板用底盘原10个下锁孔。安装板另对准原4个Ø6过线孔，不钻孔、不粘接。",
  `车轮方向：轮轴沿左右（X），四轮可前后滚动；叉架装配时绕 Z 转 ${(FORK_YAW * 180 / Math.PI).toFixed(0)}°，安装板 M4 孔绕轮心从 (±8,±16) 改为 (±16,±8)，轮心位于 (±41,±50)mm；6mm 安装板与叉架 3MF 已同步重导出。`,
  "本轮为从动全向轮（未加轮毂电机/驱动）；需要轮子落地时把四腿收脚下压超过15mm，轮式步态与驱动另行验证。",
];
project.purchased = [
  ...(original.purchased ?? []),
  { id: "wheel-80-omni", name: "Ø80mm 全向轮（8mm轴孔，40mm宽包络）", spec: "外径80mm；宽40mm；轴孔Ø8；4只装；单只载重≥10kg", qty: "4", unit: "只", vendor: "机器人配件店", note: "按该尺寸做叉架；到货先量实际外径/宽度/轴孔。若宽超40mm需改叉腿间距。" },
  { id: "wheel-m8-axle", name: "M8×70轮轴+尼龙锁紧螺母", spec: "Ø8光杆/内六角螺栓70mm，4组", qty: "4", unit: "组", vendor: "标准件商", note: "配Ø8轮毂轴承/轴套。" },
  { id: "wheel-skirtscrew", name: "M2.6×25自攻杯头螺钉", spec: "M2.6×25，替换原下排10颗M2.6×20", qty: "10", unit: "颗", vendor: "标准件商", note: "自攻进原裙沿Ø2.1引孔；上排10颗不动。" },
  { id: "wheel-forkbolt", name: "M4×10内六角杯头螺钉", spec: "M4×10，16颗", qty: "16", unit: "颗", vendor: "标准件商", note: "每叉架4颗，从安装板顶面沉窝拧入。" },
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

if (Math.abs((wheelBottomZ - footBottomZ) - WHEEL_CLEARANCE_MM) > 1e-6) throw new Error("轮底离脚底间隙与我们要求的15mm不符");
if (!(wheelBottomZ > footBottomZ)) throw new Error("站姿轮子触地了");
const wheelComponents = project.components.filter(c => /全向轮$/.test(c.id));
if (wheelComponents.length !== 4) throw new Error("全向轮数量不是4");
for (const c of wheelComponents) {
  const bottom = componentBounds(c).min.z;
  if (Math.abs(bottom - wheelBottomZ) > 1e-6) throw new Error(`${c.id} 轮底 z=${bottom.toFixed(2)}，与计算的 ${wheelBottomZ.toFixed(2)} 不符`);
}
if (project.components.filter(c => /叉架$/.test(c.id)).length !== 4) throw new Error("叉架数量不是4");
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
console.log(`站姿脚底 z=${footBottomZ.toFixed(2)}，轮底 z=${wheelBottomZ.toFixed(2)}，间隙 ${(wheelBottomZ - footBottomZ).toFixed(2)}mm`);
console.log(`轮心 z=${wheelCenterZ.toFixed(2)}，安装板底 z=${adapterBottomZ.toFixed(2)}，叉架总高 ${(forkTopLocal + 16).toFixed(1)}mm（装配姿态）`);
for (const [key, rec] of printedBBoxes) console.log(`打印件 ${key}: ${(rec.mx[0] - rec.mn[0]).toFixed(1)}×${(rec.mx[1] - rec.mn[1]).toFixed(1)}×${(rec.mx[2] - rec.mn[2]).toFixed(1)} mm，体积 ${rec.volume.toFixed(1)} mm³`);
console.log(`全装配零干涉通过；四足正本未改写。`);
