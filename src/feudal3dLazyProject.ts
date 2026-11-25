/**
 * 懒石大模型兜底：GLB 超过参考模型 64MB 上限时，解析成 importedBody 零件
 * 打成 .f3d.json 项目（和「粘贴模型」同一套：savePastedFeudal3dProject +
 * setAssemblyIncoming + 开装配页）。
 * 三角网格只能查看/测量/出图，不是可编辑参数化实体。
 */
import * as THREE from "three";
import { objectFromModelFile } from "./feudal3dReferenceModel";
import { buildFeudal3dClipboardProject, type Feudal3dClipboardProject } from "./feudal3dClipboard";
import type { NativeBody } from "./feudal3dNative";

/** 网格 → importedBody（烘世界矩阵；颜色/UV 有就带上）。同 engine.meshAsImportedBody。 */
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
  const uv = mesh.geometry.getAttribute("uv");
  if (uv && uv.count === attr.count) body.uvs = Array.from(uv.array as Float32Array);
  const col = mesh.geometry.getAttribute("color");
  if (col && col.count === attr.count) body.colors = Array.from(col.array as Float32Array);
  return body;
}

/** GLB/STL 文件 → 单零件多实体的装配项目（部件全固定在一个零件里）。 */
export async function projectFromModelFile(file: File, name: string): Promise<Feudal3dClipboardProject> {
  const root = await objectFromModelFile(file);
  const bodies: NativeBody[] = [];
  const meshes: THREE.Mesh[] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh && node.geometry.getAttribute("position")?.count) meshes.push(node);
  });
  meshes.forEach((mesh, i) => {
    const bodyName = mesh.name.trim() || (meshes.length === 1 ? name : `${name}-${i + 1}`);
    bodies.push(meshToImportedBody(mesh, bodyName));
  });
  if (!bodies.length) throw new Error(`${file.name} 里没有网格`);
  return buildFeudal3dClipboardProject({ name, nativeBodies: bodies });
}
