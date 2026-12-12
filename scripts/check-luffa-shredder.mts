// 四分丝瓜切丝器（手摇版）干涉抽查：该留间隙的零件对，交集体积应接近 0；
// 并核对推料器推到底（+70 mm）时不撞机架 / 压刀盖 / 刀片 / 丝杆。几何以快照里的求值网格为准。
// 用法：npx tsx scripts/check-luffa-shredder.mts [模型.f3d.json]
import { readFileSync } from "node:fs";
import Module from "manifold-3d";
import { applyMotorAngle } from "../src/feudal3dMotor.ts";

const file = process.argv[2] || "examples/luffa-shredder/丝瓜切丝器.f3d.json";
type Man = { volume: () => number; intersect: (o: unknown) => Man; delete: () => void; add: (o: unknown) => Man };
type Motor = { id: string; componentId: string; componentIds?: string[]; axis: "x" | "y" | "z"; angleDeg: number; speedDegPerSec?: number; pivotSI?: number[]; baseTransformSI: number[] };
const snap = JSON.parse(readFileSync(file, "utf8")) as {
  components: { id: string; name: string; fixed?: boolean; parentId?: string; transformSI: number[] }[];
  motors?: Motor[];
  mates?: { type: string }[];
  parts: Record<string, { nativeBodies: { evaluated?: { positions: number[]; indices: number[] } }[] }>;
};

const kernel = await (Module as unknown as () => Promise<{ setup: () => void; Mesh: new (o: object) => { merge: () => void }; Manifold: new (m: object) => Man }>)();
kernel.setup();

/** 世界矩阵（mm）；extra 是额外的 X 位移（mm），用来把推料器挪到推到底 */
function bake(pos: number[], t: number[], extraX = 0) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = t[0] * x + t[3] * y + t[6] * z + t[9] * 1000 + extraX;
    out[i + 1] = t[1] * x + t[4] * y + t[7] * z + t[10] * 1000;
    out[i + 2] = t[2] * x + t[5] * y + t[8] * z + t[11] * 1000;
  }
  return out;
}

function solid(name: string, extraX = 0): Man {
  const comp = snap.components.find((row) => row.name === name);
  if (!comp) throw new Error(`没有零件 ${name}`);
  const bodies = snap.parts[`feudal3d:${name}|默认`].nativeBodies;
  let acc: Man | null = null;
  for (const body of bodies) {
    const ev = body.evaluated;
    if (!ev) throw new Error(`${name} 没有求值网格`);
    const mesh = new kernel.Mesh({ numProp: 3, vertProperties: bake(ev.positions, comp.transformSI, extraX), triVerts: new Uint32Array(ev.indices) });
    mesh.merge();
    const man = new kernel.Manifold(mesh);
    if (!acc) acc = man;
    else { const next = acc.add(man); acc.delete(); man.delete(); acc = next; }
  }
  if (!acc) throw new Error(name);
  return acc;
}

const tray = solid("机架");
const bar = solid("压刀盖");
const blades = solid("刀片");
const rod = solid("丝杆");
const crank = solid("摇柄");
const knob = solid("摇柄把手");
const luffa = solid("丝瓜试样");
const pushHome = solid("推料器");
const pushEnd = solid("推料器", 70);
const nutHome = solid("螺母");
const nutEnd = solid("螺母", 70);
const trans = solid("传动轴");
const sliceFrame = solid("切片刀架");
const sliceCar = solid("切片刀座");

const pairs: [string, Man, Man, number][] = [
  ["推料器(装入) × 机架", pushHome, tray, 0.01],
  ["推料器(推到底) × 机架", pushEnd, tray, 0.01],
  ["推料器(推到底) × 压刀盖", pushEnd, bar, 0.01],
  ["推料器(推到底) × 刀片", pushEnd, blades, 0.01],
  ["推料器(装入/推到底) × 丝杆", pushHome, rod, 0.01],
  ["推料器(推到底) × 丝杆", pushEnd, rod, 0.01],
  ["推料器(装入) × 螺母", pushHome, nutHome, 0.01],
  ["压刀盖 × 机架", bar, tray, 0.01],
  ["刀片 × 机架", blades, tray, 0.01],
  ["刀片 × 压刀盖", blades, bar, 0.01],
  ["丝杆 × 机架", rod, tray, 0.01],
  ["螺母 × 丝杆", nutHome, rod, 0.01],
  ["螺母(推到底) × 丝杆", nutEnd, rod, 0.01],
  ["摇柄 × 机架", crank, tray, 0.01],
  ["摇柄 × 压刀盖", crank, bar, 0.01],
  ["摇柄 × 刀片", crank, blades, 0.01],
  ["摇柄 × 丝杆", crank, rod, 0.01],
  ["摇柄 × 推料器(推到底)", crank, pushEnd, 0.01],
  ["摇柄把手 × 摇柄", knob, crank, 0.01],
  ["丝瓜试样 × 机架", luffa, tray, 0.01],
  ["丝瓜试样 × 推料器", luffa, pushHome, 0.01],
  ["丝瓜试样 × 压刀盖", luffa, bar, 0.01],
  ["丝瓜试样 × 刀片", luffa, blades, 0.01],
  ["丝瓜试样 × 丝杆", luffa, rod, 0.01],
  ["丝瓜试样 × 摇柄", luffa, crank, 0.01],
  ["切片刀座 × 切片刀架", sliceCar, sliceFrame, 0.01],
  ["摇柄 × 传动轴（齿轮啮合）", crank, trans, 0.01],
  ["传动轴 × 切片刀架", trans, sliceFrame, 0.01],
  ["切片刀架 × 机架", sliceFrame, tray, 0.01],
  ["切片刀座 × 机架", sliceCar, tray, 0.01],
  ["切片刀座 × 压刀盖", sliceCar, bar, 0.01],
];

let bad = 0;

// ===== 运动源自验：摇柄转 360°，推料器应沿 +X 走一个导程 8 mm（螺旋副），丝瓜/螺母跟着走 =====
const motor0 = snap.motors?.[0];
if (!motor0) {
  bad++;
  console.log("撞  模型里没有电机（运动源）");
} else {
  let sim: typeof snap = snap;
  let motor: Motor = motor0;
  const xOf = (s: typeof snap, name: string) => (s.components.find((c) => c.name === name)?.transformSI[9] ?? 0) * 1000;
  const p0 = xOf(sim, "推料器");
  const l0 = xOf(sim, "丝瓜试样");
  let turns = true;
  for (let a = 30; a <= 360; a += 30) {
    const r = applyMotorAngle(sim as never, motor as never, a) as { snapshot: typeof snap; motor: Motor } | null;
    if (!r) { turns = false; console.log(`撞  摇柄 ${a}° 就解不动`); break; }
    sim = r.snapshot; motor = r.motor;
  }
  const dp = xOf(sim, "推料器") - p0;
  const dl = xOf(sim, "丝瓜试样") - l0;
  const dn = xOf(sim, "螺母") - xOf(sim, "推料器");
  for (const [label, got, want] of [
    ["摇柄 360° → 推料器位移 mm", dp, 8],
    ["丝瓜试样跟着走 mm", dl, 8],
    ["螺母随推料器偏置 mm", dn, 0],
  ] as const) {
    const ok = Math.abs(got - want) < 0.01;
    if (!ok) bad++;
    console.log(`${ok ? "可" : "撞"}  ${label}  ${got.toFixed(2)}（应 ${want}）`);
  }
  if (!turns) bad++;
}
for (const [label, a, b, limit] of pairs) {
  const inter = a.intersect(b);
  const v = inter.volume();
  inter.delete();
  if (v > limit) bad++;
  console.log(`${v > limit ? "撞" : "可"}  ${label}  ${v.toFixed(4)} mm³  （上限 ${limit}）`);
}
for (const [name, m] of [["机架", tray], ["压刀盖", bar], ["推料器", pushHome], ["摇柄", crank], ["摇柄把手", knob], ["刀片组", blades], ["丝瓜试样", luffa], ["丝杆", rod], ["螺母", nutHome], ["切片刀架", sliceFrame], ["切片刀座", sliceCar], ["传动轴", trans]] as const) {
  const parts = (m as unknown as { decompose: () => Man[] }).decompose();
  console.log(`${name} 连通块 ${parts.length}`);
  parts.forEach((p) => p.delete());
}
console.log(bad ? `干涉 ${bad} 处` : "抽查通过");
process.exit(bad ? 1 : 0);
