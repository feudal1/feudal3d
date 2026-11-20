import * as THREE from "three";
import Module from "manifold-3d";
import fs from "node:fs/promises";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
import { worldMatrix } from "../src/feudal3dNative.ts";
const kernel = await Module(); kernel.setup();
const j = JSON.parse(await fs.readFile("E:/code/feudal3d/examples/quadruped/quadruped.f3d.json", "utf8"));
const tibia = j.components.find((c: any) => c.name.includes("胫节"));
const foot = j.components.find((c: any) => c.name.includes("TPU脚掌"));
console.log("tibia comp:", tibia.id, "foot comp:", foot.id);
const mt = worldMatrix(tibia.transformSI);
const mf = worldMatrix(foot.transformSI);
const inv = mt.clone().invert();
const tparts = j.parts[tibia.path + "|" + tibia.configuration].nativeBodies;
const fparts = j.parts[foot.path + "|" + foot.configuration].nativeBodies;
for (const b of tparts) {
  const e = evaluateNativeBody(kernel, b);
  const man = new kernel.Manifold({ numProp: 3, numVert: e.positions.length / 3, numTri: e.indices.length / 3, vertProperties: new Float32Array(e.positions), triVerts: new Uint32Array(e.indices) });
  const bb = man.boundingBox();
  console.log("[胫节]", b.name, "local bbox", bb.min.map(v => +v.toFixed(1)), "->", bb.max.map(v => +v.toFixed(1)));
  man.delete();
}
for (const b of fparts) {
  const e = evaluateNativeBody(kernel, b);
  const man = new kernel.Manifold({ numProp: 3, numVert: e.positions.length / 3, numTri: e.indices.length / 3, vertProperties: new Float32Array(e.positions), triVerts: new Uint32Array(e.indices) });
  // world bbox, then convert to tibia-local bbox
  const toM3x4 = (m: THREE.Matrix4) => { const e = m.elements; return [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]]; };
  const mw = man.transform(toM3x4(mf));
  const bbw = mw.boundingBox();
  const ml = man.transform(toM3x4(inv.clone().multiply(mf)));
  const bbl = ml.boundingBox();
  console.log("[脚掌]", b.name, "world", bbw.min.map(v => +v.toFixed(1)), "->", bbw.max.map(v => +v.toFixed(1)), "| 胫节系", bbl.min.map(v => +v.toFixed(1)), "->", bbl.max.map(v => +v.toFixed(1)));
  man.delete(); mw.delete(); ml.delete();
}
