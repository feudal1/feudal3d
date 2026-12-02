// 两级复合铰链机构回归：第一级四杆的共用摇杆作为第二级输入，验证二杆三副组闭合成六杆机构。
// 用法：npx tsx scripts/test-compound-hinge.mts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { solvePlanarHinges } from "../src/feudal3dHinge.ts";
import { applyMotorAngle, type AssemblyMotor } from "../src/feudal3dMotor.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";

type TestComponent = { id: string; fixed: boolean; transformSI?: number[] };
type TestMate = { entities: { componentId: string; parametersSI?: number[] }[] };
type TestSnapshot = { components: TestComponent[]; mates: TestMate[]; motors?: AssemblyMotor[] };

const DIR = dirname(fileURLToPath(import.meta.url));
const initial = JSON.parse(readFileSync(join(DIR, "..", "examples", "compound-linkage", "compound-sixbar.f3d.json"), "utf8")) as TestSnapshot;
const O1 = { x: 0, y: 0 };
const rocker2R = 45;

function rotAboutPivot(deg: number): THREE.Matrix4 {
  const r = new THREE.Matrix4().makeRotationZ((deg * Math.PI) / 180);
  return new THREE.Matrix4().makeTranslation(O1.x, O1.y, 0)
    .multiply(r)
    .multiply(new THREE.Matrix4().makeTranslation(-O1.x, -O1.y, 0));
}

function hingeError(snapshot: TestSnapshot): number {
  const comps = new Map(snapshot.components.map(c => [c.id, c]));
  let worst = 0;
  for (const m of snapshot.mates) {
    const [e0, e1] = m.entities;
    const c0 = comps.get(e0.componentId)!, c1 = comps.get(e1.componentId)!;
    const p0 = e0.parametersSI!, p1 = e1.parametersSI!;
    const w0 = new THREE.Vector3(p0[0] * 1000, p0[1] * 1000, 0).applyMatrix4(worldMatrix(c0.transformSI));
    const w1 = new THREE.Vector3(p1[0] * 1000, p1[1] * 1000, 0).applyMatrix4(worldMatrix(c1.transformSI));
    worst = Math.max(worst, Math.hypot(w0.x - w1.x, w0.y - w1.y));
  }
  return worst;
}

function outputPin(snapshot: TestSnapshot): THREE.Vector3 {
  const c = snapshot.components.find(x => x.id === "输出摇杆")!;
  return new THREE.Vector3(rocker2R, 0, 0).applyMatrix4(worldMatrix(c.transformSI));
}

let cur = initial;
let worst = hingeError(cur);
const start = outputPin(cur);
let moved = 0;
for (let step = 0; step < 120; step++) {
  const solved = solvePlanarHinges(cur, "输入曲柄", rotAboutPivot(3));
  if (!solved) throw new Error(`第 ${step + 1} 步没有识别复合铰链`);
  if (solved.snapshot === cur) throw new Error(`第 ${step + 1} 步机构卡住（${(step + 1) * 3}°）`);
  cur = solved.snapshot;
  worst = Math.max(worst, hingeError(cur));
  moved = Math.max(moved, outputPin(cur).distanceTo(start));
}

let motorCur = initial;
let motor = initial.motors?.[0];
let motorWorst = hingeError(initial);
if (!motor) throw new Error("示例文件缺少输入曲柄电机");
for (let deg = 6; deg <= 360; deg += 6) {
  const out = applyMotorAngle(motorCur, motor, deg);
  if (!out) throw new Error(`电机在 ${deg}° 卡住`);
  motorCur = out.snapshot;
  motor = out.motor;
  motorWorst = Math.max(motorWorst, hingeError(motorCur));
}

const checks: [string, boolean][] = [
  ["示例文件初始二级杆组闭合", hingeError(initial) < 0.02],
  ["整圈 360° 每步可解", true],
  ["整圈 7 个铰链最大脱开 < 0.05mm", worst < 0.05],
  ["末级输出摇杆明显运动", moved > 20],
  ["电机模式整圈驱动且不脱铰", motor.angleDeg >= 359 && motorWorst < 0.05],
];
let fail = 0;
for (const [label, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) fail++;
}
console.log(`最大铰链误差 ${worst.toFixed(5)}mm，电机扫掠误差 ${motorWorst.toFixed(5)}mm，末级输出最大位移 ${moved.toFixed(2)}mm`);
process.exitCode = fail ? 1 : 0;
