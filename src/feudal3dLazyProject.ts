/**
 * 懒石提取 → Feudal3D 新项目：GLB 场景层级照搬成装配树
 * （中间节点成子装配、带网格的叶子成 importedBody 零件，颜色走 body.color），
 * 然后和「粘贴模型」同一条链：savePastedFeudal3dProject + assemblyIncoming 开装配。
 * 三角网格只能查看/测量/出图，不是可编辑参数化实体。
 */
import * as THREE from "three";
import { objectFromModelFile } from "./feudal3dReferenceModel";
import type { Feudal3dClipboardProject } from "./feudal3dClipboard";
import type { NativeBody } from "./feudal3dNative";

const IDENTITY_SI = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

/** 网格 → importedBody（烘世界矩阵；节点材质颜色进 body.color；UV/顶点色有就带上）。 */
function meshToImportedBody(mesh: THREE.Mesh, name: string): NativeBody {
  mesh.updateWorldMatrix(true, false);
  const attr = mesh.geometry.getAttribute("position");
  const positions: number[] = [];
  const point = new THREE.Vector3();
  for (let i = 0; i < attr.count; i++) {
    point.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld);
    positions.push(point.x, point.y, point.z);
  }
  const src = mesh.geometry.index;
  const indices: number[] = [];
  if (src) for (let i = 0; i < src.count; i++) indices.push(src.getX(i));
  else for (let i = 0; i < attr.count; i++) indices.push(i);
  const body: NativeBody = { type: "importedBody", name, positions, indices, scale: [1, 1, 1] };
  const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
  if (mat?.color) body.color = `#${mat.color.getHexString()}`;
  const uv = mesh.geometry.getAttribute("uv");
  if (uv && uv.count === attr.count) body.uvs = Array.from(uv.array as Float32Array);
  const col = mesh.geometry.getAttribute("color");
  if (col && col.count === attr.count) body.colors = Array.from(col.array as Float32Array);
  return body;
}

type ComponentRow = {
  id: string; parentId: string; name: string; path: string; configuration: string;
  assembly: boolean; suppressed: boolean; hidden: boolean; fixed: boolean; transformSI: number[];
};

/** GLB/STL 文件 → 装配项目：GLB 场景树 → 子装配 + 零件组件（与 STEP 导入同一形态）。 */
export async function projectFromModelFile(file: File, name: string): Promise<Feudal3dClipboardProject> {
  const root = await objectFromModelFile(file);
  root.updateWorldMatrix(true, true);
  const parts: Record<string, { nativeBodies: NativeBody[] }> = {};
  const components: ComponentRow[] = [];
  const usedIds = new Set<string>();
  const usedPaths = new Set<string>();

  const uniqueId = (stem: string): string => {
    const base = stem.replace(/-\d+$/, "").trim() || "零件";
    let n = 1;
    while (usedIds.has(`${base}-${n}`)) n++;
    const id = `${base}-${n}`;
    usedIds.add(id);
    return id;
  };
  const uniquePath = (stem: string): string => {
    const base = stem.replace(/[\\/:*?"<>|]+/g, "-").trim() || "零件";
    let path = `feudal3d:${base}`;
    for (let n = 2; usedPaths.has(path); n++) path = `feudal3d:${base}-${n}`;
    usedPaths.add(path);
    return path;
  };
  const pushComponent = (stem: string, parentId: string, assembly: boolean, path: string): ComponentRow => {
    const id = uniqueId(stem);
    const component: ComponentRow = { id, parentId, name: id, path, configuration: "默认", assembly, suppressed: false, hidden: false, fixed: components.length === 0, transformSI: IDENTITY_SI.slice() };
    components.push(component);
    return component;
  };
  const meshOf = (node: THREE.Object3D): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    node.traverse((n) => {
      if (n instanceof THREE.Mesh && n.geometry.getAttribute("position")?.count) out.push(n);
    });
    return out;
  };
  const addPart = (node: THREE.Object3D, parentId: string, fallback: string): void => {
    const meshes = meshOf(node);
    if (!meshes.length) return;
    const bodies = meshes.map((mesh, i) =>
      meshToImportedBody(mesh, mesh.name.trim() || (meshes.length === 1 ? "实体" : `实体 ${i + 1}`)),
    );
    const compName = (node.name || fallback).trim() || fallback;
    const path = uniquePath(compName);
    parts[`${path}|默认`] = { nativeBodies: bodies };
    pushComponent(compName, parentId, false, path);
  };
  const addAssembly = (stem: string, parentId: string): ComponentRow => {
    const id = uniqueId(stem);
    const component: ComponentRow = { id, parentId, name: id, path: `feudal3d:assembly:${id}`, configuration: "默认", assembly: true, suppressed: false, hidden: false, fixed: components.length === 0, transformSI: IDENTITY_SI.slice() };
    components.push(component);
    return component;
  };
  const addNode = (node: THREE.Object3D, parentId: string): void => {
    if (!meshOf(node).length) return; // 空分组跳过，不留空子装配
    if (node instanceof THREE.Mesh) {
      addPart(node, parentId, name);
      return;
    }
    const meshes: THREE.Object3D[] = [];
    const groups: THREE.Object3D[] = [];
    for (const child of node.children) {
      if (child instanceof THREE.Mesh) meshes.push(child);
      else groups.push(child);
    }
    const stem = (node.name || name).trim() || name;
    const assembly = addAssembly(stem, parentId);
    for (const m of meshes) addPart(m, assembly.id, stem);
    for (const g of groups) addNode(g, assembly.id);
  };
  for (const child of root.children) addNode(child, "");
  if (!components.length) throw new Error(`${file.name} 里没有网格`);
  return {
    format: "feudal3d-assembly-2",
    name,
    sourcePath: "feudal3d://lazystones",
    configuration: "默认",
    capturedAt: new Date().toISOString(),
    components,
    mates: [],
    warnings: [],
    parts,
  };
}
