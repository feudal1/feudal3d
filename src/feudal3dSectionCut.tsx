import { useEffect, useMemo, useRef } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";

export type SectionPlaneDef = { axis: "x" | "y" | "z"; value: number; flip: boolean };

const AXIS_DIR: Record<string, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};
const AXIS_COLOR: Record<string, string> = { x: "#ef4444", y: "#22c55e", z: "#3b82f6" };
const Z = new THREE.Vector3(0, 0, 1);

/** 剖面方程：默认剔除 axis>value 侧；flip 剔除 axis<value 侧 */
export function sectionPlaneObject(p: SectionPlaneDef): THREE.Plane {
  const n = AXIS_DIR[p.axis].clone().multiplyScalar(p.flip ? 1 : -1);
  return new THREE.Plane(n, p.flip ? -p.value : p.value);
}

export default function SectionCut({ root, planes, onChange }: {
  root: THREE.Object3D | null;
  planes: SectionPlaneDef[];
  onChange: (planes: SectionPlaneDef[]) => void;
}) {
  const gl = useThree(s => s.gl);
  const controls = useThree(s => s.controls) as { enabled?: boolean } | undefined;

  useEffect(() => {
    gl.localClippingEnabled = true;
    return () => { gl.localClippingEnabled = false; gl.clippingPlanes = []; };
  }, [gl]);
  useEffect(() => { gl.clippingPlanes = planes.map(sectionPlaneObject); }, [gl, planes]);

  const bounds = useMemo(() => {
    if (!root) return null;
    root.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(root);
    return b.isEmpty() ? null : b;
  }, [root]);
  const center = useMemo(() => bounds ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(), [bounds]);
  const quadSize = useMemo(() => {
    if (!bounds) return 100;
    const s = bounds.getSize(new THREE.Vector3());
    return Math.max(s.x, s.y, s.z, 20) * 1.2;
  }, [bounds]);

  // 拖拽：指针射线对「过包络中心的轴线」求最近点，轴坐标即剖面偏移
  const dragAxis = useRef<{ axis: "x" | "y" | "z"; pointerId: number } | null>(null);
  const onDown = (axis: "x" | "y" | "z", e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    dragAxis.current = { axis, pointerId: e.pointerId };
    if (controls) controls.enabled = false;
  };
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const d = dragAxis.current;
    if (!d || e.pointerId !== d.pointerId) return;
    e.stopPropagation();
    const u = AXIS_DIR[d.axis], ro = e.ray.origin, rd = e.ray.direction;
    const w0 = ro.clone().sub(center);
    const b = rd.dot(u), dd = rd.dot(w0), ee = u.dot(w0), denom = 1 - b * b;
    if (Math.abs(denom) < 1e-6) return;
    const t = (ee - b * dd) / denom;
    const value = center.dot(u) + t;
    onChange(planes.map(p => p.axis === d.axis ? { ...p, value: Math.round(value * 10) / 10 } : p));
  };
  const onUp = (e: ThreeEvent<PointerEvent>) => {
    if (!dragAxis.current || e.pointerId !== dragAxis.current.pointerId) return;
    dragAxis.current = null;
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    if (controls) controls.enabled = true;
  };

  if (!planes.length || !bounds) return null;
  return (
    <>
      {planes.map(p => {
        const dir = AXIS_DIR[p.axis];
        const quat = new THREE.Quaternion().setFromUnitVectors(Z, dir);
        const pos = center.clone().addScaledVector(dir, p.value - center.dot(dir));
        return (
          <group key={p.axis} position={pos} quaternion={quat}>
            <mesh
              onPointerDown={e => onDown(p.axis, e)}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <planeGeometry args={[quadSize, quadSize]} />
              <meshBasicMaterial color={AXIS_COLOR[p.axis]} transparent opacity={0.15} side={THREE.DoubleSide} depthWrite={false} clippingPlanes={[]} />
            </mesh>
            <lineSegments>
              <edgesGeometry args={[new THREE.PlaneGeometry(quadSize, quadSize)]} />
              <lineBasicMaterial color={AXIS_COLOR[p.axis]} transparent opacity={0.9} depthWrite={false} clippingPlanes={[]} />
            </lineSegments>
            <mesh
              onPointerDown={e => onDown(p.axis, e)}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <sphereGeometry args={[quadSize * 0.02, 16, 12]} />
              <meshBasicMaterial color={AXIS_COLOR[p.axis]} depthWrite={false} depthTest={false} clippingPlanes={[]} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}
