// 手摇双缸水枪装配验收（无头，不开页面）：
//   1) 整圈运动学：用装配页同一套平面求解器把曲柄从 0° 转到 360°，柱塞位移必须等于 r·cosθ（苏格兰轭的正弦规律），销始终在槽的限位内；
//   2) 静止干涉：全部零件两两求交，该留间隙的对交集体积应为 0；
//   3) 整圈干涉扫掠：每 5° 一个位姿，曲柄对全件（装配页「运行仿真」只查电机件，口径一致，阈值 1e-5 mm³）、
//      柱塞对全件（页面的实时碰撞检查不查从动件，这里补上）。
// 用法：npx tsx scripts/check-water-gun-crank.mts [模型.f3d.json]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Module from "manifold-3d";
import * as THREE from "three";
import { applyMotorAngle, type AssemblyMotor } from "../src/feudal3dMotor.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";

const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "water-gun-crank", "water-gun-crank.f3d.json");
const snap = JSON.parse(readFileSync(file, "utf8")) as {
  components: { id: string; name: string; transformSI: number[]; fixed?: boolean }[];
  motors: AssemblyMotor[];
  parts: Record<string, { nativeBodies: { name: string; evaluated?: { positions: number[]; indices: number[] } }[] }>;
};

type Many = { volume: () => number; intersect: (o: unknown) => Many; add: (o: unknown) => Many; delete: () => void; boundingBox: () => { min: number[]; max: number[] } };
const kernel = await (Module as unknown as () => Promise<{ setup: () => void }>)();
kernel.setup();

function bake(pos: number[], t: THREE.Matrix4) {
  const out = new Float32Array(pos.length);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(t);
    out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z;
  }
  return out;
}
function solid(pos: ArrayLike<number>, idx: ArrayLike<number>): Many {
  const mesh = new kernel.Mesh({ numProp: 3, vertProperties: new Float32Array(pos), triVerts: new Uint32Array(idx), tolerance: 0.00001 });
  mesh.merge();
  return new kernel.Manifold(mesh) as Many;
}
/** 某零件在给定世界位姿下的实体（同件多实体先并集，和装配页 checkInterferences 口径一致） */
function solidOf(id: string, transformSI: number[]): Many {
  const comp = snap.components.find((c) => c.id === id)!;
  const m = worldMatrix(transformSI);
  const bodies = snap.parts[`feudal3d:${comp.name}|默认`].nativeBodies;
  let acc: Many | null = null;
  for (const body of bodies) {
    const ev = body.evaluated;
    if (!ev) throw new Error(`${id} 的 ${body.name} 没有求值网格`);
    const s = solid(bake(ev.positions, m), ev.indices);
    if (!acc) acc = s;
    else { const next = acc.add(s); acc.delete(); s.delete(); acc = next; }
  }
  return acc!;
}
const overlap = (a: Many, b: Many) => { const o = a.intersect(b); const v = o.volume(); o.delete(); return v; };

let bad = 0;
const fail = (msg: string) => { bad++; console.log(`✗ ${msg}`); };

// ———————————— 1) 整圈运动学 ————————————
// 全部换到机架（泵体）的局部坐标里比：平面机构就住在机架局部 XY 上，装配位姿怎么摆都不影响。
// 静止时销在正上方（曲柄位姿转了 90°）。苏格兰轭：柱塞沿机架 X 平移，位移 = 销的 x；销始终在轭板槽的中线（柱塞局部 x=0、z=0）上。
const R = 9;
const motor = snap.motors[0];
const crankId = motor.componentId;
const groundInv = worldMatrix(snap.components.find((c) => c.id === "泵体-1")!.transformSI).invert();
let maxKin = 0, maxPin = 0, poseSkew = 0;
const poses: { deg: number; components: { id: string; transformSI: number[] }[] }[] = [];
for (let a = 0; a <= 360; a += 5) {
  const applied = applyMotorAngle(snap as never, motor, a);
  if (!applied) { fail(`电机角 ${a}°：求解器返回 null（卡住）`); continue; }
  const comps = applied.snapshot.components as { id: string; transformSI: number[] }[];
  const m = (id: string) => worldMatrix(comps.find((c) => c.id === id)!.transformSI);
  const crank = groundInv.clone().multiply(m(crankId)), plunger = groundInv.clone().multiply(m("柱塞-1"));
  const pin = new THREE.Vector3(R, 0, 0).applyMatrix4(crank); // 销在机架坐标里
  maxKin = Math.max(maxKin, Math.abs(plunger.elements[12] - pin.x), Math.abs(plunger.elements[13]));
  const pinLocal = pin.clone().applyMatrix4(plunger.clone().invert());
  maxPin = Math.max(maxPin, Math.abs(pinLocal.x), Math.abs(pinLocal.z));
  // 柱塞只许平移不许转（three 的 elements 是列主序：m11=e[0]、m22=e[5]、m13=e[8]、m21=e[1]）
  const e = plunger.elements;
  poseSkew = Math.max(poseSkew, Math.abs(e[0] - 1), Math.abs(e[5] - 1), Math.abs(e[8]), Math.abs(e[1]));
  poses.push({ deg: a, components: comps });
}
console.log(`整圈运动学：73 个位姿，柱塞位移对销的 x 最大偏差 ${maxKin.toExponential(2)} mm，销偏离槽中线最大 ${maxPin.toExponential(2)} mm，柱塞姿态偏离单位阵最大 ${poseSkew.toExponential(2)}`);
if (maxKin > 1e-6 || maxPin > 1e-6 || poseSkew > 1e-6) fail("运动学对不上闭式解");

// ———————————— 2) 静止干涉（全部零件两两）————————————
const ids = snap.components.map((c) => c.id);
const rest = new Map(ids.map((id) => [id, solidOf(id, snap.components.find((c) => c.id === id)!.transformSI)]));
let worstStatic = 0;
for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
  const a = ids[i], b = ids[j];
  const v = overlap(rest.get(a)!, rest.get(b)!);
  if (v > 1e-5) {
    worstStatic = Math.max(worstStatic, v);
    const box = rest.get(a)!.intersect(rest.get(b)!).boundingBox();
    console.log(`  静止相交 ${a} × ${b}  ${v.toFixed(4)} mm³  范围 x ${box.min[0].toFixed(1)}..${box.max[0].toFixed(1)}  y ${box.min[1].toFixed(1)}..${box.max[1].toFixed(1)}  z ${box.min[2].toFixed(1)}..${box.max[2].toFixed(1)}`);
  }
}
console.log(`静止干涉：${ids.length} 个零件两两求交共 ${(ids.length * (ids.length - 1)) / 2} 对，最大交集体积 ${worstStatic.toExponential(2)} mm³`);
if (worstStatic > 1e-5) fail("静止位姿有零件相交");

// ———————————— 3) 整圈干涉扫掠（静止件复用上面的实体）————————————
const movers = [crankId, "柱塞-1"];
let worstCrank = 0, worstPlunger = 0;
const hitAt: string[] = [];
for (const pose of poses) {
  const tf = new Map(pose.components.map((c) => [c.id, c.transformSI]));
  const moving = new Map(movers.map((id) => [id, solidOf(id, tf.get(id)!)]));
  for (const mv of movers) {
    for (const other of ids) {
      if (other === mv) continue;
      const v = overlap(moving.get(mv)!, moving.get(other) ?? rest.get(other)!);
      if (v > 1e-5) {
        hitAt.push(`${mv} × ${other} @ ${pose.deg}° ${v.toFixed(4)} mm³`);
        if (mv === crankId) worstCrank = Math.max(worstCrank, v); else worstPlunger = Math.max(worstPlunger, v);
      }
    }
  }
  for (const s of moving.values()) s.delete();
}
console.log(`整圈扫掠：曲柄对全件最大交集 ${worstCrank.toExponential(2)} mm³；柱塞对全件最大交集 ${worstPlunger.toExponential(2)} mm³`);
for (const h of hitAt.slice(0, 20)) console.log(`  ${h}`);
if (hitAt.length) fail(`整圈扫掠有 ${hitAt.length} 处相交`);
for (const s of rest.values()) s.delete();
console.log(bad ? `\n${bad} 项没过` : "\n全部通过");
process.exit(bad ? 1 : 0);
