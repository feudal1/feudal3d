import Module from "manifold-3d";
import * as fs from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
for (const key of Object.keys(doc.parts)) {
  if (!key.includes("45H总线舵机包络")) continue;
  console.log("==",key);
  for (const b of doc.parts[key].nativeBodies) {
    const m=evaluateNativeBody(kernel,b); const p=m.positions;
    let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
    for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k]);}
    console.log(`  ${b.name}: z${mn[2].toFixed(1)}..${mx[2].toFixed(1)}`);
  }
  break;
}
