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

/** 全局剖切：面板滑杆控制偏移，画布内无拖动手柄 */
export default function SectionCut({ planes }: { planes: SectionPlaneDef[] }) {
  const gl = useThree(s => s.gl);
  useEffect(() => {
    gl.localClippingEnabled = true;
    return () => { gl.localClippingEnabled = false; gl.clippingPlanes = []; };
  }, [gl]);
  useEffect(() => { gl.clippingPlanes = planes.map(sectionPlaneObject); }, [gl, planes]);
  return null;
}
