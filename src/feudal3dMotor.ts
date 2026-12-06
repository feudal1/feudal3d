// 电机：把一个零件绑到一个旋转变量（度）上。
// 角度 0 等于绑定时的姿态。转动绕该零件局部轴，转轴过零件原点。
import * as THREE from "three";
import { matrixToTransformSI, worldMatrix } from "./feudal3dNative";
import { hingePinAxis, solvePlanarHinges, type HingeAssembly } from "./feudal3dHinge";

export type MotorAxis = "x" | "y" | "z";

export type AssemblyMotor = {
  id: string;
  /** 旋转变量名，装配里显示、可改数值 */
  name: string;
  componentId: string;
  /** 跟随同一旋转的其它零件（散件装配的整条腿等），随 componentId 一起转 */
  componentIds?: string[];
  axis: MotorAxis;
  /** 度。0 = baseTransformSI */
  angleDeg: number;
  /** 自定义转轴（世界单位向量）。拾取圆柱面后设置，设置后 axis 字段只是回退显示 */
  axisVecSI?: [number, number, number];
  /** 自定义支点（世界坐标，米）。缺省绕零件原点 */
  pivotSI?: [number, number, number];
  /** 电机模式自转速度（度/秒）。缺省按 60 */
  speedDegPerSec?: number;
  /** 机械行程下限（度）。缺省不限；到限位后电机仿真反弹 */
  minDeg?: number;
  /** 机械行程上限（度）。缺省不限 */
  maxDeg?: number;
  baseTransformSI: number[];
};

/** 按机械行程夹取目标角。 */
export function clampMotorAngle(motor: Pick<AssemblyMotor, "minDeg" | "maxDeg">, angleDeg: number): number {
  return Math.min(motor.maxDeg ?? Infinity, Math.max(motor.minDeg ?? -Infinity, angleDeg));
}

const WORLD: Record<MotorAxis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

export function motorAxisVector(motor: Pick<AssemblyMotor, "axis" | "axisVecSI">): THREE.Vector3 {
  const custom = motor.axisVecSI;
  if (custom && custom.length >= 3) {
    const v = new THREE.Vector3(custom[0], custom[1], custom[2]);
    if (v.lengthSq() > 1e-8) return v.normalize();
  }
  return WORLD[motor.axis].clone();
}

/** 铰链销轴若贴着某根世界轴，电机就绑这根；否则用世界 Y（升降台的销轴）。 */
export function defaultMotorAxis(snapshot: HingeAssembly, componentId: string): MotorAxis {
  const pin = hingePinAxis(snapshot, componentId);
  if (!pin) return "y";
  let best: MotorAxis = "y";
  let bestDot = -1;
  for (const axis of ["x", "y", "z"] as const) {
    const dot = Math.abs(pin.dot(WORLD[axis]));
    if (dot > bestDot) {
      bestDot = dot;
      best = axis;
    }
  }
  return best;
}

/** 绕电机存储轴/支点转 angleDeg 的世界系增量矩阵（不含祖先链）。 */
function motorSpin(motor: Pick<AssemblyMotor, "axis" | "axisVecSI" | "pivotSI" | "baseTransformSI">, angleDeg: number): THREE.Matrix4 {
  const base = worldMatrix(motor.baseTransformSI);
  const origin = motor.pivotSI && motor.pivotSI.length >= 3
    ? new THREE.Vector3(motor.pivotSI[0] * 1000, motor.pivotSI[1] * 1000, motor.pivotSI[2] * 1000) // pivotSI 存米、矩阵算毫米
    : new THREE.Vector3().setFromMatrixPosition(base);
  const rotation = new THREE.Matrix4().makeRotationAxis(motorAxisVector(motor), (angleDeg * Math.PI) / 180);
  return new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, origin.z)
    .multiply(rotation)
    .multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
}

/** 把绑定姿态绕支点（默认零件原点）的转轴转到 angleDeg。 */
export function motorWorldMatrix(motor: Pick<AssemblyMotor, "axis" | "axisVecSI" | "pivotSI" | "baseTransformSI">, angleDeg: number): THREE.Matrix4 {
  return motorSpin(motor, angleDeg).multiply(worldMatrix(motor.baseTransformSI));
}

/**
 * 电机的父级：运动组（主件+随动件）包含本电机主件的电机里，组最小的那个。
 * 腿链里膝的主件小腿同时落在髋和偏航的组里，组最小的是髋——正链接对了；
 * 髋的主件大腿只在偏航组里——父=偏航；偏航的主件髋桥不在任何组里——根。
 */
export function motorParentOf<T extends HingeAssembly & { motors?: AssemblyMotor[] }>(snapshot: T, motor: AssemblyMotor): AssemblyMotor | null {
  let best: AssemblyMotor | null = null, bestSize = Infinity;
  for (const other of snapshot.motors ?? []) {
    if (other.id === motor.id) continue;
    const set = new Set([other.componentId, ...(other.componentIds ?? [])]);
    if (set.has(motor.componentId) && set.size < bestSize) { best = other; bestSize = set.size; }
  }
  return best;
}

/** 运动链深度（祖先数），tick 里按它排序保证父级先落位。 */
export function motorChainDepth<T extends HingeAssembly & { motors?: AssemblyMotor[] }>(snapshot: T, motor: AssemblyMotor): number {
  let d = 0;
  for (let p = motorParentOf(snapshot, motor); p && d < 16; p = motorParentOf(snapshot, p)) d++;
  return d;
}

/** 祖先链累计世界变换：根→父各自绕存储轴的本地自旋之积（θ=各自当前角）。 */
function ancestorDelta<T extends HingeAssembly & { motors?: AssemblyMotor[] }>(snapshot: T, motor: AssemblyMotor): THREE.Matrix4 {
  const chain: AssemblyMotor[] = [];
  for (let p = motorParentOf(snapshot, motor), guard = 0; p && guard++ < 16; p = motorParentOf(snapshot, p)) chain.unshift(p);
  const d = new THREE.Matrix4();
  for (const p of chain) d.multiply(motorSpin(p, p.angleDeg));
  return d;
}

/**
 * 按旋转变量摆零件。零件在平面铰链里时，增量交给四杆求解，销钉留在孔里。
 * 到极限转不动时返回 null，调用方保持原角度。
 */
export function applyMotorAngle<T extends HingeAssembly & { motors?: AssemblyMotor[] }>(
  snapshot: T,
  motor: AssemblyMotor,
  angleDeg: number,
): { snapshot: T; motor: AssemblyMotor } | null {
  if (!Number.isFinite(angleDeg)) return null;
  const comp = snapshot.components.find((c) => c.id === motor.componentId);
  if (!comp || comp.fixed) return null;
  const clamped = clampMotorAngle(motor, angleDeg);
  // 前向运动链：本机绕存储轴的自旋先施加在基准姿态上，再整体乘祖先链位移——
  // 偏航转了以后髋轴/膝轴跟着转；祖先链=I 时退化为原来的 spin·base。
  const desired = ancestorDelta(snapshot, motor).multiply(motorSpin(motor, clamped)).multiply(worldMatrix(motor.baseTransformSI));
  const current = worldMatrix(comp.transformSI);
  const delta = desired.clone().multiply(current.clone().invert());
  // 挂接件随同一个世界系刚体增量转；transformSI 存世界姿态，直接左乘 delta。
  const extras = new Set((motor.componentIds ?? []).filter(id => id !== motor.componentId));
  const withExtras = (snap: T, d: THREE.Matrix4): T => {
    if (!extras.size) return snap;
    const components = snap.components.map(c => extras.has(c.id) && !c.fixed
      ? { ...c, transformSI: matrixToTransformSI(d.clone().multiply(worldMatrix(c.transformSI))) }
      : c);
    return { ...snap, components };
  };
  // 电机真正转过的角（没折叠到 ±180°）也交给求解器：页面每帧都从基准位姿解到绝对目标角，
  // 槽轮、非整数速比的从动件要知道走了哪边、转了几圈才摆得对。
  const hinge = solvePlanarHinges(snapshot, motor.componentId, delta, { componentId: motor.componentId, deg: clamped - motor.angleDeg, axis: motorAxisVector(motor) });
  if (hinge) {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    hinge.drivenDelta.decompose(pos, quat, new THREE.Vector3());
    const turned = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
    // 转过整圈时驱动件的位姿和原来一样，但速比不是整数的从动件已经换了位置，这一步不能当成「转不动」丢掉：
    // 问的是不是真在转，按折叠到 ±180° 的角算
    const asked = Math.abs((((clamped - motor.angleDeg) % 360) + 540) % 360 - 180);
    if (asked > 0.05 && turned < 1e-4 && pos.lengthSq() < 1e-6) return null;
    return {
      snapshot: withExtras(hinge.snapshot, hinge.drivenDelta),
      motor: { ...motor, angleDeg: clamped },
    };
  }
  const components = snapshot.components.map((c) =>
    c.id === motor.componentId ? { ...c, transformSI: matrixToTransformSI(desired) } : c,
  );
  return {
    snapshot: withExtras({ ...snapshot, components }, delta),
    motor: { ...motor, angleDeg: clamped },
  };
}
