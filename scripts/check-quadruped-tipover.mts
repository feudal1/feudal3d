// 四足静态侧翻角离线估算：从快照实体网格求整机体积质心，叠加打印件密度与外购件实重表
// 得到整机质心，再以四脚掌着地点的支撑多边形逐边求临界倾角（质心铅垂投影越出该边时的坡度）。
// 用法：npm exec --package=tsx -- tsx scripts/check-quadruped-tipover.mts [快照路径]
// 退出码恒 0：这是估算不是验收，数值随质量表假设浮动，改表重跑即可。
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { worldMatrix } from "../src/feudal3dNative.ts";

type Evaluated = { positions: number[]; indices: number[] };
type NativeBodyRow = { operations?: unknown[]; evaluated?: Evaluated };
type ComponentRow = { id: string; name: string; parentId?: string; path: string; configuration: string; assembly?: boolean; hidden?: boolean; suppressed?: boolean; transformSI: number[] };
type Snapshot = {
  name?: string;
  components: ComponentRow[];
  parts: Record<string, { nativeBodies?: NativeBodyRow[] }>;
};

// —— 质量假设 ——————————————————————————————————————————
// 打印件按密度（g/cm³）；外购/占位包络按实重（g），质心取包络几何中心。
// 表按零件名（path 最后一段）精确命中；都没命中再按名字子串兜底、最后落到默认 PLA。
const DENSITY_PLA = 1.24, DENSITY_TPU = 1.21, DENSITY_STEEL = 7.85;
// 打印件并非实心：质量 = 体积 × 密度 × 填充系数。按实际切片方案改，0.5 ≈ 厚壁+中填充的粗估。
const PRINT_INFILL = 0.5;
const MASS_TABLE: Record<string, { g?: number; density?: number; fill?: number; note?: string }> = {
  // 外购件实重（包络体积远大于净重，不能用密度）
  "HTD-85H总线舵机包络": { g: 153, note: "规格书 153g" },
  "HTD-45H总线舵机包络": { g: 60, note: "规格书约 60g" },
  "左HTD-45H总线舵机包络": { g: 60 },
  "幻尔控制板": { g: 25, note: "估，到货复秤" },
  "树莓派4B": { g: 46, note: "官方 46g" },
  "IMU": { g: 5, note: "MPU6050 模块" },
  "3S电池包": { g: 245, note: "3S 3000mAh 锂电极组典型值，到货复秤" },
  "YDLIDAR X3 Pro": { g: 50, note: "估，到货复秤" },
  "USB相机": { g: 25, note: "估" },
  "急停": { g: 15, note: "自锁按钮+盒" },
  "电池绑带": { g: 8, note: "魔术贴绑带" },
  "左前线束": { g: 8 }, "右前线束": { g: 8 }, "左后线束": { g: 8 }, "右后线束": { g: 8 },
  // 打印件密度
  "脚掌": { density: DENSITY_TPU, note: "TPU" },
};
const DENSITY_RULES: [RegExp, number, string][] = [
  [/螺丝|螺钉|栓/, DENSITY_STEEL, "钢紧固件"],
];

const file = process.argv[2] || "examples/quadruped/quadruped.f3d.json";
const snap = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
const componentById = new Map(snap.components.map(c => [c.id, c]));
const partName = (c: ComponentRow) => c.path.split("/").pop()!;

function activeWorld(component: ComponentRow): { active: boolean; world: THREE.Matrix4 } {
  let current: ComponentRow | undefined = component;
  const seen = new Set<string>();
  while (current) {
    if (current.suppressed || current.hidden || seen.has(current.id)) return { active: false, world: new THREE.Matrix4() };
    seen.add(current.id);
    current = current.parentId ? componentById.get(current.parentId) : undefined;
  }
  return { active: true, world: worldMatrix(component.transformSI) };
}

// 网格有符号体积与四面体质心（零件坐标 mm）
function measure(e: Evaluated): { volume: number; centroid: THREE.Vector3 } {
  const p = e.positions, idx = e.indices;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), cross = new THREE.Vector3();
  let volume = 0; const moment = new THREE.Vector3();
  const n = idx?.length ? idx.length : p.length / 3;
  for (let i = 0; i < n; i += 3) {
    const i0 = idx?.length ? idx[i]! : i, i1 = idx?.length ? idx[i + 1]! : i + 1, i2 = idx?.length ? idx[i + 2]! : i + 2;
    a.fromArray(p, i0 * 3); b.fromArray(p, i1 * 3); c.fromArray(p, i2 * 3);
    const v = a.dot(cross.crossVectors(b, c)) / 6;
    volume += v;
    moment.addScaledVector(new THREE.Vector3().addVectors(a, b).add(c).multiplyScalar(0.25), v);
  }
  if (Math.abs(volume) < 1e-9) return { volume: 0, centroid: new THREE.Vector3() };
  return { volume, centroid: moment.divideScalar(volume) };
}

function massSpec(name: string): { g?: number; density: number; fill: number; note: string; assumed: boolean } {
  const hit = MASS_TABLE[name];
  if (hit) return { g: hit.g, density: hit.density ?? DENSITY_PLA, fill: hit.fill ?? (hit.g ? 1 : PRINT_INFILL), note: hit.note ?? "", assumed: false };
  for (const [re, density, note] of DENSITY_RULES) if (re.test(name)) return { density, fill: 1, note, assumed: true };
  return { density: DENSITY_PLA, fill: PRINT_INFILL, note: "默认PLA", assumed: true };
}

// —— 逐组件求质心与质量 ——
type Row = { id: string; name: string; part: string; volumeMm3: number; massG: number; com: THREE.Vector3; note: string; assumed: boolean };
const rows: Row[] = [];
const skipped: string[] = [];
for (const component of snap.components) {
  if (component.assembly) continue;
  const { active, world } = activeWorld(component);
  if (!active) continue;
  const name = partName(component);
  const bodies = snap.parts[`${component.path}|${component.configuration}`]?.nativeBodies ?? [];
  let volume = 0; const moment = new THREE.Vector3();
  let missing = 0;
  for (const body of bodies) {
    if (!body.evaluated) { missing++; continue; }
    const m = measure(body.evaluated);
    if (!m.volume) continue;
    const det = Math.abs(world.determinant());
    const wv = Math.abs(m.volume) * det;
    volume += wv;
    moment.addScaledVector(m.centroid.applyMatrix4(world), wv);
  }
  if (missing) skipped.push(`${component.name}：${missing} 个 body 缺求值网格`);
  if (!volume) { skipped.push(`${component.name}：无有效实体`); continue; }
  const com = moment.divideScalar(volume);
  const spec = massSpec(name);
  const massG = spec.g ?? (volume / 1000) * spec.density * spec.fill;
  rows.push({ id: component.id, name: component.name, part: name, volumeMm3: volume, massG, com, note: spec.note, assumed: spec.assumed });
}

const totalMass = rows.reduce((s, r) => s + r.massG, 0);
const com = rows.reduce((s, r) => s.addScaledVector(r.com, r.massG), new THREE.Vector3()).divideScalar(totalMass);

// —— 支撑多边形：各脚掌底面顶点质心 ——
type Foot = { name: string; point: THREE.Vector3 };
const feet: Foot[] = [];
for (const component of snap.components) {
  if (component.assembly || !partName(component).includes("脚掌")) continue;
  const { active, world } = activeWorld(component);
  if (!active) continue;
  const bodies = snap.parts[`${component.path}|${component.configuration}`]?.nativeBodies ?? [];
  const verts: THREE.Vector3[] = [];
  for (const body of bodies) {
    const p = body.evaluated?.positions;
    if (!p) continue;
    for (let i = 0; i < p.length; i += 3) verts.push(new THREE.Vector3(p[i]!, p[i + 1]!, p[i + 2]!).applyMatrix4(world));
  }
  if (!verts.length) continue;
  const minZ = Math.min(...verts.map(v => v.z));
  const sole = verts.filter(v => v.z <= minZ + 0.6);
  feet.push({ name: component.name, point: sole.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(sole.length) });
}
const groundZ = feet.length ? Math.min(...feet.map(f => f.point.z)) : 0;

// Andrew 单调链凸包（xy 平面）
function hull(points: THREE.Vector3[]): THREE.Vector3[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: THREE.Vector3[] = [], upper: THREE.Vector3[] = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop(); upper.push(p); }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}
const support = hull(feet.map(f => f.point));

// —— 逐边临界倾角：tanθ = 质心到边的水平距离 / 质心离地高度 ——
const h = com.z - groundZ;
const polyCenter = support.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(Math.max(1, support.length));
const footName = (p: THREE.Vector3) => feet.reduce((best, f) => (f.point.distanceToSquared(p) < best.point.distanceToSquared(p) ? f : best)).name;
type Edge = { a: THREE.Vector3; b: THREE.Vector3; label: string; d: number; angle: number };
const edges: Edge[] = [];
for (let i = 0; i < support.length; i++) {
  const a = support[i]!, b = support[(i + 1) % support.length]!;
  const dir = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
  let n = new THREE.Vector2(-dir.y, dir.x); // 边的法线
  if (n.dot(new THREE.Vector2(polyCenter.x - a.x, polyCenter.y - a.y)) < 0) n.negate(); // 指向多边形内
  const d = new THREE.Vector2(com.x - a.x, com.y - a.y).dot(n);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const axis = Math.abs(mid.x) > Math.abs(mid.y) ? (mid.x < 0 ? "左侧翻" : "右侧翻") : (mid.y < 0 ? "前翻" : "后翻");
  edges.push({ a, b, label: `${axis}（${footName(a)}→${footName(b)}）`, d, angle: Math.atan2(d, h) * 180 / Math.PI });
}

// —— 输出 ——
const fmt = (v: number, w = 7, p = 1) => v.toFixed(p).padStart(w);
console.log(`四足静态倾覆估算：${file}${snap.name ? `（${snap.name}）` : ""}`);
if (skipped.length) { console.log(`—— 跳过 ${skipped.length} 项 ——`); for (const s of skipped) console.log(`  ${s}`); }
console.log(`\n—— 质量清单（总 ${(totalMass / 1000).toFixed(3)} kg，${rows.length} 个组件）——`);
for (const r of [...rows].sort((a, b) => b.massG - a.massG))
  console.log(`  ${fmt(r.massG, 7)} g  ${r.name}  [${r.part}${r.note ? ` · ${r.note}` : ""}${r.assumed ? " · 兜底假设" : ""}]`);
console.log(`\n质心：x ${fmt(com.x)}  y ${fmt(com.y)}  z ${fmt(com.z)} mm（离地 ${fmt(h)}）`);
console.log(`支撑多边形（${support.length} 点，足底面 z≈${groundZ.toFixed(1)}mm）：`);
for (const p of support) console.log(`  (${fmt(p.x)}, ${fmt(p.y)})  ${footName(p)}`);
console.log(`\n—— 各边临界倾角（地面往该侧倾斜到这个角度开始翻）——`);
for (const e of [...edges].sort((a, b) => a.angle - b.angle))
  console.log(`  ${fmt(e.angle, 6)}°  ${e.label}  稳定裕度 ${fmt(e.d, 6)}mm`);
const side = edges.filter(e => e.label.startsWith("左") || e.label.startsWith("右")).filter(e => e.label.includes("侧翻"));
const frontBack = edges.filter(e => !side.includes(e));
if (side.length) console.log(`\n侧翻（左右滚转）临界角：${Math.min(...side.map(e => e.angle)).toFixed(1)}°`);
if (frontBack.length) console.log(`前后俯仰临界角：前 ${frontBack.filter(e => e.label.startsWith("前")).map(e => e.angle.toFixed(1)).join("/") || "-"}°  后 ${frontBack.filter(e => e.label.startsWith("后")).map(e => e.angle.toFixed(1)).join("/") || "-"}°`);
const min = edges.reduce((a, b) => (a.angle < b.angle ? a : b), edges[0]!);
console.log(`最易翻方向：${min.label}  ${min.angle.toFixed(1)}°`);
console.log(`\n提示：质量集中在舵机+电池，包络件实重表在脚本 MASS_TABLE，到货复秤后改表重跑。`);
