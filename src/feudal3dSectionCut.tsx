import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

export type SectionPlaneDef = { axis: "x" | "y" | "z"; value: number; flip: boolean };

const AXIS_DIR: Record<string, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

/** 剖面方程：默认剔除 axis>value 侧；flip 剔除 axis<value 侧 */
function sectionPlaneObject(p: SectionPlaneDef): THREE.Plane {
  const n = AXIS_DIR[p.axis].clone().multiplyScalar(p.flip ? 1 : -1);
  return new THREE.Plane(n, p.flip ? -p.value : p.value);
}

/** 当前生效的剖面（世界坐标，mm）；射线拾取等逻辑可用它把「被剖掉的半边」剔除 */
export const activeSectionPlanes: { current: THREE.Plane[] } = { current: [] };

/** 点是否落在任一剖面的剖除侧（裁剪只是视觉隐藏，几何仍在射线里，需要显式判） */
export const sectionClipsPoint = (p: THREE.Vector3) =>
  activeSectionPlanes.current.some(pl => pl.distanceToPoint(p) < 0);

/** 全局剖切：面板滑杆控制偏移，画布内无拖动手柄 */
export default function SectionCut({ planes }: { planes: SectionPlaneDef[] }) {
  const gl = useThree(s => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
    return () => { gl.localClippingEnabled = false; gl.clippingPlanes = []; activeSectionPlanes.current = []; };
  }, [gl]);
  useEffect(() => {
    const objs = planes.map(sectionPlaneObject);
    gl.clippingPlanes = objs;
    activeSectionPlanes.current = objs;
  }, [gl, planes]);
  return null;
}
