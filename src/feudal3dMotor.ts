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

/** 把绑定姿态绕支点（默认零件原点）的转轴转到 angleDeg。 */
export function motorWorldMatrix(motor: Pick<AssemblyMotor, "axis" | "axisVecSI" | "pivotSI" | "baseTransformSI">, angleDeg: number): THREE.Matrix4 {
  const base = worldMatrix(motor.baseTransformSI);
  const origin = motor.pivotSI && motor.pivotSI.length >= 3
    ? new THREE.Vector3(motor.pivotSI[0] * 1000, motor.pivotSI[1] * 1000, motor.pivotSI[2] * 1000) // pivotSI 存米、矩阵算毫米
    : new THREE.Vector3().setFromMatrixPosition(base);
  const rotation = new THREE.Matrix4().makeRotationAxis(motorAxisVector(motor), (angleDeg * Math.PI) / 180);
  const spin = new THREE.Matrix4()
    .makeTranslation(origin.x, origin.y, origin.z)
    .multiply(rotation)
    .multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
  return spin.multiply(base);
}

/**
 * 按旋转变量摆零件。零件在平面铰链里时，增量交给四杆求解，销钉留在孔里。
 * 到极限转不动时返回 null，调用方保持原角度。
 */
export function applyMotorAngle<T extends HingeAssembly>(
  snapshot: T,
  motor: AssemblyMotor,
  angleDeg: number,
): { snapshot: T; motor: AssemblyMotor } | null {
  if (!Number.isFinite(angleDeg)) return null;
  const comp = snapshot.components.find((c) => c.id === motor.componentId);
  if (!comp || comp.fixed) return null;
  const clamped = clampMotorAngle(motor, angleDeg);
  const desired = motorWorldMatrix(motor, clamped);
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
  const hinge = solvePlanarHinges(snapshot, motor.componentId, delta);
  if (hinge) {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    hinge.drivenDelta.decompose(pos, quat, new THREE.Vector3());
    const turned = 2 * Math.acos(Math.min(1, Math.abs(quat.w)));
    const asked = Math.abs(clamped - motor.angleDeg);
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
