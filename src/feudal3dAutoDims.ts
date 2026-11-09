import * as THREE from "three";
import { refFacesOf, worldRefSurface, type RefFace, type RefSurface } from "./feudal3dReferenceMeasure";

/**
 * 参考模型自动标注：打开查看窗时扫一遍全部网格面，能确定的尺寸整层挂上——
 * 整体包围盒长宽高、圆柱 ⌀（凹面=孔⌀）、部分圆弧 R、相对平行面的面距。
 * 识别不出解析面的自由曲面不标；这层标注不持久化，右上角可整层关掉。
 */
export type RefAutoDim =
  | { kind: "bbox"; text: string; anchor: THREE.Vector3 }
  | { kind: "cyl"; text: string; anchor: THREE.Vector3; mesh: THREE.Mesh; faceId: number }
  | {
      kind: "gap";
      text: string;
      anchor: THREE.Vector3;
      line: [THREE.Vector3, THREE.Vector3];
      faces: { mesh: THREE.Mesh; faceId: number }[];
    };

const fmtDim = (v: number): string => (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2));

type CylinderSurface = Extract<RefSurface, { kind: "cylinder" }>;

/** 圆柱面在轴周向的覆盖率（0~1）与凹凸。整圈孔/轴颈≈1，圆角圆头只占一小段；凹凸决定标 孔⌀ 还是 ⌀。 */
function cylinderArcStats(face: RefFace, surface: CylinderSurface): { coverage: number; concave: boolean } {
  const axis = surface.axis;
  const seed = Math.abs(axis.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const x = seed.addScaledVector(axis, -seed.dot(axis)).normalize();
  const y = new THREE.Vector3().crossVectors(axis, x);
  const tris = face.tris;
  const angles: number[] = [];
  const d = new THREE.Vector3();
  for (let i = 0; i + 2 < tris.length; i += 3) {
    d.set(tris[i], tris[i + 1], tris[i + 2]).sub(surface.origin);
    angles.push(Math.atan2(d.dot(y), d.dot(x)));
  }
  angles.sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + Math.PI * 2;
    maxGap = Math.max(maxGap, next - angles[i]);
  }
  const coverage = angles.length ? Math.max(0, Math.min(1, (Math.PI * 2 - maxGap) / (Math.PI * 2))) : 0;
  // 凹凸投票：抽首/中/尾三个三角形的绕向法向，与质心处径向比方向（法向朝轴心=凹面=孔/内圆角）
  let votes = 0;
  const triCount = Math.max(1, Math.floor(tris.length / 9));
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  const foot = new THREE.Vector3();
  const radial = new THREE.Vector3();
  for (const t of new Set([0, Math.floor(triCount / 2), triCount - 1])) {
    a.set(tris[t * 9], tris[t * 9 + 1], tris[t * 9 + 2]);
    b.set(tris[t * 9 + 3], tris[t * 9 + 4], tris[t * 9 + 5]);
    c.set(tris[t * 9 + 6], tris[t * 9 + 7], tris[t * 9 + 8]);
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a));
    centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    foot.copy(surface.origin).addScaledVector(axis, centroid.clone().sub(surface.origin).dot(axis));
    radial.subVectors(centroid, foot);
    if (n.lengthSq() > 1e-16 && radial.lengthSq() > 1e-16) votes += n.dot(radial) < 0 ? 1 : -1;
  }
  return { coverage, concave: votes > 0 };
}

/** 面片相对质心的外包半径（本地单位）：估两张相对面的投影是否搭得上，不做精确求交。 */
function faceExtentRadius(face: RefFace): number {
  const tris = face.tris;
  const total = tris.length / 3;
  const stride = Math.max(1, Math.floor(total / 160));
  const p = new THREE.Vector3();
  let radius = 0;
  for (let v = 0; v < total; v += stride) {
    p.set(tris[v * 3], tris[v * 3 + 1], tris[v * 3 + 2]).sub(face.center);
    radius = Math.max(radius, p.length());
  }
  return radius;
}

export function analyzeReferenceDims(object: THREE.Object3D): RefAutoDim[] {
  object.updateMatrixWorld(true);
  const dims: RefAutoDim[] = [];
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return dims;
  const size = box.getSize(new THREE.Vector3());
  const diag = Math.max(size.length(), 1e-6);
  dims.push({
    kind: "bbox",
    text: `整体 ${fmtDim(size.x)} × ${fmtDim(size.y)} × ${fmtDim(size.z)}`,
    anchor: new THREE.Vector3(box.max.x, box.max.y, box.max.z),
  });

  type WorldCyl = {
    mesh: THREE.Mesh;
    faceId: number;
    tris: number;
    axis: THREE.Vector3;
    origin: THREE.Vector3;
    radius: number;
    coverage: number;
    concave: boolean;
    anchor: THREE.Vector3;
  };
  type WorldPlane = {
    mesh: THREE.Mesh;
    faceId: number;
    normal: THREE.Vector3;
    origin: THREE.Vector3;
    center: THREE.Vector3;
    extent: number;
  };
  const cyls: WorldCyl[] = [];
  const planes: WorldPlane[] = [];
  const scale = new THREE.Vector3();
  object.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry.getAttribute("position")?.count) return;
    scale.setFromMatrixScale(mesh.matrixWorld);
    const s = Math.max(scale.x, scale.y, scale.z, 1e-9);
    let faces;
    try {
      faces = refFacesOf(mesh.geometry);
    } catch {
      return;
    }
    for (const face of faces.faces.values()) {
      if (face.surface.kind === "cylinder") {
        const ws = worldRefSurface(mesh, face.surface);
        if (ws.kind !== "cylinder") continue;
        const radius = ws.radius * s;
        // 半径接近零的多半是网格碎片/毛刺，不标
        if (radius < Math.max(0.05, diag * 0.001)) continue;
        const arc = cylinderArcStats(face, face.surface);
        cyls.push({
          mesh,
          faceId: face.id,
          tris: face.tris.length / 9,
          axis: ws.axis,
          origin: ws.origin,
          radius,
          coverage: arc.coverage,
          concave: arc.concave,
          anchor: face.center.clone().applyMatrix4(mesh.matrixWorld),
        });
      } else if (face.surface.kind === "plane") {
        const ws = worldRefSurface(mesh, face.surface);
        if (ws.kind !== "plane") continue;
        planes.push({
          mesh,
          faceId: face.id,
          normal: ws.normal,
          origin: ws.origin,
          center: face.center.clone().applyMatrix4(mesh.matrixWorld),
          extent: faceExtentRadius(face) * s,
        });
      }
    }
  });

  // 同轴同半径的圆柱面片算同一个特征（通孔常被台阶/断开面切成几段）
  const cylFeatures: WorldCyl[] = [];
  const sameAxis = (a: WorldCyl, b: WorldCyl): boolean => {
    if (Math.abs(a.axis.dot(b.axis)) < 0.999) return false;
    const d = b.origin.clone().sub(a.origin);
    return d.addScaledVector(a.axis, -d.dot(a.axis)).length() <= Math.max(0.05, a.radius * 0.05);
  };
  for (const c of cyls.sort((u, v) => v.tris - u.tris)) {
    const dup = cylFeatures.some(
      (f) => Math.abs(f.radius - c.radius) <= Math.max(0.01, f.radius * 0.02) && sameAxis(f, c),
    );
    if (!dup) cylFeatures.push(c);
  }
  // 大半圈以上按 ⌀（凹面标 孔⌀），不足按 R；同规格多处出现加 n× 前缀
  const cylGroups = new Map<string, WorldCyl[]>();
  for (const c of cylFeatures) {
    const full = c.coverage >= 0.55;
    const base = full ? `${c.concave ? "孔 ⌀" : "⌀"} ${fmtDim(c.radius * 2)}` : `R ${fmtDim(c.radius)}`;
    const list = cylGroups.get(base) ?? [];
    list.push(c);
    cylGroups.set(base, list);
  }
  for (const [base, list] of cylGroups) {
    const text = list.length > 1 ? `${list.length}×${base}` : base;
    for (const c of list) dims.push({ kind: "cyl", text, anchor: c.anchor, mesh: c.mesh, faceId: c.faceId });
  }

  // 相对平行面：每张面找对面最近的一张（法向相反、投影大致搭得上），去重后出面距。
  // 板厚、槽宽、台阶间距都走这条；跨整个零件的对角级距离不标（包围盒已给）。
  const gapDims: Extract<RefAutoDim, { kind: "gap" }>[] = [];
  const pairSeen = new Set<string>();
  const minGap = Math.max(0.02, diag * 1e-4);
  const maxGap = diag * 0.62;
  const delta = new THREE.Vector3();
  const off = new THREE.Vector3();
  for (let i = 0; i < planes.length; i++) {
    const a = planes[i];
    let best = -1;
    let bestDist = Infinity;
    for (let j = 0; j < planes.length; j++) {
      if (i === j) continue;
      const b = planes[j];
      if (a.normal.dot(b.normal) > -0.995) continue;
      const dist = Math.abs(delta.subVectors(b.origin, a.origin).dot(a.normal));
      if (dist < minGap || dist > maxGap || dist >= bestDist) continue;
      off.subVectors(b.center, a.center).addScaledVector(a.normal, -delta.subVectors(b.center, a.center).dot(a.normal));
      if (off.length() > a.extent + b.extent) continue;
      best = j;
      bestDist = dist;
    }
    if (best < 0) continue;
    const key = i < best ? `${i}|${best}` : `${best}|${i}`;
    if (pairSeen.has(key)) continue;
    pairSeen.add(key);
    const b = planes[best];
    // 两端垂足各自落在对方平面上，连线必垂直两面
    const pA = b.center.clone().addScaledVector(a.normal, -b.center.clone().sub(a.origin).dot(a.normal));
    const pB = a.center.clone().addScaledVector(b.normal, -a.center.clone().sub(b.origin).dot(b.normal));
    gapDims.push({
      kind: "gap",
      text: `面距 ${fmtDim(bestDist)}`,
      anchor: pA.clone().add(pB).multiplyScalar(0.5),
      line: [pA, pB],
      faces: [
        { mesh: a.mesh, faceId: a.faceId },
        { mesh: b.mesh, faceId: b.faceId },
      ],
    });
  }
  const gapGroups = new Map<string, typeof gapDims>();
  for (const g of gapDims) {
    const list = gapGroups.get(g.text) ?? [];
    list.push(g);
    gapGroups.set(g.text, list);
  }
  for (const [, list] of gapGroups) {
    for (const g of list) dims.push(list.length > 1 ? { ...g, text: `${list.length}×${g.text}` } : g);
  }
  return dims;
}
