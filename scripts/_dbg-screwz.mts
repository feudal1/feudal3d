import Module from "manifold-3d";
import * as fs from "node:fs";
import { evaluateNativeBody } from "../src/feudal3dSolidKernel.ts";
const kernel = await Module(); kernel.setup();
const doc = JSON.parse(fs.readFileSync("examples/quadruped/quadruped.f3d.json","utf8"));
const sk = Object.keys(doc.parts).find(k=>k.includes("/机身舵机螺丝|"));
const bodies = doc.parts[sk].nativeBodies;
// 只打右前腿那组(z位置)的栓body z范围和xy
for (const b of bodies.slice(0,8)) {
  const m=evaluateNativeBody(kernel,b); const p=m.positions;
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];
  for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],p[i+k]);mx[k]=Math.max(mx[k],p[i+k]);}
  console.log(`${b.name}: x${mn[0].toFixed(1)}..${mx[0].toFixed(1)} y${mn[1].toFixed(1)}..${mx[1].toFixed(1)} z${mn[2].toFixed(1)}..${mx[2].toFixed(1)}`);
}
