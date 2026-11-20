import * as THREE from "three";
import Module from "manifold-3d";
import fs from "node:fs/promises";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";
const kernel = await Module(); kernel.setup();
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const tibia = j.components.find((c: any) => c.id === "左前胫节");
const foot = j.components.find((c: any) => c.id === "左前TPU脚掌");
const grp = j.components.find((c: any) => c.id === tibia.parentId);
const gm = worldMatrix(grp.transformSI);
const mt = gm.clone().multiply(worldMatrix(tibia.transformSI));
const mf = gm.clone().multiply(worldMatrix(foot.transformSI));
const toTibia = mt.clone().invert().multiply(mf); // foot-local -> tibia-local
const bboxInFrame = (bodies: any[], m: THREE.Matrix4) => {
  for (const b of bodies) {
    const e = evaluateNativeBody(kernel, b);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < e.positions.length; i += 3) { v.set(e.positions[i], e.positions[i + 1], e.positions[i + 2]).applyMatrix4(m); box.expandByPoint(v); }
    console.log("  ", b.name, box.min.toArray().map(x => +x.toFixed(1)), "->", box.max.toArray().map(x => +x.toFixed(1)));
  }
};
console.log("脚掌件 → 胫节局部系:");
bboxInFrame(j.parts[foot.path + "|" + foot.configuration].nativeBodies, toTibia);
console.log("胫节件 → 局部系(参考):");
bboxInFrame(j.parts[tibia.path + "|" + tibia.configuration].nativeBodies.slice(4), new THREE.Matrix4());
