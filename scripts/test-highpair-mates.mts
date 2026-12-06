// 高副配合回归：销-槽（导杆 + 连杆-滑枕、苏格兰轭）、槽轮、万向节（单节、双节）。
// 这里不放几何，只用配合 + 位姿搭最小机构，和闭式解逐度比对；整机模型的走查在 mech_course_3d 的 npm run verify。
// 用法：npx tsx scripts/test-highpair-mates.mts
import * as THREE from "three";
import { applyMotorAngle, type AssemblyMotor } from "../src/feudal3dMotor.ts";
import { matrixToTransformSI, worldMatrix } from "../src/feudal3dNative.ts";
import { solvePlanarHinges } from "../src/feudal3dHinge.ts";

type Comp = { id: string; fixed: boolean; transformSI: number[] };
type Mate = Record<string, unknown>;
type Snap = { components: Comp[]; mates: Mate[]; motors: AssemblyMotor[] };

const planar = (x: number, y: number, deg = 0) => matrixToTransformSI(new THREE.Matrix4().makeRotationZ((deg * Math.PI) / 180).setPosition(x, y, 0));
const basis = (x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, at = new THREE.Vector3()) => {
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  m.setPosition(at);
  return matrixToTransformSI(m);
};
const point = (componentId: string, x: number, y: number, z = 0) => ({ componentId, type: "point", parametersSI: [x / 1000, y / 1000, z / 1000], parametersFrame: "local" });
const hinge = (id: string, a: string, aPt: [number, number], b: string, bPt: [number, number]): Mate => ({ id, type: "feudal3dHINGE", suppressed: false, entities: [point(a, aPt[0], aPt[1]), point(b, bPt[0], bPt[1])] });
const matrixOf = (s: Snap, id: string) => worldMatrix(s.components.find(c => c.id === id)!.transformSI);
const world = (s: Snap, id: string, x: number, y: number, z = 0) => new THREE.Vector3(x, y, z).applyMatrix4(matrixOf(s, id));
const axes = (s: Snap, id: string) => { const e = matrixOf(s, id).elements; return [new THREE.Vector3(e[0], e[1], e[2]), new THREE.Vector3(e[4], e[5], e[6]), new THREE.Vector3(e[8], e[9], e[10])]; };
const rad = (deg: number) => (deg * Math.PI) / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const motorOf = (s: Snap) => s.motors[0];

const results: [string, boolean, string][] = [];
const check = (label: string, ok: boolean, detail = "") => results.push([label, ok, detail]);

// ---------------------------------------------------------------- 导杆机构 + 连杆-滑枕（牛头刨床急回）
{
  // 拨盘轴 A(0,0)，导杆转轴 C(0,-80)，曲柄长 32；导杆长 170，连杆 110，滑枕沿 y=150 走
  const r = 32, d = 80, L = 170, rod = 110, railY = 150;
  const ref = (theta: number) => {
    const b = [r * Math.cos(rad(theta)), r * Math.sin(rad(theta))];
    const psi = Math.atan2(b[0], d + b[1]);
    const e = [L * Math.sin(psi), -d + L * Math.cos(psi)];
    const px = e[0] + Math.sqrt(rod * rod - (railY - e[1]) ** 2);
    return { b, psi, e, p: [px, railY], rodDeg: Math.atan2(railY - e[1], px - e[0]) };
  };
  const build = (theta0: number, limits: [number, number]): Snap => {
    const k = ref(theta0);
    return {
      components: [
        { id: "机架", fixed: true, transformSI: planar(0, 0) },
        { id: "曲柄", fixed: false, transformSI: planar(0, 0, theta0) },
        // 导杆、滑块的局部 X 是槽的方向：psi 是偏离竖直的角，世界角 = 90° − psi
        { id: "导杆", fixed: false, transformSI: planar(0, -d, 90 - (k.psi * 180) / Math.PI) },
        { id: "滑块", fixed: false, transformSI: planar(k.b[0], k.b[1], 90 - (k.psi * 180) / Math.PI) },
        { id: "连杆", fixed: false, transformSI: planar(k.e[0], k.e[1], (k.rodDeg * 180) / Math.PI) },
        { id: "滑枕", fixed: false, transformSI: planar(k.p[0], railY) },
      ],
      mates: [
        hinge("A", "机架", [0, 0], "曲柄", [0, 0]),
        hinge("C", "机架", [0, -d], "导杆", [0, 0]),
        hinge("E", "导杆", [L, 0], "连杆", [0, 0]),
        hinge("P", "连杆", [rod, 0], "滑枕", [0, 0]),
        { id: "slot", type: "feudal3dSLOT", suppressed: false, entities: [
          { componentId: "导杆", type: "line", parametersSI: [0, 0, 0], direction: [1, 0, 0], parametersFrame: "local", limitsSI: [limits[0] / 1000, limits[1] / 1000] },
          point("曲柄", r, 0),
          point("滑块", 0, 0),
        ] },
        { id: "rail", type: "feudal3dSLIDER", suppressed: false, entities: [
          { componentId: "机架", type: "line", parametersSI: [0, railY / 1000, 0], direction: [1, 0, 0], parametersFrame: "local" },
          point("滑枕", 0, 0),
        ] },
      ],
      motors: [{ id: "m", name: "曲柄转速", componentId: "曲柄", axis: "z", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: planar(0, 0, theta0) }],
    };
  };
  // 每度一步走两圈：销到槽线的距离、滑枕铰点、四条铰链都和闭式解比
  let cur = build(60, [37, 123]), m = motorOf(cur), stalls = 0, worst = 0, ramMin = Infinity, ramMax = -Infinity;
  let forward = 0, back = 0, prevRam = world(cur, "滑枕", 0, 0).x;
  for (let step = 1; step <= 720; step++) {
    const out = applyMotorAngle(cur, m, step);
    if (!out) { stalls++; continue; }
    cur = out.snapshot; m = out.motor;
    const k = ref(60 + step);
    const pin = world(cur, "曲柄", r, 0), lever = matrixOf(cur, "导杆").elements;
    const ram = world(cur, "滑枕", 0, 0);
    worst = Math.max(worst,
      Math.abs(pin.x * lever[4] + (pin.y + d) * lever[5]),                       // 销到槽线（过 C、沿导杆局部 X）
      ram.x - k.p[0],
      world(cur, "连杆", rod, 0).distanceTo(ram),
      world(cur, "导杆", L, 0).distanceTo(world(cur, "连杆", 0, 0)),
      world(cur, "滑块", 0, 0).distanceTo(pin),
      Math.abs(matrixOf(cur, "滑块").elements[0] - lever[0]) + Math.abs(matrixOf(cur, "滑块").elements[1] - lever[1]));
    ramMin = Math.min(ramMin, ram.x); ramMax = Math.max(ramMax, ram.x);
    if (ram.x >= prevRam) forward++; else back++;
    prevRam = ram.x;
  }
  const phi = Math.asin(r / d), K = (Math.PI + 2 * phi) / (Math.PI - 2 * phi), Kmeasured = Math.max(forward, back) / Math.min(forward, back);
  check("导杆机构：电机走两圈每步可解", stalls === 0, `卡住 ${stalls} 步`);
  check("导杆机构：销在槽里、滑块跟导杆转、四条铰链不脱开", worst < 0.01, `与闭式解最大偏差 ${worst.toFixed(5)} mm`);
  check("导杆机构：行程速比 K = (180°+2φ)/(180°−2φ)", Math.abs(K - Kmeasured) < 0.03, `理论 ${K.toFixed(3)}，实测 ${Kmeasured.toFixed(3)}（向右 ${forward} 步、向左 ${back} 步）`);
  check("导杆机构：滑枕行程和闭式解一致", Math.abs(ramMax - ramMin - (ref(360 - Math.asin(r / d) * 180 / Math.PI).p[0] - ref(180 + Math.asin(r / d) * 180 / Math.PI).p[0])) < 0.05, `行程 ${(ramMax - ramMin).toFixed(1)} mm`);

  // 销出了槽的可动范围就卡住：槽只留到 100mm，从 θ=270°（销离转轴最近）转出去，过了 120° 左右就到头
  let tight = build(270, [37, 100]);
  const mt = motorOf(tight);
  let ok = 0, bad = 0;
  for (let step = 1; step <= 200; step++) {
    const out = applyMotorAngle(tight, mt, step);
    if (out) { tight = out.snapshot; ok++; } else bad++;
  }
  const limit = 90 + (Math.asin((100 * 100 - r * r - d * d) / (2 * r * d)) * 180) / Math.PI;   // |CB|=100 时的曲柄角（从 270° 起算）
  check("导杆机构：销滑到槽口就卡住", bad > 0 && Math.abs(ok - limit) < 2.5, `槽到 100mm，走了 ${ok} 步后卡住（理论 ${limit.toFixed(1)} 步）`);

  // 拖滑枕：增量投影回曲柄角，滑枕落在导轨上、销还在槽里
  const dragFrom = build(60, [37, 123]);
  const moved = solvePlanarHinges(dragFrom, "滑枕", new THREE.Matrix4().makeTranslation(-25, 0, 0));
  const ramAfter = moved ? world(moved.snapshot, "滑枕", 0, 0) : new THREE.Vector3(NaN, NaN, NaN);
  check("导杆机构：拖滑枕能反过来带动曲柄", !!moved && Math.abs(ramAfter.y - railY) < 1e-6 && Math.abs(ramAfter.x - (ref(60).p[0] - 25)) < 0.05,
    moved ? `滑枕 ${ref(60).p[0].toFixed(2)} → ${ramAfter.x.toFixed(2)} mm，仍在导轨上` : "没识别");
}

// ---------------------------------------------------------------- 苏格兰轭
{
  const r = 40;
  const s: Snap = {
    components: [
      { id: "机架", fixed: true, transformSI: planar(0, 0) },
      { id: "曲柄", fixed: false, transformSI: planar(0, 0, 0) },
      { id: "轭", fixed: false, transformSI: planar(r, 0) },
    ],
    mates: [
      hinge("A", "机架", [0, 0], "曲柄", [0, 0]),
      { id: "slot", type: "feudal3dSLOT", suppressed: false, entities: [
        { componentId: "轭", type: "line", parametersSI: [0, 0, 0], direction: [0, 1, 0], parametersFrame: "local", limitsSI: [-0.045, 0.045] },
        point("曲柄", r, 0),
      ] },
      { id: "rail", type: "feudal3dSLIDER", suppressed: false, entities: [
        { componentId: "机架", type: "line", parametersSI: [0, 0, 0], direction: [1, 0, 0], parametersFrame: "local" },
        point("轭", 0, 0),
      ] },
    ],
    motors: [{ id: "m", name: "曲柄转速", componentId: "曲柄", axis: "z", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: planar(0, 0, 0) }],
  };
  let cur = s, m = motorOf(s), stalls = 0, worst = 0;
  for (let step = 1; step <= 360; step++) {
    const out = applyMotorAngle(cur, m, step);
    if (!out) { stalls++; continue; }
    cur = out.snapshot; m = out.motor;
    const e = matrixOf(cur, "轭").elements, pin = world(cur, "曲柄", r, 0);
    worst = Math.max(worst, Math.abs(e[12] - r * Math.cos(rad(step))), Math.abs(e[13]), Math.abs(e[0] - 1) + Math.abs(e[1]), Math.abs(pin.x - e[12]));
  }
  check("苏格兰轭：电机走一圈每步可解", stalls === 0, `卡住 ${stalls} 步`);
  check("苏格兰轭：轭做正弦平移 x = r·cosθ，不转不偏，槽始终穿过销", worst < 1e-6, `最大偏差 ${worst.toExponential(2)} mm`);
}

// ---------------------------------------------------------------- 槽轮
for (const z of [4, 5, 6]) {
  const D = 100, r = D * Math.sin(Math.PI / z), pitch = (2 * Math.PI) / z;
  const s: Snap = {
    components: [
      { id: "机架", fixed: true, transformSI: planar(0, 0) },
      { id: "拨盘", fixed: false, transformSI: planar(0, 0, 180) },
      { id: "槽轮", fixed: false, transformSI: planar(D, 0, 0) },
    ],
    mates: [
      hinge("A", "机架", [0, 0], "拨盘", [0, 0]),
      hinge("C", "机架", [D, 0], "槽轮", [0, 0]),
      { id: "geneva", type: "feudal3dGENEVA", suppressed: false, slots: z, entities: [point("拨盘", r, 0), point("槽轮", 0, 0)] },
    ],
    // 零位取在停歇段正中（圆销在离槽轮最远的一侧）：从停歇开始走一整圈
    motors: [{ id: "m", name: "拨盘转速", componentId: "拨盘", axis: "z", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: planar(0, 0, 180) }],
  };
  let cur = s, m = motorOf(s), stalls = 0, still = 0, moving = 0, worst = 0, total = 0, runs = 0;
  let prev = 0, prevSlot = 0, wasMoving = false;
  for (let step = 1; step <= 360; step++) {
    const out = applyMotorAngle(cur, m, step);
    if (!out) { stalls++; continue; }
    cur = out.snapshot; m = out.motor;
    const e = matrixOf(cur, "槽轮").elements;
    const angle = Math.atan2(e[1], e[0]), turn = wrap(angle - prev);
    total += turn; prev = angle;
    if (Math.abs(turn) < 1e-9) { still++; wasMoving = false; }
    else { moving++; if (!wasMoving) runs++; wasMoving = true; }
    // 被带着走的那条槽始终指向圆销：槽轮转角 = 圆销相对轮心的方向角增量
    const pin = world(cur, "拨盘", r, 0);
    const slot = Math.atan2(pin.y, pin.x - D);
    if (Math.abs(turn) >= 1e-9) worst = Math.max(worst, Math.abs(wrap(turn - (slot - prevSlot))));
    prevSlot = slot;
  }
  const tau = (z - 2) / (2 * z);
  check(`槽轮 z=${z}：拨盘走一圈每步可解`, stalls === 0, `卡住 ${stalls} 步`);
  check(`槽轮 z=${z}：单圆销拨盘转一圈，槽轮被拨动一次、转过 360°/z = ${((pitch * 180) / Math.PI).toFixed(0)}°`, Math.abs(Math.abs(total) - pitch) < 1e-6 && runs === 1, `合计 ${((Math.abs(total) * 180) / Math.PI).toFixed(4)}°，起转 ${runs} 次`);
  check(`槽轮 z=${z}：运动系数 τ = (z−2)/2z`, Math.abs(moving / 360 - tau) < 0.012, `理论 ${tau.toFixed(4)}，实测 ${(moving / 360).toFixed(4)}（动 ${moving} 步 / 停 ${still} 步）`);
  check(`槽轮 z=${z}：被带动时径向槽始终指向圆销`, worst < 1e-9, `最大偏差 ${((worst * 180) / Math.PI).toFixed(6)}°`);
  // 停歇段拖槽轮：推不动拨盘
  const pushed = solvePlanarHinges(s, "槽轮", new THREE.Matrix4().makeRotationZ(rad(20)));   // 零位在停歇段正中
  const stayed = pushed ? world(pushed.snapshot, "槽轮", -30, 0).distanceTo(world(s, "槽轮", -30, 0)) : NaN;
  check(`槽轮 z=${z}：停歇段拖槽轮，机构不动`, pushed !== null && stayed < 1e-6, `槽轮挪了 ${stayed.toExponential(2)} mm`);
}

// ---------------------------------------------------------------- 万向节
{
  const beta = rad(25), c = Math.cos(beta), sn = Math.sin(beta), cm = c, sm = sn;
  const n1 = new THREE.Vector3(1, 0, 0), nm = new THREE.Vector3(cm, 0, sm);
  const a1 = (theta: number) => new THREE.Vector3(0, Math.cos(theta), Math.sin(theta));
  /** 输出叉臂 = 输出轴 × 输入叉臂，取和零位同向的那个 */
  const cross = (axis: THREE.Vector3, arm: THREE.Vector3) => new THREE.Vector3().crossVectors(axis, arm).normalize();
  const a2 = (theta: number) => cross(nm, a1(theta));
  const mid0 = a2(0);
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const armAxis = (arm: THREE.Vector3, axis: THREE.Vector3) => new THREE.Vector3().crossVectors(axis, arm);
  const input = basis(Y, Z, X);
  /** 中间轴 / 单节的输出轴：局部 X = 叉臂 mid0，局部 Z = 轴 nm */
  const mid = () => basis(mid0, armAxis(mid0, nm), nm);
  // 单万向节
  const single = (): Snap => ({
    components: [
      { id: "输入轴", fixed: false, transformSI: input },
      { id: "输出轴", fixed: false, transformSI: mid() },
      { id: "十字轴", fixed: false, transformSI: basis(Y, mid0, nm) },
    ],
    mates: [{
      id: "uj", type: "feudal3dUJOINT", suppressed: false,
      entities: [point("输入轴", 0, 0, 0), point("输出轴", 0, 0, 0), point("十字轴", 0, 0, 0)],
      driverAxis: [0, 0, 1], drivenAxis: [0, 0, 1], driverArm: [1, 0, 0], drivenArm: [1, 0, 0],
    }],
    motors: [{ id: "m", name: "输入转速", componentId: "输入轴", axis: "x", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: input }],
  });
  let cur = single(), m = motorOf(cur), stalls = 0, worst = 0, lagMax = 0;
  for (let step = 1; step <= 720; step++) {
    const theta = rad(step);
    const out = applyMotorAngle(cur, m, step);
    if (!out) { stalls++; continue; }
    cur = out.snapshot; m = out.motor;
    const want = a2(theta);
    const [ix, iy, iz] = axes(cur, "十字轴");
    const [ox, oy, oz] = axes(cur, "输出轴");
    const [dx, , dz] = axes(cur, "输入轴");
    worst = Math.max(worst, ix.distanceTo(a1(theta)), iy.distanceTo(want), ox.distanceTo(want), Math.abs(ix.dot(n1)), Math.abs(oy.dot(oz)));
    // 输出角：叉臂在它自己的垂直平面里转过的角；万向节公式 tanφ = tanθ·cosβ（θ 从叉臂垂直于两轴所在平面量起）
    const phi = Math.atan2(want.dot(armAxis(mid0, nm)), want.dot(mid0));
    lagMax = Math.max(lagMax, Math.abs(wrap(phi - theta)));
    worst = Math.max(worst, Math.abs(wrap(phi - Math.atan2(c * Math.sin(theta), Math.cos(theta)))), dz.distanceTo(n1));
  }
  let theoryLag = 0;
  for (let t = 0; t < 180; t += 0.001) theoryLag = Math.max(theoryLag, Math.abs(wrap(Math.atan2(c * Math.sin(rad(t)), Math.cos(rad(t))) - rad(t))));
  check("万向节：电机走两圈每步可解", stalls === 0, `卡住 ${stalls} 步`);
  check("万向节：十字轴两臂分别对齐两叉的臂、各垂直于对方的轴", worst < 1e-6, `最大偏差 ${worst.toExponential(2)}`);
  check(`万向节：两轴夹角 25°，输出角和输入角最大差 ${((theoryLag * 180) / Math.PI).toFixed(2)}°`, Math.abs(lagMax - theoryLag) < rad(1), `每度一步实测 ${((lagMax * 180) / Math.PI).toFixed(2)}°`);

  // 拖输出叉：反解回输入轴转角（tanθ = tanφ / cosβ）
  const base = single();
  const want = rad(30);
  const dragged = solvePlanarHinges(base, "输出轴", new THREE.Matrix4().makeRotationAxis(nm, want));
  const thetaGot = dragged ? Math.atan2(axes(dragged.snapshot, "输入轴")[0].z, axes(dragged.snapshot, "输入轴")[0].y) : NaN;
  const thetaWant = Math.atan2(Math.sin(want) / c, Math.cos(want));
  check("万向节：拖输出叉能反过来带动输入轴", !!dragged && Math.abs(wrap(thetaGot - thetaWant)) < rad(0.05), `输出转 30° → 输入转 ${((thetaGot * 180) / Math.PI).toFixed(2)}°（理论 ${((thetaWant * 180) / Math.PI).toFixed(2)}°）`);

  // 双万节：中间轴两端叉同相位、两节夹角相等 → 输出轴和输入轴等速
  const LEN = 120;
  const midBase = mid();
  const o2 = nm.clone().multiplyScalar(LEN);
  const out2Arm = cross(n1, mid0);
  const dbl: Snap = {
    components: [
      { id: "输入轴", fixed: false, transformSI: input },
      { id: "中间轴", fixed: false, transformSI: midBase },
      { id: "输出轴2", fixed: false, transformSI: basis(out2Arm, armAxis(out2Arm, n1), n1, o2) },
      { id: "十字轴1", fixed: false, transformSI: basis(Y, mid0, nm) },
      { id: "十字轴2", fixed: false, transformSI: basis(mid0, out2Arm, new THREE.Vector3().crossVectors(mid0, out2Arm), o2) },
    ],
    mates: [
      { id: "uj1", type: "feudal3dUJOINT", suppressed: false, entities: [point("输入轴", 0, 0, 0), point("中间轴", 0, 0, 0), point("十字轴1", 0, 0, 0)],
        driverAxis: [0, 0, 1], drivenAxis: [0, 0, 1], driverArm: [1, 0, 0], drivenArm: [1, 0, 0] },
      { id: "uj2", type: "feudal3dUJOINT", suppressed: false, entities: [point("中间轴", 0, 0, LEN), point("输出轴2", 0, 0, 0), point("十字轴2", 0, 0, 0)],
        driverAxis: [0, 0, 1], drivenAxis: [0, 0, 1], driverArm: [1, 0, 0], drivenArm: [1, 0, 0] },
    ],
    motors: [{ id: "m", name: "输入转速", componentId: "输入轴", axis: "x", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: input }],
  };
  let d2 = dbl, m2 = motorOf(dbl), stalls2 = 0, worst2 = 0;
  for (let step = 1; step <= 720; step++) {
    const theta = rad(step);
    const out = applyMotorAngle(d2, m2, step);
    if (!out) { stalls2++; continue; }
    d2 = out.snapshot; m2 = out.motor;
    const wantMid = a2(theta), wantOut = cross(n1, wantMid);
    const [mx, , mz] = axes(d2, "中间轴");
    const [ox] = axes(d2, "输出轴2");
    const [sx, sy] = axes(d2, "十字轴2");
    worst2 = Math.max(worst2, mx.distanceTo(wantMid), ox.distanceTo(wantOut), sx.distanceTo(wantMid), sy.distanceTo(wantOut), mz.distanceTo(nm), world(d2, "中间轴", 0, 0, LEN).distanceTo(o2),
      Math.abs(Math.abs(ox.dot(a1(theta))) - 1));   // 等速：输出轴 2 的叉臂始终和输入叉臂同向或反向
  }
  // 等速：输出轴 2 的叉臂 = 输入轴 × 中间轴叉臂 = ±输入叉臂（恒差 180°，转速相同）
  const outArm = axes(d2, "输出轴2")[0], inArm = axes(d2, "输入轴")[0];
  check("双万向节：电机走两圈每步可解", stalls2 === 0, `卡住 ${stalls2} 步`);
  check("双万向节：中间轴、十字轴、输出轴逐度对齐闭式解", worst2 < 1e-6, `最大偏差 ${worst2.toExponential(2)}`);
  check("双万向节：两端叉同相位、两节夹角相等 → 输出与输入等速", Math.abs(Math.abs(outArm.dot(inArm)) - 1) < 1e-6, `输出叉臂·输入叉臂 = ${outArm.dot(inArm).toFixed(6)}`);
}

// ---------------------------------------------------------------- 页面式走法：每帧从基准位姿直接解到绝对目标角
// 页面里电机不是接着上一帧一步步解的：每帧都拿基准快照 + 基准电机解到当前的绝对目标角（这样限位反弹、反向才好做）。
// 目标离基准超过半圈以后，矩阵已经分不出走了哪边、转了几圈——槽轮的转角是沿路径积分的、速比从动件要拿参照件的转角乘 k，
// 只靠矩阵就会在停歇段跳位、在半圈处错齿。电机真正转过的角要一起交给求解器。这一节照页面的方式走，和独立写的闭式解比。
for (const z of [4, 6]) {
  const D = 100, r = D * Math.sin(Math.PI / z), phiDeg = 90 - 180 / z, pitch = 360 / z;
  const s: Snap = {
    components: [
      { id: "机架", fixed: true, transformSI: planar(0, 0) },
      { id: "拨盘", fixed: false, transformSI: planar(0, 0, 180) },
      { id: "槽轮", fixed: false, transformSI: planar(D, 0, 0) },
    ],
    mates: [
      hinge("A", "机架", [0, 0], "拨盘", [0, 0]),
      hinge("C", "机架", [D, 0], "槽轮", [0, 0]),
      { id: "geneva", type: "feudal3dGENEVA", suppressed: false, slots: z, entities: [point("拨盘", r, 0), point("槽轮", 0, 0)] },
    ],
    motors: [{ id: "m", name: "拨盘转速", componentId: "拨盘", axis: "z", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: planar(0, 0, 180) }],
  };
  const base = motorOf(s);
  // 闭式解：圆销相对「拨盘轴→槽轮轴」的角 t 落在 ±(90°−180°/z) 里才在槽内，这一段径向槽指向圆销，
  // 槽轮转角 = 圆销相对轮心的方向角 μ 的增量；出槽不动。拨盘每转一圈撞上一次进槽段（t ≡ 0 那一下），槽轮推进一个齿距。
  const mu = (t: number) => -180 - (Math.atan2(r * Math.sin(rad(t)), D - r * Math.cos(rad(t))) * 180) / Math.PI;
  let worst = 0, stalls = 0, dwells = 0;
  for (let target = 0; target <= 1080; target++) {
    const out = applyMotorAngle(s, base, target);
    if (!out) { stalls++; continue; }
    const crank = 180 + target;
    let want = 0;
    for (let k = 1; 360 * k - phiDeg < crank; k++) {
      const e = Math.max(-phiDeg, Math.min(phiDeg, crank - 360 * k));
      want += mu(e) - mu(-phiDeg);
    }
    const e = matrixOf(out.snapshot, "槽轮").elements;
    const err = Math.abs(wrap(Math.atan2(e[1], e[0]) - rad(want)));
    worst = Math.max(worst, err);
    // 停歇段里的目标（离最近的进槽段 30° 以外）：槽轮必须停在齿距的整数倍上
    const near = Math.abs(((crank % 360) + 540) % 360 - 180);
    if (near > phiDeg + 30) { dwells++; if (Math.abs(wrap(rad(want) - (Math.round(want / pitch) * pitch) * Math.PI / 180)) > 1e-9) dwells = -1e9; }
  }
  check(`槽轮 z=${z}：页面式走法三圈，每步可解`, stalls === 0, `卡住 ${stalls} 步`);
  check(`槽轮 z=${z}：页面式走法，槽轮转角逐度对闭式解（含停歇段 ${dwells > 0 ? dwells : 0} 步）`, stalls === 0 && worst < 1e-6 && dwells > 0, `最大偏差 ${((worst * 180) / Math.PI).toFixed(6)}°`);
}
{
  // 齿轮 A（电机）→ B 速比 −2/3，B → C 速比 1.25。速比不是整数，参照件转过 180° 以后折叠的角就不再等价
  const s: Snap = {
    components: [
      { id: "机架", fixed: true, transformSI: planar(0, 0) },
      { id: "齿轮A", fixed: false, transformSI: planar(0, 0) },
      { id: "齿轮B", fixed: false, transformSI: planar(100, 0) },
      { id: "齿轮C", fixed: false, transformSI: planar(200, 0) },
    ],
    mates: [
      hinge("A", "机架", [0, 0], "齿轮A", [0, 0]),
      hinge("B", "机架", [100, 0], "齿轮B", [0, 0]),
      hinge("C", "机架", [200, 0], "齿轮C", [0, 0]),
      { id: "r1", type: "feudal3dRATIO", suppressed: false, ratio: -2 / 3, entities: [point("齿轮A", 0, 0), point("齿轮B", 0, 0)] },
      { id: "r2", type: "feudal3dRATIO", suppressed: false, ratio: 1.25, entities: [point("齿轮B", 0, 0), point("齿轮C", 0, 0)] },
    ],
    motors: [{ id: "m", name: "A 转速", componentId: "齿轮A", axis: "z", angleDeg: 0, speedDegPerSec: 36, baseTransformSI: planar(0, 0) }],
  };
  const base = motorOf(s);
  const angOf = (snap: Snap, id: string) => (Math.atan2(...([matrixOf(snap, id).elements[1], matrixOf(snap, id).elements[0]] as [number, number])) * 180) / Math.PI;
  let worst = 0, stalls = 0;
  for (let target = 0; target <= 720; target++) {
    const out = applyMotorAngle(s, base, target);
    if (!out) { stalls++; continue; }
    worst = Math.max(worst, Math.abs(wrap(rad(angOf(out.snapshot, "齿轮B") + (2 / 3) * target))), Math.abs(wrap(rad(angOf(out.snapshot, "齿轮C") + (5 / 6) * target))));
  }
  check("速比：页面式走法两圈（含整圈目标 360°、720°），每步可解", stalls === 0, `卡住 ${stalls} 步`);
  check("速比 −2/3 和二级速比 1.25：参照件转过大半圈以后从动件仍对闭式解", worst < 1e-9, `最大偏差 ${((worst * 180) / Math.PI).toFixed(6)}°`);
}

// ---------------------------------------------------------------- 四杆的装配分支：页面式走法
// 两个圆交点要按装配分支选。按「离当前 C 点最近」选，在页面里每帧的「当前」都是基准位姿：
// 双曲柄、大摆角的双摇杆转到远处时，真解比镜像解离基准 C 更远，输出件会翻到镜像分支——铰链照样闭合，查缝隙发现不了。
type V2 = [number, number];
const cross2 = (p: V2, q: V2) => p[0] * q[1] - p[1] * q[0];
for (const [name, a, b, c, d, hi, sweep, phiBase] of [
  ["双曲柄 90/70/70/40", 90, 70, 70, 40, Infinity, 720, 60],
  ["双摇杆 70/45/70/110", 70, 45, 70, 110, 73, 73, 0],   // 摇杆的摆动范围约 ±75°，零位摆在正中间
] as [string, number, number, number, number, number, number, number][]) {
  const D: V2 = [d, 0];
  let branch = 1;
  /** 闭式解：曲柄角 φ → 铰点 B、C（和基准同一个装配分支的交点） */
  const solve = (phi: number): { B: V2; C: V2 } => {
    const B: V2 = [a * Math.cos(phi), a * Math.sin(phi)];
    const ex = D[0] - B[0], ey = D[1] - B[1], len = Math.hypot(ex, ey);
    const t = (b * b - c * c + len * len) / (2 * len), h = Math.sqrt(Math.max(0, b * b - t * t));
    const mx = B[0] + (t * ex) / len, my = B[1] + (t * ey) / len;
    const hits: V2[] = [[mx - (h * ey) / len, my + (h * ex) / len], [mx + (h * ey) / len, my - (h * ex) / len]];
    const ok = (Cc: V2) => branch * cross2([Cc[0] - B[0], Cc[1] - B[1]], [D[0] - Cc[0], D[1] - Cc[1]]) > 0;
    return { B, C: hits.find(ok) ?? hits[0] };
  };
  const phi0 = rad(phiBase), k0 = solve(phi0);
  branch = cross2([k0.C[0] - k0.B[0], k0.C[1] - k0.B[1]], [D[0] - k0.C[0], D[1] - k0.C[1]]) >= 0 ? 1 : -1;
  const dir = (p: V2, q: V2) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
  const s: Snap = {
    components: [
      { id: "机架", fixed: true, transformSI: planar(0, 0) },
      { id: "曲柄", fixed: false, transformSI: planar(0, 0, phiBase) },
      { id: "连杆", fixed: false, transformSI: planar(k0.B[0], k0.B[1], dir(k0.B, k0.C)) },
      { id: "摇杆", fixed: false, transformSI: planar(d, 0, dir(D, k0.C)) },
    ],
    mates: [
      hinge("A", "机架", [0, 0], "曲柄", [0, 0]),
      hinge("B", "曲柄", [a, 0], "连杆", [0, 0]),
      hinge("C", "连杆", [b, 0], "摇杆", [c, 0]),
      hinge("D", "机架", [d, 0], "摇杆", [0, 0]),
    ],
    motors: [{ id: "m", name: "曲柄转速", componentId: "曲柄", axis: "z", angleDeg: 0, speedDegPerSec: 36, minDeg: -hi, maxDeg: hi, baseTransformSI: planar(0, 0, phiBase) }],
  };
  const base = motorOf(s);
  const targets: number[] = [];
  for (let t = 0; t <= sweep; t++) targets.push(t);
  for (let t = sweep - 1; t >= -sweep; t--) targets.push(t);
  let worst = 0, stalls = 0, flips = 0;
  for (const target of targets) {
    const out = applyMotorAngle(s, base, target);
    if (!out) { stalls++; continue; }
    const want = solve(phi0 + rad(target));
    const B = world(out.snapshot, "曲柄", a, 0), C = world(out.snapshot, "连杆", b, 0);
    worst = Math.max(worst, B.distanceTo(new THREE.Vector3(want.B[0], want.B[1], 0)), C.distanceTo(new THREE.Vector3(want.C[0], want.C[1], 0)));
    if (branch * cross2([C.x - B.x, C.y - B.y], [D[0] - C.x, D[1] - C.y]) <= 0) flips++;
  }
  check(`${name}：页面式走法（先正转再倒着转回来），每步可解`, stalls === 0, `卡住 ${stalls} 步 / ${targets.length} 步`);
  check(`${name}：输出件逐度对闭式解、不翻到镜像分支`, flips === 0 && worst < 1e-6, `翻分支 ${flips} 步，最大偏差 ${worst.toExponential(2)} mm`);
}

let fail = 0;
for (const [label, ok, detail] of results) {
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? `  （${detail}）` : ""}`);
}
console.log(fail ? `\n${fail} 项没过` : `\n全部通过（${results.length} 项）`);
process.exit(fail ? 1 : 0);
