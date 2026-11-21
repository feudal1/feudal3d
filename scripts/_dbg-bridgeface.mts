import * as THREE from "three";
import fs from "node:fs/promises";
import { groupCadFaces } from "../src/feudal3dFaces.ts";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const part = j.parts["feudal3d:quadruped-detail/左髋桥|默认"];
for (const [bi, b] of part.nativeBodies.entries()) {
  const ev = b.evaluated;
  if (!ev) continue;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ev.positions), 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(ev.indices), 1));
  const flat = geo.toNonIndexed();
  const g = groupCadFaces(flat);
  const ids = [...g.faceTris.keys()].sort((a, b) => a - b);
  const p = flat.getAttribute("position");
  console.log(`\n=== body${bi} ${b.name} faces=${ids.length} ===`);
  ids.forEach((id, no) => {
    const tris = g.faceTris.get(id)!;
    const s = g.surfaces.get(id)!;
    let cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0;
    const vs: THREE.Vector3[] = [];
    for (const t of tris) for (let k = 0; k < 3; k++) { const v = new THREE.Vector3().fromBufferAttribute(p, t * 3 + k); vs.push(v); cx += v.x; cy += v.y; cz += v.z; }
    const n0 = new THREE.Vector3().subVectors(vs[1], vs[0]).cross(new THREE.Vector3().subVectors(vs[2], vs[0])).normalize();
    nx = n0.x; ny = n0.y; nz = n0.z;
    const nv = vs.length;
    const surf = s.kind === "cylinder" ? `cyl r${(s as any).radius.toFixed(1)}` : s.kind;
    console.log(`#${no + 1} id${id} ${surf.padEnd(8)} c(${(cx / nv).toFixed(1)},${(cy / nv).toFixed(1)},${(cz / nv).toFixed(1)}) n(${nx.toFixed(2)},${ny.toFixed(2)},${nz.toFixed(2)}) tris${tris.length}`);
  });
}
