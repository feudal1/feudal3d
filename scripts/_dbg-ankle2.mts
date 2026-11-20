import * as THREE from "three";
import fs from "node:fs/promises";
import { worldMatrix } from "../src/feudal3dNative.ts";
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const find = (n: string) => j.components.find((c: any) => c.id === n || c.name === n);
// 打印组件树（腿总成父子）
for (const c of j.components) if (/腿总成|胫节|脚掌/.test(c.id + c.name)) console.log(c.id, "| parent:", c.parentId, "| t:", c.transformSI?.slice(12, 15));
const tibia = find("左前胫节");
const foot = find("左前TPU脚掌");
const grp = j.components.find((c: any) => c.id === tibia.parentId);
const gm = worldMatrix(grp.transformSI);
for (const [label, comp] of [["胫节", tibia], ["脚掌", foot]] as const) {
  const m = gm.clone().multiply(worldMatrix(comp.transformSI));
  const o = new THREE.Vector3().setFromMatrixPosition(m);
  const x0 = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
  const x220 = new THREE.Vector3(220, 0, 0).applyMatrix4(m);
  console.log(label, "origin->world", o.toArray().map(v => +v.toFixed(1)), "| x=0 ->", x0.toArray().map(v => +v.toFixed(1)), "| x=220 ->", x220.toArray().map(v => +v.toFixed(1)));
}
